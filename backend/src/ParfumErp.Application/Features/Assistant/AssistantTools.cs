using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Assistant;

/// <summary>Asistan araçlarının döndürdüğü tablo (cevapta gösterilir; LLM'e JSON olarak verilir).</summary>
public sealed record ToolTable(IReadOnlyList<string> Columns, IReadOnlyList<IReadOnlyList<string>> Rows);

public sealed record ToolResult(string Summary, ToolTable? Table, string Source, string? Link = null);

/// <summary>
/// Asistanın veritabanına sorabildiği sorular. Her araç gerçek veriden hesaplar ve yetki kontrolü yapar;
/// hem kural tabanlı motor hem (varsa) dil modeli bu araçları kullanır. Veritabanında olmayan bilgi üretilmez.
/// </summary>
public sealed class AssistantTools(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader settings)
{
    public static readonly CultureInfo Tr = Labels.Tr;

    public DateRange ResolvePeriod(string? period)
    {
        var preset = period switch
        {
            "today" => DatePreset.Today,
            "yesterday" => DatePreset.Yesterday,
            "this_week" => DatePreset.ThisWeek,
            "last_week" => DatePreset.LastWeek,
            "last_month" => DatePreset.LastMonth,
            "last_30_days" => DatePreset.Last30Days,
            "this_year" => DatePreset.ThisYear,
            _ => DatePreset.ThisMonth,
        };
        return DateRange.Resolve(preset, clock.Today);
    }

    public static string PeriodLabel(string? period) => period switch
    {
        "today" => "Bugün",
        "yesterday" => "Dün",
        "this_week" => "Bu hafta",
        "last_week" => "Geçen hafta",
        "last_month" => "Geçen ay",
        "last_30_days" => "Son 30 günde",
        "this_year" => "Bu yıl",
        _ => "Bu ay",
    };

    public async Task<ToolResult> SalesSummaryAsync(string? period, CancellationToken ct)
    {
        Require(Permissions.SalesView, Permissions.ReportsView, Permissions.DashboardView);
        var range = ResolvePeriod(period);
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var rows = await db.Sales.AsNoTracking()
            .Where(s => s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
            .GroupBy(s => s.Channel)
            .Select(g => new
            {
                Channel = g.Key, Count = g.Count(), Grand = g.Sum(s => s.GrandTotal - s.ReturnedAmount),
                Net = g.Sum(s => s.NetTotal - s.ReturnedNetAmount), Units = g.Sum(s => s.Items.Sum(i => i.Quantity - i.ReturnedQuantity)),
            })
            .ToListAsync(ct);

        var total = rows.Sum(r => r.Grand);
        var label = PeriodLabel(period);
        if (rows.Count == 0)
        {
            return new ToolResult($"{label} ({Range(range)}) kayıtlı satış yok.", null, "Satış belgeleri");
        }

        var retail = rows.FirstOrDefault(r => r.Channel == SaleChannel.Retail);
        var wholesale = rows.FirstOrDefault(r => r.Channel == SaleChannel.Wholesale);
        var summary = $"{label} ({Range(range)}) toplam {Labels.Money(total)} satış yapıldı (KDV dahil, iadeler düşülmüş). " +
                      $"Perakende: {Labels.Money(retail?.Grand ?? 0)} ({retail?.Count ?? 0} fiş), " +
                      $"toptan: {Labels.Money(wholesale?.Grand ?? 0)} ({wholesale?.Count ?? 0} sevkiyat). " +
                      $"Toplam {rows.Sum(r => r.Units):0} adet ürün satıldı; KDV hariç net satış {Labels.Money(rows.Sum(r => r.Net))}.";
        return new ToolResult(summary, new ToolTable(["Kanal", "Belge", "Adet", "Ciro (KDV dahil)"],
            rows.Select(r => (IReadOnlyList<string>)[Labels.Channel(r.Channel), r.Count.ToString(Tr), r.Units.ToString("0", Tr), Labels.Money(r.Grand)]).ToList()),
            "Satış belgeleri (PS/TS)", "/reports/sales-summary");
    }

    public async Task<ToolResult> ProfitSummaryAsync(string? period, CancellationToken ct)
    {
        Require(Permissions.CostsView);
        var range = ResolvePeriod(period);
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var row = await db.Sales.AsNoTracking()
            .Where(s => s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
            .GroupBy(_ => 1).OrderBy(g => g.Key)
            .Select(g => new
            {
                Net = g.Sum(s => s.NetTotal - s.ReturnedNetAmount), Cost = g.Sum(s => s.CostTotal - s.ReturnedCost),
            })
            .FirstOrDefaultAsync(ct);
        var net = row?.Net ?? 0;
        var cost = row?.Cost ?? 0;
        var profit = net - cost;
        return new ToolResult(
            $"{PeriodLabel(period)} ({Range(range)}) brüt kâr {Labels.Money(profit)}: net satış {Labels.Money(net)} − satılan malın maliyeti {Labels.Money(cost)}" +
            (net > 0 ? $" (marj %{MarginMath.MarginPercent(net, cost):0.0})." : "."),
            null, "Satış belgeleri ve lot maliyetleri", "/reports/profit");
    }

    public async Task<ToolResult> TopProductsAsync(string? period, bool byProfit, int take, CancellationToken ct)
    {
        Require(Permissions.SalesView, Permissions.ReportsView, Permissions.DashboardView);
        if (byProfit)
        {
            Require(Permissions.CostsView);
        }

        var range = ResolvePeriod(period);
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var q = db.SaleItems.AsNoTracking()
            .Where(i => i.Sale.SaleDate >= from && i.Sale.SaleDate < to && i.Sale.Status != SaleStatus.Cancelled)
            .GroupBy(i => i.ProductVariant.Product.Name + " " + i.ProductVariant.Name)
            .Select(g => new
            {
                Name = g.Key, Qty = g.Sum(i => i.Quantity - i.ReturnedQuantity),
                Revenue = g.Sum(i => i.LineTotal * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
                Profit = g.Sum(i => i.GrossProfit * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
            });
        var rows = byProfit
            ? await q.OrderByDescending(x => x.Profit).Take(Math.Clamp(take, 1, 10)).ToListAsync(ct)
            : await q.OrderByDescending(x => x.Qty).Take(Math.Clamp(take, 1, 10)).ToListAsync(ct);

        if (rows.Count == 0)
        {
            return new ToolResult($"{PeriodLabel(period)} ({Range(range)}) satış kaydı yok.", null, "Satış kalemleri");
        }

        var first = rows[0];
        var summary = byProfit
            ? $"{PeriodLabel(period)} en çok kâr getiren ürün {first.Name}: {Labels.Money(first.Profit)} brüt kâr ({first.Qty:0} adet)."
            : $"{PeriodLabel(period)} en çok satılan ürün {first.Name}: {first.Qty:0} adet, {Labels.Money(first.Revenue)} ciro.";
        var columns = byProfit ? new[] { "Ürün", "Adet", "Brüt kâr" } : ["Ürün", "Adet", "Ciro (KDV dahil)"];
        return new ToolResult(summary, new ToolTable(columns,
                rows.Select(r => (IReadOnlyList<string>)[r.Name, r.Qty.ToString("0", Tr), Labels.Money(byProfit ? r.Profit : r.Revenue)]).ToList()),
            "Satış kalemleri", "/reports/product-sales");
    }

    public async Task<ToolResult> TopDebtorsAsync(bool wholesaleOnly, int take, CancellationToken ct)
    {
        Require(Permissions.AccountsView);
        var today = clock.Today;
        var rows = await db.Accounts.AsNoTracking()
            .Where(a => a.CustomerId != null && a.Balance > 0 && (!wholesaleOnly || a.Customer!.Type == CustomerType.Wholesale))
            .OrderByDescending(a => a.Balance).Take(Math.Clamp(take, 1, 10))
            .Select(a => new
            {
                a.CustomerId, Name = a.Customer!.CompanyName ?? a.Customer.FirstName + " " + a.Customer.LastName, a.Balance,
                Overdue = db.Sales.Where(s => s.CustomerId == a.CustomerId && s.Status != SaleStatus.Cancelled && s.DueDate < today)
                    .Sum(s => (decimal?)(s.GrandTotal - s.PaidAmount)) ?? 0,
            })
            .ToListAsync(ct);
        if (rows.Count == 0)
        {
            return new ToolResult(wholesaleOnly ? "Borcu olan toptan müşteri yok." : "Borcu olan müşteri yok.", null, "Cari hesaplar");
        }

        var first = rows[0];
        return new ToolResult(
            $"En yüksek borç {first.Name} müşterisinde: {Labels.Money(first.Balance)}" +
            (first.Overdue > 0 ? $" (bunun {Labels.Money(first.Overdue)} kısmının vadesi geçmiş)." : " (vadesi geçen tutar yok)."),
            new ToolTable(["Müşteri", "Bakiye", "Vadesi geçen"],
                rows.Select(r => (IReadOnlyList<string>)[r.Name, Labels.Money(r.Balance), Labels.Money(Math.Max(0, r.Overdue))]).ToList()),
            "Cari hesaplar", $"/customers/{first.CustomerId}");
    }

    public async Task<ToolResult> CriticalMaterialsAsync(CancellationToken ct)
    {
        Require(Permissions.MaterialsView, Permissions.StockView);
        var rows = await db.Materials.AsNoTracking().Where(m => !m.IsDeleted && m.IsActive)
            .Select(m => new { m.Name, m.Unit, m.MinStock, Stock = db.StockBalances.Where(b => b.MaterialId == m.Id).Sum(b => (decimal?)b.Quantity) ?? 0 })
            .ToListAsync(ct);
        var critical = rows.Where(r => r.Stock < r.MinStock).OrderBy(r => r.MinStock == 0 ? 1 : r.Stock / r.MinStock).ToList();
        if (critical.Count == 0)
        {
            return new ToolResult("Şu anda kritik seviyede hammadde veya ambalaj yok; tüm malzemeler minimum stoğun üzerinde.", null, "Stok bakiyeleri");
        }

        return new ToolResult(
            $"{critical.Count} malzeme kritik seviyede: " + string.Join(", ", critical.Take(5).Select(c => c.Name)) + (critical.Count > 5 ? "…" : "."),
            new ToolTable(["Malzeme", "Stok", "Minimum"],
                critical.Select(c => (IReadOnlyList<string>)[c.Name, $"{c.Stock:#,0.##} {Labels.Unit(c.Unit)}", $"{c.MinStock:#,0.##} {Labels.Unit(c.Unit)}"]).ToList()),
            "Stok bakiyeleri", "/stock/critical");
    }

    public async Task<ToolResult> ProductInfoAsync(string productName, bool includeCost, CancellationToken ct)
    {
        Require(Permissions.ProductsView, Permissions.PosUse, Permissions.StockView);
        if (includeCost)
        {
            Require(Permissions.CostsView);
        }

        var match = await FindProductAsync(productName, ct);
        if (match is null)
        {
            return new ToolResult($"\"{productName}\" adında bir ürün bulamadım.", null, "Ürün kataloğu");
        }

        var variants = await db.ProductVariants.AsNoTracking().Where(v => v.ProductId == match.Value.Id && !v.IsDeleted)
            .OrderBy(v => v.VolumeMl)
            .Select(v => new
            {
                v.Id, v.Name, v.Sku, v.RetailPrice, v.WholesalePrice, v.UnitCost, v.VatRate,
                Stock = db.StockBalances.Where(b => b.ProductVariantId == v.Id).Sum(b => (decimal?)b.Quantity) ?? 0,
            })
            .ToListAsync(ct);

        var sb = new StringBuilder();
        foreach (var v in variants)
        {
            sb.Append($"{match.Value.Name} {v.Name} ({v.Sku}): stok {v.Stock:0} adet, perakende {Labels.Money(v.RetailPrice)}");
            if (includeCost)
            {
                var net = MarginMath.RemoveVat(v.RetailPrice, v.VatRate);
                sb.Append($", birim maliyet {Labels.Money(v.UnitCost)} (perakende marjı %{MarginMath.MarginPercent(net, v.UnitCost):0.0})");
            }

            sb.Append(". ");
        }

        var columns = includeCost
            ? new[] { "Varyant", "Stok", "Perakende", "Toptan", "Maliyet" }
            : ["Varyant", "Stok", "Perakende", "Toptan"];
        return new ToolResult(sb.ToString().Trim(),
            new ToolTable(columns, variants.Select(v => (IReadOnlyList<string>)(includeCost
                ? [v.Name, v.Stock.ToString("0", Tr), Labels.Money(v.RetailPrice), Labels.Money(v.WholesalePrice), Labels.Money(v.UnitCost)]
                : [v.Name, v.Stock.ToString("0", Tr), Labels.Money(v.RetailPrice), Labels.Money(v.WholesalePrice)])).ToList()),
            includeCost ? "Ürün kartı (ağırlıklı ortalama üretim maliyeti)" : "Ürün kartı ve stok bakiyeleri", $"/products/{match.Value.Id}");
    }

    public async Task<ToolResult> CustomerBalanceAsync(string customerName, CancellationToken ct)
    {
        Require(Permissions.AccountsView);
        var customer = await FindCustomerAsync(customerName, ct);
        if (customer is null)
        {
            return new ToolResult($"\"{customerName}\" adında bir müşteri bulamadım.", null, "Müşteri kartları");
        }

        var today = clock.Today;
        var balance = await db.Accounts.Where(a => a.CustomerId == customer.Value.Id).Select(a => (decimal?)a.Balance).FirstOrDefaultAsync(ct) ?? 0;
        var open = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId == customer.Value.Id && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0)
            .Select(s => new { s.SaleNo, s.DueDate, Remaining = s.GrandTotal - s.PaidAmount })
            .ToListAsync(ct);
        var overdue = open.Where(o => o.DueDate < today).Sum(o => o.Remaining);
        var next = open.Where(o => o.DueDate >= today).OrderBy(o => o.DueDate).FirstOrDefault();
        var summary = $"{customer.Value.Name} cari bakiyesi {Labels.Money(balance)}" +
                      (overdue > 0 ? $"; {Labels.Money(overdue)} vadesi geçmiş" : "") +
                      (next is not null ? $"; en yakın vade {next.DueDate:dd.MM.yyyy} ({Labels.Money(next.Remaining)})." : ".");
        return new ToolResult(summary,
            open.Count == 0 ? null : new ToolTable(["Belge", "Vade", "Kalan"],
                open.OrderBy(o => o.DueDate).Select(o => (IReadOnlyList<string>)[o.SaleNo, o.DueDate?.ToString("dd.MM.yyyy", Tr) ?? "—", Labels.Money(o.Remaining)]).ToList()),
            "Cari hesap ve açık belgeler", $"/customers/{customer.Value.Id}");
    }

    public async Task<ToolResult> OverdueReceivablesAsync(CancellationToken ct)
    {
        Require(Permissions.AccountsView);
        var today = clock.Today;
        var rows = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId != null && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0 && s.DueDate < today)
            .GroupBy(s => s.Customer!.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName)
            .Select(g => new { Name = g.Key, Amount = g.Sum(s => s.GrandTotal - s.PaidAmount), Oldest = g.Min(s => s.DueDate) })
            .OrderByDescending(x => x.Amount)
            .ToListAsync(ct);
        if (rows.Count == 0)
        {
            return new ToolResult("Vadesi geçmiş alacak yok.", null, "Açık satış belgeleri");
        }

        return new ToolResult($"Toplam {Labels.Money(rows.Sum(r => r.Amount))} vadesi geçmiş alacak var ({rows.Count} müşteri). En büyüğü {rows[0].Name}: {Labels.Money(rows[0].Amount)}.",
            new ToolTable(["Müşteri", "Tutar", "Gecikme"],
                rows.Select(r => (IReadOnlyList<string>)[r.Name, Labels.Money(r.Amount), $"{today.DayNumber - r.Oldest!.Value.DayNumber} gün"]).ToList()),
            "Açık satış belgeleri", "/reports/receivables");
    }

    public async Task<ToolResult> PendingOrdersAsync(CancellationToken ct)
    {
        Require(Permissions.WholesaleView);
        var rows = await db.WholesaleOrders.AsNoTracking()
            .Where(o => o.Status == WholesaleOrderStatus.Draft || o.Status == WholesaleOrderStatus.Confirmed ||
                        o.Status == WholesaleOrderStatus.Preparing || o.Status == WholesaleOrderStatus.Ready)
            .OrderBy(o => o.OrderDate)
            .Select(o => new { o.OrderNo, Customer = o.Customer.CompanyName ?? o.Customer.LastName, o.Status, o.GrandTotal })
            .ToListAsync(ct);
        if (rows.Count == 0)
        {
            return new ToolResult("Bekleyen toptan sipariş yok.", null, "Toptan siparişler");
        }

        return new ToolResult($"{rows.Count} bekleyen toptan sipariş var, toplam {Labels.Money(rows.Sum(r => r.GrandTotal))}.",
            new ToolTable(["Sipariş", "Müşteri", "Durum", "Tutar"],
                rows.Select(r => (IReadOnlyList<string>)[r.OrderNo, r.Customer ?? "", Labels.OrderStatus(r.Status), Labels.Money(r.GrandTotal)]).ToList()),
            "Toptan siparişler", "/orders");
    }

    public async Task<ToolResult> ProductionSummaryAsync(string? period, CancellationToken ct)
    {
        Require(Permissions.ProductionView);
        var range = ResolvePeriod(period);
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var rows = await db.ProductionBatches.AsNoTracking().Where(b => b.ProductionDate >= from && b.ProductionDate < to)
            .GroupBy(b => b.ProductVariant.Product.Name + " " + b.ProductVariant.Name)
            .Select(g => new { Name = g.Key, Qty = g.Sum(b => b.Quantity), Batches = g.Count() })
            .OrderByDescending(x => x.Qty)
            .ToListAsync(ct);
        if (rows.Count == 0)
        {
            return new ToolResult($"{PeriodLabel(period)} ({Range(range)}) tamamlanan üretim yok.", null, "Üretim partileri");
        }

        return new ToolResult($"{PeriodLabel(period)} {rows.Sum(r => r.Batches)} partide toplam {rows.Sum(r => r.Qty):0} adet üretildi; en çok {rows[0].Name} ({rows[0].Qty:0} adet).",
            new ToolTable(["Ürün", "Parti", "Adet"], rows.Select(r => (IReadOnlyList<string>)[r.Name, r.Batches.ToString(Tr), r.Qty.ToString("0", Tr)]).ToList()),
            "Üretim partileri (PRF)", "/production/batches");
    }

    public async Task<ToolResult> LowStockProductsAsync(CancellationToken ct)
    {
        Require(Permissions.StockView, Permissions.ProductsView);
        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var since = clock.UtcNow.AddDays(-window);
        var rows = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && v.IsActive)
            .Select(v => new
            {
                Name = v.Product.Name + " " + v.Name, v.MinStock,
                Stock = db.StockBalances.Where(b => b.ProductVariantId == v.Id).Sum(b => (decimal?)b.Quantity) ?? 0,
                Sold = -(db.StockMovements.Where(m => m.ProductVariantId == v.Id && m.CreatedAt >= since &&
                                                      (m.Type == StockMovementType.RetailSale || m.Type == StockMovementType.WholesaleSale))
                    .Sum(m => (decimal?)m.Quantity) ?? 0),
            })
            .ToListAsync(ct);
        var low = rows.Select(r => new { r.Name, r.Stock, r.MinStock, Cover = StockForecast.DaysOfCover(r.Stock, StockForecast.AverageDaily(r.Sold, window)) })
            .Where(r => r.Stock < r.MinStock || r.Cover < 14).OrderBy(r => r.Cover ?? 0).ToList();
        if (low.Count == 0)
        {
            return new ToolResult("Stok seviyesi düşük ürün yok.", null, "Stok bakiyeleri");
        }

        return new ToolResult($"{low.Count} ürünün stoğu düşük veya 14 günden az yetecek (tahmin, son {window} günün satış hızına göre).",
            new ToolTable(["Ürün", "Stok", "Min.", "Tahmini gün"],
                low.Select(r => (IReadOnlyList<string>)[r.Name, r.Stock.ToString("0", Tr), r.MinStock.ToString("0", Tr), r.Cover?.ToString("0", Tr) ?? "—"]).ToList()),
            "Stok bakiyeleri ve satış hareketleri", "/stock/critical");
    }

    // ---------------- Yardımcılar ----------------

    public async Task<(int Id, string Name)?> FindProductAsync(string text, CancellationToken ct)
    {
        var products = await db.Products.AsNoTracking().Where(p => !p.IsDeleted).Select(p => new { p.Id, p.Name }).ToListAsync(ct);
        var normalized = Normalize(text);
        var hit = products.Where(p => normalized.Contains(Normalize(p.Name))).MaxBy(p => p.Name.Length)
                  ?? products.FirstOrDefault(p => Normalize(p.Name).Contains(normalized) && normalized.Length >= 3);
        return hit is null ? null : (hit.Id, hit.Name);
    }

    public async Task<(int Id, string Name)?> FindCustomerAsync(string text, CancellationToken ct)
    {
        var customers = await db.Customers.AsNoTracking().Where(c => !c.IsDeleted)
            .Select(c => new { c.Id, Name = c.CompanyName ?? c.FirstName + " " + c.LastName }).ToListAsync(ct);
        var normalized = Normalize(text);
        var hit = customers.Where(c => normalized.Contains(Normalize(c.Name))).MaxBy(c => c.Name.Length)
                  ?? customers.Where(c =>
                  {
                      var key = Normalize(c.Name).Split(' ', StringSplitOptions.RemoveEmptyEntries).Take(2);
                      var phrase = string.Join(' ', key);
                      return phrase.Length >= 5 && normalized.Contains(phrase);
                  }).MaxBy(c => c.Name.Length);
        return hit is null ? null : (hit.Id, hit.Name);
    }

    /// <summary>Türkçe karakterleri sadeleştirir: "Ocean Blue'nun maliyeti" → "ocean blue nun maliyeti".</summary>
    public static string Normalize(string text)
    {
        var lower = text.ToLower(Tr);
        var sb = new StringBuilder(lower.Length);
        foreach (var ch in lower)
        {
            sb.Append(ch switch
            {
                'ı' => 'i', 'İ' => 'i', 'ş' => 's', 'ğ' => 'g', 'ü' => 'u', 'ö' => 'o', 'ç' => 'c', 'â' => 'a', 'î' => 'i', 'û' => 'u',
                _ => char.IsLetterOrDigit(ch) ? ch : ' ',
            });
        }

        return string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    private void Require(params string[] anyOf)
    {
        if (!anyOf.Any(user.HasPermission))
        {
            throw new ForbiddenException("Bu bilgiyi görme yetkiniz yok.");
        }
    }

    private static string Range(DateRange r) =>
        r.From == r.To ? r.From.ToString("dd.MM.yyyy", Tr) : $"{r.From:dd.MM} – {r.To:dd.MM.yyyy}";
}
