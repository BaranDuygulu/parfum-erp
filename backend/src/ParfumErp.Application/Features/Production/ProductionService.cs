using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Pricing;
using ParfumErp.Domain.Production;

namespace ParfumErp.Application.Features.Production;

/// <summary>
/// Üretim: reçeteden malzeme ihtiyacını hesaplar, stoğu kontrol eder, tamamlamada malzemeleri FEFO ile
/// düşer, PRF-YYYY-NNNNN partisini oluşturur, mamulü stoğa alır ve ürünün ortalama maliyetini günceller.
/// </summary>
public sealed class ProductionService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    InventoryEngine inventory,
    WarehouseResolver warehouses,
    SettingsReader settings,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    public const string SourceType = "ProductionOrder";

    public async Task<ProductionPreviewDto> PreviewAsync(ProductionPreviewRequest request, CancellationToken ct)
    {
        var sourceWarehouseId = await warehouses.ResolveAsync(request.SourceWarehouseId, WarehouseRole.ProductionSource, ct);
        var (variant, recipe, version) = await LoadRecipeAsync(request.ProductVariantId, request.RecipeVersionId, ct);
        var materialIds = version.Items.Select(i => i.MaterialId).ToList();
        var available = await inventory.GetUsableMaterialQuantitiesAsync(materialIds, sourceWarehouseId, ct);
        var warehouseName = await db.Warehouses.Where(w => w.Id == sourceWarehouseId).Select(w => w.Name).FirstAsync(ct);

        var lines = version.Items.OrderBy(i => i.SortOrder).Select(i =>
        {
            var perUnit = UnitConverter.Convert(i.Quantity, i.Unit, i.Material.Unit, i.Material.Density);
            var required = Money.RoundQuantity(perUnit * request.Quantity);
            var have = available.GetValueOrDefault(i.MaterialId);
            return BuildLine(i.Material, perUnit, required, have, null);
        }).ToList();

        var maxProducible = version.Items.Count == 0
            ? 0
            : version.Items.Min(i =>
            {
                var perUnit = UnitConverter.Convert(i.Quantity, i.Unit, i.Material.Unit, i.Material.Density);
                return perUnit <= 0 ? decimal.MaxValue : Math.Floor(available.GetValueOrDefault(i.MaterialId) / perUnit);
            });

        var canProduce = lines.All(l => l.IsSufficient);
        var unitCost = Money.Round(version.Items.Sum(i =>
            UnitConverter.Convert(i.Quantity, i.Unit, i.Material.Unit, i.Material.Density) * i.Material.UnitCost));
        var message = canProduce
            ? null
            : "Üretim için yeterli hammadde bulunmuyor. Eksik: " + string.Join(", ",
                lines.Where(l => !l.IsSufficient).Select(l => $"{l.MaterialName} {l.Shortage:0.###} {Labels.Unit(l.Unit)}"));

        return new ProductionPreviewDto(variant.Id, $"{variant.Product.Name} {variant.Name}", variant.Sku, recipe.Id, version.Id,
            version.VersionNo, request.Quantity, sourceWarehouseId, warehouseName, lines, canProduce,
            maxProducible == decimal.MaxValue ? 0 : maxProducible, user.Cost(unitCost), user.Cost(Money.Round(unitCost * request.Quantity)),
            message);
    }

    public async Task<ProductionOrderDetailDto> CreateAsync(ProductionOrderInput input, CancellationToken ct)
    {
        user.Require(Permissions.ProductionManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var source = await warehouses.ResolveAsync(input.SourceWarehouseId, WarehouseRole.ProductionSource, token);
            var target = await warehouses.ResolveAsync(input.TargetWarehouseId, WarehouseRole.ProductionTarget, token);
            var (variant, _, version) = await LoadRecipeAsync(input.ProductVariantId, input.RecipeVersionId, token);

            var order = new ProductionOrder
            {
                OrderNo = await numbers.NextAsync(DocumentPrefixes.ProductionOrder, token),
                ProductVariantId = variant.Id,
                RecipeVersionId = version.Id,
                PlannedQuantity = input.Quantity,
                SourceWarehouseId = source,
                TargetWarehouseId = target,
                PlannedDate = input.PlannedDate ?? clock.Today,
                Notes = input.Notes?.Trim(),
                Status = ProductionOrderStatus.Planned,
            };

            foreach (var item in version.Items.OrderBy(i => i.SortOrder))
            {
                var perUnit = UnitConverter.Convert(item.Quantity, item.Unit, item.Material.Unit, item.Material.Density);
                order.Items.Add(new ProductionOrderItem
                {
                    MaterialId = item.MaterialId,
                    RequiredQuantity = Money.RoundQuantity(perUnit * input.Quantity),
                    Unit = item.Material.Unit,
                    EstimatedUnitCost = item.Material.UnitCost,
                });
            }

            order.EstimatedUnitCost = Money.Round(order.Items.Sum(i => i.RequiredQuantity * i.EstimatedUnitCost) / input.Quantity);
            db.ProductionOrders.Add(order);
            await db.SaveChangesAsync(token);

            if (input.CompleteImmediately)
            {
                await CompleteInternalAsync(order.Id, new CompleteProductionInput(null, null, null), token);
            }

            return order.Id;
        }, ct);

        return await GetAsync(id, ct);
    }

    public async Task<ProductionOrderDetailDto> StartAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.ProductionManage);
        var order = await db.ProductionOrders.FirstOrDefaultAsync(o => o.Id == id, ct) ?? throw NotFoundException.For("Üretim emri", id);
        if (order.Status != ProductionOrderStatus.Planned)
        {
            throw new BusinessRuleException("Yalnızca planlanan üretim emirleri başlatılabilir.");
        }

        order.Status = ProductionOrderStatus.InProgress;
        order.StartedAt = clock.UtcNow;
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<ProductionOrderDetailDto> CompleteAsync(int id, CompleteProductionInput input, CancellationToken ct)
    {
        user.Require(Permissions.ProductionManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            await CompleteInternalAsync(id, input, token);
            return true;
        }, ct);
        return await GetAsync(id, ct);
    }

    private async Task CompleteInternalAsync(int id, CompleteProductionInput input, CancellationToken ct)
    {
        var order = await db.ProductionOrders
                        .Include(o => o.Items).ThenInclude(i => i.Material)
                        .Include(o => o.ProductVariant).ThenInclude(v => v.Product)
                        .Include(o => o.RecipeVersion)
                        .FirstOrDefaultAsync(o => o.Id == id, ct)
                    ?? throw NotFoundException.For("Üretim emri", id);

        if (order.Status is ProductionOrderStatus.Completed or ProductionOrderStatus.Cancelled)
        {
            throw new BusinessRuleException($"{order.OrderNo} zaten {Labels.ProductionStatus(order.Status).ToLowerInvariant()}.");
        }

        var produced = input.ProducedQuantity ?? order.PlannedQuantity;
        if (produced <= 0 || produced > order.PlannedQuantity)
        {
            throw new BusinessRuleException($"Üretilen sağlam adet 1 ile {order.PlannedQuantity:0} arasında olmalı.");
        }

        // Tek depo: tüketim ve mamul girişi her zaman merkez depoda (eski emirlerdeki depo seçimi yok sayılır).
        var central = await warehouses.CentralAsync(ct);
        order.SourceWarehouseId = central;
        order.TargetWarehouseId = central;

        // 1) Stok kontrolü: tüm malzemeler yeterli mi?
        var available = await inventory.GetUsableMaterialQuantitiesAsync(order.Items.Select(i => i.MaterialId).ToList(),
            order.SourceWarehouseId, ct);
        var shortages = order.Items
            .Where(i => available.GetValueOrDefault(i.MaterialId) < i.RequiredQuantity)
            .Select(i => new StockShortage(i.Material.Name, i.RequiredQuantity, available.GetValueOrDefault(i.MaterialId), Labels.Unit(i.Unit)))
            .ToList();
        if (shortages.Count > 0)
        {
            throw new InsufficientStockException(
                "Üretim için yeterli hammadde bulunmuyor. Eksik: " +
                string.Join(", ", shortages.Select(s => $"{s.ItemName} {s.Missing:0.###} {s.Unit}")) + ".",
                shortages);
        }

        // 2) Parti (batch) kaydı
        var now = clock.UtcNow;
        var batchNo = await numbers.NextAsync(DocumentPrefixes.ProductionBatch, ct);
        var shelfLifeMonths = await settings.GetIntAsync(SettingKeys.ProductShelfLifeMonths, 36, ct);
        var batch = new ProductionBatch
        {
            BatchNo = batchNo,
            ProductionOrderId = order.Id,
            ProductVariantId = order.ProductVariantId,
            RecipeVersionId = order.RecipeVersionId,
            Quantity = produced,
            WasteQuantity = order.PlannedQuantity - produced,
            ProductionDate = now,
            ExpiryDate = input.ExpiryDate ?? clock.Today.AddMonths(shelfLifeMonths),
            ProducedById = user.UserId,
            Notes = input.Notes?.Trim(),
        };
        db.ProductionBatches.Add(batch);
        await db.SaveChangesAsync(ct);

        // 3) Malzemeleri FEFO ile düş, lot bazında tüketimi kaydet
        foreach (var item in order.Items)
        {
            var exit = await inventory.IssueAsync(new StockExit(StockItemRef.Material(item.MaterialId), order.SourceWarehouseId,
                item.RequiredQuantity, StockMovementType.ProductionConsumption, SourceType, order.Id, order.OrderNo,
                $"{order.ProductVariant.Product.Name} {order.ProductVariant.Name} — {batchNo}"), ct);

            item.ConsumedQuantity = exit.Quantity;
            item.ActualCost = exit.TotalCost;
            foreach (var a in exit.Allocations)
            {
                batch.Consumptions.Add(new ProductionConsumption
                {
                    MaterialId = item.MaterialId,
                    StockLotId = a.LotId,
                    LotNo = a.LotNo,
                    Quantity = a.Quantity,
                    Unit = item.Unit,
                    UnitCost = a.UnitCost,
                    TotalCost = a.TotalCost,
                });
            }
        }

        var totalCost = Money.Round(order.Items.Sum(i => i.ActualCost));
        var unitCost = Money.RoundCost(totalCost / produced);
        batch.TotalCost = totalCost;
        batch.UnitCost = unitCost;

        // 4) Ürün maliyeti: hareketli ağırlıklı ortalama
        var variant = order.ProductVariant;
        var onHandBefore = await inventory.GetTotalOnHandAsync(StockItemRef.Variant(variant.Id), ct);
        var newCost = InventoryEngine.WeightedAverage(onHandBefore, variant.UnitCost, produced, unitCost);
        if (newCost != variant.UnitCost)
        {
            db.CostHistories.Add(new CostHistory
            {
                ProductVariantId = variant.Id,
                OldCost = variant.UnitCost,
                NewCost = newCost,
                ChangePercent = Money.PercentChange(variant.UnitCost, newCost),
                Reason = CostChangeReason.Production,
                DocumentNo = batchNo,
            });
            variant.UnitCost = newCost;
        }

        // 5) Mamulü hedef depoya parti numarasıyla al
        await inventory.ReceiveAsync(new StockEntry(StockItemRef.Variant(variant.Id), order.TargetWarehouseId, produced, unitCost,
            StockMovementType.ProductionOutput, SourceType, order.Id, order.OrderNo, batchNo, batch.ExpiryDate,
            ProductionBatchId: batch.Id, Note: $"Parti {batchNo}"), ct);

        order.Status = ProductionOrderStatus.Completed;
        order.StartedAt ??= now;
        order.CompletedAt = now;
        order.CompletedById = user.UserId;
        order.ProducedQuantity = produced;
        order.WasteQuantity = order.PlannedQuantity - produced;
        order.ActualTotalCost = totalCost;
        order.ActualUnitCost = unitCost;

        audit.Record(
            $"{order.OrderNo} üretimi tamamlandı: {variant.Product.Name} {variant.Name} × {produced:0} adet, parti {batchNo}" +
            (order.WasteQuantity > 0 ? $", fire {order.WasteQuantity:0} adet" : "") + ".",
            nameof(ProductionOrder), order.Id.ToString());
        await db.SaveChangesAsync(ct);
    }

    public async Task<ProductionOrderDetailDto> CancelAsync(int id, CancelInput input, CancellationToken ct)
    {
        user.Require(Permissions.ProductionManage);
        var order = await db.ProductionOrders.FirstOrDefaultAsync(o => o.Id == id, ct) ?? throw NotFoundException.For("Üretim emri", id);
        if (order.Status is ProductionOrderStatus.Completed or ProductionOrderStatus.Cancelled)
        {
            throw new BusinessRuleException("Tamamlanmış veya iptal edilmiş üretim emri iptal edilemez.");
        }

        order.Status = ProductionOrderStatus.Cancelled;
        order.CancelledAt = clock.UtcNow;
        if (!string.IsNullOrWhiteSpace(input.Reason))
        {
            order.Notes = string.IsNullOrWhiteSpace(order.Notes) ? $"İptal: {input.Reason}" : $"{order.Notes}\nİptal: {input.Reason}";
        }

        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<PagedResult<ProductionOrderListItemDto>> ListAsync(ProductionOrderQuery query, CancellationToken ct)
    {
        var q = db.ProductionOrders.AsNoTracking();
        if (query.Status is { } status)
        {
            q = q.Where(o => o.Status == status);
        }

        if (query.ProductVariantId is { } variantId)
        {
            q = q.Where(o => o.ProductVariantId == variantId);
        }

        if (query.From is { } from)
        {
            q = q.Where(o => o.PlannedDate >= from);
        }

        if (query.To is { } to)
        {
            q = q.Where(o => o.PlannedDate <= to);
        }

        if (query.Term is { } term)
        {
            q = q.Where(o => o.OrderNo.Contains(term) || o.ProductVariant.Product.Name.Contains(term) ||
                             (o.Batch != null && o.Batch.BatchNo.Contains(term)));
        }

        var page = await q.OrderByDescending(o => o.CreatedAt)
            .Select(o => new
            {
                o.Id, o.OrderNo, o.ProductVariantId, Product = o.ProductVariant.Product.Name + " " + o.ProductVariant.Name,
                o.ProductVariant.Sku, o.PlannedQuantity, o.ProducedQuantity, o.Status, o.PlannedDate, o.CreatedAt, o.CompletedAt,
                BatchNo = o.Batch != null ? o.Batch.BatchNo : null, BatchId = o.Batch != null ? (int?)o.Batch.Id : null,
                o.RecipeVersion.VersionNo, o.EstimatedUnitCost, o.ActualUnitCost,
                CreatedBy = db.Users.Where(u => u.Id == o.CreatedById).Select(u => u.FullName).FirstOrDefault(),
            })
            .ToPagedAsync(query, ct);

        return new PagedResult<ProductionOrderListItemDto>(page.Items.Select(o => new ProductionOrderListItemDto(o.Id, o.OrderNo,
            o.ProductVariantId, o.Product, o.Sku, o.PlannedQuantity, o.ProducedQuantity, o.Status, o.PlannedDate, o.CreatedAt,
            o.CompletedAt, o.BatchNo, o.BatchId, o.VersionNo, user.Cost(o.EstimatedUnitCost), user.Cost(o.ActualUnitCost),
            o.CreatedBy)).ToList(), page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<ProductionOrderDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var o = await db.ProductionOrders.AsNoTracking()
                    .Include(x => x.Items).ThenInclude(i => i.Material)
                    .Include(x => x.ProductVariant).ThenInclude(v => v.Product)
                    .Include(x => x.RecipeVersion)
                    .Include(x => x.SourceWarehouse).Include(x => x.TargetWarehouse)
                    .Include(x => x.Batch)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Üretim emri", id);

        var open = o.Status is ProductionOrderStatus.Planned or ProductionOrderStatus.InProgress;
        var available = open
            ? await inventory.GetUsableMaterialQuantitiesAsync(o.Items.Select(i => i.MaterialId).ToList(), o.SourceWarehouseId, ct)
            : [];

        var items = o.Items.Select(i =>
        {
            var perUnit = o.PlannedQuantity == 0 ? 0 : Money.RoundQuantity(i.RequiredQuantity / o.PlannedQuantity);
            var have = open ? available.GetValueOrDefault(i.MaterialId) : i.ConsumedQuantity;
            var cost = o.Status == ProductionOrderStatus.Completed ? i.ActualCost : Money.Round(i.RequiredQuantity * i.EstimatedUnitCost);
            return new RequirementLine(i.MaterialId, i.Material.Code, i.Material.Name, i.Material.Type, i.Unit, perUnit, i.RequiredQuantity,
                have, open ? Math.Max(0, i.RequiredQuantity - have) : 0, !open || have >= i.RequiredQuantity,
                user.Cost(i.EstimatedUnitCost), user.Cost(cost),
                o.Status == ProductionOrderStatus.Completed ? i.ConsumedQuantity : null);
        }).ToList();

        var names = await db.Users.AsNoTracking()
            .Where(u => u.Id == o.CreatedById || u.Id == o.CompletedById)
            .ToDictionaryAsync(u => u.Id, u => u.FullName, ct);

        var batch = o.Batch is { } b
            ? new BatchSummaryDto(b.Id, b.BatchNo, b.Quantity, b.WasteQuantity, b.ProductionDate, b.ExpiryDate, user.Cost(b.UnitCost),
                user.Cost(b.TotalCost))
            : null;

        return new ProductionOrderDetailDto(o.Id, o.OrderNo, o.ProductVariantId, $"{o.ProductVariant.Product.Name} {o.ProductVariant.Name}",
            o.ProductVariant.Sku, o.RecipeVersion.RecipeId, o.RecipeVersionId, o.RecipeVersion.VersionNo, o.RecipeVersion.MacerationDays,
            o.PlannedQuantity, o.ProducedQuantity, o.WasteQuantity, o.Status, o.SourceWarehouseId, o.SourceWarehouse.Name,
            o.TargetWarehouseId, o.TargetWarehouse.Name, o.PlannedDate, o.CreatedAt, o.StartedAt, o.CompletedAt, o.CancelledAt, o.Notes,
            user.Cost(o.EstimatedUnitCost), user.Cost(Money.Round(o.EstimatedUnitCost * o.PlannedQuantity)), user.Cost(o.ActualUnitCost),
            user.Cost(o.ActualTotalCost),
            o.CreatedById is { } c ? names.GetValueOrDefault(c) : null,
            o.CompletedById is { } d ? names.GetValueOrDefault(d) : null,
            open && items.All(i => i.IsSufficient), items, batch);
    }

    // ---------------- Partiler ----------------

    public async Task<PagedResult<BatchListItemDto>> ListBatchesAsync(BatchQuery query, CancellationToken ct)
    {
        var q = db.ProductionBatches.AsNoTracking();
        if (query.ProductVariantId is { } variantId)
        {
            q = q.Where(b => b.ProductVariantId == variantId);
        }

        if (query.Term is { } term)
        {
            q = q.Where(b => b.BatchNo.Contains(term) || b.ProductVariant.Product.Name.Contains(term) || b.ProductionOrder.OrderNo.Contains(term));
        }

        if (query.From is { } from)
        {
            var fromUtc = clock.StartOfDayUtc(from);
            q = q.Where(b => b.ProductionDate >= fromUtc);
        }

        if (query.To is { } to)
        {
            var toUtc = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(b => b.ProductionDate < toUtc);
        }

        var page = await q.OrderByDescending(b => b.ProductionDate).Select(BatchProjection()).ToPagedAsync(query, ct);
        return new PagedResult<BatchListItemDto>(page.Items.Select(MaskBatch).ToList(), page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<BatchDetailDto> GetBatchAsync(int id, CancellationToken ct)
    {
        var batch = await db.ProductionBatches.AsNoTracking().Where(b => b.Id == id).Select(BatchProjection()).FirstOrDefaultAsync(ct)
                    ?? throw NotFoundException.For("Parti", id);
        var extra = await db.ProductionBatches.AsNoTracking().Where(b => b.Id == id)
            .Select(b => new { b.RecipeVersion.RecipeId, b.Notes }).FirstAsync(ct);

        var consumptions = await db.ProductionConsumptions.AsNoTracking()
            .Where(c => c.ProductionBatchId == id)
            .OrderBy(c => c.Material.Type).ThenBy(c => c.Material.Name)
            .Select(c => new BatchConsumptionDto(c.MaterialId, c.Material.Code, c.Material.Name, c.LotNo, c.Quantity, c.Unit,
                c.UnitCost, c.TotalCost, c.StockLot != null && c.StockLot.Supplier != null ? c.StockLot.Supplier.CompanyName : null,
                c.StockLot != null ? c.StockLot.ExpiryDate : null))
            .ToListAsync(ct);
        if (!user.CanSeeCosts())
        {
            consumptions = consumptions.Select(c => c with { UnitCost = null, TotalCost = null }).ToList();
        }

        // Geri çağırma izlenebilirliği: bu partiden hangi satışlara ne kadar çıktı?
        var distribution = await db.SaleItemLots.AsNoTracking()
            .Where(l => l.StockLot.ProductionBatchId == id)
            .GroupBy(l => new
            {
                l.SaleItem.SaleId, l.SaleItem.Sale.SaleNo, l.SaleItem.Sale.SaleDate, l.SaleItem.Sale.Channel,
                Customer = l.SaleItem.Sale.Customer != null
                    ? l.SaleItem.Sale.Customer.CompanyName ?? l.SaleItem.Sale.Customer.FirstName + " " + l.SaleItem.Sale.Customer.LastName
                    : "Genel Müşteri",
            })
            .Select(g => new { g.Key.SaleId, g.Key.SaleNo, g.Key.SaleDate, g.Key.Channel, g.Key.Customer, Qty = g.Sum(x => x.Quantity - x.ReturnedQuantity) })
            .OrderByDescending(d => d.SaleDate)
            .Take(200)
            .Select(d => new BatchDistributionDto(d.SaleId, d.SaleNo, d.SaleDate, d.Channel, d.Customer, d.Qty))
            .ToListAsync(ct);

        var stock = await db.StockLots.AsNoTracking()
            .Where(l => l.ProductionBatchId == id && l.RemainingQuantity > 0)
            .Select(l => new Catalog.WarehouseStockDto(l.WarehouseId, l.Warehouse.Name, l.RemainingQuantity))
            .ToListAsync(ct);

        return new BatchDetailDto(MaskBatch(batch), extra.RecipeId, extra.Notes, consumptions, distribution, stock);
    }

    private System.Linq.Expressions.Expression<Func<ProductionBatch, BatchListItemDto>> BatchProjection() => b =>
        new BatchListItemDto(b.Id, b.BatchNo, b.ProductionOrderId, b.ProductionOrder.OrderNo, b.ProductVariantId,
            b.ProductVariant.Product.Name + " " + b.ProductVariant.Name, b.ProductVariant.Sku, b.Quantity, b.WasteQuantity,
            b.ProductionDate, b.ExpiryDate, b.RecipeVersion.VersionNo, b.UnitCost, b.TotalCost,
            db.Users.Where(u => u.Id == b.ProducedById).Select(u => u.FullName).FirstOrDefault(),
            db.StockLots.Where(l => l.ProductionBatchId == b.Id).Sum(l => (decimal?)l.RemainingQuantity) ?? 0);

    private BatchListItemDto MaskBatch(BatchListItemDto b) =>
        user.CanSeeCosts() ? b : b with { UnitCost = null, TotalCost = null };

    // ---------------- Yardımcılar ----------------

    private async Task<(ProductVariant Variant, Recipe Recipe, RecipeVersion Version)> LoadRecipeAsync(int variantId, int? versionId,
        CancellationToken ct)
    {
        var variant = await db.ProductVariants.Include(v => v.Product)
                          .FirstOrDefaultAsync(v => v.Id == variantId && !v.IsDeleted, ct)
                      ?? throw NotFoundException.For("Ürün", variantId);
        var recipe = await db.Recipes.FirstOrDefaultAsync(r => r.ProductVariantId == variantId && !r.IsDeleted, ct)
                     ?? throw new BusinessRuleException($"{variant.Product.Name} {variant.Name} için reçete tanımlı değil. Önce Üretim > Reçeteler'den reçete oluşturun.");
        var id = versionId ?? recipe.ActiveVersionId
            ?? throw new BusinessRuleException($"{recipe.Name} reçetesinin aktif versiyonu yok.");
        var version = await db.RecipeVersions.Include(v => v.Items).ThenInclude(i => i.Material)
                          .FirstOrDefaultAsync(v => v.Id == id && v.RecipeId == recipe.Id, ct)
                      ?? throw NotFoundException.For("Reçete versiyonu", id);
        if (version.Items.Count == 0)
        {
            throw new BusinessRuleException("Reçete versiyonunda malzeme yok.");
        }

        return (variant, recipe, version);
    }

    private RequirementLine BuildLine(Material m, decimal perUnit, decimal required, decimal available, decimal? consumed) =>
        new(m.Id, m.Code, m.Name, m.Type, m.Unit, Money.RoundQuantity(perUnit), required, available,
            Math.Max(0, required - available), available >= required, user.Cost(m.UnitCost),
            user.Cost(Money.Round(required * m.UnitCost)), consumed);
}
