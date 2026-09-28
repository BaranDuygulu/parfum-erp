namespace ParfumErp.Application.Features.Reports;

public enum ReportColumnType
{
    Text,
    Number,
    Money,
    Percent,
    Date,
    DateTime,
}

public sealed record ReportColumn(string Key, string Header, ReportColumnType Type = ReportColumnType.Text, bool Sum = false);

/// <summary>
/// Genel rapor tablosu. Tüm raporlar bu şekle dönüşür; böylece ekranda tek bir tablo bileşeniyle gösterilir
/// ve aynı veri Excel/PDF'e aktarılır.
/// </summary>
public sealed record ReportTable(
    string Key,
    string Title,
    string? Subtitle,
    IReadOnlyList<ReportColumn> Columns,
    IReadOnlyList<Dictionary<string, object?>> Rows,
    Dictionary<string, object?>? Totals = null,
    IReadOnlyList<ReportChartPoint>? Chart = null,
    IReadOnlyList<string>? Notes = null);

/// <summary>Raporun üstünde gösterilecek basit grafik noktası (etiket + bir veya iki seri).</summary>
public sealed record ReportChartPoint(string Label, decimal Value, decimal? Value2 = null);

public interface IReportExporter
{
    byte[] ToExcel(ReportTable table, string companyName);
    byte[] ToPdf(ReportTable table, string companyName);
}

public static class ReportTableExtensions
{
    /// <summary>Sum=true kolonların toplamını hesaplar.</summary>
    public static Dictionary<string, object?> ComputeTotals(IReadOnlyList<ReportColumn> columns,
        IReadOnlyList<Dictionary<string, object?>> rows, string labelKey, string label = "Toplam")
    {
        var totals = new Dictionary<string, object?> { [labelKey] = label };
        foreach (var col in columns.Where(c => c.Sum))
        {
            totals[col.Key] = rows.Sum(r => r.TryGetValue(col.Key, out var v) && v is not null ? Convert.ToDecimal(v) : 0m);
        }

        return totals;
    }
}
