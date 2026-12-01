using System.Text;
using ParfumErp.Domain.Calculations;
using ParfumErp.Infrastructure.Services;

namespace ParfumErp.UnitTests;

public sealed class BarcodeRulesTests
{
    [Theory]
    [InlineData("8690001000134", "EAN13")]
    [InlineData("96385074", "EAN8")]
    [InlineData("036000291452", "UPC")]
    [InlineData("AP-0012", "CODE128")]
    [InlineData("12345", "CODE128")]
    [InlineData(" 8690001000134 ", "EAN13")]
    [InlineData("8690001000134.0", "EAN13")]
    public void Valid_codes_are_recognised(string raw, string kind)
    {
        var result = BarcodeRules.Check(raw);
        Assert.True(result.Valid, result.Error);
        Assert.Equal(kind, result.Kind);
        Assert.Null(result.Warning);
    }

    [Theory]
    [InlineData("8690001000135")] // kontrol hanesi yanlış
    [InlineData("96385075")]
    public void Wrong_check_digit_is_a_warning_not_an_error(string raw)
    {
        var result = BarcodeRules.Check(raw);
        Assert.True(result.Valid);
        Assert.Equal("CODE128", result.Kind);
        Assert.NotNull(result.Warning);
    }

    [Theory]
    [InlineData("")]
    [InlineData("ab")]
    [InlineData("8,69E+12")]
    [InlineData("8.69E+12")]
    [InlineData("ÇİÇEK-01")]
    [InlineData("AB/12/34")]
    public void Invalid_codes_are_rejected(string raw) => Assert.False(BarcodeRules.Check(raw).Valid);

    [Fact]
    public void Csv_reader_detects_delimiter_and_windows_1254_encoding()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        var bytes = Encoding.GetEncoding(1254).GetBytes("Barkod,Ürün\r\n0012,Şebboy\r\n");
        var data = new TabularFileReader().Read(new MemoryStream(bytes), "x.csv", 100);
        Assert.Equal(["Barkod", "Ürün"], data.Headers);
        Assert.Equal("0012", data.Rows[0][0]);
        Assert.Equal("Şebboy", data.Rows[0][1]);
    }

    [Fact]
    public void Excel_numbers_are_read_as_full_integers()
    {
        using var workbook = new ClosedXML.Excel.XLWorkbook();
        var sheet = workbook.AddWorksheet("Barkodlar");
        sheet.Cell(1, 1).Value = "Barkod";
        sheet.Cell(2, 1).Value = 8690001000134d;
        sheet.Cell(3, 1).Value = "0012345";
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        stream.Position = 0;

        var data = new TabularFileReader().Read(stream, "x.xlsx", 100);

        Assert.Equal("8690001000134", data.Rows[0][0]);
        Assert.Equal("0012345", data.Rows[1][0]);
    }
}
