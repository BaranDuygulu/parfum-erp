using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Dashboard;

public sealed class DashboardQuery
{
    public DatePreset Preset { get; set; } = DatePreset.Today;
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed record KpiDto(string Key, decimal Value, decimal? Previous, decimal? ChangePercent, string? Hint = null);

public sealed record TrendPointDto(string Date, decimal Retail, decimal Wholesale, decimal Total, decimal? Profit, int Count);

public sealed record ChannelSplitDto(SaleChannel Channel, decimal Revenue, int Count, decimal? Profit);

public sealed record TopProductRowDto(int ProductVariantId, int ProductId, string Name, decimal Quantity, decimal Revenue, decimal? Profit,
    decimal? MarginPercent);

public sealed record ProductionPointDto(string Date, decimal Quantity, int BatchCount);

public sealed record RecentSaleRowDto(int Id, string SaleNo, SaleChannel Channel, DateTime SaleDate, string CustomerName, decimal GrandTotal,
    decimal Remaining);

public sealed record CriticalStockRowDto(string Kind, int ItemId, int? ProductId, string Name, decimal Quantity, decimal MinStock, string Unit,
    decimal? DaysOfCover);

public sealed record DueRowDto(int SaleId, string SaleNo, int CustomerId, string CustomerName, DateOnly DueDate, decimal Remaining, int DaysLeft);

public sealed record PendingOrderRowDto(int Id, string OrderNo, string CustomerName, WholesaleOrderStatus Status, DateTime OrderDate,
    DateOnly? RequestedDeliveryDate, decimal GrandTotal, decimal Quantity);

public sealed record TargetDto(decimal Target, decimal Achieved, decimal Percent, int DaysLeft, decimal? Projected);

public sealed record DashboardDto(
    DateOnly From,
    DateOnly To,
    DateOnly PreviousFrom,
    DateOnly PreviousTo,
    DateOnly TrendFrom,
    DateOnly TrendTo,
    string Granularity,
    IReadOnlyList<KpiDto> Kpis,
    TargetDto? MonthlyTarget,
    IReadOnlyList<TrendPointDto> SalesTrend,
    IReadOnlyList<ChannelSplitDto> ChannelSplit,
    IReadOnlyList<TopProductRowDto> TopProducts,
    IReadOnlyList<TopProductRowDto> TopProfitProducts,
    IReadOnlyList<ProductionPointDto> Production,
    IReadOnlyList<RecentSaleRowDto> RecentSales,
    IReadOnlyList<CriticalStockRowDto> CriticalStocks,
    IReadOnlyList<DueRowDto> UpcomingDues,
    IReadOnlyList<PendingOrderRowDto> PendingOrders,
    IReadOnlyList<AlertDto> Alerts);

/// <summary>
/// Dashboard: seçilen dönemin ciro/kâr/satış KPI'ları (önceki eşit dönemle karşılaştırmalı), grafik serileri ve
/// operasyonel listeler. Ciro = KDV dahil satış − iadeler; kâr = brüt kâr (net satış − satılan malın lot maliyeti).
/// </summary>
public sealed class DashboardService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader settings, AlertService alerts)
{
    private sealed record PeriodTotals(decimal Revenue, decimal Profit, int Count, decimal Units, decimal Wholesale, decimal Retail, int RetailCount);

    public async Task<DashboardDto> GetAsync(DashboardQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var range = DateRange.Resolve(query.Preset, today, query.From, query.To);
        var previous = range.Previous();
        var showCost = user.CanSeeCosts();
        var showFinance = user.HasPermission(Permissions.AccountsView);

        var current = await TotalsAsync(range, ct);
        var prev = await TotalsAsync(previous, ct);

        var kpis = new List<KpiDto>
        {
            Kpi("revenue", current.Revenue, prev.Revenue),
            Kpi("salesCount", current.Count, prev.Count, $"{current.Units:0} adet ürün"),
            Kpi("wholesaleRevenue", current.Wholesale, prev.Wholesale),
            Kpi("retailRevenue", current.Retail, prev.Retail),
            Kpi("averageBasket", current.RetailCount == 0 ? 0 : Money.Round(current.Retail / current.RetailCount),
                prev.RetailCount == 0 ? 0 : Money.Round(prev.Retail / prev.RetailCount)),
        };
        if (showCost)
        {
            kpis.Insert(1, Kpi("grossProfit", current.Profit, prev.Profit,
                current.Revenue == 0 ? null : $"Marj %{MarginMath.MarginPercent(current.Revenue, current.Revenue - current.Profit):0.0}"));
            var stockValue = await db.StockLots.Where(l => l.RemainingQuantity > 0).SumAsync(l => (decimal?)(l.RemainingQuantity * l.UnitCost), ct) ?? 0;
            var productValue = await db.StockLots.Where(l => l.RemainingQuantity > 0 && l.ProductVariantId != null)
                .SumAsync(l => (decimal?)(l.RemainingQuantity * l.UnitCost), ct) ?? 0;
            kpis.Add(new KpiDto("stockValue", Money.Round(stockValue), null, null,
                $"Mamül {Domain.Common.Labels.Money(Money.Round(productValue))}"));
        }

        var critical = await CriticalStocksAsync(ct);
        kpis.Add(new KpiDto("criticalStock", critical.Count, null, null,
            critical.Count == 0 ? "Tüm stoklar yeterli" : $"{critical.Count(c => c.Kind == "material")} hammadde / ambalaj"));

        if (showFinance)
        {
            var receivable = await db.Accounts.Where(a => a.CustomerId != null && a.Balance > 0).SumAsync(a => (decimal?)a.Balance, ct) ?? 0;
            var overdue = await db.Sales.Where(s => s.CustomerId != null && s.Status != SaleStatus.Cancelled && s.DueDate < today &&
                                                    s.GrandTotal - s.PaidAmount > 0)
                .SumAsync(s => (decimal?)(s.GrandTotal - s.PaidAmount), ct) ?? 0;
            kpis.Add(new KpiDto("pendingReceivables", receivable, null, null,
                overdue > 0 ? $"{Domain.Common.Labels.Money(overdue)} vadesi geçmiş" : "Vadesi geçen yok"));
        }

        // Bugün/dün gibi kısa dönemlerde trend tek noktaya düşmesin diye grafikler son 14 günü gösterir.
        var trendRange = range.Days < 7 ? new DateRange(range.To.AddDays(-13), range.To) : range;
        var granularity = trendRange.Days <= 62 ? "day" : "month";
        var trend = await TrendAsync(trendRange, granularity, showCost, ct);
        var split = await db.Sales.AsNoTracking().Where(InRange(range)).GroupBy(s => s.Channel)
            .Select(g => new ChannelSplitDto(g.Key, g.Sum(s => s.GrandTotal - s.ReturnedAmount), g.Count(),
                g.Sum(s => s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost)))
            .ToListAsync(ct);
        if (!showCost)
        {
            split = split.Select(s => s with { Profit = null }).ToList();
        }

        var topProducts = await TopProductsAsync(range, byProfit: false, ct);
        var topProfit = showCost ? await TopProductsAsync(range, byProfit: true, ct) : [];
        var production = user.HasPermission(Permissions.ProductionView) ? await ProductionAsync(trendRange, granularity, ct) : [];

        var recent = await db.Sales.AsNoTracking().OrderByDescending(s => s.SaleDate).Take(8)
            .Select(s => new RecentSaleRowDto(s.Id, s.SaleNo, s.Channel, s.SaleDate,
                s.Customer != null ? s.Customer.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName : "Genel Müşteri",
                s.GrandTotal, s.GrandTotal - s.PaidAmount))
            .ToListAsync(ct);

        var dues = showFinance ? await UpcomingDuesAsync(today, ct) : [];
        var pending = user.HasPermission(Permissions.WholesaleView)
            ? await db.WholesaleOrders.AsNoTracking()
                .Where(o => o.Status == WholesaleOrderStatus.Draft || o.Status == WholesaleOrderStatus.Confirmed ||
                            o.Status == WholesaleOrderStatus.Preparing || o.Status == WholesaleOrderStatus.Ready)
                .OrderBy(o => o.RequestedDeliveryDate == null).ThenBy(o => o.RequestedDeliveryDate).ThenBy(o => o.OrderDate).Take(8)
                .Select(o => new PendingOrderRowDto(o.Id, o.OrderNo, o.Customer.CompanyName ?? o.Customer.FirstName + " " + o.Customer.LastName,
                    o.Status, o.OrderDate, o.RequestedDeliveryDate, o.GrandTotal, o.Items.Sum(i => i.Quantity - i.ShippedQuantity)))
                .ToListAsync(ct)
            : [];

        var target = await TargetAsync(today, ct);
        var alertList = await alerts.GetAsync(ct);

        return new DashboardDto(range.From, range.To, previous.From, previous.To, trendRange.From, trendRange.To, granularity, kpis, target, trend,
            split, topProducts, topProfit, production, recent, critical.Take(8).ToList(), dues, pending, alertList.Take(8).ToList());
    }

    private static KpiDto Kpi(string key, decimal value, decimal previous, string? hint = null) =>
        new(key, value, previous, Money.PercentChange(previous, value), hint);

    private System.Linq.Expressions.Expression<Func<Domain.Sales.Sale, bool>> InRange(DateRange range)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        return s => s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled;
    }

    /// <summary>
    /// Dönem toplamları. İadeler orijinal satışın dönemine yazılır (tüm rapor ve grafiklerle tutarlı):
    /// ciro = KDV dahil satış − iade, kâr = brüt kâr − iade net tutarı + stoğa dönen maliyet.
    /// </summary>
    private async Task<PeriodTotals> TotalsAsync(DateRange range, CancellationToken ct)
    {
        var sales = await db.Sales.AsNoTracking().Where(InRange(range))
            .GroupBy(s => s.Channel)
            .Select(g => new
            {
                Channel = g.Key,
                Grand = g.Sum(s => s.GrandTotal - s.ReturnedAmount),
                Profit = g.Sum(s => s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost),
                Count = g.Count(),
            })
            .ToListAsync(ct);
        // Adet: satış başına alt sorgu yerine tek birleştirmeli toplam.
        var inRange = db.Sales.AsNoTracking().Where(InRange(range)).Select(s => s.Id);
        var units = sales.Count == 0
            ? 0
            : await db.SaleItems.AsNoTracking().Where(i => inRange.Contains(i.SaleId)).SumAsync(i => (decimal?)(i.Quantity - i.ReturnedQuantity), ct) ?? 0;

        var retail = sales.FirstOrDefault(s => s.Channel == SaleChannel.Retail);
        var wholesale = sales.FirstOrDefault(s => s.Channel == SaleChannel.Wholesale);
        return new PeriodTotals((retail?.Grand ?? 0) + (wholesale?.Grand ?? 0), sales.Sum(s => s.Profit), sales.Sum(s => s.Count),
            units, wholesale?.Grand ?? 0, retail?.Grand ?? 0, retail?.Count ?? 0);
    }

    private async Task<IReadOnlyList<TrendPointDto>> TrendAsync(DateRange range, string granularity, bool showCost, CancellationToken ct)
    {
        var offset = clock.OffsetHours;
        var rows = await db.Sales.AsNoTracking().Where(InRange(range))
            .GroupBy(s => new { Day = s.SaleDate.AddHours(offset).Date, s.Channel })
            .Select(g => new
            {
                g.Key.Day, g.Key.Channel, Grand = g.Sum(s => s.GrandTotal - s.ReturnedAmount),
                Profit = g.Sum(s => s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost), Count = g.Count(),
            })
            .ToListAsync(ct);

        var points = new List<TrendPointDto>();
        if (granularity == "day")
        {
            for (var d = range.From; d <= range.To; d = d.AddDays(1))
            {
                var day = rows.Where(r => DateOnly.FromDateTime(r.Day) == d).ToList();
                points.Add(Point(d.ToString("yyyy-MM-dd"), day.Select(r => (r.Channel, r.Grand, r.Profit, r.Count)).ToList(), showCost));
            }
        }
        else
        {
            for (var m = new DateOnly(range.From.Year, range.From.Month, 1); m <= range.To; m = m.AddMonths(1))
            {
                var month = rows.Where(r => r.Day.Year == m.Year && r.Day.Month == m.Month).ToList();
                points.Add(Point(m.ToString("yyyy-MM"), month.Select(r => (r.Channel, r.Grand, r.Profit, r.Count)).ToList(), showCost));
            }
        }

        return points;
    }

    private static TrendPointDto Point(string label, IReadOnlyList<(SaleChannel Channel, decimal Grand, decimal Profit, int Count)> rows, bool showCost)
    {
        var retail = rows.Where(r => r.Channel == SaleChannel.Retail).Sum(r => r.Grand);
        var wholesale = rows.Where(r => r.Channel == SaleChannel.Wholesale).Sum(r => r.Grand);
        return new TrendPointDto(label, retail, wholesale, retail + wholesale, showCost ? rows.Sum(r => r.Profit) : null, rows.Sum(r => r.Count));
    }

    private async Task<IReadOnlyList<TopProductRowDto>> TopProductsAsync(DateRange range, bool byProfit, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var q = db.SaleItems.AsNoTracking()
            .Where(i => i.Sale.SaleDate >= from && i.Sale.SaleDate < to && i.Sale.Status != SaleStatus.Cancelled)
            .GroupBy(i => new { i.ProductVariantId, i.ProductVariant.ProductId, Name = i.ProductVariant.Product.Name + " " + i.ProductVariant.Name })
            .Select(g => new
            {
                g.Key.ProductVariantId, g.Key.ProductId, g.Key.Name,
                Qty = g.Sum(i => i.Quantity - i.ReturnedQuantity),
                // İade edilen kısım oransal düşülür.
                Revenue = g.Sum(i => i.NetAmount * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
                Profit = g.Sum(i => i.GrossProfit * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
            });

        var rows = byProfit
            ? await q.OrderByDescending(x => x.Profit).Take(6).ToListAsync(ct)
            : await q.OrderByDescending(x => x.Qty).Take(6).ToListAsync(ct);
        var showCost = user.CanSeeCosts();
        return rows.Select(r => new TopProductRowDto(r.ProductVariantId, r.ProductId, r.Name, r.Qty, r.Revenue, showCost ? r.Profit : null,
            showCost ? MarginMath.MarginPercent(r.Revenue, r.Revenue - r.Profit) : null)).ToList();
    }

    private async Task<IReadOnlyList<ProductionPointDto>> ProductionAsync(DateRange range, string granularity, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var offset = clock.OffsetHours;
        var rows = await db.ProductionBatches.AsNoTracking().Where(b => b.ProductionDate >= from && b.ProductionDate < to)
            .GroupBy(b => b.ProductionDate.AddHours(offset).Date)
            .Select(g => new { Day = g.Key, Qty = g.Sum(b => b.Quantity), Count = g.Count() })
            .ToListAsync(ct);

        if (granularity == "day")
        {
            var list = new List<ProductionPointDto>();
            for (var d = range.From; d <= range.To; d = d.AddDays(1))
            {
                var r = rows.Where(x => DateOnly.FromDateTime(x.Day) == d).ToList();
                list.Add(new ProductionPointDto(d.ToString("yyyy-MM-dd"), r.Sum(x => x.Qty), r.Sum(x => x.Count)));
            }

            return list;
        }

        var months = new List<ProductionPointDto>();
        for (var m = new DateOnly(range.From.Year, range.From.Month, 1); m <= range.To; m = m.AddMonths(1))
        {
            var r = rows.Where(x => x.Day.Year == m.Year && x.Day.Month == m.Month).ToList();
            months.Add(new ProductionPointDto(m.ToString("yyyy-MM"), r.Sum(x => x.Qty), r.Sum(x => x.Count)));
        }

        return months;
    }

    public async Task<List<CriticalStockRowDto>> CriticalStocksAsync(CancellationToken ct)
    {
        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var since = clock.UtcNow.AddDays(-window);
        // Önce minimumun altındakiler bulunur; satış/tüketim hızı yalnız onlar için hesaplanır (tek gruplanmış sorgu).
        var variantStock = await StockAggregates.VariantStockAsync(db, ct);
        var variants = (await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && v.IsActive && v.MinStock > 0)
                .Select(v => new { v.Id, v.ProductId, Name = v.Product.Name + " " + v.Name, v.MinStock })
                .ToListAsync(ct))
            .Select(v => new { v.Id, v.ProductId, v.Name, v.MinStock, Stock = variantStock.GetValueOrDefault(v.Id) })
            .Where(v => v.Stock < v.MinStock)
            .ToList();
        var sold = variants.Count == 0 ? new Dictionary<int, decimal>() : await StockAggregates.VariantSoldSinceAsync(db, since, ct);

        var materialStock = await StockAggregates.MaterialStockAsync(db, ct);
        var materials = (await db.Materials.AsNoTracking().Where(m => !m.IsDeleted && m.IsActive && m.MinStock > 0)
                .Select(m => new { m.Id, m.Name, m.MinStock, m.Unit })
                .ToListAsync(ct))
            .Select(m => new { m.Id, m.Name, m.MinStock, m.Unit, Stock = materialStock.GetValueOrDefault(m.Id) })
            .Where(m => m.Stock < m.MinStock)
            .ToList();
        var used = materials.Count == 0 ? new Dictionary<int, decimal>() : await StockAggregates.MaterialUsedSinceAsync(db, since, ct);

        return variants
            .Select(v => new CriticalStockRowDto("product", v.Id, v.ProductId, v.Name, v.Stock, v.MinStock, "adet",
                StockForecast.DaysOfCover(v.Stock, StockForecast.AverageDaily(sold.GetValueOrDefault(v.Id), window))))
            .Concat(materials
                .Select(m => new CriticalStockRowDto("material", m.Id, null, m.Name, m.Stock, m.MinStock, Domain.Common.Labels.Unit(m.Unit),
                    StockForecast.DaysOfCover(m.Stock, StockForecast.AverageDaily(used.GetValueOrDefault(m.Id), window)))))
            .OrderBy(r => r.MinStock == 0 ? 1 : r.Quantity / r.MinStock)
            .ToList();
    }

    private async Task<IReadOnlyList<DueRowDto>> UpcomingDuesAsync(DateOnly today, CancellationToken ct)
    {
        var horizon = today.AddDays(30);
        var rows = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId != null && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0 && s.DueDate != null &&
                        s.DueDate <= horizon)
            .OrderBy(s => s.DueDate).Take(8)
            .Select(s => new
            {
                s.Id, s.SaleNo, CustomerId = s.CustomerId!.Value,
                Customer = s.Customer!.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName, DueDate = s.DueDate!.Value,
                Remaining = s.GrandTotal - s.PaidAmount,
            })
            .ToListAsync(ct);
        return rows.Select(r => new DueRowDto(r.Id, r.SaleNo, r.CustomerId, r.Customer, r.DueDate, r.Remaining, r.DueDate.DayNumber - today.DayNumber))
            .ToList();
    }

    private async Task<TargetDto?> TargetAsync(DateOnly today, CancellationToken ct)
    {
        var target = await settings.GetDecimalAsync(SettingKeys.MonthlySalesTarget, 0, ct);
        if (target <= 0)
        {
            return null;
        }

        var monthStart = new DateOnly(today.Year, today.Month, 1);
        var totals = await TotalsAsync(new DateRange(monthStart, today), ct);
        var daysInMonth = DateTime.DaysInMonth(today.Year, today.Month);
        var projected = today.Day == 0 ? (decimal?)null : Money.Round(totals.Revenue / today.Day * daysInMonth);
        return new TargetDto(target, totals.Revenue, Math.Round(totals.Revenue / target * 100, 1), daysInMonth - today.Day, projected);
    }
}
