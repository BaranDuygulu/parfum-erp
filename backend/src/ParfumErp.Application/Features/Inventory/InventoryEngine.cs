using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Inventory;

namespace ParfumErp.Application.Features.Inventory;

/// <summary>Stok kalemi: ya mamül varyantı ya malzeme.</summary>
public readonly record struct StockItemRef(int? ProductVariantId, int? MaterialId)
{
    public static StockItemRef Variant(int id) => new(id, null);
    public static StockItemRef Material(int id) => new(null, id);
    public bool IsVariant => ProductVariantId.HasValue;
    public override string ToString() => IsVariant ? $"V{ProductVariantId}" : $"M{MaterialId}";
}

public sealed record StockEntry(
    StockItemRef Item,
    int WarehouseId,
    decimal Quantity,
    decimal UnitCost,
    StockMovementType Type,
    string SourceType,
    int? SourceId,
    string? DocumentNo,
    string? LotNo = null,
    DateOnly? ExpiryDate = null,
    int? SupplierId = null,
    int? ProductionBatchId = null,
    string? Note = null,
    /// <summary>Verilirse miktar bu lota geri eklenir (satış iadesi).</summary>
    int? ExistingLotId = null);

public sealed record StockExit(
    StockItemRef Item,
    int WarehouseId,
    decimal Quantity,
    StockMovementType Type,
    string SourceType,
    int? SourceId,
    string? DocumentNo,
    string? Note = null,
    /// <summary>Verilirse yalnızca bu lottan düşülür; yoksa FEFO.</summary>
    int? LotId = null,
    /// <summary>SKT'si geçmiş lotlar kullanılabilir mi? Satış ve üretimde hayır; fire/transfer/sayımda evet.</summary>
    bool AllowExpired = false);

public sealed record LotAllocation(int LotId, string LotNo, decimal Quantity, decimal UnitCost, DateOnly? ExpiryDate,
    int? SupplierId, int? ProductionBatchId)
{
    public decimal TotalCost => Money.Round(Quantity * UnitCost);
}

public sealed record ExitResult(IReadOnlyList<LotAllocation> Allocations)
{
    public decimal Quantity => Allocations.Sum(a => a.Quantity);
    public decimal TotalCost => Allocations.Sum(a => a.TotalCost);
    public decimal AverageUnitCost => Quantity == 0 ? 0 : Money.RoundCost(TotalCost / Quantity);
}

/// <summary>
/// Stok motoru. Tüm stok değişiklikleri buradan geçer:
/// <list type="bullet">
/// <item>Her giriş bir lota yazılır (lot numarası verilmezse LOT-2026-00001 üretilir).</item>
/// <item>Çıkışlar FEFO ile lotlardan düşülür: SKT en yakın → en eski giriş.</item>
/// <item>Depo bakiyesi (<see cref="StockBalance"/>) aynı anda güncellenir; her lot hareketi için önceki/sonraki
/// stok bilgisiyle bir <see cref="StockMovement"/> satırı yazılır.</item>
/// <item>Negatif stoğa izin verilmez.</item>
/// </list>
/// Çağıran işlem transaction içinde olmalıdır (<see cref="IAppDbContext.ExecuteInTransactionAsync{T}"/>).
/// </summary>
public sealed class InventoryEngine(
    IAppDbContext db,
    BusinessClock clock,
    ICurrentUser currentUser,
    IDocumentNumberService numbers)
{
    public async Task<StockLot> ReceiveAsync(StockEntry entry, CancellationToken ct)
    {
        var qty = Money.RoundQuantity(entry.Quantity);
        if (qty <= 0)
        {
            throw new BusinessRuleException("Stok giriş miktarı sıfırdan büyük olmalı.");
        }

        if (entry.UnitCost < 0)
        {
            throw new BusinessRuleException("Birim maliyet negatif olamaz.");
        }

        var now = clock.UtcNow;
        var balance = await GetOrCreateBalanceAsync(entry.Item, entry.WarehouseId, ct);

        StockLot lot;
        if (entry.ExistingLotId is { } lotId)
        {
            lot = await db.StockLots.FirstOrDefaultAsync(l => l.Id == lotId, ct)
                  ?? throw NotFoundException.For("Lot", lotId);
            if (lot.WarehouseId != entry.WarehouseId || lot.ProductVariantId != entry.Item.ProductVariantId ||
                lot.MaterialId != entry.Item.MaterialId)
            {
                throw new BusinessRuleException("Lot bu kalem veya depoya ait değil.");
            }

            lot.RemainingQuantity += qty;
        }
        else
        {
            var lotNo = string.IsNullOrWhiteSpace(entry.LotNo)
                ? await numbers.NextAsync(DocumentPrefixes.MaterialLot, ct)
                : entry.LotNo.Trim();

            var existingLot = await db.StockLots.FirstOrDefaultAsync(l =>
                                  l.WarehouseId == entry.WarehouseId &&
                                  l.ProductVariantId == entry.Item.ProductVariantId &&
                                  l.MaterialId == entry.Item.MaterialId &&
                                  l.LotNo == lotNo, ct)
                              ?? db.StockLots.Local.FirstOrDefault(l =>
                                  l.WarehouseId == entry.WarehouseId &&
                                  l.ProductVariantId == entry.Item.ProductVariantId &&
                                  l.MaterialId == entry.Item.MaterialId &&
                                  l.LotNo == lotNo);

            if (existingLot is null)
            {
                lot = new StockLot
                {
                    WarehouseId = entry.WarehouseId,
                    ProductVariantId = entry.Item.ProductVariantId,
                    MaterialId = entry.Item.MaterialId,
                    LotNo = lotNo,
                    ExpiryDate = entry.ExpiryDate,
                    SupplierId = entry.SupplierId,
                    ProductionBatchId = entry.ProductionBatchId,
                    ReceivedAt = now,
                    UnitCost = Money.RoundCost(entry.UnitCost),
                    InitialQuantity = qty,
                    RemainingQuantity = qty,
                };
                db.StockLots.Add(lot);
            }
            else
            {
                // Aynı lot numarası tekrar geldiyse (transfer dönüşü, aynı parti ikinci teslimat) maliyet ağırlıklı ortalanır.
                lot = existingLot;
                var existing = Math.Max(0, lot.RemainingQuantity);
                lot.UnitCost = existing + qty == 0
                    ? entry.UnitCost
                    : Money.RoundCost((existing * lot.UnitCost + qty * entry.UnitCost) / (existing + qty));
                lot.InitialQuantity += qty;
                lot.RemainingQuantity += qty;
                lot.ExpiryDate ??= entry.ExpiryDate;
            }
        }

        var before = balance.Quantity;
        balance.Quantity = before + qty;
        balance.UpdatedAt = now;

        db.StockMovements.Add(new StockMovement
        {
            CreatedAt = now,
            CreatedById = currentUser.UserId,
            WarehouseId = entry.WarehouseId,
            ProductVariantId = entry.Item.ProductVariantId,
            MaterialId = entry.Item.MaterialId,
            StockLot = lot,
            Type = entry.Type,
            Quantity = qty,
            QuantityBefore = before,
            QuantityAfter = balance.Quantity,
            UnitCost = entry.ExistingLotId is null ? Money.RoundCost(entry.UnitCost) : lot.UnitCost,
            TotalCost = Money.Round(qty * (entry.ExistingLotId is null ? entry.UnitCost : lot.UnitCost)),
            SourceType = entry.SourceType,
            SourceId = entry.SourceId,
            DocumentNo = entry.DocumentNo,
            Note = entry.Note,
        });

        await db.SaveChangesAsync(ct);
        return lot;
    }

    public async Task<ExitResult> IssueAsync(StockExit exit, CancellationToken ct)
    {
        var qty = Money.RoundQuantity(exit.Quantity);
        if (qty <= 0)
        {
            throw new BusinessRuleException("Stok çıkış miktarı sıfırdan büyük olmalı.");
        }

        var today = clock.Today;
        var balance = await FindBalanceAsync(exit.Item, exit.WarehouseId, ct);
        var onHand = balance?.Quantity ?? 0;

        var lotsQuery = db.StockLots.Where(l =>
            l.WarehouseId == exit.WarehouseId &&
            l.ProductVariantId == exit.Item.ProductVariantId &&
            l.MaterialId == exit.Item.MaterialId &&
            l.RemainingQuantity > 0);

        if (exit.LotId is { } onlyLot)
        {
            lotsQuery = lotsQuery.Where(l => l.Id == onlyLot);
        }

        var lots = await lotsQuery
            .OrderBy(l => l.ExpiryDate == null)
            .ThenBy(l => l.ExpiryDate)
            .ThenBy(l => l.ReceivedAt)
            .ThenBy(l => l.Id)
            .ToListAsync(ct);

        var usable = exit.AllowExpired
            ? lots
            : lots.Where(l => l.ExpiryDate is null || l.ExpiryDate >= today).ToList();
        var usableQty = usable.Sum(l => l.RemainingQuantity);

        if (balance is null || onHand < qty || usableQty < qty)
        {
            var name = await DescribeAsync(exit.Item, ct);
            var unit = await UnitLabelAsync(exit.Item, ct);
            var expiredQty = lots.Sum(l => l.RemainingQuantity) - usableQty;
            var available = Math.Min(onHand, usableQty);
            var warehouse = await db.Warehouses.Where(w => w.Id == exit.WarehouseId).Select(w => w.Name).FirstOrDefaultAsync(ct);
            var detail = expiredQty > 0 ? $" ({expiredQty:0.###} {unit} son kullanma tarihi geçmiş)" : "";
            throw new InsufficientStockException(
                $"{name} için {warehouse} deposunda yeterli stok yok. Gereken: {qty:0.###} {unit}, kullanılabilir: {available:0.###} {unit}{detail}.",
                [new StockShortage(name, qty, available, unit)]);
        }

        var now = clock.UtcNow;
        var remaining = qty;
        var running = onHand;
        var allocations = new List<LotAllocation>();

        foreach (var lot in usable)
        {
            if (remaining <= 0)
            {
                break;
            }

            var take = Math.Min(remaining, lot.RemainingQuantity);
            lot.RemainingQuantity -= take;
            remaining -= take;

            var before = running;
            running -= take;
            allocations.Add(new LotAllocation(lot.Id, lot.LotNo, take, lot.UnitCost, lot.ExpiryDate, lot.SupplierId,
                lot.ProductionBatchId));

            db.StockMovements.Add(new StockMovement
            {
                CreatedAt = now,
                CreatedById = currentUser.UserId,
                WarehouseId = exit.WarehouseId,
                ProductVariantId = exit.Item.ProductVariantId,
                MaterialId = exit.Item.MaterialId,
                StockLotId = lot.Id,
                Type = exit.Type,
                Quantity = -take,
                QuantityBefore = before,
                QuantityAfter = running,
                UnitCost = lot.UnitCost,
                TotalCost = Money.Round(take * lot.UnitCost),
                SourceType = exit.SourceType,
                SourceId = exit.SourceId,
                DocumentNo = exit.DocumentNo,
                Note = exit.Note,
            });
        }

        balance.Quantity = running;
        balance.UpdatedAt = now;
        await db.SaveChangesAsync(ct);
        return new ExitResult(allocations);
    }

    /// <summary>Depolar arası transfer: kaynaktan FEFO ile çıkar, hedefe aynı lot numarası/SKT/maliyetle girer.</summary>
    public async Task<ExitResult> TransferAsync(StockItemRef item, int fromWarehouseId, int toWarehouseId, decimal quantity,
        string sourceType, int? sourceId, string? documentNo, string? note, CancellationToken ct)
    {
        if (fromWarehouseId == toWarehouseId)
        {
            throw new BusinessRuleException("Kaynak ve hedef depo aynı olamaz.");
        }

        var exit = await IssueAsync(new StockExit(item, fromWarehouseId, quantity, StockMovementType.TransferOut,
            sourceType, sourceId, documentNo, note, AllowExpired: true), ct);

        foreach (var a in exit.Allocations)
        {
            await ReceiveAsync(new StockEntry(item, toWarehouseId, a.Quantity, a.UnitCost, StockMovementType.TransferIn,
                sourceType, sourceId, documentNo, a.LotNo, a.ExpiryDate, a.SupplierId, a.ProductionBatchId, note), ct);
        }

        return exit;
    }

    public async Task<decimal> GetOnHandAsync(StockItemRef item, int warehouseId, CancellationToken ct) =>
        (await FindBalanceAsync(item, warehouseId, ct))?.Quantity ?? 0;

    /// <summary>Kullanılabilir (SKT'si geçmemiş) malzeme miktarları, depo bazında.</summary>
    public async Task<Dictionary<int, decimal>> GetUsableMaterialQuantitiesAsync(
        IReadOnlyCollection<int> materialIds, int warehouseId, CancellationToken ct)
    {
        var today = clock.Today;
        return await db.StockLots
            .Where(l => l.WarehouseId == warehouseId && l.MaterialId != null && materialIds.Contains(l.MaterialId.Value) &&
                        l.RemainingQuantity > 0 && (l.ExpiryDate == null || l.ExpiryDate >= today))
            .GroupBy(l => l.MaterialId!.Value)
            .Select(g => new { g.Key, Qty = g.Sum(l => l.RemainingQuantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);
    }

    /// <summary>Tüm depolardaki toplam stok (ağırlıklı ortalama maliyet hesabı için).</summary>
    public async Task<decimal> GetTotalOnHandAsync(StockItemRef item, CancellationToken ct) =>
        await db.StockBalances
            .Where(b => b.ProductVariantId == item.ProductVariantId && b.MaterialId == item.MaterialId)
            .SumAsync(b => (decimal?)b.Quantity, ct) ?? 0;

    /// <summary>Hareketli ağırlıklı ortalama maliyet.</summary>
    public static decimal WeightedAverage(decimal onHandBefore, decimal currentCost, decimal incomingQty, decimal incomingCost)
    {
        var baseQty = Math.Max(0, onHandBefore);
        var total = baseQty + incomingQty;
        return total <= 0 ? incomingCost : Money.RoundCost((baseQty * currentCost + incomingQty * incomingCost) / total);
    }

    private async Task<StockBalance?> FindBalanceAsync(StockItemRef item, int warehouseId, CancellationToken ct) =>
        db.StockBalances.Local.FirstOrDefault(b => b.WarehouseId == warehouseId &&
                                                   b.ProductVariantId == item.ProductVariantId &&
                                                   b.MaterialId == item.MaterialId)
        ?? await db.StockBalances.FirstOrDefaultAsync(b => b.WarehouseId == warehouseId &&
                                                           b.ProductVariantId == item.ProductVariantId &&
                                                           b.MaterialId == item.MaterialId, ct);

    private async Task<StockBalance> GetOrCreateBalanceAsync(StockItemRef item, int warehouseId, CancellationToken ct)
    {
        var balance = await FindBalanceAsync(item, warehouseId, ct);
        if (balance is not null)
        {
            return balance;
        }

        if (!await db.Warehouses.AnyAsync(w => w.Id == warehouseId, ct))
        {
            throw NotFoundException.For("Depo", warehouseId);
        }

        balance = new StockBalance
        {
            WarehouseId = warehouseId,
            ProductVariantId = item.ProductVariantId,
            MaterialId = item.MaterialId,
            Quantity = 0,
            UpdatedAt = clock.UtcNow,
        };
        db.StockBalances.Add(balance);
        return balance;
    }

    public async Task<string> DescribeAsync(StockItemRef item, CancellationToken ct)
    {
        if (item.IsVariant)
        {
            var v = await db.ProductVariants.IgnoreQueryFilters()
                .Where(x => x.Id == item.ProductVariantId)
                .Select(x => new { Product = x.Product.Name, x.Name })
                .FirstOrDefaultAsync(ct);
            return v is null ? $"Ürün #{item.ProductVariantId}" : $"{v.Product} {v.Name}";
        }

        return await db.Materials.IgnoreQueryFilters()
                   .Where(x => x.Id == item.MaterialId).Select(x => x.Name).FirstOrDefaultAsync(ct)
               ?? $"Malzeme #{item.MaterialId}";
    }

    private async Task<string> UnitLabelAsync(StockItemRef item, CancellationToken ct)
    {
        if (item.IsVariant)
        {
            return "adet";
        }

        var unit = await db.Materials.IgnoreQueryFilters()
            .Where(x => x.Id == item.MaterialId).Select(x => x.Unit).FirstOrDefaultAsync(ct);
        return Labels.Unit(unit);
    }
}
