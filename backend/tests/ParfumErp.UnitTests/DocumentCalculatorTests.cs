using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;

namespace ParfumErp.UnitTests;

public class DocumentCalculatorTests
{
    [Fact]
    public void Retail_line_with_vat_included_splits_net_and_vat()
    {
        // 2 × 600 TL (KDV %20 dahil) = 1.200; net = 1.000; KDV = 200
        var line = DocumentCalculator.CalculateLine(new LineInput(2, 600m, 0, 20), pricesIncludeVat: true);

        Assert.Equal(1200m, line.GrossAmount);
        Assert.Equal(1000m, line.NetAmount);
        Assert.Equal(200m, line.VatAmount);
        Assert.Equal(1200m, line.LineTotal);
    }

    [Fact]
    public void Wholesale_line_with_vat_excluded_adds_vat_on_top()
    {
        // 10 × 250 TL + %20 KDV
        var line = DocumentCalculator.CalculateLine(new LineInput(10, 250m, 0, 20), pricesIncludeVat: false);

        Assert.Equal(2500m, line.NetAmount);
        Assert.Equal(500m, line.VatAmount);
        Assert.Equal(3000m, line.LineTotal);
    }

    [Fact]
    public void Line_discount_is_applied_before_vat()
    {
        var line = DocumentCalculator.CalculateLine(new LineInput(4, 100m, 10, 20), pricesIncludeVat: false);

        Assert.Equal(40m, line.DiscountAmount);
        Assert.Equal(360m, line.NetAmount);
        Assert.Equal(72m, line.VatAmount);
        Assert.Equal(432m, line.LineTotal);
    }

    [Fact]
    public void Gift_line_is_full_discount_and_zero_total()
    {
        var line = DocumentCalculator.CalculateLine(new LineInput(1, 449m, 100, 20), pricesIncludeVat: true);

        Assert.Equal(449m, line.DiscountAmount);
        Assert.Equal(0m, line.LineTotal);
        Assert.Equal(0m, line.VatAmount);
    }

    [Fact]
    public void Document_discount_is_distributed_proportionally_and_totals_are_consistent()
    {
        var lines = new[]
        {
            new LineInput(1, 300m, 0, 20),
            new LineInput(1, 100m, 0, 20),
        };

        var doc = DocumentCalculator.Calculate(lines, pricesIncludeVat: true, documentDiscountAmount: 40m);

        Assert.Equal(400m, doc.GrossAmount);
        Assert.Equal(40m, doc.DiscountTotal);
        Assert.Equal(360m, doc.GrandTotal);
        Assert.Equal(30m, doc.Lines[0].DiscountAmount); // 300/400 × 40
        Assert.Equal(10m, doc.Lines[1].DiscountAmount);
        Assert.Equal(doc.GrandTotal, doc.NetTotal + doc.VatTotal);
        Assert.Equal(doc.GrandTotal, doc.Lines.Sum(l => l.LineTotal));
    }

    [Fact]
    public void Document_discount_rounding_difference_goes_to_largest_line()
    {
        var lines = new[]
        {
            new LineInput(1, 10m, 0, 20),
            new LineInput(1, 10m, 0, 20),
            new LineInput(1, 10m, 0, 20),
        };

        var doc = DocumentCalculator.Calculate(lines, pricesIncludeVat: true, documentDiscountAmount: 10m);

        Assert.Equal(10m, doc.DiscountTotal);
        Assert.Equal(20m, doc.GrandTotal);
    }

    [Fact]
    public void Document_percent_discount_applies_after_line_discounts()
    {
        var lines = new[] { new LineInput(1, 200m, 50, 20) }; // satır sonrası 100
        var doc = DocumentCalculator.Calculate(lines, pricesIncludeVat: true, documentDiscountPercent: 10m);

        Assert.Equal(110m, doc.DiscountTotal);
        Assert.Equal(90m, doc.GrandTotal);
    }

    [Fact]
    public void Discount_larger_than_subtotal_is_rejected()
    {
        var lines = new[] { new LineInput(1, 100m, 0, 20) };

        var ex = Assert.Throws<BusinessRuleException>(() => DocumentCalculator.Calculate(lines, true, documentDiscountAmount: 150m));
        Assert.Contains("büyük olamaz", ex.Message);
    }

    [Theory]
    [InlineData(0, 100, 0, 20)]
    [InlineData(1, -1, 0, 20)]
    [InlineData(1, 100, 101, 20)]
    [InlineData(1, 100, 0, -5)]
    public void Invalid_lines_are_rejected(decimal qty, decimal price, decimal discount, decimal vat)
    {
        Assert.Throws<BusinessRuleException>(() => DocumentCalculator.CalculateLine(new LineInput(qty, price, discount, vat), true));
    }

    [Fact]
    public void Money_rounds_half_away_from_zero()
    {
        Assert.Equal(0.13m, Money.Round(0.125m));
        Assert.Equal(-0.13m, Money.Round(-0.125m));
        Assert.Equal(1.2346m, Money.RoundCost(1.23455m));
    }
}
