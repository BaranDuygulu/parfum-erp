using System.Text;
using ClosedXML.Excel;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Common;

namespace ParfumErp.Infrastructure.Services;

/// <summary>
/// .xlsx (ClosedXML) ve .csv/.txt okuyucu. CSV'de ayraç (; , sekme) ve kodlama (UTF-8, yoksa Windows-1254 Türkçe) kendiliğinden bulunur.
/// Excel hücreleri biçimlendirilmiş metin olarak alınır; sayı biçimindeki uzun barkodlar tam sayı olarak yazılır.
/// </summary>
public sealed class TabularFileReader : ITabularFileReader
{
    static TabularFileReader() => Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

    public TabularData Read(Stream content, string fileName, int maxRows)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        return extension switch
        {
            ".xlsx" or ".xlsm" => ReadExcel(content, maxRows),
            ".csv" or ".txt" => ReadCsv(content, maxRows),
            ".xls" => throw new BusinessRuleException("Eski .xls biçimi okunamıyor. Dosyayı Excel'de 'Excel Çalışma Kitabı (.xlsx)' ya da CSV olarak kaydedin."),
            _ => throw new BusinessRuleException("Yalnız .xlsx ve .csv dosyaları okunabilir."),
        };
    }

    private static TabularData ReadExcel(Stream content, int maxRows)
    {
        XLWorkbook workbook;
        try
        {
            workbook = new XLWorkbook(content);
        }
        catch (Exception ex) when (ex is not BusinessRuleException)
        {
            throw new BusinessRuleException("Excel dosyası açılamadı. Dosya bozuk ya da şifreli olabilir.");
        }

        using (workbook)
        {
            var sheet = workbook.Worksheets.FirstOrDefault() ?? throw new BusinessRuleException("Excel dosyasında sayfa yok.");
            var used = sheet.RangeUsed();
            if (used is null)
            {
                return new TabularData([], [], 0, "Dosya boş.");
            }

            var rows = used.RowsUsed().Select(r => r.Cells(1, used.ColumnCount()).Select(CellText).ToList()).ToList();
            return Build(rows, maxRows, workbook.Worksheets.Count > 1 ? "Dosyada birden çok sayfa var; yalnız ilk sayfa okundu." : null);
        }
    }

    private static string CellText(IXLCell cell)
    {
        if (cell.DataType == XLDataType.Number)
        {
            var number = cell.GetDouble();
            // Uzun barkodlar Excel'de sayı olarak durur: bilimsel gösterim yerine tam sayı yaz.
            if (Math.Abs(number) >= 1 && number == Math.Floor(number) && Math.Abs(number) < 1e15)
            {
                return ((long)number).ToString(System.Globalization.CultureInfo.InvariantCulture);
            }
        }

        return cell.GetFormattedString().Trim();
    }

    private static TabularData ReadCsv(Stream content, int maxRows)
    {
        using var memory = new MemoryStream();
        content.CopyTo(memory);
        var bytes = memory.ToArray();
        string text;
        try
        {
            text = new UTF8Encoding(false, throwOnInvalidBytes: true).GetString(bytes);
        }
        catch (DecoderFallbackException)
        {
            text = Encoding.GetEncoding(1254).GetString(bytes);
        }

        text = text.TrimStart('﻿');
        var firstLine = text.Split('\n').FirstOrDefault() ?? "";
        var delimiter = new[] { ';', '\t', ',' }.OrderByDescending(d => firstLine.Count(c => c == d)).First();
        return Build(ParseCsv(text, delimiter).Where(r => r.Any(c => c.Length > 0)).ToList(), maxRows, null);
    }

    /// <summary>RFC 4180 benzeri ayrıştırma: tırnak içinde ayraç ve satır sonu desteklenir.</summary>
    private static IEnumerable<List<string>> ParseCsv(string text, char delimiter)
    {
        var row = new List<string>();
        var cell = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (quoted)
            {
                if (c == '"' && i + 1 < text.Length && text[i + 1] == '"')
                {
                    cell.Append('"');
                    i++;
                }
                else if (c == '"')
                {
                    quoted = false;
                }
                else
                {
                    cell.Append(c);
                }
            }
            else if (c == '"')
            {
                quoted = true;
            }
            else if (c == delimiter)
            {
                row.Add(cell.ToString().Trim());
                cell.Clear();
            }
            else if (c == '\n')
            {
                row.Add(cell.ToString().Trim());
                cell.Clear();
                yield return row;
                row = [];
            }
            else if (c != '\r')
            {
                cell.Append(c);
            }
        }

        if (cell.Length > 0 || row.Count > 0)
        {
            row.Add(cell.ToString().Trim());
            yield return row;
        }
    }

    private static TabularData Build(List<List<string>> rows, int maxRows, string? warning)
    {
        if (rows.Count == 0)
        {
            return new TabularData([], [], 0, "Dosya boş.");
        }

        var width = rows.Max(r => r.Count);
        var headers = rows[0].Select((h, i) => string.IsNullOrWhiteSpace(h) ? $"Sütun {i + 1}" : h).ToList();
        while (headers.Count < width)
        {
            headers.Add($"Sütun {headers.Count + 1}");
        }

        var data = rows.Skip(1).Take(maxRows).Select(r => (IReadOnlyList<string>)r.Concat(Enumerable.Repeat("", width - r.Count)).ToList()).ToList();
        var total = rows.Count - 1;
        if (total > maxRows)
        {
            warning = (warning is null ? "" : warning + " ") + $"Dosyada {total} satır var; ilk {maxRows} satır alındı. Kalanını ayrı dosyada aktarın.";
        }

        return new TabularData(headers, data, total, warning);
    }
}
