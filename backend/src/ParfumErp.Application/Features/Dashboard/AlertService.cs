using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Dashboard;

public static class AlertSeverity
{
    public const string Critical = "critical";
    public const string Warning = "warning";
    public const string Info = "info";
    public const string Success = "success";
}

public sealed record AlertDto(
    string Key,
    string Severity,
    string Category,
    string Title,
    string Message,
    bool IsForecast,
    string? Link);

/// <summary>
/// Akıllı uyarılar. Tümü veritabanındaki gerçek verilerden hesaplanır; geçmiş satış hızına dayanan tahminler
/// <see cref="AlertDto.IsForecast"/> ile işaretlenir ve metinde "tahmini" olarak belirtilir.
/// </summary>
public sealed class AlertService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader settings)
{
    public async Task<IReadOnlyList<AlertDto>> GetAsync(CancellationToken ct)
    {
        var alerts = new List<AlertDto>();
        var today = clock.Today;
        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var criticalDays = await settings.GetIntAsync(SettingKeys.CriticalDaysThreshold, 14, ct);
        var dueSoonDays = await settings.GetIntAsync(SettingKeys.DueSoonDays, 7, ct);
        var expiryDays = await settings.GetIntAsync(SettingKeys.ExpiryWarningDays, 60, ct);
        var since = clock.UtcNow.AddDays(-window);

        if (user.HasPermission(Permissions.StockView) || user.HasPermission(Permissions.ProductsView))
        {
            await ProductStockAlertsAsync(alerts, window, criticalDays, since, ct);
        }

        if (user.HasPermission(Permissions.MaterialsView) || user.HasPermission(Permissions.StockView))
        {
            await MaterialAlertsAsync(alerts, window, criticalDays, since, ct);
            await ExpiryAlertsAsync(alerts, today, expiryDays, ct);
        }

        if (user.HasPermission(Permissions.AccountsView))
        {
            await ReceivableAlertsAsync(alerts, today, dueSoonDays, ct);
        }

        if (user.HasPermission(Permissions.WholesaleView))
        {
            await OrderAlertsAsync(alerts, today, ct);
        }

        if (user.HasPermission(Permissions.ReportsView) || user.HasPermission(Permissions.SalesView))
        {
            await TrendAlertsAsync(alerts, today, ct);
        }

        var order = new Dictionary<string, int>
        {
            [AlertSeverity.Critical] = 0, [AlertSeverity.Warning] = 1, [AlertSeverity.Info] = 2, [AlertSeverity.Success] = 3,
        };
        return alerts.OrderBy(a => order[a.Severity]).ThenBy(a => a.Category).ToList();
    }

    private async Task ProductStockAlertsAsync(List<AlertDto> alerts, int window, int criticalDays, DateTime since, CancellationToken ct)
    {
        var rows = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && v.IsActive && !v.Product.IsDeleted && v.Product.IsActive)
            .Select(v => new
            {
                v.Id, Name = v.Product.Name + " " + v.Name, v.MinStock,
                Stock = db.StockBalances.Where(b => b.ProductVariantId == v.Id).Sum(b => (decimal?)b.Quantity) ?? 0,
                Sold = -(db.StockMovements.Where(m => m.ProductVariantId == v.Id && m.CreatedAt >= since &&
                                                      (m.Type == StockMovementType.RetailSale || m.Type == StockMovementType.WholesaleSale))
                    .Sum(m => (decimal?)m.Quantity) ?? 0),
            })
            .ToListAsync(ct);

        foreach (var r in rows)
        {
            var avg = StockForecast.AverageDaily(r.Sold, window);
            var cover = StockForecast.DaysOfCover(r.Stock, avg);
            var link = $"/stock?search={Uri.EscapeDataString(r.Name)}";
            if (r.Stock <= 0 && (r.MinStock > 0 || r.Sold > 0))
            {
                alerts.Add(new AlertDto($"stock-out-v{r.Id}", AlertSeverity.Critical, "stock", "Stok tükendi",
                    $"{r.Name} stokta kalmadı.", false, link));
            }
            else if (cover is { } c && c < criticalDays)
            {
                alerts.Add(new AlertDto($"stock-cover-v{r.Id}", c < 7 ? AlertSeverity.Critical : AlertSeverity.Warning, "stock", "Stok azalıyor (tahmin)",
                    $"{r.Name} stok seviyesi yaklaşık {c:0} günlük satışa kaldı ({r.Stock:0} adet, günde ort. {avg:0.#} satış — son {window} günün satış hızına göre tahmini).",
                    true, link));
            }
            else if (r.Stock < r.MinStock)
            {
                alerts.Add(new AlertDto($"stock-min-v{r.Id}", AlertSeverity.Warning, "stock", "Minimum stok altında",
                    $"{r.Name} minimum stok seviyesinin altında ({r.Stock:0}/{r.MinStock:0} adet).", false, link));
            }
        }
    }

    private async Task MaterialAlertsAsync(List<AlertDto> alerts, int window, int criticalDays, DateTime since, CancellationToken ct)
    {
        var rows = await db.Materials.AsNoTracking().Where(m => !m.IsDeleted && m.IsActive)
            .Select(m => new
            {
                m.Id, m.Name, m.Unit, m.MinStock,
                Stock = db.StockBalances.Where(b => b.MaterialId == m.Id).Sum(b => (decimal?)b.Quantity) ?? 0,
                Used = -(db.StockMovements.Where(x => x.MaterialId == m.Id && x.CreatedAt >= since && x.Type == StockMovementType.ProductionConsumption)
                    .Sum(x => (decimal?)x.Quantity) ?? 0),
            })
            .ToListAsync(ct);

        foreach (var r in rows)
        {
            var unit = Labels.Unit(r.Unit);
            var link = $"/materials/{r.Id}";
            if (r.Stock < r.MinStock)
            {
                alerts.Add(new AlertDto($"material-min-{r.Id}", r.Stock <= 0 ? AlertSeverity.Critical : AlertSeverity.Warning, "stock",
                    "Kritik hammadde", $"{r.Name} kritik stok seviyesinde ({r.Stock:#,0.##} {unit} / minimum {r.MinStock:#,0.##} {unit}).", false, link));
                continue;
            }

            var avg = StockForecast.AverageDaily(r.Used, window);
            if (StockForecast.DaysOfCover(r.Stock, avg) is { } cover && cover < criticalDays)
            {
                alerts.Add(new AlertDto($"material-cover-{r.Id}", AlertSeverity.Warning, "stock", "Hammadde azalıyor (tahmin)",
                    $"{r.Name} mevcut üretim hızıyla yaklaşık {cover:0} gün yetecek (son {window} günün tüketimine göre tahmini).", true, link));
            }
        }
    }

    private async Task ExpiryAlertsAsync(List<AlertDto> alerts, DateOnly today, int expiryDays, CancellationToken ct)
    {
        var limit = today.AddDays(expiryDays);
        var lots = await db.StockLots.AsNoTracking()
            .Where(l => l.RemainingQuantity > 0 && l.ExpiryDate != null && l.ExpiryDate <= limit)
            .OrderBy(l => l.ExpiryDate)
            .Select(l => new
            {
                l.Id, l.LotNo, l.ExpiryDate, l.RemainingQuantity, l.MaterialId,
                Name = l.Material != null ? l.Material.Name : l.ProductVariant!.Product.Name + " " + l.ProductVariant.Name,
                Unit = l.Material != null ? l.Material.Unit : UnitOfMeasure.Piece,
            })
            .Take(10)
            .ToListAsync(ct);

        foreach (var l in lots)
        {
            var days = l.ExpiryDate!.Value.DayNumber - today.DayNumber;
            alerts.Add(days < 0
                ? new AlertDto($"lot-expired-{l.Id}", AlertSeverity.Critical, "production", "SKT geçmiş lot",
                    $"{l.Name} — {l.LotNo} lotunun son kullanma tarihi {-days} gün önce geçti ({l.RemainingQuantity:#,0.##} {Labels.Unit(l.Unit)} stokta). Üretimde kullanılmaz; fire kaydı önerilir.",
                    false, "/stock/lots")
                : new AlertDto($"lot-expiring-{l.Id}", days <= 14 ? AlertSeverity.Warning : AlertSeverity.Info, "production", "SKT yaklaşıyor",
                    $"{l.Name} — {l.LotNo} lotu {days} gün içinde son kullanma tarihine ulaşıyor ({l.RemainingQuantity:#,0.##} {Labels.Unit(l.Unit)}).",
                    false, "/stock/lots"));
        }
    }

    private async Task ReceivableAlertsAsync(List<AlertDto> alerts, DateOnly today, int dueSoonDays, CancellationToken ct)
    {
        var soon = today.AddDays(dueSoonDays);
        var open = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId != null && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0 && s.DueDate != null &&
                        s.DueDate <= soon)
            .Select(s => new
            {
                CustomerId = s.CustomerId!.Value,
                Name = s.Customer!.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName,
                s.DueDate, Remaining = s.GrandTotal - s.PaidAmount,
            })
            .ToListAsync(ct);

        foreach (var g in open.GroupBy(o => new { o.CustomerId, o.Name }))
        {
            var overdue = g.Where(x => x.DueDate < today).ToList();
            if (overdue.Count > 0)
            {
                var oldest = today.DayNumber - overdue.Min(x => x.DueDate!.Value).DayNumber;
                alerts.Add(new AlertDto($"overdue-{g.Key.CustomerId}", oldest > 30 ? AlertSeverity.Critical : AlertSeverity.Warning, "finance",
                    "Vadesi geçen alacak",
                    $"{g.Key.Name} müşterisinin {Labels.Money(overdue.Sum(x => x.Remaining))} tutarındaki ödemesi {oldest} gündür gecikmede.",
                    false, $"/customers/{g.Key.CustomerId}"));
            }

            var upcoming = g.Where(x => x.DueDate >= today).ToList();
            if (upcoming.Count > 0)
            {
                var days = upcoming.Min(x => x.DueDate!.Value).DayNumber - today.DayNumber;
                alerts.Add(new AlertDto($"due-{g.Key.CustomerId}", AlertSeverity.Info, "finance", "Yaklaşan vade",
                    $"{g.Key.Name} müşterisinin {Labels.Money(upcoming.Sum(x => x.Remaining))} tutarındaki ödemesi " +
                    (days == 0 ? "bugün vadesinde." : $"{days} gün içinde vadesinde."),
                    false, $"/customers/{g.Key.CustomerId}"));
            }
        }
    }

    private async Task OrderAlertsAsync(List<AlertDto> alerts, DateOnly today, CancellationToken ct)
    {
        var late = await db.WholesaleOrders.AsNoTracking()
            .Where(o => (o.Status == WholesaleOrderStatus.Confirmed || o.Status == WholesaleOrderStatus.Preparing ||
                         o.Status == WholesaleOrderStatus.Ready) && o.RequestedDeliveryDate != null && o.RequestedDeliveryDate < today)
            .OrderBy(o => o.RequestedDeliveryDate).ThenBy(o => o.Id)
            .Select(o => new { o.Id, o.OrderNo, Customer = o.Customer.CompanyName ?? o.Customer.LastName, o.RequestedDeliveryDate })
            .Take(5)
            .ToListAsync(ct);
        foreach (var o in late)
        {
            alerts.Add(new AlertDto($"order-late-{o.Id}", AlertSeverity.Warning, "sales", "Geciken sipariş",
                $"{o.OrderNo} ({o.Customer}) istenen teslim tarihi {today.DayNumber - o.RequestedDeliveryDate!.Value.DayNumber} gün geçti, henüz sevk edilmedi.",
                false, $"/orders/{o.Id}"));
        }

        var drafts = await db.WholesaleOrders.CountAsync(o => o.Status == WholesaleOrderStatus.Draft, ct);
        if (drafts > 0)
        {
            alerts.Add(new AlertDto("order-drafts", AlertSeverity.Info, "sales", "Onay bekleyen siparişler",
                $"{drafts} toptan sipariş taslak durumunda onay bekliyor.", false, "/orders?status=Draft"));
        }
    }

    /// <summary>Bu ayın ilk N günü ile geçen ayın ilk N günü karşılaştırması (ürün bazında).</summary>
    private async Task TrendAlertsAsync(List<AlertDto> alerts, DateOnly today, CancellationToken ct)
    {
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        var elapsed = today.Day;
        if (elapsed < 5)
        {
            return;
        }

        var prevStart = monthStart.AddMonths(-1);
        var prevEnd = prevStart.AddDays(Math.Min(elapsed, DateTime.DaysInMonth(prevStart.Year, prevStart.Month)) - 1);
        var (curFrom, curTo) = clock.RangeUtc(monthStart, today);
        var (prevFrom, prevTo) = clock.RangeUtc(prevStart, prevEnd);

        var rows = await db.SaleItems.AsNoTracking()
            .Where(i => i.Sale.Status != SaleStatus.Cancelled &&
                        ((i.Sale.SaleDate >= curFrom && i.Sale.SaleDate < curTo) || (i.Sale.SaleDate >= prevFrom && i.Sale.SaleDate < prevTo)))
            .GroupBy(i => new { i.ProductVariant.ProductId, i.ProductVariant.Product.Name })
            .Select(g => new
            {
                g.Key.ProductId, g.Key.Name,
                Current = g.Where(i => i.Sale.SaleDate >= curFrom).Sum(i => i.Quantity - i.ReturnedQuantity),
                Previous = g.Where(i => i.Sale.SaleDate < prevTo).Sum(i => i.Quantity - i.ReturnedQuantity),
            })
            .ToListAsync(ct);

        // Gürültüyü önlemek için yalnız adet farkı en büyük olan birkaç ürün uyarılır (toptan tek siparişler oranı çok oynatır).
        var changes = rows.Where(r => r.Previous >= 10)
            .Select(r => new { r.ProductId, r.Name, r.Previous, r.Current, Change = Money.PercentChange(r.Previous, r.Current) ?? 0 })
            .ToList();

        foreach (var r in changes.Where(c => c.Change >= 25).OrderByDescending(c => c.Current - c.Previous).Take(2))
        {
            alerts.Add(new AlertDto($"trend-up-{r.ProductId}", AlertSeverity.Success, "sales", "Satış artışı",
                $"Bu ay {r.Name} satışları önceki ayın aynı dönemine göre %{r.Change:0} arttı ({r.Previous:0} → {r.Current:0} adet).",
                false, $"/products/{r.ProductId}"));
        }

        foreach (var r in changes.Where(c => c.Change <= -35).OrderByDescending(c => c.Previous - c.Current).Take(3))
        {
            alerts.Add(new AlertDto($"trend-down-{r.ProductId}", AlertSeverity.Info, "sales", "Satış düşüşü",
                $"Bu ay {r.Name} satışları önceki ayın aynı dönemine göre %{-r.Change:0} azaldı ({r.Previous:0} → {r.Current:0} adet).",
                false, $"/products/{r.ProductId}"));
        }
    }
}
