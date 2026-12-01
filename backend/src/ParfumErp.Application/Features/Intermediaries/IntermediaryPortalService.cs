using System.Globalization;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Intermediaries;

namespace ParfumErp.Application.Features.Intermediaries;

/// <summary>
/// Aracı satıcı portalı (telefondan kullanılır). Her işlem oturumdaki kullanıcının bağlı olduğu aracıyla sınırlıdır:
/// başka aracının ya da ana işletmenin kayıtlarına, maliyete ve ana işletme kârına hiçbir uçtan erişilemez.
/// </summary>
public sealed class IntermediaryPortalService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    IntermediaryService core,
    IntermediaryStockService stock)
{
    private async Task<Intermediary> CurrentAsync(CancellationToken ct)
    {
        user.Require(Permissions.IntermediaryPortal);
        var userId = user.UserId ?? throw new ForbiddenException();
        return await db.Intermediaries.AsNoTracking().FirstOrDefaultAsync(i => i.UserId == userId, ct)
               ?? throw new ForbiddenException("Bu hesap bir aracı satıcıya bağlı değil. Ana işletmeyle görüşün.");
    }

    public async Task<PortalSummaryDto> SummaryAsync(CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var (todayFrom, todayTo) = core.TodayRange();
        var (monthFrom, monthTo) = core.MonthRange();
        return new PortalSummaryDto(me.Id, me.Name, await core.BalanceAsync(me.CustomerId, ct),
            await core.FiguresAsync(me.Id, todayFrom, todayTo, ct), await core.FiguresAsync(me.Id, monthFrom, monthTo, ct));
    }

    /// <summary>
    /// Satılabilir ürünler: aracının elindeki stok (ana işletmeden aldığı − sattığı) ve kendi ortalama alış fiyatı (KDV hariç).
    /// Ana işletmenin maliyeti, kârı ve depo stoğu gösterilmez.
    /// </summary>
    public async Task<IReadOnlyList<PortalProductDto>> ProductsAsync(string? search, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var term = search?.Trim();
        IEnumerable<IntermediaryHoldingDto> holdings = (await core.HoldingsAsync(me, ct)).Where(h => h.OnHand > 0);
        if (!string.IsNullOrEmpty(term))
        {
            holdings = holdings.Where(h => h.ProductName.Contains(term, StringComparison.CurrentCultureIgnoreCase) ||
                                           h.Sku.Contains(term, StringComparison.OrdinalIgnoreCase) || h.Barcode == term);
        }

        return holdings.Take(200).Select(h => new PortalProductDto(h.ProductVariantId, h.ProductName, h.Sku, h.Barcode, h.ImageUrl, h.ReferencePrice,
            h.AveragePurchasePrice, false, h.Available, h.VatRate)).ToList();
    }
    public async Task<IReadOnlyList<PortalCustomerDto>> CustomersAsync(string? search, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var term = search?.Trim();
        var query = db.IntermediaryCustomers.AsNoTracking().Where(c => c.IntermediaryId == me.Id);
        if (!string.IsNullOrEmpty(term))
        {
            query = query.Where(c => c.Name.Contains(term) || (c.Phone != null && c.Phone.Contains(term)));
        }

        return await query.OrderBy(c => c.Name).ThenBy(c => c.Id).Take(200)
            .Select(c => new PortalCustomerDto(c.Id, c.Name, c.Phone, c.Notes, c.CreatedAt)).ToListAsync(ct);
    }

    public async Task<PortalCustomerDto> CreateCustomerAsync(PortalCustomerInput input, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var entity = new IntermediaryCustomer { IntermediaryId = me.Id, Name = input.Name.Trim(), Phone = input.Phone?.Trim(), Notes = input.Notes?.Trim() };
        db.IntermediaryCustomers.Add(entity);
        await db.SaveChangesAsync(ct);
        return new PortalCustomerDto(entity.Id, entity.Name, entity.Phone, entity.Notes, entity.CreatedAt);
    }

    public async Task<IntermediarySaleDto> CreateSaleAsync(PortalSaleInput input, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var id = await core.RecordSaleAsync(me, input, ct);
        return (await core.SalesAsync(me.Id, null, null, 200, ct)).FirstOrDefault(s => s.Id == id)
               ?? IntermediaryService.ToDto(await db.IntermediarySales.AsNoTracking().Include(s => s.Sale).Include(s => s.IntermediaryCustomer)
                   .Include(s => s.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product).FirstAsync(s => s.Id == id, ct));
    }

    public async Task<IReadOnlyList<IntermediarySaleDto>> SalesAsync(DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var (f, t) = clock.RangeUtc(from ?? clock.Today.AddDays(-30), to ?? clock.Today);
        return await core.SalesAsync(me.Id, f, t, 500, ct);
    }

    public async Task<IntermediaryCollectionDto> CreateCollectionAsync(PortalCollectionInput input, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var id = await core.RecordCollectionAsync(me, input, ct);
        return (await core.CollectionsAsync(me.Id, 500, ct)).First(c => c.Id == id);
    }

    public async Task<IReadOnlyList<IntermediaryCollectionDto>> CollectionsAsync(CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        return await core.CollectionsAsync(me.Id, 500, ct);
    }

    /// <summary>Aracının kendi raporu: günlük ya da aylık satış, son müşteri cirosu, alış, fiyat farkı, tahsilat; güncel borcu.</summary>
    public async Task<PortalReportDto> ReportAsync(DateOnly? from, DateOnly? to, string? groupBy, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        var monthly = string.Equals(groupBy, "month", StringComparison.OrdinalIgnoreCase);
        var f = from ?? (monthly ? new DateOnly(clock.Today.Year, 1, 1) : clock.Today.AddDays(-29));
        var t = to ?? clock.Today;
        if (t < f || t.DayNumber - f.DayNumber > 731)
        {
            throw new BusinessRuleException("Tarih aralığı geçersiz (en fazla 2 yıl).");
        }

        var rows = new List<PortalReportRow>();
        var tr = CultureInfo.GetCultureInfo("tr-TR");
        if (monthly)
        {
            for (var m = new DateOnly(f.Year, f.Month, 1); m <= t; m = m.AddMonths(1))
            {
                var end = m.AddMonths(1).AddDays(-1);
                var (a, b) = clock.RangeUtc(m < f ? f : m, end > t ? t : end);
                rows.Add(new PortalReportRow(m.ToString("MMMM yyyy", tr), await core.FiguresAsync(me.Id, a, b, ct)));
            }
        }
        else
        {
            for (var d = f; d <= t; d = d.AddDays(1))
            {
                var (a, b) = clock.RangeUtc(d, d);
                rows.Add(new PortalReportRow(d.ToString("dd.MM.yyyy", tr), await core.FiguresAsync(me.Id, a, b, ct)));
            }
        }

        var (totalFrom, totalTo) = clock.RangeUtc(f, t);
        return new PortalReportDto(f, t, monthly ? "month" : "day", await core.FiguresAsync(me.Id, totalFrom, totalTo, ct),
            await core.BalanceAsync(me.CustomerId, ct), rows);
    }

    /// <summary>Aracının elindeki ürünler (yalnız kendi kayıtları): alınan, satılan, elindeki ve satışa uygun miktar.</summary>
    public async Task<IReadOnlyList<IntermediaryHoldingDto>> StockAsync(CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        return await stock.HoldingsAsync(me.Id, me.CustomerId, ct);
    }

    public async Task<IReadOnlyList<IntermediaryStockMovementDto>> StockHistoryAsync(int variantId, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        return await stock.HistoryAsync(me.Id, me.CustomerId, variantId, ct);
    }

    /// <summary>Aracı kendi satışını iptal eder (ürünler eline geri döner).</summary>
    public async Task<IntermediarySaleDto> CancelSaleAsync(int saleId, string reason, CancellationToken ct)
    {
        var me = await CurrentAsync(ct);
        await core.CancelEndSaleAsync(me, saleId, reason, ct);
        return (await core.SalesAsync(me.Id, null, null, 1000, ct)).First(s => s.Id == saleId);
    }
}