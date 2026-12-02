using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Inventory;

/// <summary>
/// Stok miktarı ve dönem satış/tüketim toplamları; her biri tek bir gruplanmış sorguyla alınır.
/// (Ürün başına alt sorgu yerine: 1.000+ üründe ana sayfa ve uyarılar için sorgu sayısını ve okumayı belirgin azaltır.)
/// </summary>
public static class StockAggregates
{
    /// <summary>Ürün varyantı → mevcut stok (tek depo; tüm bakiye satırlarının toplamı).</summary>
    public static async Task<Dictionary<int, decimal>> VariantStockAsync(IAppDbContext db, CancellationToken ct) =>
        await db.StockBalances.AsNoTracking().Where(b => b.ProductVariantId != null)
            .GroupBy(b => b.ProductVariantId!.Value)
            .Select(g => new { g.Key, Qty = g.Sum(b => b.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);

    /// <summary>Malzeme → mevcut stok.</summary>
    public static async Task<Dictionary<int, decimal>> MaterialStockAsync(IAppDbContext db, CancellationToken ct) =>
        await db.StockBalances.AsNoTracking().Where(b => b.MaterialId != null)
            .GroupBy(b => b.MaterialId!.Value)
            .Select(g => new { g.Key, Qty = g.Sum(b => b.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);

    /// <summary>Ürün varyantı → <paramref name="since"/> tarihinden beri satılan adet (perakende + toptan, pozitif).</summary>
    public static async Task<Dictionary<int, decimal>> VariantSoldSinceAsync(IAppDbContext db, DateTime since, CancellationToken ct) =>
        await db.StockMovements.AsNoTracking()
            .Where(m => m.ProductVariantId != null && m.CreatedAt >= since &&
                        (m.Type == StockMovementType.RetailSale || m.Type == StockMovementType.WholesaleSale))
            .GroupBy(m => m.ProductVariantId!.Value)
            .Select(g => new { g.Key, Qty = -g.Sum(m => m.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);

    /// <summary>Malzeme → <paramref name="since"/> tarihinden beri üretimde tüketilen miktar (pozitif).</summary>
    public static async Task<Dictionary<int, decimal>> MaterialUsedSinceAsync(IAppDbContext db, DateTime since, CancellationToken ct) =>
        await db.StockMovements.AsNoTracking()
            .Where(m => m.MaterialId != null && m.CreatedAt >= since && m.Type == StockMovementType.ProductionConsumption)
            .GroupBy(m => m.MaterialId!.Value)
            .Select(g => new { g.Key, Qty = -g.Sum(m => m.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);
}
