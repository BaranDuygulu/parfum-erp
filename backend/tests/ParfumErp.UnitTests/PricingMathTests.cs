using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.UnitTests;

public class TierPricingTests
{
    private static readonly PriceTier[] Tiers =
    [
        new(1, 320m),
        new(10, 300m),
        new(50, 280m),
        new(250, 250m),
    ];

    [Theory]
    [InlineData(1, 320)]
    [InlineData(9, 320)]
    [InlineData(10, 300)]
    [InlineData(49, 300)]
    [InlineData(50, 280)]
    [InlineData(1000, 250)]
    public void Resolves_highest_tier_not_exceeding_quantity(int quantity, decimal expected)
    {
        Assert.Equal(expected, TierPricing.Resolve(Tiers, quantity)!.UnitPrice);
    }

    [Fact]
    public void No_tier_below_minimum_returns_null()
    {
        Assert.Null(TierPricing.Resolve([new PriceTier(10, 100m)], 5));
    }

    [Fact]
    public void Describes_ranges()
    {
        Assert.Equal("10–49", TierPricing.Describe(Tiers, Tiers[1]));
        Assert.Equal("250+", TierPricing.Describe(Tiers, Tiers[3]));
    }
}

public class CaseMathTests
{
    [Fact]
    public void Converts_cases_to_units()
    {
        Assert.Equal(130m, CaseMath.ToUnits(5, 24, 10));
    }

    [Fact]
    public void Splits_units_into_cases_and_loose()
    {
        Assert.Equal((5, 10m), CaseMath.Split(130, 24));
        Assert.Equal((0, 7m), CaseMath.Split(7, 0));
    }

    [Theory]
    [InlineData(120, 24, "5 koli (120 adet)")]
    [InlineData(130, 24, "5 koli + 10 adet (130 adet)")]
    [InlineData(12, 24, "12 adet")]
    public void Describes_quantities(decimal units, int caseSize, string expected)
    {
        Assert.Equal(expected, CaseMath.Describe(units, caseSize));
    }

    [Fact]
    public void Rejects_invalid_case_size()
    {
        Assert.Throws<BusinessRuleException>(() => CaseMath.ToUnits(1, 0));
    }
}

public class Ean13Tests
{
    [Theory]
    [InlineData("8690001000134")]
    [InlineData("4006381333931")]
    public void Validates_known_codes(string code) => Assert.True(Ean13.IsValid(code));

    [Theory]
    [InlineData("8690001000135")]
    [InlineData("869000100013")]
    [InlineData("86900010001AB")]
    [InlineData(null)]
    public void Rejects_invalid_codes(string? code) => Assert.False(Ean13.IsValid(code));

    [Fact]
    public void Generates_valid_code_from_prefix_and_sequence()
    {
        var code = Ean13.Generate("8690001", 42);
        Assert.Equal(13, code.Length);
        Assert.StartsWith("869000100042", code);
        Assert.True(Ean13.IsValid(code));
    }
}

public class MarginMathTests
{
    [Fact]
    public void Price_for_margin_is_cost_over_one_minus_margin()
    {
        Assert.Equal(200m, MarginMath.PriceForMargin(100m, 50m));
        Assert.Equal(125m, MarginMath.PriceForMargin(100m, 20m));
    }

    [Fact]
    public void Price_for_markup_is_cost_times_one_plus_rate()
    {
        Assert.Equal(150m, MarginMath.PriceForMarkup(100m, 50m));
    }

    [Fact]
    public void Margin_and_markup_percentages()
    {
        Assert.Equal(50m, MarginMath.MarginPercent(200m, 100m));
        Assert.Equal(100m, MarginMath.MarkupPercent(200m, 100m));
        Assert.Null(MarginMath.MarginPercent(0m, 100m));
        Assert.Null(MarginMath.MarkupPercent(100m, 0m));
    }

    [Fact]
    public void Vat_round_trip()
    {
        Assert.Equal(120m, MarginMath.AddVat(100m, 20m));
        Assert.Equal(100m, MarginMath.RemoveVat(120m, 20m));
    }

    [Fact]
    public void Margin_of_100_percent_is_rejected()
    {
        Assert.Throws<BusinessRuleException>(() => MarginMath.PriceForMargin(100m, 100m));
    }
}

public class UnitConverterTests
{
    [Fact]
    public void Converts_within_same_dimension()
    {
        Assert.Equal(1500m, UnitConverter.Convert(1.5m, UnitOfMeasure.Liter, UnitOfMeasure.Milliliter));
        Assert.Equal(0.25m, UnitConverter.Convert(250m, UnitOfMeasure.Gram, UnitOfMeasure.Kilogram));
    }

    [Fact]
    public void Converts_volume_to_mass_with_density()
    {
        // 100 ml alkol, yoğunluk 0,789 g/ml → 78,9 g
        Assert.Equal(78.9m, UnitConverter.Convert(100m, UnitOfMeasure.Milliliter, UnitOfMeasure.Gram, 0.789m));
        Assert.Equal(0.1m, UnitConverter.Convert(78.9m, UnitOfMeasure.Gram, UnitOfMeasure.Liter, 0.789m));
    }

    [Fact]
    public void Volume_to_mass_without_density_is_rejected()
    {
        Assert.False(UnitConverter.CanConvert(UnitOfMeasure.Milliliter, UnitOfMeasure.Gram));
        Assert.Throws<BusinessRuleException>(() => UnitConverter.Convert(1m, UnitOfMeasure.Milliliter, UnitOfMeasure.Gram));
    }

    [Fact]
    public void Pieces_cannot_be_converted()
    {
        Assert.Throws<BusinessRuleException>(() => UnitConverter.Convert(1m, UnitOfMeasure.Piece, UnitOfMeasure.Gram, 1m));
    }
}

public class StockForecastTests
{
    [Fact]
    public void Days_of_cover_from_average_daily_usage()
    {
        Assert.Equal(12.5m, StockForecast.DaysOfCover(250m, 20m));
        Assert.Equal(0m, StockForecast.DaysOfCover(-5m, 20m));
        Assert.Null(StockForecast.DaysOfCover(100m, 0m));
    }

    [Fact]
    public void Average_daily_usage()
    {
        Assert.Equal(3.333m, StockForecast.AverageDaily(100m, 30));
        Assert.Equal(0m, StockForecast.AverageDaily(100m, 0));
    }

    [Fact]
    public void Document_numbers_are_zero_padded()
    {
        Assert.Equal("PRF-2026-00001", DocumentNumbers.Format("PRF", 2026, 1));
    }
}
