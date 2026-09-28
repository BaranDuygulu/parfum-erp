using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Catalog;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Inventory;

namespace ParfumErp.Application.Features.Inventory;

public sealed class StockService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    InventoryEngine inventory,
    SettingsReader settings,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    public const string DocumentSourceType = "StockDocument";

    // ---------------- Depolar ----------------

    public async Task<IReadOnlyList<WarehouseDto>> ListWarehousesAsync(CancellationToken ct)
    {
        var rows = await db.Warehouses.AsNoTracking().Where(w => !w.IsDeleted).OrderBy(w => w.Type).ThenBy(w => w.Name)
            .Select(w => new
            {
                w.Id, w.Code, w.Name, w.Type, w.Address, w.IsActive,
                Items = db.StockBalances.Count(b => b.WarehouseId == w.Id && b.Quantity > 0),
                Value = db.StockLots.Where(l => l.WarehouseId == w.Id && l.RemainingQuantity > 0).Sum(l => (decimal?)(l.RemainingQuantity * l.UnitCost)) ?? 0,
            })
            .ToListAsync(ct);
        return rows.Select(w => new WarehouseDto(w.Id, w.Code, w.Name, w.Type, w.Address, w.IsActive, w.Items, user.Cost(Money.Round(w.Value))))
            .ToList();
    }

    public async Task<WarehouseDto> SaveWarehouseAsync(int? id, WarehouseInput input, CancellationToken ct)
    {
        user.Require(Permissions.StockManage, Permissions.SettingsManage);
        var code = input.Code.Trim().ToUpperInvariant();
        if (await db.Warehouses.AnyAsync(w => w.Code == code && !w.IsDeleted && w.Id != (id ?? 0), ct))
        {
            throw new BusinessRuleException($"\"{code}\" kodlu bir depo zaten var.");
        }

        var warehouse = id is null
            ? new Warehouse()
            : await db.Warehouses.FirstOrDefaultAsync(w => w.Id == id && !w.IsDeleted, ct) ?? throw NotFoundException.For("Depo", id);
        if (id is not null && !input.IsActive && await db.StockBalances.AnyAsync(b => b.WarehouseId == id && b.Quantity > 0, ct))
        {
            throw new BusinessRuleException("İçinde stok bulunan depo pasife alınamaz. Önce stoğu transfer edin.");
        }

        warehouse.Code = code;
        warehouse.Name = input.Name.Trim();
        warehouse.Type = input.Type;
        warehouse.Address = input.Address?.Trim();
        warehouse.IsActive = input.IsActive;
        if (id is null)
        {
            db.Warehouses.Add(warehouse);
        }

        await db.SaveChangesAsync(ct);
        return (await ListWarehousesAsync(ct)).First(w => w.Id == warehouse.Id);
    }

    public async Task DeleteWarehouseAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.StockManage, Permissions.SettingsManage);
        var warehouse = await db.Warehouses.FirstOrDefaultAsync(w => w.Id == id && !w.IsDeleted, ct) ?? throw NotFoundException.For("Depo", id);
        if (await db.StockBalances.AnyAsync(b => b.WarehouseId == id && b.Quantity > 0, ct))
        {
            throw new BusinessRuleException("İçinde stok bulunan depo silinemez.");
        }

        db.Warehouses.Remove(warehouse);
        await db.SaveChangesAsync(ct);
    }

    // ---------------- Stok durumu ----------------

    private sealed record ItemRow(string Kind, int Id, int? ProductId, string Code, string Name, string? Group, UnitOfMeasure Unit, decimal MinStock,
        decimal UnitCost, MaterialKind? MaterialKind);

    public async Task<StockOverviewDto> OverviewAsync(CancellationToken ct)
    {
        var all = await BuildStockAsync(null, ct);
        var expiryDays = await settings.GetIntAsync(SettingKeys.ExpiryWarningDays, 60, ct);
        var limit = clock.Today.AddDays(expiryDays);
        var expiring = await db.StockLots.CountAsync(l => l.RemainingQuantity > 0 && l.ExpiryDate != null && l.ExpiryDate <= limit, ct);
        return new StockOverviewDto(
            user.Cost(all.Where(i => i.Kind == "product").Sum(i => i.StockValue ?? 0)),
            user.Cost(all.Where(i => i.Kind == "material").Sum(i => i.StockValue ?? 0)),
            all.Count(i => i.Kind == "product"), all.Count(i => i.Kind == "material"),
            all.Count(i => i.Status == StockStatus.Low), all.Count(i => i.Status == StockStatus.Out), expiring);
    }

    public async Task<PagedResult<StockItemDto>> ListStockAsync(StockQuery query, CancellationToken ct)
    {
        IEnumerable<StockItemDto> items = await BuildStockAsync(query.WarehouseId, ct);

        items = query.Kind switch
        {
            "product" => items.Where(i => i.Kind == "product"),
            "material" => items.Where(i => i.Kind == "material"),
            "raw" => items.Where(i => i.Kind == "material" && i.Group != null && !IsPackagingGroup(i.Group)),
            "packaging" => items.Where(i => i.Kind == "material" && i.Group != null && IsPackagingGroup(i.Group)),
            _ => items,
        };

        items = query.Status switch
        {
            "ok" => items.Where(i => i.Status == StockStatus.Ok),
            "low" => items.Where(i => i.Status == StockStatus.Low),
            "out" => items.Where(i => i.Status == StockStatus.Out),
            "critical" => items.Where(i => i.Status != StockStatus.Ok),
            _ => items,
        };

        if (query.Term is { } term)
        {
            items = items.Where(i => i.Name.Contains(term, StringComparison.CurrentCultureIgnoreCase) ||
                                     i.Code.Contains(term, StringComparison.CurrentCultureIgnoreCase));
        }

        items = (query.SortBy, query.Desc) switch
        {
            ("quantity", false) => items.OrderBy(i => i.Quantity),
            ("quantity", true) => items.OrderByDescending(i => i.Quantity),
            ("value", false) => items.OrderBy(i => i.StockValue),
            ("value", true) => items.OrderByDescending(i => i.StockValue),
            ("daysOfCover", false) => items.OrderBy(i => i.DaysOfCover ?? decimal.MaxValue),
            ("daysOfCover", true) => items.OrderByDescending(i => i.DaysOfCover ?? -1),
            ("name", true) => items.OrderByDescending(i => i.Name),
            _ => items.OrderBy(i => i.Status == StockStatus.Out ? 0 : i.Status == StockStatus.Low ? 1 : 2).ThenBy(i => i.Name),
        };

        var list = items.ToList();
        var page = list.Skip((query.SafePage - 1) * query.SafePageSize).Take(query.SafePageSize).ToList();
        return new PagedResult<StockItemDto>(page, list.Count, query.SafePage, query.SafePageSize);
    }

    private static bool IsPackagingGroup(string group) => group is "Şişe" or "Kapak" or "Pompa" or "Kutu" or "Etiket";

    /// <summary>Mamül ve malzeme stoklarını tek listede birleştirir (işletme ölçeğinde bellekte hesaplanır).</summary>
    private async Task<List<StockItemDto>> BuildStockAsync(int? warehouseId, CancellationToken ct)
    {
        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var since = clock.UtcNow.AddDays(-window);

        var variants = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && !v.Product.IsDeleted)
            .Select(v => new ItemRow("product", v.Id, v.ProductId, v.Sku, v.Product.Name + " " + v.Name,
                v.Product.Category != null ? v.Product.Category.Name : null, UnitOfMeasure.Piece, v.MinStock, v.UnitCost, null))
            .ToListAsync(ct);
        var materials = await db.Materials.AsNoTracking().Where(m => !m.IsDeleted)
            .Select(m => new ItemRow("material", m.Id, null, m.Code, m.Name, null, m.Unit, m.MinStock, m.UnitCost, m.Kind))
            .ToListAsync(ct);
        var materialTypes = await db.Materials.AsNoTracking().Where(m => !m.IsDeleted).ToDictionaryAsync(m => m.Id, m => m.Type, ct);

        var balances = await db.StockBalances.AsNoTracking()
            .Where(b => warehouseId == null || b.WarehouseId == warehouseId)
            .Select(b => new { b.ProductVariantId, b.MaterialId, b.WarehouseId, Warehouse = b.Warehouse.Name, b.Quantity })
            .ToListAsync(ct);

        var lotValues = await db.StockLots.AsNoTracking()
            .Where(l => l.RemainingQuantity > 0 && (warehouseId == null || l.WarehouseId == warehouseId))
            .GroupBy(l => new { l.ProductVariantId, l.MaterialId })
            .Select(g => new { g.Key.ProductVariantId, g.Key.MaterialId, Value = g.Sum(l => l.RemainingQuantity * l.UnitCost), Expiry = g.Min(l => l.ExpiryDate) })
            .ToListAsync(ct);

        var usage = await db.StockMovements.AsNoTracking()
            .Where(m => m.CreatedAt >= since && (m.Type == StockMovementType.RetailSale || m.Type == StockMovementType.WholesaleSale ||
                                                  m.Type == StockMovementType.ProductionConsumption))
            .GroupBy(m => new { m.ProductVariantId, m.MaterialId })
            .Select(g => new { g.Key.ProductVariantId, g.Key.MaterialId, Qty = -g.Sum(m => m.Quantity) })
            .ToListAsync(ct);

        var openOrders = await db.WholesaleOrderItems.AsNoTracking()
            .Where(i => i.WholesaleOrder.Status == WholesaleOrderStatus.Confirmed || i.WholesaleOrder.Status == WholesaleOrderStatus.Preparing ||
                        i.WholesaleOrder.Status == WholesaleOrderStatus.Ready)
            .GroupBy(i => i.ProductVariantId)
            .Select(g => new { g.Key, Qty = g.Sum(i => i.Quantity - i.ShippedQuantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);

        var showCost = user.CanSeeCosts();
        var result = new List<StockItemDto>();
        foreach (var item in variants.Concat(materials.Select(m => m with { Group = Labels.MaterialType(materialTypes[m.Id]) })))
        {
            var isVariant = item.Kind == "product";
            var rows = balances.Where(b => isVariant ? b.ProductVariantId == item.Id : b.MaterialId == item.Id).ToList();
            var qty = rows.Sum(r => r.Quantity);
            var lot = lotValues.FirstOrDefault(l => isVariant ? l.ProductVariantId == item.Id : l.MaterialId == item.Id);
            var used = usage.FirstOrDefault(u => isVariant ? u.ProductVariantId == item.Id : u.MaterialId == item.Id)?.Qty ?? 0;
            var avg = StockForecast.AverageDaily(used, window);
            result.Add(new StockItemDto(item.Kind, item.Id, item.ProductId, item.Code, item.Name, item.Group, item.Unit, qty, item.MinStock,
                StockStatus.Of(qty, item.MinStock),
                rows.Select(r => new WarehouseQuantityDto(r.WarehouseId, r.Warehouse, r.Quantity)).ToList(),
                showCost ? item.UnitCost : null, showCost ? Money.Round(lot?.Value ?? 0) : null, avg > 0 ? avg : null,
                StockForecast.DaysOfCover(qty, avg), isVariant ? openOrders.GetValueOrDefault(item.Id) : 0, lot?.Expiry));
        }

        return result;
    }

    // ---------------- Hareketler ----------------

    public async Task<PagedResult<StockMovementDto>> MovementsAsync(MovementQuery query, CancellationToken ct)
    {
        var q = db.StockMovements.AsNoTracking();
        if (query.ProductVariantId is { } variantId)
        {
            q = q.Where(m => m.ProductVariantId == variantId);
        }

        if (query.MaterialId is { } materialId)
        {
            q = q.Where(m => m.MaterialId == materialId);
        }

        if (query.Kind == "product")
        {
            q = q.Where(m => m.ProductVariantId != null);
        }
        else if (query.Kind == "material")
        {
            q = q.Where(m => m.MaterialId != null);
        }

        if (query.WarehouseId is { } warehouseId)
        {
            q = q.Where(m => m.WarehouseId == warehouseId);
        }

        if (query.Type is { } type)
        {
            q = q.Where(m => m.Type == type);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(m => m.CreatedAt >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(m => m.CreatedAt < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(m => (m.DocumentNo != null && m.DocumentNo.Contains(term)) ||
                             (m.ProductVariant != null && (m.ProductVariant.Product.Name.Contains(term) || m.ProductVariant.Sku.Contains(term))) ||
                             (m.Material != null && (m.Material.Name.Contains(term) || m.Material.Code.Contains(term))) ||
                             (m.StockLot != null && m.StockLot.LotNo.Contains(term)));
        }

        var showCost = user.CanSeeCosts();
        var page = await q.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id)
            .Select(m => new
            {
                m.Id, m.CreatedAt, IsVariant = m.ProductVariantId != null, ItemId = m.ProductVariantId ?? m.MaterialId ?? 0,
                ProductId = m.ProductVariant != null ? (int?)m.ProductVariant.ProductId : null,
                Name = m.ProductVariant != null ? m.ProductVariant.Product.Name + " " + m.ProductVariant.Name : m.Material!.Name,
                Code = m.ProductVariant != null ? m.ProductVariant.Sku : m.Material!.Code,
                Unit = m.Material != null ? m.Material.Unit : UnitOfMeasure.Piece,
                m.WarehouseId, Warehouse = m.Warehouse.Name, m.Type, m.Quantity, m.QuantityBefore, m.QuantityAfter, m.UnitCost, m.TotalCost,
                LotNo = m.StockLot != null ? m.StockLot.LotNo : null, m.SourceType, m.SourceId, m.DocumentNo, m.Note,
                CreatedBy = db.Users.Where(u => u.Id == m.CreatedById).Select(u => u.FullName).FirstOrDefault(),
            })
            .ToPagedAsync(query, ct);

        return new PagedResult<StockMovementDto>(page.Items.Select(m => new StockMovementDto(m.Id, m.CreatedAt, m.IsVariant ? "product" : "material",
            m.ItemId, m.Name, m.Code, m.Unit, m.WarehouseId, m.Warehouse, m.Type, m.Quantity, m.QuantityBefore, m.QuantityAfter,
            showCost ? m.UnitCost : null, showCost ? m.TotalCost : null, m.LotNo, m.SourceType, m.SourceId, m.DocumentNo, m.Note,
            m.CreatedBy, m.ProductId)).ToList(), page.TotalCount, page.Page, page.PageSize);
    }

    // ---------------- Lotlar ----------------

    public async Task<PagedResult<LotDto>> LotsAsync(LotQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var q = db.StockLots.AsNoTracking();
        if (!query.IncludeEmpty)
        {
            q = q.Where(l => l.RemainingQuantity > 0);
        }

        if (query.Kind == "product")
        {
            q = q.Where(l => l.ProductVariantId != null);
        }
        else if (query.Kind == "material")
        {
            q = q.Where(l => l.MaterialId != null);
        }

        if (query.ProductVariantId is { } variantId)
        {
            q = q.Where(l => l.ProductVariantId == variantId);
        }

        if (query.MaterialId is { } materialId)
        {
            q = q.Where(l => l.MaterialId == materialId);
        }

        if (query.WarehouseId is { } warehouseId)
        {
            q = q.Where(l => l.WarehouseId == warehouseId);
        }

        if (query.ExpiringWithinDays is { } days)
        {
            var limit = today.AddDays(days);
            q = q.Where(l => l.ExpiryDate != null && l.ExpiryDate <= limit);
        }

        if (query.Term is { } term)
        {
            q = q.Where(l => l.LotNo.Contains(term) || (l.Material != null && l.Material.Name.Contains(term)) ||
                             (l.ProductVariant != null && l.ProductVariant.Product.Name.Contains(term)));
        }

        var showCost = user.CanSeeCosts();
        var page = await q.OrderBy(l => l.ExpiryDate == null).ThenBy(l => l.ExpiryDate).ThenBy(l => l.ReceivedAt)
            .Select(l => new
            {
                l.Id, IsVariant = l.ProductVariantId != null, ItemId = l.ProductVariantId ?? l.MaterialId ?? 0,
                Name = l.ProductVariant != null ? l.ProductVariant.Product.Name + " " + l.ProductVariant.Name : l.Material!.Name,
                Unit = l.Material != null ? l.Material.Unit : UnitOfMeasure.Piece, l.LotNo, l.WarehouseId, Warehouse = l.Warehouse.Name,
                l.InitialQuantity, l.RemainingQuantity, l.UnitCost, l.ExpiryDate, Supplier = l.Supplier != null ? l.Supplier.CompanyName : null,
                l.ProductionBatchId, l.ReceivedAt,
            })
            .ToPagedAsync(query, ct);

        return new PagedResult<LotDto>(page.Items.Select(l => new LotDto(l.Id, l.IsVariant ? "product" : "material", l.ItemId, l.Name, l.Unit, l.LotNo,
            l.WarehouseId, l.Warehouse, l.InitialQuantity, l.RemainingQuantity, showCost ? l.UnitCost : null, l.ExpiryDate,
            l.ExpiryDate is { } e ? e.DayNumber - today.DayNumber : null, l.Supplier, l.ProductionBatchId, l.ReceivedAt)).ToList(),
            page.TotalCount, page.Page, page.PageSize);
    }

    // ---------------- Stok belgeleri (fire, numune, hediye, sayım, transfer, açılış) ----------------

    public async Task<StockDocumentDto> CreateDocumentAsync(StockDocumentInput input, CancellationToken ct)
    {
        user.Require(Permissions.StockManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            if (!await db.Warehouses.AnyAsync(w => w.Id == input.WarehouseId && w.IsActive && !w.IsDeleted, token))
            {
                throw new BusinessRuleException("Depo bulunamadı veya pasif.");
            }

            var doc = new StockDocument
            {
                DocumentNo = await numbers.NextAsync(DocumentPrefixes.StockDocument, token),
                Type = input.Type,
                DocumentDate = clock.UtcNow,
                WarehouseId = input.WarehouseId,
                TargetWarehouseId = input.Type == StockDocumentType.Transfer ? input.TargetWarehouseId : null,
                CustomerId = input.Type is StockDocumentType.Sample or StockDocumentType.Gift ? input.CustomerId : null,
                Reason = input.Reason?.Trim(),
                Note = input.Note?.Trim(),
            };
            db.StockDocuments.Add(doc);
            await db.SaveChangesAsync(token);

            foreach (var line in input.Lines)
            {
                var item = line.ProductVariantId is { } v ? StockItemRef.Variant(v) : StockItemRef.Material(line.MaterialId!.Value);
                var note = string.IsNullOrWhiteSpace(doc.Reason) ? null : doc.Reason;
                decimal cost;
                string? lotNo = null;

                switch (input.Type)
                {
                    case StockDocumentType.Waste:
                    case StockDocumentType.Sample:
                    case StockDocumentType.Gift:
                    {
                        var type = input.Type switch
                        {
                            StockDocumentType.Waste => StockMovementType.Waste,
                            StockDocumentType.Sample => StockMovementType.Sample,
                            _ => StockMovementType.Gift,
                        };
                        var exit = await inventory.IssueAsync(new StockExit(item, doc.WarehouseId, line.Quantity, type, DocumentSourceType, doc.Id,
                            doc.DocumentNo, note, line.LotId, AllowExpired: input.Type == StockDocumentType.Waste), token);
                        cost = exit.TotalCost;
                        lotNo = LotSummary(exit.Allocations.Select(a => a.LotNo));
                        break;
                    }
                    case StockDocumentType.Transfer:
                    {
                        var exit = await inventory.TransferAsync(item, doc.WarehouseId, doc.TargetWarehouseId!.Value, line.Quantity, DocumentSourceType,
                            doc.Id, doc.DocumentNo, note, token);
                        cost = exit.TotalCost;
                        lotNo = LotSummary(exit.Allocations.Select(a => a.LotNo));
                        break;
                    }
                    case StockDocumentType.Adjustment when line.Quantity < 0:
                    {
                        var exit = await inventory.IssueAsync(new StockExit(item, doc.WarehouseId, -line.Quantity, StockMovementType.AdjustmentOut,
                            DocumentSourceType, doc.Id, doc.DocumentNo, note, line.LotId, AllowExpired: true), token);
                        cost = -exit.TotalCost;
                        lotNo = LotSummary(exit.Allocations.Select(a => a.LotNo));
                        break;
                    }
                    default:
                    {
                        // Sayım fazlası veya açılış: mevcut ortalama maliyetle (veya girilen maliyetle) yeni lot.
                        var unitCost = line.UnitCost ?? await CurrentCostAsync(item, token);
                        var type = input.Type == StockDocumentType.Opening ? StockMovementType.Opening : StockMovementType.AdjustmentIn;
                        var lot = await inventory.ReceiveAsync(new StockEntry(item, doc.WarehouseId, line.Quantity, unitCost, type, DocumentSourceType,
                            doc.Id, doc.DocumentNo, line.LotNo ?? (line.LotId is null ? $"{doc.DocumentNo}" : null), line.ExpiryDate, Note: note,
                            ExistingLotId: line.LotId), token);
                        cost = Money.Round(line.Quantity * unitCost);
                        lotNo = lot.LotNo;
                        break;
                    }
                }

                doc.Lines.Add(new StockDocumentLine
                {
                    ProductVariantId = line.ProductVariantId,
                    MaterialId = line.MaterialId,
                    Quantity = line.Quantity,
                    UnitCost = line.Quantity == 0 ? 0 : Money.RoundCost(Math.Abs(cost / line.Quantity)),
                    TotalCost = cost,
                    LotNo = lotNo,
                });
            }

            doc.TotalCost = doc.Lines.Sum(l => l.TotalCost);
            audit.Record($"{doc.DocumentNo} {DocumentLabel(doc.Type)} kaydı: {doc.Lines.Count} kalem" +
                         (doc.Reason is null ? "" : $" — {doc.Reason}") + ".", nameof(StockDocument), doc.Id.ToString());
            await db.SaveChangesAsync(token);
            return doc.Id;
        }, ct);

        return await GetDocumentAsync(id, ct);
    }

    private async Task<decimal> CurrentCostAsync(StockItemRef item, CancellationToken ct) =>
        item.IsVariant
            ? await db.ProductVariants.Where(v => v.Id == item.ProductVariantId).Select(v => v.UnitCost).FirstAsync(ct)
            : await db.Materials.Where(m => m.Id == item.MaterialId).Select(m => m.UnitCost).FirstAsync(ct);

    public static string DocumentLabel(StockDocumentType type) => type switch
    {
        StockDocumentType.Waste => "fire",
        StockDocumentType.Sample => "numune",
        StockDocumentType.Gift => "hediye",
        StockDocumentType.Adjustment => "sayım düzeltme",
        StockDocumentType.Transfer => "transfer",
        _ => "açılış",
    };

    public async Task<PagedResult<StockDocumentDto>> ListDocumentsAsync(StockDocumentQuery query, CancellationToken ct)
    {
        var q = db.StockDocuments.AsNoTracking();
        if (query.Type is { } type)
        {
            q = q.Where(d => d.Type == type);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(d => d.DocumentDate >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(d => d.DocumentDate < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(d => d.DocumentNo.Contains(term) || (d.Reason != null && d.Reason.Contains(term)));
        }

        var page = await q.OrderByDescending(d => d.DocumentDate).Select(d => d.Id).ToPagedAsync(query, ct);
        var docs = new List<StockDocumentDto>();
        foreach (var id in page.Items)
        {
            docs.Add(await GetDocumentAsync(id, ct));
        }

        return new PagedResult<StockDocumentDto>(docs, page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<StockDocumentDto> GetDocumentAsync(int id, CancellationToken ct)
    {
        var d = await db.StockDocuments.AsNoTracking()
                    .Include(x => x.Warehouse).Include(x => x.TargetWarehouse).Include(x => x.Customer)
                    .Include(x => x.Lines).ThenInclude(l => l.ProductVariant).ThenInclude(v => v!.Product)
                    .Include(x => x.Lines).ThenInclude(l => l.Material)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Stok belgesi", id);
        var createdBy = await db.Users.Where(u => u.Id == d.CreatedById).Select(u => u.FullName).FirstOrDefaultAsync(ct);
        var showCost = user.CanSeeCosts();
        return new StockDocumentDto(d.Id, d.DocumentNo, d.Type, d.DocumentDate, d.WarehouseId, d.Warehouse.Name, d.TargetWarehouseId,
            d.TargetWarehouse?.Name, d.CustomerId, d.Customer?.DisplayName, d.Reason, d.Note, showCost ? d.TotalCost : null, d.Lines.Count, createdBy,
            d.Lines.Select(l => new StockDocumentLineDto(l.Id, l.ProductVariantId != null ? "product" : "material",
                l.ProductVariantId ?? l.MaterialId ?? 0,
                l.ProductVariant != null ? $"{l.ProductVariant.Product.Name} {l.ProductVariant.Name}" : l.Material!.Name,
                l.Material?.Unit ?? UnitOfMeasure.Piece, l.Quantity, showCost ? l.UnitCost : null, showCost ? l.TotalCost : null, l.LotNo)).ToList());
    }

    /// <summary>Belge satırında gösterilecek lot özeti; alan 60 karakterle sınırlı olduğu için çok lotta "L1, L2 +3 lot" biçimine kısaltılır.</summary>
    public static string? LotSummary(IEnumerable<string> lotNos)
    {
        var lots = lotNos.Where(l => !string.IsNullOrWhiteSpace(l)).Distinct().ToList();
        if (lots.Count == 0)
        {
            return null;
        }

        const int max = 60;
        var shown = new List<string>();
        foreach (var lot in lots)
        {
            var rest = lots.Count - shown.Count - 1;
            var candidate = string.Join(", ", shown.Append(lot)) + (rest > 0 ? $" +{rest} lot" : "");
            if (candidate.Length > max)
            {
                break;
            }

            shown.Add(lot);
        }

        if (shown.Count == 0)
        {
            return lots[0].Length <= max ? lots[0] : lots[0][..max];
        }

        var remaining = lots.Count - shown.Count;
        return string.Join(", ", shown) + (remaining > 0 ? $" +{remaining} lot" : "");
    }
}
