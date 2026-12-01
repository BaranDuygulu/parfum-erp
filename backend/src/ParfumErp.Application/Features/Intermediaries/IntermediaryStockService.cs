using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Intermediaries;

namespace ParfumErp.Application.Features.Intermediaries;

/// <summary>Aracının stok hareketi (emanet defteri satırı).</summary>
public sealed record IntermediaryStockMovementDto(
    DateTime Date,
    string Kind,
    string KindLabel,
    string DocumentNo,
    decimal Quantity,
    decimal Balance,
    decimal? UnitPrice,
    string? CounterpartyName,
    int? MainSaleId,
    int? IntermediarySaleId);

/// <summary>
/// Aracının elindeki ürünler — ayrı depo DEĞİL, emanet/teslim defteri. Ana işletmenin stoğu yalnız merkez depodadır.
/// <list type="bullet">
/// <item>Giriş: ana işletmenin bu aracıya (carisine) kestiği, iptal edilmemiş satış belgeleri.</item>
/// <item>Çıkış: aracıdan ana işletmeye yapılan iadeler; aracının kendi müşterilerine tamamlanmış satışları.</item>
/// </list>
/// Elindeki miktar = alınan − iade edilen − satılan. Rezervasyon olmadığı için satışa uygun miktar elindeki miktara eşittir.
/// </summary>
public sealed class IntermediaryStockService(IAppDbContext db)
{
    public async Task<List<IntermediaryHoldingDto>> HoldingsAsync(int intermediaryId, int customerId, CancellationToken ct)
    {
        var purchased = await db.SaleItems.AsNoTracking()
            .Where(x => x.Sale.CustomerId == customerId && x.Sale.Status != SaleStatus.Cancelled)
            .GroupBy(x => x.ProductVariantId)
            .Select(g => new { Id = g.Key, Qty = g.Sum(x => x.Quantity - x.ReturnedQuantity), GrossQty = g.Sum(x => x.Quantity), Net = g.Sum(x => x.NetAmount) })
            .ToListAsync(ct);
        var sold = await db.IntermediarySaleItems.AsNoTracking()
            .Where(x => x.IntermediarySale.IntermediaryId == intermediaryId && x.IntermediarySale.Status == IntermediarySaleStatus.Completed)
            .GroupBy(x => x.ProductVariantId)
            .Select(g => new { Id = g.Key, Qty = g.Sum(x => x.Quantity) })
            .ToDictionaryAsync(x => x.Id, x => x.Qty, ct);
        var ids = purchased.Select(p => p.Id).Union(sold.Keys).ToList();
        if (ids.Count == 0)
        {
            return [];
        }

        var info = await db.ProductVariants.AsNoTracking().Where(v => ids.Contains(v.Id))
            .Select(v => new { v.Id, Name = v.Product.Name + " " + v.Name, v.Sku, v.Barcode, v.Product.ImageUrl, v.RetailPrice, v.VatRate })
            .ToDictionaryAsync(v => v.Id, ct);
        return ids.Where(info.ContainsKey).Select(id =>
            {
                var p = purchased.FirstOrDefault(x => x.Id == id);
                var bought = p?.Qty ?? 0;
                var soldQty = sold.GetValueOrDefault(id);
                var avg = p is { GrossQty: > 0 } ? Money.RoundCost(p.Net / p.GrossQty) : 0;
                var v = info[id];
                var onHand = bought - soldQty;
                return new IntermediaryHoldingDto(id, v.Name, v.Sku, v.Barcode, v.ImageUrl, v.RetailPrice, bought, soldQty, onHand, avg, v.VatRate,
                    Math.Max(0, onHand));
            })
            .OrderBy(h => h.ProductName).ToList();
    }

    /// <summary>Müşteri bir aracının carisi ise aracı kimliği (değilse null).</summary>
    public Task<int?> IntermediaryIdForCustomerAsync(int? customerId, CancellationToken ct) =>
        customerId is null
            ? Task.FromResult<int?>(null)
            : db.Intermediaries.Where(i => i.CustomerId == customerId).Select(i => (int?)i.Id).FirstOrDefaultAsync(ct);

    /// <summary>
    /// Aracıya yapılmış bir satışın iptali ya da iadesi öncesi: geri alınan miktar aracının elinde olmalı (aracı kendi müşterisine
    /// sattığı ürünü ana işletmeye geri veremez). Aksi hâlde işlem durur, hiçbir şey değişmez.
    /// </summary>
    public async Task EnsureCanTakeBackAsync(int? customerId, IEnumerable<(int VariantId, decimal Quantity)> lines, CancellationToken ct)
    {
        var intermediaryId = await IntermediaryIdForCustomerAsync(customerId, ct);
        if (intermediaryId is null)
        {
            return;
        }

        var holdings = (await HoldingsAsync(intermediaryId.Value, customerId!.Value, ct)).ToDictionary(h => h.ProductVariantId);
        foreach (var group in lines.GroupBy(l => l.VariantId))
        {
            var wanted = group.Sum(l => l.Quantity);
            var onHand = holdings.TryGetValue(group.Key, out var h) ? h.OnHand : 0;
            if (wanted > onHand)
            {
                throw new BusinessRuleException(
                    $"{h?.ProductName ?? "Ürün"}: aracının elinde {onHand:0.##} adet var; {wanted:0.##} adet geri alınamaz. " +
                    "Aracı bu ürünün bir kısmını kendi müşterisine satmış. Önce aracının satışını iptal edin ya da daha az miktar girin.",
                    "intermediary_stock");
            }
        }
    }

    /// <summary>Bir ürünün aracı elindeki hareketleri (eskiden yeniye, yürüyen bakiyeyle).</summary>
    public async Task<IReadOnlyList<IntermediaryStockMovementDto>> HistoryAsync(int intermediaryId, int customerId, int variantId, CancellationToken ct)
    {
        var rows = new List<(DateTime Date, int Order, string Kind, string Label, string Doc, decimal Qty, decimal? Price, string? Party, int? MainId, int? EndId)>();

        var purchases = await db.SaleItems.AsNoTracking()
            .Where(x => x.Sale.CustomerId == customerId && x.ProductVariantId == variantId)
            .Select(x => new { x.Sale.Id, x.Sale.SaleNo, x.Sale.SaleDate, x.Sale.Status, x.Sale.UpdatedAt, x.Quantity, x.UnitPrice, x.Sale.PricesIncludeVat })
            .ToListAsync(ct);
        foreach (var p in purchases)
        {
            rows.Add((p.SaleDate, 0, "purchase", "Ana işletmeden alış", p.SaleNo, p.Quantity, p.UnitPrice, "Ana işletme", p.Id, null));
            if (p.Status == SaleStatus.Cancelled)
            {
                rows.Add((p.UpdatedAt ?? p.SaleDate, 1, "purchaseCancelled", "Alış iptal edildi", p.SaleNo, -p.Quantity, null, "Ana işletme", p.Id, null));
            }
        }

        var returns = await db.ReturnItems.AsNoTracking()
            .Where(r => r.ProductVariantId == variantId && r.Return.Sale.CustomerId == customerId && r.Return.Sale.Status != SaleStatus.Cancelled)
            .Select(r => new { r.Return.ReturnNo, r.Return.ReturnDate, r.Quantity, r.Return.SaleId })
            .ToListAsync(ct);
        rows.AddRange(returns.Select(r => (r.ReturnDate, 1, "returnToMain", "Ana işletmeye iade", r.ReturnNo, -r.Quantity, (decimal?)null,
            (string?)"Ana işletme", (int?)r.SaleId, (int?)null)));

        var endSales = await db.IntermediarySaleItems.AsNoTracking()
            .Where(x => x.IntermediarySale.IntermediaryId == intermediaryId && x.ProductVariantId == variantId)
            .Select(x => new
            {
                x.IntermediarySale.Id, x.IntermediarySale.SaleNo, x.IntermediarySale.SaleDate, x.IntermediarySale.Status, x.IntermediarySale.CancelledAt,
                x.Quantity, x.EndUnitPrice, Customer = x.IntermediarySale.IntermediaryCustomer != null ? x.IntermediarySale.IntermediaryCustomer.Name : null,
            })
            .ToListAsync(ct);
        foreach (var s in endSales)
        {
            rows.Add((s.SaleDate, 2, "endSale", "Müşteriye satış", s.SaleNo, -s.Quantity, s.EndUnitPrice, s.Customer ?? "Müşteri", null, s.Id));
            if (s.Status == IntermediarySaleStatus.Cancelled)
            {
                rows.Add((s.CancelledAt ?? s.SaleDate, 3, "endSaleCancelled", "Satış iptal edildi", s.SaleNo, s.Quantity, null, s.Customer ?? "Müşteri", null, s.Id));
            }
        }

        var balance = 0m;
        var result = new List<IntermediaryStockMovementDto>();
        foreach (var r in rows.OrderBy(r => r.Date).ThenBy(r => r.Order))
        {
            balance += r.Qty;
            result.Add(new IntermediaryStockMovementDto(r.Date, r.Kind, r.Label, r.Doc, r.Qty, balance, r.Price, r.Party, r.MainId, r.EndId));
        }

        return result;
    }
}
