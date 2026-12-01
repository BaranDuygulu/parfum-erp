using System.Globalization;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Reports;

public sealed class ReportQuery
{
    public DatePreset Preset { get; set; } = DatePreset.ThisMonth;
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
    /// <summary>day | week | month | year</summary>
    public string? GroupBy { get; set; }
    public SaleChannel? Channel { get; set; }
    public int? CategoryId { get; set; }
    public int? CustomerId { get; set; }
    public int? ProductVariantId { get; set; }
    public int? SupplierId { get; set; }
}

public sealed record ReportDefinitionDto(string Key, string Title, string Group, string Description, IReadOnlyList<string> Filters,
    bool RequiresFinancial);

/// <summary>
/// Raporlar. Her rapor <see cref="ReportTable"/> döner (ekranda tablo + grafik, Excel/PDF dışa aktarım).
/// İadeler orijinal satışın dönemine yazılır (dashboard ile aynı kural). Maliyet/kâr kolonları yalnızca
/// maliyet görme yetkisi olanlara gösterilir.
/// </summary>
public sealed class ReportService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader settings)
{
    public static readonly IReadOnlyList<ReportDefinitionDto> Definitions =
    [
        new("sales-summary", "Satış özeti", "Satış", "Günlük / haftalık / aylık / yıllık ciro, adet ve kâr.", ["date", "groupBy", "channel"], false),
        new("product-sales", "Ürün satışları", "Satış", "Ürün bazında adet, ciro, maliyet ve kâr.", ["date", "channel", "category", "customer"], false),
        new("returns", "İadeler", "Satış", "Dönemdeki iadeler, nedenleri ve iade yöntemi.", ["date", "channel"], false),
        new("channel-split", "Doğrudan / aracı satış ayrımı", "Satış",
            "Ana işletme cirosu: doğrudan perakende, doğrudan toptan ve aracı satıcılar üzerinden (aracının son müşteri cirosu ayrı sütunda, ciroya eklenmez).",
            ["date", "groupBy"], false),
        new("intermediaries", "Aracı satıcı raporu", "Satış",
            "Aracı bazında: ana işletmeden alış (ciro), kâr, aracının son müşteri cirosu, fiyat farkı, tahsilat ve güncel borç.", ["date"], true),
        new("card-payments", "Kart ödemeleri", "Finans", "Kasada alınan kart ödemeleri, onay türü (manuel / terminal) ve bekleyen kart iadeleri.", ["date"], true),
        new("profit", "Kâr raporu", "Kâr", "Dönemsel net satış, satılan malın maliyeti, brüt kâr, giderler ve faaliyet kârı.", ["date", "groupBy"], true),
        new("profit-by-sale", "Belge bazlı kâr", "Kâr", "Her satış belgesinin (fiş / sevkiyat) kârı ve marjı.", ["date", "channel", "customer"], true),
        new("cost-changes", "Maliyet değişimleri", "Kâr", "Ürün ve malzeme maliyet değişimleri (eski → yeni, %).", ["date"], true),
        new("stock-valuation", "Stok değerleme", "Stok", "Güncel stok miktarları, değeri ve tahmini stok süresi.", ["category"], false),
        new("material-consumption", "Hammadde tüketimi", "Stok", "Üretimde tüketilen hammadde ve ambalajlar.", ["date"], false),
        new("production", "Üretim raporu", "Üretim", "Dönemde üretilen partiler, fire ve birim maliyet.", ["date", "product"], false),
        new("customers", "Müşteri raporu", "Müşteri", "Müşteri bazında ciro, sipariş, bakiye ve vadesi geçen tutar.", ["date"], true),
        new("receivables", "Alacak yaşlandırma", "Müşteri", "Müşteri alacaklarının vade gününe göre dağılımı.", [], true),
        new("suppliers", "Tedarikçi raporu", "Tedarikçi", "Tedarikçi bazında alış, ödeme ve bakiye.", ["date"], true),
        new("collections", "Tahsilat raporu", "Finans", "Dönemdeki tahsilatlar ve ödeme yöntemi dağılımı.", ["date", "customer"], true),
    ];

    /// <summary>Kullanıcının açabileceği raporlar (RunAsync ile aynı yetki kuralı: listede görünen rapor açılır).</summary>
    public IReadOnlyList<ReportDefinitionDto> List() =>
        Definitions.Where(d => user.HasPermission(d.RequiresFinancial ? Permissions.ReportsFinancial : Permissions.ReportsView)).ToList();

    /// <summary>Grafiğinin ana değeri maliyet olan raporlar: maliyet yetkisi yoksa grafik hiç gönderilmez.</summary>
    private static readonly HashSet<string> CostChartReports = ["stock-valuation", "material-consumption", "profit", "cost-changes"];

    public async Task<ReportTable> RunAsync(string key, ReportQuery query, CancellationToken ct)
    {
        var def = Definitions.FirstOrDefault(d => d.Key == key) ?? throw new NotFoundException($"\"{key}\" adında bir rapor yok.");
        user.Require(def.RequiresFinancial ? Permissions.ReportsFinancial : Permissions.ReportsView);
        var range = DateRange.Resolve(query.Preset, clock.Today, query.From, query.To);
        var subtitle = $"{range.From:dd.MM.yyyy} – {range.To:dd.MM.yyyy}";

        var table = key switch
        {
            "sales-summary" => await SalesSummaryAsync(query, range, subtitle, ct),
            "product-sales" => await ProductSalesAsync(query, range, subtitle, ct),
            "returns" => await ReturnsAsync(query, range, subtitle, ct),
            "channel-split" => await ChannelSplitAsync(query, range, subtitle, ct),
            "intermediaries" => await IntermediariesAsync(range, subtitle, ct),
            "card-payments" => await CardPaymentsAsync(range, subtitle, ct),
            "profit" => await ProfitAsync(query, range, subtitle, ct),
            "profit-by-sale" => await ProfitBySaleAsync(query, range, subtitle, ct),
            "cost-changes" => await CostChangesAsync(range, subtitle, ct),
            "stock-valuation" => await StockValuationAsync(query, ct),
            "material-consumption" => await MaterialConsumptionAsync(range, subtitle, ct),
            "production" => await ProductionAsync(query, range, subtitle, ct),
            "customers" => await CustomersAsync(range, subtitle, ct),
            "receivables" => await ReceivablesAsync(ct),
            "suppliers" => await SuppliersAsync(range, subtitle, ct),
            "collections" => await CollectionsAsync(query, range, subtitle, ct),
            _ => throw new NotFoundException($"\"{key}\" adında bir rapor yok."),
        };

        return StripCosts(table);
    }

    /// <summary>Maliyet görme yetkisi yoksa maliyet/kâr/marj kolonlarını kaldırır.</summary>
    private ReportTable StripCosts(ReportTable table)
    {
        if (user.CanSeeCosts())
        {
            return table;
        }

        string[] costKeys =
        [
            "cost", "profit", "margin", "unitCost", "value", "totalCost", "cogs", "grossProfit", "operatingProfit", "oldCost", "newCost",
            "directProfit", "intermediaryProfit",
        ];
        var columns = table.Columns.Where(c => !costKeys.Contains(c.Key)).ToList();
        var keep = columns.Select(c => c.Key).ToHashSet();
        var rows = table.Rows.Select(r => r.Where(kv => keep.Contains(kv.Key)).ToDictionary(kv => kv.Key, kv => kv.Value)).ToList();
        var totals = table.Totals?.Where(kv => keep.Contains(kv.Key)).ToDictionary(kv => kv.Key, kv => kv.Value);
        // İkinci seri (kâr) her raporda maliyet türevidir; ana değeri maliyet olan grafikler tamamen kaldırılır.
        var chart = CostChartReports.Contains(table.Key) ? null : table.Chart?.Select(p => p with { Value2 = null }).ToList();
        return table with { Columns = columns, Rows = rows, Totals = totals, Chart = chart };
    }

    private IQueryable<Domain.Sales.Sale> SalesIn(DateRange range, ReportQuery query)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var q = db.Sales.AsNoTracking().Where(s => s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled);
        if (query.Channel is { } channel)
        {
            q = q.Where(s => s.Channel == channel);
        }

        if (query.CustomerId is { } customerId)
        {
            q = q.Where(s => s.CustomerId == customerId);
        }

        return q;
    }

    private static string PeriodKey(DateTime local, string groupBy) => groupBy switch
    {
        "year" => local.Year.ToString(CultureInfo.InvariantCulture),
        "month" => $"{local.Year}-{local.Month:D2}",
        "week" => $"{ISOWeek.GetYear(local)}-H{ISOWeek.GetWeekOfYear(local):D2}",
        _ => local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
    };

    private static string PeriodLabel(string key, string groupBy) => groupBy switch
    {
        "month" => DateTime.ParseExact(key + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture).ToString("MMMM yyyy", Labels.Tr),
        "day" => DateTime.ParseExact(key, "yyyy-MM-dd", CultureInfo.InvariantCulture).ToString("dd.MM.yyyy ddd", Labels.Tr),
        "week" => key.Replace("-H", ". yıl ") + ". hafta",
        _ => key,
    };

    private static string DefaultGroup(DateRange range) => range.Days <= 31 ? "day" : range.Days <= 120 ? "week" : "month";

    private async Task<ReportTable> SalesSummaryAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var groupBy = query.GroupBy ?? DefaultGroup(range);
        var offset = clock.OffsetHours;
        var raw = await SalesIn(range, query)
            .Select(s => new
            {
                Local = s.SaleDate.AddHours(offset), s.Channel, Grand = s.GrandTotal - s.ReturnedAmount, Net = s.NetTotal - s.ReturnedNetAmount,
                Vat = s.VatTotal - (s.ReturnedAmount - s.ReturnedNetAmount), Returns = s.ReturnedAmount,
                Cost = s.CostTotal - s.ReturnedCost, Profit = s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost,
                Units = s.Items.Sum(i => i.Quantity - i.ReturnedQuantity),
            })
            .ToListAsync(ct);

        var rows = raw.GroupBy(r => PeriodKey(r.Local, groupBy)).OrderBy(g => g.Key).Select(g => new Dictionary<string, object?>
        {
            ["period"] = PeriodLabel(g.Key, groupBy),
            ["count"] = g.Count(),
            ["units"] = g.Sum(x => x.Units),
            ["retail"] = g.Where(x => x.Channel == SaleChannel.Retail).Sum(x => x.Grand),
            ["wholesale"] = g.Where(x => x.Channel == SaleChannel.Wholesale).Sum(x => x.Grand),
            ["grand"] = g.Sum(x => x.Grand),
            ["net"] = g.Sum(x => x.Net),
            ["vat"] = g.Sum(x => x.Vat),
            ["returns"] = g.Sum(x => x.Returns),
            ["cost"] = g.Sum(x => x.Cost),
            ["profit"] = g.Sum(x => x.Profit),
            ["margin"] = MarginMath.MarginPercent(g.Sum(x => x.Net), g.Sum(x => x.Cost)),
        }).ToList();

        var columns = new List<ReportColumn>
        {
            new("period", "Dönem"), new("count", "Belge", ReportColumnType.Number, true), new("units", "Adet", ReportColumnType.Number, true),
            new("retail", "Perakende (KDV dahil)", ReportColumnType.Money, true), new("wholesale", "Toptan (KDV dahil)", ReportColumnType.Money, true),
            new("grand", "Ciro (KDV dahil)", ReportColumnType.Money, true), new("net", "Net satış", ReportColumnType.Money, true), new("vat", "KDV", ReportColumnType.Money, true),
            new("returns", "İade", ReportColumnType.Money, true), new("cost", "Maliyet", ReportColumnType.Money, true), new("profit", "Brüt kâr", ReportColumnType.Money, true),
            new("margin", "Marj", ReportColumnType.Percent),
        };
        var totals = ReportTableExtensions.ComputeTotals(columns, rows, "period");
        totals["margin"] = MarginMath.MarginPercent((decimal)totals["net"]!, (decimal)totals["cost"]!);
        var title = query.Channel switch
        {
            SaleChannel.Retail => "Perakende satış özeti",
            SaleChannel.Wholesale => "Toptan satış özeti",
            _ => "Satış özeti",
        };
        return new ReportTable("sales-summary", title, subtitle, columns, rows, totals,
            rows.Select(r => new ReportChartPoint((string)r["period"]!, (decimal)r["grand"]!, (decimal)r["profit"]!)).ToList(),
            ["İadeler orijinal satışın dönemine yazılmıştır."]);
    }

    /// <summary>
    /// Ana işletme cirosunun kanallara ayrımı (KDV hariç net, iadeler düşülmüş). Aracı kanalı: müşterisi bir aracı satıcının carisi olan
    /// satışlar (portal satışları ve aracıya yapılan diğer toptan sevkiyatlar). Aracının son müşteriye sattığı tutar ve fiyat farkı
    /// yalnız bilgi sütunudur; ana işletme cirosuna eklenmez.
    /// </summary>
    private async Task<ReportTable> ChannelSplitAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var groupBy = query.GroupBy ?? DefaultGroup(range);
        var offset = clock.OffsetHours;
        var intermediaryCustomers = db.Intermediaries.Select(i => i.CustomerId);
        var raw = await SalesIn(range, new ReportQuery())
            .Select(s => new
            {
                Local = s.SaleDate.AddHours(offset), s.Channel,
                ViaIntermediary = s.CustomerId != null && intermediaryCustomers.Contains(s.CustomerId.Value),
                Net = s.NetTotal - s.ReturnedNetAmount, Profit = s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost,
            })
            .ToListAsync(ct);
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var endSales = await db.IntermediarySales.AsNoTracking()
            .Where(s => s.Status == Domain.Intermediaries.IntermediarySaleStatus.Completed && s.SaleDate >= from && s.SaleDate < to)
            .Select(s => new { Local = s.SaleDate.AddHours(offset), s.EndTotal, s.Margin })
            .ToListAsync(ct);

        var keys = raw.Select(r => PeriodKey(r.Local, groupBy)).Concat(endSales.Select(e => PeriodKey(e.Local, groupBy))).Distinct().OrderBy(k => k);
        var rows = keys.Select(k =>
        {
            var g = raw.Where(r => PeriodKey(r.Local, groupBy) == k).ToList();
            var e = endSales.Where(x => PeriodKey(x.Local, groupBy) == k).ToList();
            var direct = g.Where(x => !x.ViaIntermediary).ToList();
            var via = g.Where(x => x.ViaIntermediary).ToList();
            return new Dictionary<string, object?>
            {
                ["period"] = PeriodLabel(k, groupBy),
                ["directRetail"] = direct.Where(x => x.Channel == SaleChannel.Retail).Sum(x => x.Net),
                ["directWholesale"] = direct.Where(x => x.Channel == SaleChannel.Wholesale).Sum(x => x.Net),
                ["intermediary"] = via.Sum(x => x.Net),
                ["net"] = g.Sum(x => x.Net),
                ["directProfit"] = direct.Sum(x => x.Profit),
                ["intermediaryProfit"] = via.Sum(x => x.Profit),
                ["profit"] = g.Sum(x => x.Profit),
                ["endTurnover"] = e.Sum(x => x.EndTotal),
                ["endMargin"] = e.Sum(x => x.Margin),
            };
        }).ToList();

        var columns = new List<ReportColumn>
        {
            new("period", "Dönem"),
            new("directRetail", "Doğrudan perakende", ReportColumnType.Money, true),
            new("directWholesale", "Doğrudan toptan", ReportColumnType.Money, true),
            new("intermediary", "Aracı üzerinden", ReportColumnType.Money, true),
            new("net", "Ana işletme net satış", ReportColumnType.Money, true),
            new("directProfit", "Doğrudan brüt kâr", ReportColumnType.Money, true),
            new("intermediaryProfit", "Aracı kanalı brüt kâr", ReportColumnType.Money, true),
            new("profit", "Toplam brüt kâr", ReportColumnType.Money, true),
            new("endTurnover", "Aracı son müşteri cirosu*", ReportColumnType.Money, true),
            new("endMargin", "Aracı fiyat farkı*", ReportColumnType.Money, true),
        };
        return new ReportTable("channel-split", "Doğrudan / aracı satış ayrımı", subtitle, columns, rows,
            ReportTableExtensions.ComputeTotals(columns, rows, "period"),
            rows.Select(r => new ReportChartPoint((string)r["period"]!, (decimal)r["net"]!, (decimal)r["intermediary"]!)).ToList(),
            [
                "Tutarlar KDV hariç net satıştır; iadeler düşülmüştür.",
                "Aracı üzerinden: müşterisi aracı satıcı carisi olan satışlar. Ana işletmenin cirosu aracıya satış fiyatıdır.",
                "* Aracının son müşteri cirosu ve fiyat farkı aracıya aittir; ana işletme cirosuna ve kârına eklenmez. Fiyat farkı, aracının son müşteri fiyatı ile ana işletmeden alış fiyatı arasındaki farktır (KDV politikası kesinleşmeden hesap mantığı değiştirilmemiştir).",
            ]);
    }

    private async Task<ReportTable> IntermediariesAsync(DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var raw = await db.Intermediaries.AsNoTracking()
            .Select(i => new
            {
                i.Name, i.IsActive,
                Purchases = db.Sales.Where(s => s.CustomerId == i.CustomerId && s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
                    .Sum(s => (decimal?)(s.NetTotal - s.ReturnedNetAmount)) ?? 0,
                PurchasesGross = db.Sales.Where(s => s.CustomerId == i.CustomerId && s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
                    .Sum(s => (decimal?)(s.GrandTotal - s.ReturnedAmount)) ?? 0,
                Profit = db.Sales.Where(s => s.CustomerId == i.CustomerId && s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
                    .Sum(s => (decimal?)(s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost)) ?? 0,
                EndCount = db.IntermediarySales.Count(s => s.IntermediaryId == i.Id && s.Status == Domain.Intermediaries.IntermediarySaleStatus.Completed &&
                                                          s.SaleDate >= from && s.SaleDate < to),
                End = db.IntermediarySales.Where(s => s.IntermediaryId == i.Id && s.Status == Domain.Intermediaries.IntermediarySaleStatus.Completed &&
                                                      s.SaleDate >= from && s.SaleDate < to).Sum(s => (decimal?)s.EndTotal) ?? 0,
                Margin = db.IntermediarySales.Where(s => s.IntermediaryId == i.Id && s.Status == Domain.Intermediaries.IntermediarySaleStatus.Completed &&
                                                         s.SaleDate >= from && s.SaleDate < to).Sum(s => (decimal?)s.Margin) ?? 0,
                Collected = db.IntermediaryCollections.Where(c => c.IntermediaryId == i.Id && c.CollectedAt >= from && c.CollectedAt < to)
                    .Sum(c => (decimal?)c.Amount) ?? 0,
                Balance = db.Accounts.Where(a => a.CustomerId == i.CustomerId).Select(a => (decimal?)a.Balance).FirstOrDefault() ?? 0,
            })
            .OrderByDescending(x => x.Purchases)
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["name"] = r.IsActive ? r.Name : r.Name + " (pasif)", ["count"] = r.EndCount, ["purchases"] = r.Purchases, ["purchasesGross"] = r.PurchasesGross,
            ["profit"] = r.Profit, ["endTurnover"] = r.End, ["endMargin"] = r.Margin, ["collected"] = r.Collected, ["balance"] = r.Balance,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("name", "Aracı"), new("count", "Son müşteri satışı", ReportColumnType.Number, true),
            new("purchases", "Ana işletmeden alış (KDV hariç)", ReportColumnType.Money, true),
            new("purchasesGross", "Alış (KDV dahil, borç)", ReportColumnType.Money, true),
            new("profit", "Ana işletme brüt kârı", ReportColumnType.Money, true),
            new("endTurnover", "Aracı son müşteri cirosu*", ReportColumnType.Money, true), new("endMargin", "Aracı fiyat farkı*", ReportColumnType.Money, true),
            new("collected", "Aracının tahsilatı*", ReportColumnType.Money, true), new("balance", "Ana işletmeye güncel borç", ReportColumnType.Money, true),
        };
        return new ReportTable("intermediaries", "Aracı satıcı raporu", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "name"),
            rows.Select(r => new ReportChartPoint((string)r["name"]!, (decimal)r["purchases"]!, (decimal)r["endTurnover"]!)).ToList(),
            [
                "Ana işletmeden alış = aracıya yapılan toptan satışlar (ana işletmenin cirosu).",
                "* Aracının son müşteri cirosu, fiyat farkı ve son müşteriden tahsilatı aracıya aittir; ana işletme rakamlarına eklenmez.",
                "Güncel borç dönemden bağımsızdır (bugünkü cari bakiye).",
            ]);
    }

    private async Task<ReportTable> CardPaymentsAsync(DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var raw = await db.CardPaymentTransactions.AsNoTracking()
            .Where(t => t.CreatedAt >= from && t.CreatedAt < to)
            .OrderBy(t => t.CreatedAt)
            .Select(t => new { t.CreatedAt, SaleNo = t.Sale != null ? t.Sale.SaleNo : null, t.Mode, t.Status, t.Amount, t.AuthCode, t.Provider, t.RefundReference })
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["date"] = clock.ToLocal(r.CreatedAt), ["saleNo"] = r.SaleNo, ["mode"] = r.Mode == Domain.Sales.CardPaymentMode.Manual ? "Manuel onay" : "Terminal",
            ["status"] = Sales.CardPaymentService.StatusLabel(r.Status), ["authCode"] = r.AuthCode, ["refund"] = r.RefundReference,
            ["amount"] = r.Amount,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("date", "Tarih", ReportColumnType.DateTime), new("saleNo", "Satış"), new("mode", "Onay türü"), new("status", "Durum"),
            new("authCode", "Slip / onay no"), new("refund", "İade slip"), new("amount", "Tutar", ReportColumnType.Money, true),
        };
        return new ReportTable("card-payments", "Kart ödemeleri", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "date"),
            raw.GroupBy(r => Sales.CardPaymentService.StatusLabel(r.Status)).Select(g => new ReportChartPoint(g.Key, g.Sum(x => x.Amount))).ToList(),
            [
                "Banka POS cihazı programa bağlı değilse kayıtlar kasiyerin \"cihazda onaylandı\" işaretine dayanır; banka ekstresiyle karşılaştırın.",
                "\"İade bekliyor\" kayıtları: iade banka POS cihazından yapılıp Kart İşlemleri ekranında işaretlenmelidir.",
            ]);
    }

    private async Task<ReportTable> ProductSalesAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var sales = SalesIn(range, query);
        var items = db.SaleItems.AsNoTracking().Where(i => sales.Any(s => s.Id == i.SaleId));
        if (query.CategoryId is { } categoryId)
        {
            items = items.Where(i => i.ProductVariant.Product.CategoryId == categoryId);
        }

        var raw = await items.GroupBy(i => new
            {
                i.ProductVariantId, i.ProductVariant.Sku, Name = i.ProductVariant.Product.Name + " " + i.ProductVariant.Name,
                Category = i.ProductVariant.Product.Category != null ? i.ProductVariant.Product.Category.Name : null,
            })
            .Select(g => new
            {
                g.Key.Sku, g.Key.Name, g.Key.Category,
                Units = g.Sum(i => i.Quantity - i.ReturnedQuantity),
                Gifts = g.Where(i => i.IsGift).Sum(i => i.Quantity),
                Net = g.Sum(i => i.NetAmount * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
                Grand = g.Sum(i => i.LineTotal * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
                Cost = g.Sum(i => i.CostTotal * (i.Quantity - i.ReturnedQuantity) / i.Quantity),
            })
            .OrderByDescending(x => x.Net)
            .ToListAsync(ct);

        var totalNet = raw.Sum(r => r.Net);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["sku"] = r.Sku, ["product"] = r.Name, ["category"] = r.Category, ["units"] = r.Units, ["gifts"] = r.Gifts,
            ["grand"] = Money.Round(r.Grand), ["net"] = Money.Round(r.Net), ["cost"] = Money.Round(r.Cost),
            ["profit"] = Money.Round(r.Net - r.Cost), ["margin"] = MarginMath.MarginPercent(r.Net, r.Cost),
            ["share"] = totalNet == 0 ? 0 : Math.Round(r.Net / totalNet * 100, 1),
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("sku", "SKU"), new("product", "Ürün"), new("category", "Kategori"), new("units", "Adet", ReportColumnType.Number, true),
            new("gifts", "Hediye", ReportColumnType.Number, true), new("grand", "Ciro (KDV dahil)", ReportColumnType.Money, true), new("net", "Net satış", ReportColumnType.Money, true),
            new("cost", "Maliyet", ReportColumnType.Money, true), new("profit", "Brüt kâr", ReportColumnType.Money, true), new("margin", "Marj", ReportColumnType.Percent),
            new("share", "Pay", ReportColumnType.Percent),
        };
        var totals = ReportTableExtensions.ComputeTotals(columns, rows, "product");
        totals["margin"] = MarginMath.MarginPercent((decimal)totals["net"]!, (decimal)totals["cost"]!);
        return new ReportTable("product-sales", "Ürün satışları", subtitle, columns, rows, totals,
            rows.Take(10).Select(r => new ReportChartPoint((string)r["product"]!, (decimal)r["net"]!, (decimal)r["profit"]!)).ToList());
    }

    private async Task<ReportTable> ReturnsAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var q = db.Returns.AsNoTracking().Where(r => r.ReturnDate >= from && r.ReturnDate < to);
        if (query.Channel is { } channel)
        {
            q = q.Where(r => r.Sale.Channel == channel);
        }

        var raw = await q.OrderBy(r => r.ReturnDate)
            .Select(r => new
            {
                r.ReturnNo, r.ReturnDate, r.Sale.SaleNo, r.Sale.Channel,
                Customer = r.Customer != null ? r.Customer.CompanyName ?? r.Customer.FirstName + " " + r.Customer.LastName : "Genel Müşteri",
                Units = r.Items.Sum(i => i.Quantity), r.GrandTotal, r.RefundMethod, r.Reason, r.DamagedCost,
            })
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["returnNo"] = r.ReturnNo, ["date"] = clock.ToLocal(r.ReturnDate), ["saleNo"] = r.SaleNo, ["channel"] = Labels.Channel(r.Channel),
            ["customer"] = r.Customer, ["units"] = r.Units, ["amount"] = r.GrandTotal, ["method"] = Labels.PaymentMethod(r.RefundMethod),
            ["reason"] = r.Reason, ["cost"] = r.DamagedCost,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("returnNo", "İade no"), new("date", "Tarih", ReportColumnType.DateTime), new("saleNo", "Satış"), new("channel", "Kanal"),
            new("customer", "Müşteri"), new("units", "Adet", ReportColumnType.Number, true), new("amount", "Tutar", ReportColumnType.Money, true), new("method", "İade yöntemi"),
            new("reason", "Neden"), new("cost", "Hasarlı maliyet", ReportColumnType.Money, true),
        };
        return new ReportTable("returns", "İadeler", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "returnNo"),
            raw.GroupBy(r => r.Reason).Select(g => new ReportChartPoint(g.Key, g.Sum(x => x.GrandTotal))).ToList());
    }

    private async Task<ReportTable> ProfitAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var groupBy = query.GroupBy ?? DefaultGroup(range);
        var offset = clock.OffsetHours;
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var sales = await SalesIn(range, query)
            .Select(s => new { Local = s.SaleDate.AddHours(offset), Net = s.NetTotal - s.ReturnedNetAmount, Cost = s.CostTotal - s.ReturnedCost })
            .ToListAsync(ct);
        var expenses = await db.CashTransactions.AsNoTracking()
            .Where(t => t.Category == CashTransactionCategory.Expense && t.TransactionDate >= from && t.TransactionDate < to)
            .Select(t => new { Local = t.TransactionDate.AddHours(offset), Amount = -t.Amount })
            .ToListAsync(ct);
        var samples = await db.StockMovements.AsNoTracking()
            .Where(m => (m.Type == StockMovementType.Sample || m.Type == StockMovementType.Gift || m.Type == StockMovementType.Waste) &&
                        m.CreatedAt >= from && m.CreatedAt < to)
            .Select(m => new { Local = m.CreatedAt.AddHours(offset), Cost = -m.Quantity * m.UnitCost })
            .ToListAsync(ct);

        var keys = sales.Select(s => PeriodKey(s.Local, groupBy)).Concat(expenses.Select(e => PeriodKey(e.Local, groupBy)))
            .Concat(samples.Select(s => PeriodKey(s.Local, groupBy))).Distinct().Order();
        var rows = keys.Select(k =>
        {
            var net = sales.Where(s => PeriodKey(s.Local, groupBy) == k).Sum(s => s.Net);
            var cogs = sales.Where(s => PeriodKey(s.Local, groupBy) == k).Sum(s => s.Cost);
            var exp = expenses.Where(e => PeriodKey(e.Local, groupBy) == k).Sum(e => e.Amount);
            var loss = Money.Round(samples.Where(s => PeriodKey(s.Local, groupBy) == k).Sum(s => s.Cost));
            return new Dictionary<string, object?>
            {
                ["period"] = PeriodLabel(k, groupBy), ["net"] = net, ["cogs"] = cogs, ["grossProfit"] = net - cogs,
                ["margin"] = MarginMath.MarginPercent(net, cogs), ["stockLoss"] = loss, ["expenses"] = exp,
                ["operatingProfit"] = net - cogs - loss - exp,
            };
        }).ToList();

        var columns = new List<ReportColumn>
        {
            new("period", "Dönem"), new("net", "Net satış", ReportColumnType.Money, true), new("cogs", "Satılan malın maliyeti", ReportColumnType.Money, true),
            new("grossProfit", "Brüt kâr", ReportColumnType.Money, true), new("margin", "Brüt marj", ReportColumnType.Percent),
            new("stockLoss", "Fire / numune / hediye", ReportColumnType.Money, true), new("expenses", "Giderler", ReportColumnType.Money, true),
            new("operatingProfit", "Faaliyet kârı", ReportColumnType.Money, true),
        };
        var totals = ReportTableExtensions.ComputeTotals(columns, rows, "period");
        totals["margin"] = MarginMath.MarginPercent((decimal)totals["net"]!, (decimal)totals["cogs"]!);
        return new ReportTable("profit", "Kâr raporu", subtitle, columns, rows, totals,
            rows.Select(r => new ReportChartPoint((string)r["period"]!, (decimal)r["grossProfit"]!, (decimal)r["operatingProfit"]!)).ToList(),
            ["Brüt kâr = net satış (KDV hariç) − satılan malın gerçek lot maliyeti.",
             "Faaliyet kârı = brüt kâr − fire/numune/hediye maliyeti − kasadan girilen giderler."]);
    }

    private async Task<ReportTable> ProfitBySaleAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var raw = await SalesIn(range, query).OrderByDescending(s => s.SaleDate).Take(2000)
            .Select(s => new
            {
                s.SaleNo, s.SaleDate, s.Channel,
                Customer = s.Customer != null ? s.Customer.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName : "Genel Müşteri",
                OrderNo = s.WholesaleOrder != null ? s.WholesaleOrder.OrderNo : null,
                Net = s.NetTotal - s.ReturnedNetAmount, Cost = s.CostTotal - s.ReturnedCost,
            })
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["saleNo"] = r.SaleNo, ["date"] = clock.ToLocal(r.SaleDate), ["channel"] = Labels.Channel(r.Channel), ["customer"] = r.Customer,
            ["orderNo"] = r.OrderNo, ["net"] = r.Net, ["cost"] = r.Cost, ["profit"] = r.Net - r.Cost, ["margin"] = MarginMath.MarginPercent(r.Net, r.Cost),
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("saleNo", "Belge"), new("date", "Tarih", ReportColumnType.DateTime), new("channel", "Kanal"), new("customer", "Müşteri"), new("orderNo", "Sipariş"),
            new("net", "Net satış", ReportColumnType.Money, true), new("cost", "Maliyet", ReportColumnType.Money, true), new("profit", "Brüt kâr", ReportColumnType.Money, true),
            new("margin", "Marj", ReportColumnType.Percent),
        };
        var totals = ReportTableExtensions.ComputeTotals(columns, rows, "saleNo");
        totals["margin"] = MarginMath.MarginPercent((decimal)totals["net"]!, (decimal)totals["cost"]!);
        return new ReportTable("profit-by-sale", "Belge bazlı kâr", subtitle, columns, rows, totals);
    }

    private async Task<ReportTable> CostChangesAsync(DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var raw = await db.CostHistories.AsNoTracking().Where(h => h.CreatedAt >= from && h.CreatedAt < to).OrderByDescending(h => h.CreatedAt)
            .Select(h => new
            {
                h.CreatedAt,
                Item = h.ProductVariant != null ? h.ProductVariant.Product.Name + " " + h.ProductVariant.Name : h.Material!.Name,
                Kind = h.ProductVariantId != null ? "Mamül" : "Malzeme", h.OldCost, h.NewCost, h.ChangePercent, h.Reason, h.DocumentNo,
            })
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["date"] = clock.ToLocal(r.CreatedAt), ["item"] = r.Item, ["kind"] = r.Kind, ["oldCost"] = r.OldCost, ["newCost"] = r.NewCost,
            ["change"] = r.ChangePercent, ["reason"] = r.Reason switch
            {
                CostChangeReason.Purchase => "Satın alma", CostChangeReason.Production => "Üretim", CostChangeReason.Opening => "Açılış",
                _ => "Elle",
            },
            ["documentNo"] = r.DocumentNo,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("date", "Tarih", ReportColumnType.DateTime), new("item", "Kalem"), new("kind", "Tür"), new("oldCost", "Eski maliyet", ReportColumnType.Money),
            new("newCost", "Yeni maliyet", ReportColumnType.Money), new("change", "Değişim", ReportColumnType.Percent), new("reason", "Neden"), new("documentNo", "Belge"),
        };
        return new ReportTable("cost-changes", "Maliyet değişimleri", subtitle, columns, rows);
    }

    private async Task<ReportTable> StockValuationAsync(ReportQuery query, CancellationToken ct)
    {
        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var since = clock.UtcNow.AddDays(-window);
        var lots = await db.StockLots.AsNoTracking().Where(l => l.RemainingQuantity > 0)
            .GroupBy(l => new { l.ProductVariantId, l.MaterialId })
            .Select(g => new { g.Key.ProductVariantId, g.Key.MaterialId, Qty = g.Sum(l => l.RemainingQuantity), Value = g.Sum(l => l.RemainingQuantity * l.UnitCost) })
            .ToListAsync(ct);
        var usage = await db.StockMovements.AsNoTracking()
            .Where(m => m.CreatedAt >= since && (m.Type == StockMovementType.RetailSale || m.Type == StockMovementType.WholesaleSale ||
                                                  m.Type == StockMovementType.ProductionConsumption))
            .GroupBy(m => new { m.ProductVariantId, m.MaterialId })
            .Select(g => new { g.Key.ProductVariantId, g.Key.MaterialId, Qty = -g.Sum(m => m.Quantity) })
            .ToListAsync(ct);

        var variants = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && (query.CategoryId == null || v.Product.CategoryId == query.CategoryId))
            .Select(v => new { v.Id, v.Sku, Name = v.Product.Name + " " + v.Name, Category = v.Product.Category != null ? v.Product.Category.Name : "Mamül", v.MinStock, v.UnitCost })
            .ToListAsync(ct);
        var materials = query.CategoryId is null
            ? await db.Materials.AsNoTracking().Where(m => !m.IsDeleted)
                .Select(m => new { m.Id, m.Code, m.Name, m.Type, m.Unit, m.MinStock, m.UnitCost }).ToListAsync(ct)
            : [];

        var rows = new List<Dictionary<string, object?>>();
        foreach (var v in variants)
        {
            var lot = lots.FirstOrDefault(l => l.ProductVariantId == v.Id);
            var used = usage.FirstOrDefault(u => u.ProductVariantId == v.Id)?.Qty ?? 0;
            var qty = lot?.Qty ?? 0;
            rows.Add(new Dictionary<string, object?>
            {
                ["code"] = v.Sku, ["name"] = v.Name, ["group"] = v.Category, ["quantity"] = qty, ["unit"] = "adet", ["minStock"] = v.MinStock,
                ["unitCost"] = v.UnitCost, ["value"] = Money.Round(lot?.Value ?? 0),
                ["cover"] = StockForecast.DaysOfCover(qty, StockForecast.AverageDaily(used, window)),
            });
        }

        foreach (var m in materials)
        {
            var lot = lots.FirstOrDefault(l => l.MaterialId == m.Id);
            var used = usage.FirstOrDefault(u => u.MaterialId == m.Id)?.Qty ?? 0;
            var qty = lot?.Qty ?? 0;
            rows.Add(new Dictionary<string, object?>
            {
                ["code"] = m.Code, ["name"] = m.Name, ["group"] = Labels.MaterialType(m.Type), ["quantity"] = qty, ["unit"] = Labels.Unit(m.Unit),
                ["minStock"] = m.MinStock, ["unitCost"] = m.UnitCost, ["value"] = Money.Round(lot?.Value ?? 0),
                ["cover"] = StockForecast.DaysOfCover(qty, StockForecast.AverageDaily(used, window)),
            });
        }

        var columns = new List<ReportColumn>
        {
            new("code", "Kod"), new("name", "Kalem"), new("group", "Grup"), new("quantity", "Miktar", ReportColumnType.Number), new("unit", "Birim"),
            new("minStock", "Min. stok", ReportColumnType.Number), new("unitCost", "Birim maliyet", ReportColumnType.Money), new("value", "Stok değeri", ReportColumnType.Money, true),
            new("cover", "Tahmini gün", ReportColumnType.Number),
        };
        return new ReportTable("stock-valuation", "Stok değerleme", $"{clock.Today:dd.MM.yyyy} itibarıyla", columns, rows,
            ReportTableExtensions.ComputeTotals(columns, rows, "name"),
            rows.GroupBy(r => (string)r["group"]!).Select(g => new ReportChartPoint(g.Key, g.Sum(r => (decimal)r["value"]!))).OrderByDescending(p => p.Value).ToList(),
            ["Tahmini gün: son " + window + " günün satış/tüketim hızına göre tahmindir, kesin değildir."]);
    }

    private async Task<ReportTable> MaterialConsumptionAsync(DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var raw = await db.ProductionConsumptions.AsNoTracking()
            .Where(c => c.ProductionBatch.ProductionDate >= from && c.ProductionBatch.ProductionDate < to)
            .GroupBy(c => new { c.MaterialId, c.Material.Code, c.Material.Name, c.Material.Type, c.Material.Unit })
            .Select(g => new
            {
                g.Key.Code, g.Key.Name, g.Key.Type, g.Key.Unit, Qty = g.Sum(c => c.Quantity), Cost = g.Sum(c => c.TotalCost),
                Batches = g.Select(c => c.ProductionBatchId).Distinct().Count(),
            })
            .OrderByDescending(x => x.Cost)
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["code"] = r.Code, ["name"] = r.Name, ["type"] = Labels.MaterialType(r.Type), ["quantity"] = r.Qty, ["unit"] = Labels.Unit(r.Unit),
            ["batches"] = r.Batches, ["cost"] = r.Cost, ["unitCost"] = r.Qty == 0 ? 0 : Money.RoundCost(r.Cost / r.Qty),
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("code", "Kod"), new("name", "Malzeme"), new("type", "Tür"), new("quantity", "Tüketim", ReportColumnType.Number), new("unit", "Birim"),
            new("batches", "Parti", ReportColumnType.Number), new("unitCost", "Ort. birim maliyet", ReportColumnType.Money), new("cost", "Maliyet", ReportColumnType.Money, true),
        };
        return new ReportTable("material-consumption", "Hammadde tüketimi", subtitle, columns, rows,
            ReportTableExtensions.ComputeTotals(columns, rows, "name"),
            rows.Take(10).Select(r => new ReportChartPoint((string)r["name"]!, (decimal)r["cost"]!)).ToList());
    }

    private async Task<ReportTable> ProductionAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var q = db.ProductionBatches.AsNoTracking().Where(b => b.ProductionDate >= from && b.ProductionDate < to);
        if (query.ProductVariantId is { } variantId)
        {
            q = q.Where(b => b.ProductVariantId == variantId);
        }

        var raw = await q.OrderBy(b => b.ProductionDate)
            .Select(b => new
            {
                b.BatchNo, b.ProductionDate, b.ProductionOrder.OrderNo, Product = b.ProductVariant.Product.Name + " " + b.ProductVariant.Name,
                b.RecipeVersion.VersionNo, b.Quantity, b.WasteQuantity, b.UnitCost, b.TotalCost,
                By = db.Users.Where(u => u.Id == b.ProducedById).Select(u => u.FullName).FirstOrDefault(),
            })
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["batchNo"] = r.BatchNo, ["date"] = clock.ToLocal(r.ProductionDate), ["orderNo"] = r.OrderNo, ["product"] = r.Product,
            ["recipe"] = $"v{r.VersionNo}", ["quantity"] = r.Quantity, ["waste"] = r.WasteQuantity, ["unitCost"] = r.UnitCost,
            ["totalCost"] = r.TotalCost, ["by"] = r.By,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("batchNo", "Parti"), new("date", "Tarih", ReportColumnType.DateTime), new("orderNo", "Üretim emri"), new("product", "Ürün"), new("recipe", "Reçete"),
            new("quantity", "Üretilen", ReportColumnType.Number, true), new("waste", "Fire", ReportColumnType.Number, true), new("unitCost", "Birim maliyet", ReportColumnType.Money),
            new("totalCost", "Toplam maliyet", ReportColumnType.Money, true), new("by", "Üreten"),
        };
        return new ReportTable("production", "Üretim raporu", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "batchNo"),
            raw.GroupBy(r => r.Product).Select(g => new ReportChartPoint(g.Key, g.Sum(x => x.Quantity))).OrderByDescending(p => p.Value).Take(10).ToList());
    }

    private async Task<ReportTable> CustomersAsync(DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var today = clock.Today;
        var raw = await db.Customers.AsNoTracking().Where(c => !c.IsDeleted)
            .Select(c => new
            {
                c.Code, Name = c.CompanyName ?? c.FirstName + " " + c.LastName, c.Type, c.City,
                Orders = db.Sales.Count(s => s.CustomerId == c.Id && s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled),
                Revenue = db.Sales.Where(s => s.CustomerId == c.Id && s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
                    .Sum(s => (decimal?)(s.GrandTotal - s.ReturnedAmount)) ?? 0,
                Profit = db.Sales.Where(s => s.CustomerId == c.Id && s.SaleDate >= from && s.SaleDate < to && s.Status != SaleStatus.Cancelled)
                    .Sum(s => (decimal?)(s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost)) ?? 0,
                Balance = c.Account != null ? c.Account.Balance : 0,
                Overdue = db.Sales.Where(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled && s.DueDate < today)
                    .Sum(s => (decimal?)(s.GrandTotal - s.PaidAmount)) ?? 0,
                Last = db.Sales.Where(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled).Max(s => (DateTime?)s.SaleDate),
            })
            .Where(x => x.Orders > 0 || x.Balance != 0)
            .OrderByDescending(x => x.Revenue)
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["code"] = r.Code, ["name"] = r.Name, ["type"] = r.Type == CustomerType.Wholesale ? "Toptan" : "Perakende", ["city"] = r.City,
            ["orders"] = r.Orders, ["revenue"] = r.Revenue, ["average"] = r.Orders == 0 ? 0 : Money.Round(r.Revenue / r.Orders),
            ["profit"] = r.Profit, ["balance"] = r.Balance, ["overdue"] = Math.Max(0, r.Overdue),
            ["last"] = r.Last is { } l ? clock.ToLocal(l) : null,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("code", "Kod"), new("name", "Müşteri"), new("type", "Tip"), new("city", "Şehir"), new("orders", "Alışveriş", ReportColumnType.Number, true),
            new("revenue", "Ciro", ReportColumnType.Money, true), new("average", "Ort. sepet", ReportColumnType.Money), new("profit", "Brüt kâr", ReportColumnType.Money, true),
            new("balance", "Bakiye", ReportColumnType.Money, true), new("overdue", "Vadesi geçen", ReportColumnType.Money, true), new("last", "Son alışveriş", ReportColumnType.Date),
        };
        return new ReportTable("customers", "Müşteri raporu", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "name"),
            rows.Take(10).Select(r => new ReportChartPoint((string)r["name"]!, (decimal)r["revenue"]!)).ToList());
    }

    private async Task<ReportTable> ReceivablesAsync(CancellationToken ct)
    {
        var today = clock.Today;
        var open = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId != null && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0)
            .Select(s => new
            {
                s.CustomerId, Name = s.Customer!.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName, s.Customer.Phone, s.DueDate,
                Remaining = s.GrandTotal - s.PaidAmount,
            })
            .ToListAsync(ct);

        int Age(DateOnly? due) => due is { } d ? today.DayNumber - d.DayNumber : 0;
        var rows = open.GroupBy(o => new { o.CustomerId, o.Name, o.Phone }).Select(g => new Dictionary<string, object?>
        {
            ["name"] = g.Key.Name, ["phone"] = g.Key.Phone,
            ["current"] = g.Where(x => Age(x.DueDate) <= 0).Sum(x => x.Remaining),
            ["d30"] = g.Where(x => Age(x.DueDate) is >= 1 and <= 30).Sum(x => x.Remaining),
            ["d60"] = g.Where(x => Age(x.DueDate) is >= 31 and <= 60).Sum(x => x.Remaining),
            ["d90"] = g.Where(x => Age(x.DueDate) is >= 61 and <= 90).Sum(x => x.Remaining),
            ["d90plus"] = g.Where(x => Age(x.DueDate) > 90).Sum(x => x.Remaining),
            ["total"] = g.Sum(x => x.Remaining),
        }).OrderByDescending(r => (decimal)r["total"]!).ToList();
        var columns = new List<ReportColumn>
        {
            new("name", "Müşteri"), new("phone", "Telefon"), new("current", "Vadesi gelmemiş", ReportColumnType.Money, true), new("d30", "1–30 gün", ReportColumnType.Money, true),
            new("d60", "31–60 gün", ReportColumnType.Money, true), new("d90", "61–90 gün", ReportColumnType.Money, true), new("d90plus", "90+ gün", ReportColumnType.Money, true),
            new("total", "Toplam", ReportColumnType.Money, true),
        };
        var totals = ReportTableExtensions.ComputeTotals(columns, rows, "name");
        return new ReportTable("receivables", "Alacak yaşlandırma", $"{today:dd.MM.yyyy} itibarıyla", columns, rows, totals,
        [
            new("Vadesi gelmemiş", (decimal)totals["current"]!), new("1–30 gün", (decimal)totals["d30"]!), new("31–60 gün", (decimal)totals["d60"]!),
            new("61–90 gün", (decimal)totals["d90"]!), new("90+ gün", (decimal)totals["d90plus"]!),
        ]);
    }

    private async Task<ReportTable> SuppliersAsync(DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var raw = await db.Suppliers.AsNoTracking().Where(s => !s.IsDeleted)
            .Select(s => new
            {
                s.Code, s.CompanyName, s.City,
                Receipts = db.PurchaseReceipts.Count(r => r.SupplierId == s.Id && r.ReceiptDate >= from && r.ReceiptDate < to),
                Purchases = db.PurchaseReceipts.Where(r => r.SupplierId == s.Id && r.ReceiptDate >= from && r.ReceiptDate < to)
                    .Sum(r => (decimal?)r.GrandTotal) ?? 0,
                Paid = db.Payments.Where(p => p.SupplierId == s.Id && !p.IsCancelled && p.PaymentDate >= from && p.PaymentDate < to)
                    .Sum(p => (decimal?)p.Amount) ?? 0,
                Balance = s.Account != null ? s.Account.Balance : 0,
                Last = db.PurchaseReceipts.Where(r => r.SupplierId == s.Id).Max(r => (DateTime?)r.ReceiptDate),
            })
            .Where(x => x.Receipts > 0 || x.Balance != 0 || x.Paid > 0)
            .OrderByDescending(x => x.Purchases)
            .ToListAsync(ct);
        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["code"] = r.Code, ["name"] = r.CompanyName, ["city"] = r.City, ["receipts"] = r.Receipts, ["purchases"] = r.Purchases,
            ["paid"] = r.Paid, ["balance"] = r.Balance, ["last"] = r.Last is { } l ? clock.ToLocal(l) : null,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("code", "Kod"), new("name", "Tedarikçi"), new("city", "Şehir"), new("receipts", "Mal kabul", ReportColumnType.Number, true),
            new("purchases", "Alış (KDV dahil)", ReportColumnType.Money, true), new("paid", "Ödenen", ReportColumnType.Money, true), new("balance", "Borcumuz", ReportColumnType.Money, true),
            new("last", "Son alış", ReportColumnType.Date),
        };
        return new ReportTable("suppliers", "Tedarikçi raporu", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "name"),
            rows.Take(10).Select(r => new ReportChartPoint((string)r["name"]!, (decimal)r["purchases"]!)).ToList());
    }

    private async Task<ReportTable> CollectionsAsync(ReportQuery query, DateRange range, string subtitle, CancellationToken ct)
    {
        var (from, to) = clock.RangeUtc(range.From, range.To);
        var q = db.Payments.AsNoTracking().Where(p => p.Direction == PaymentDirection.Incoming && !p.IsCancelled && !p.IsCreditNote &&
                                                      p.PaymentDate >= from && p.PaymentDate < to);
        if (query.CustomerId is { } customerId)
        {
            q = q.Where(p => p.CustomerId == customerId);
        }

        var raw = await q.OrderBy(p => p.PaymentDate)
            .Select(p => new
            {
                p.PaymentNo, p.PaymentDate, Customer = p.Customer!.CompanyName ?? p.Customer.FirstName + " " + p.Customer.LastName, p.Method,
                Account = p.CashAccount != null ? p.CashAccount.Name : null, p.Amount, p.Description,
            })
            .ToListAsync(ct);

        // POS'ta satışla birlikte alınan ödemeler de tahsilattır.
        var pos = await db.SalePayments.AsNoTracking()
            .Where(p => p.Method != PaymentMethod.OnAccount && p.Sale.SaleDate >= from && p.Sale.SaleDate < to &&
                        (query.CustomerId == null || p.Sale.CustomerId == query.CustomerId))
            .GroupBy(p => p.Method)
            .Select(g => new { Method = g.Key, Amount = g.Sum(p => p.Amount) })
            .ToListAsync(ct);

        var rows = raw.Select(r => new Dictionary<string, object?>
        {
            ["paymentNo"] = r.PaymentNo, ["date"] = clock.ToLocal(r.PaymentDate), ["customer"] = r.Customer,
            ["method"] = Labels.PaymentMethod(r.Method), ["account"] = r.Account, ["amount"] = r.Amount, ["description"] = r.Description,
        }).ToList();
        var columns = new List<ReportColumn>
        {
            new("paymentNo", "Tahsilat no"), new("date", "Tarih", ReportColumnType.DateTime), new("customer", "Müşteri"), new("method", "Yöntem"),
            new("account", "Hesap"), new("amount", "Tutar", ReportColumnType.Money, true), new("description", "Açıklama"),
        };
        var chart = Enum.GetValues<PaymentMethod>().Where(m => m != PaymentMethod.OnAccount)
            .Select(m => new ReportChartPoint(Labels.PaymentMethod(m), raw.Where(r => r.Method == m).Sum(r => r.Amount),
                pos.FirstOrDefault(p => p.Method == m)?.Amount ?? 0))
            .Where(p => p.Value > 0 || p.Value2 > 0).ToList();
        return new ReportTable("collections", "Tahsilat raporu", subtitle, columns, rows, ReportTableExtensions.ComputeTotals(columns, rows, "paymentNo"),
            chart, [$"POS'ta satışla birlikte alınan ödemeler: {Labels.Money(pos.Sum(p => p.Amount))} (grafikte ikinci seri)."]);
    }
}
