using System.Globalization;
using ClosedXML.Excel;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Tables;
using MigraDoc.Rendering;
using ParfumErp.Application.Features.Reports;
using PdfSharp.Fonts;

namespace ParfumErp.Infrastructure.Reporting;

/// <summary>Rapor tablosunu Excel (ClosedXML, MIT) ve PDF'e (PDFsharp/MigraDoc, MIT) aktarır.</summary>
public sealed class ReportExporter : IReportExporter
{
    private static readonly CultureInfo Tr = new("tr-TR");

    public ReportExporter()
    {
        SystemFontResolver.EnsureRegistered();
    }

    public byte[] ToExcel(ReportTable table, string companyName)
    {
        using var workbook = new XLWorkbook();
        var ws = workbook.Worksheets.Add(SafeSheetName(table.Title));

        ws.Cell(1, 1).Value = table.Title;
        ws.Cell(1, 1).Style.Font.Bold = true;
        ws.Cell(1, 1).Style.Font.FontSize = 14;
        ws.Cell(2, 1).Value = $"{companyName} — {table.Subtitle}";
        ws.Cell(2, 1).Style.Font.FontColor = XLColor.Gray;

        const int headerRow = 4;
        for (var c = 0; c < table.Columns.Count; c++)
        {
            var cell = ws.Cell(headerRow, c + 1);
            cell.Value = table.Columns[c].Header;
            cell.Style.Font.Bold = true;
            cell.Style.Fill.BackgroundColor = XLColor.FromHtml("#F3F1EC");
            cell.Style.Border.BottomBorder = XLBorderStyleValues.Thin;
        }

        var row = headerRow + 1;
        foreach (var data in table.Rows)
        {
            WriteRow(ws, row++, table.Columns, data);
        }

        if (table.Totals is not null)
        {
            WriteRow(ws, row, table.Columns, table.Totals);
            ws.Row(row).Style.Font.Bold = true;
            ws.Row(row).Style.Border.TopBorder = XLBorderStyleValues.Thin;
        }

        ws.SheetView.FreezeRows(headerRow);
        ws.Columns().AdjustToContents(headerRow, row, 8, 60);

        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    private static void WriteRow(IXLWorksheet ws, int row, IReadOnlyList<ReportColumn> columns, IReadOnlyDictionary<string, object?> data)
    {
        for (var c = 0; c < columns.Count; c++)
        {
            var col = columns[c];
            var cell = ws.Cell(row, c + 1);
            if (!data.TryGetValue(col.Key, out var value) || value is null)
            {
                continue;
            }

            switch (col.Type)
            {
                case ReportColumnType.Money:
                    cell.Value = Convert.ToDecimal(value, CultureInfo.InvariantCulture);
                    cell.Style.NumberFormat.Format = "#,##0.00 \"₺\"";
                    break;
                case ReportColumnType.Number:
                    cell.Value = Convert.ToDecimal(value, CultureInfo.InvariantCulture);
                    cell.Style.NumberFormat.Format = "#,##0.###";
                    break;
                case ReportColumnType.Percent:
                    cell.Value = Convert.ToDecimal(value, CultureInfo.InvariantCulture) / 100m;
                    cell.Style.NumberFormat.Format = "0.0%";
                    break;
                case ReportColumnType.Date when value is DateOnly d:
                    cell.Value = d.ToDateTime(TimeOnly.MinValue);
                    cell.Style.DateFormat.Format = "dd.mm.yyyy";
                    break;
                case ReportColumnType.Date or ReportColumnType.DateTime when value is DateTime dt:
                    cell.Value = dt;
                    cell.Style.DateFormat.Format = col.Type == ReportColumnType.Date ? "dd.mm.yyyy" : "dd.mm.yyyy hh:mm";
                    break;
                default:
                    cell.Value = value.ToString();
                    break;
            }
        }
    }

    public byte[] ToPdf(ReportTable table, string companyName)
    {
        var document = new Document();
        document.Info.Title = table.Title;
        var normal = document.Styles[StyleNames.Normal]!;
        normal.Font.Name = SystemFontResolver.FamilyName;
        normal.Font.Size = 8;

        var section = document.AddSection();
        section.PageSetup = document.DefaultPageSetup.Clone();
        section.PageSetup.PageFormat = PageFormat.A4;
        section.PageSetup.Orientation = table.Columns.Count > 6 ? Orientation.Landscape : Orientation.Portrait;
        section.PageSetup.LeftMargin = Unit.FromCentimeter(1.5);
        section.PageSetup.RightMargin = Unit.FromCentimeter(1.5);
        section.PageSetup.TopMargin = Unit.FromCentimeter(1.5);
        section.PageSetup.BottomMargin = Unit.FromCentimeter(1.5);

        // Başlık: solda Altaylı Parfüme logosu, sağda firma adı + rapor adı + dönem.
        var head = section.AddTable();
        head.Borders.Width = 0;
        head.AddColumn(Unit.FromCentimeter(2.2));
        head.AddColumn(Unit.FromCentimeter(14));
        var headRow = head.AddRow();
        headRow.VerticalAlignment = VerticalAlignment.Center;
        if (BrandLogo.Base64 is { } logo)
        {
            var image = headRow.Cells[0].AddImage("base64:" + logo);
            image.Width = Unit.FromCentimeter(1.9);
            image.LockAspectRatio = true;
        }

        var brand = headRow.Cells[1].AddParagraph(companyName);
        brand.Format.Font.Size = 9;
        brand.Format.Font.Color = Color.FromRgb(0x9A, 0x5F, 0x0C);

        var title = headRow.Cells[1].AddParagraph(table.Title);
        title.Format.Font.Size = 15;
        title.Format.Font.Bold = true;
        title.Format.SpaceAfter = Unit.FromPoint(2);

        if (!string.IsNullOrWhiteSpace(table.Subtitle))
        {
            var sub = headRow.Cells[1].AddParagraph(table.Subtitle);
            sub.Format.Font.Color = Colors.Gray;
        }

        section.AddParagraph().Format.SpaceAfter = Unit.FromPoint(8);

        var pageWidth = section.PageSetup.Orientation == Orientation.Landscape ? 29.7 - 3.0 : 21.0 - 3.0;
        var weights = table.Columns.Select(c => c.Type == ReportColumnType.Text ? 2.0 : 1.2).ToArray();
        var totalWeight = weights.Sum();

        var pdfTable = section.AddTable();
        pdfTable.Borders.Color = Color.FromRgb(0xE4, 0xE1, 0xDA);
        pdfTable.Borders.Width = 0.5;
        pdfTable.LeftPadding = Unit.FromPoint(3);
        pdfTable.RightPadding = Unit.FromPoint(3);

        for (var i = 0; i < table.Columns.Count; i++)
        {
            var column = pdfTable.AddColumn(Unit.FromCentimeter(pageWidth * weights[i] / totalWeight));
            column.Format.Alignment = table.Columns[i].Type == ReportColumnType.Text
                ? ParagraphAlignment.Left
                : ParagraphAlignment.Right;
        }

        var header = pdfTable.AddRow();
        header.HeadingFormat = true;
        header.Shading.Color = Color.FromRgb(0x2B, 0x2B, 0x2E);
        header.Format.Font.Color = Colors.White;
        header.Format.Font.Bold = true;
        for (var i = 0; i < table.Columns.Count; i++)
        {
            header.Cells[i].AddParagraph(table.Columns[i].Header);
        }

        var zebra = false;
        foreach (var data in table.Rows)
        {
            var r = pdfTable.AddRow();
            if (zebra)
            {
                r.Shading.Color = Color.FromRgb(0xFA, 0xF9, 0xF6);
            }

            zebra = !zebra;
            FillPdfRow(r, table.Columns, data);
        }

        if (table.Totals is not null)
        {
            var r = pdfTable.AddRow();
            r.Format.Font.Bold = true;
            r.Shading.Color = Color.FromRgb(0xF3, 0xF1, 0xEC);
            FillPdfRow(r, table.Columns, table.Totals);
        }

        var footer = section.Footers.Primary.AddParagraph();
        footer.AddText($"{companyName} · {DateTime.Now.ToString("dd.MM.yyyy HH:mm", Tr)} · Sayfa ");
        footer.AddPageField();
        footer.AddText(" / ");
        footer.AddNumPagesField();
        footer.Format.Font.Size = 7;
        footer.Format.Font.Color = Colors.Gray;
        footer.Format.Alignment = ParagraphAlignment.Right;

        var renderer = new PdfDocumentRenderer { Document = document };
        renderer.RenderDocument();
        using var stream = new MemoryStream();
        renderer.PdfDocument.Save(stream, false);
        return stream.ToArray();
    }

    private static void FillPdfRow(Row row, IReadOnlyList<ReportColumn> columns, IReadOnlyDictionary<string, object?> data)
    {
        for (var i = 0; i < columns.Count; i++)
        {
            if (data.TryGetValue(columns[i].Key, out var value) && value is not null)
            {
                row.Cells[i].AddParagraph(FormatValue(columns[i].Type, value));
            }
        }
    }

    public static string FormatValue(ReportColumnType type, object value) => type switch
    {
        ReportColumnType.Money => Convert.ToDecimal(value, CultureInfo.InvariantCulture).ToString("#,##0.00", Tr) + " ₺",
        ReportColumnType.Number => Convert.ToDecimal(value, CultureInfo.InvariantCulture).ToString("#,##0.###", Tr),
        ReportColumnType.Percent => "%" + Convert.ToDecimal(value, CultureInfo.InvariantCulture).ToString("0.0", Tr),
        ReportColumnType.Date when value is DateOnly d => d.ToString("dd.MM.yyyy", Tr),
        ReportColumnType.Date when value is DateTime dt => dt.ToString("dd.MM.yyyy", Tr),
        ReportColumnType.DateTime when value is DateTime dt => dt.ToString("dd.MM.yyyy HH:mm", Tr),
        _ => value.ToString() ?? "",
    };

    private static string SafeSheetName(string title)
    {
        var invalid = new[] { ':', '\\', '/', '?', '*', '[', ']' };
        var clean = new string(title.Where(ch => !invalid.Contains(ch)).ToArray());
        return clean.Length > 31 ? clean[..31] : clean;
    }
}

/// <summary>
/// PDF için sistem fontlarını çözer (Türkçe karakter desteği için). Windows'ta Segoe UI/Arial, Linux'ta
/// DejaVu Sans / Liberation Sans kullanılır (docker imajına fonts-dejavu-core kurulur).
/// </summary>
internal sealed class SystemFontResolver : IFontResolver
{
    public const string FamilyName = "ErpSans";
    private static readonly object Gate = new();
    private static bool _registered;

    private static readonly string[] RegularCandidates =
    [
        @"C:\Windows\Fonts\segoeui.ttf", @"C:\Windows\Fonts\arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ];

    private static readonly string[] BoldCandidates =
    [
        @"C:\Windows\Fonts\segoeuib.ttf", @"C:\Windows\Fonts\arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ];

    private readonly string? _regular = RegularCandidates.FirstOrDefault(File.Exists);
    private readonly string? _bold = BoldCandidates.FirstOrDefault(File.Exists);

    public static void EnsureRegistered()
    {
        lock (Gate)
        {
            if (_registered)
            {
                return;
            }

            if (GlobalFontSettings.FontResolver is null)
            {
                GlobalFontSettings.FontResolver = new SystemFontResolver();
            }

            _registered = true;
        }
    }

    public FontResolverInfo? ResolveTypeface(string familyName, bool bold, bool italic) =>
        new(bold && _bold is not null ? "ErpSans#b" : "ErpSans#r");

    public byte[]? GetFont(string faceName)
    {
        var path = faceName == "ErpSans#b" ? _bold ?? _regular : _regular;
        if (path is null)
        {
            throw new InvalidOperationException(
                "PDF için uygun font bulunamadı. Linux'ta 'fonts-dejavu-core' paketini kurun.");
        }

        return File.ReadAllBytes(path);
    }
}
