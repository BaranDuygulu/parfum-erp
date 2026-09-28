using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Domain.Calculations;

public enum UnitDimension
{
    Count,
    Volume,
    Mass,
}

/// <summary>
/// Birim dönüşümü. Hacim (ml, L) ve kütle (g, kg) kendi içinde; hacim ↔ kütle dönüşümü
/// malzemenin yoğunluğu (g/ml) verilirse yapılır. Adet başka birime çevrilemez.
/// </summary>
public static class UnitConverter
{
    public static UnitDimension DimensionOf(UnitOfMeasure unit) => unit switch
    {
        UnitOfMeasure.Milliliter or UnitOfMeasure.Liter => UnitDimension.Volume,
        UnitOfMeasure.Gram or UnitOfMeasure.Kilogram => UnitDimension.Mass,
        _ => UnitDimension.Count,
    };

    /// <summary>Boyutun temel birimine çarpan (ml, g veya adet).</summary>
    private static decimal FactorToBase(UnitOfMeasure unit) => unit switch
    {
        UnitOfMeasure.Liter or UnitOfMeasure.Kilogram => 1000m,
        _ => 1m,
    };

    public static bool CanConvert(UnitOfMeasure from, UnitOfMeasure to, decimal? density = null)
    {
        var a = DimensionOf(from);
        var b = DimensionOf(to);
        if (a == b)
        {
            return true;
        }

        return a != UnitDimension.Count && b != UnitDimension.Count && density is > 0;
    }

    public static decimal Convert(decimal quantity, UnitOfMeasure from, UnitOfMeasure to, decimal? density = null)
    {
        if (from == to)
        {
            return quantity;
        }

        var fromDim = DimensionOf(from);
        var toDim = DimensionOf(to);
        var baseQty = quantity * FactorToBase(from);

        if (fromDim != toDim)
        {
            if (fromDim == UnitDimension.Count || toDim == UnitDimension.Count)
            {
                throw new BusinessRuleException(
                    $"{Labels.Unit(from)} birimi {Labels.Unit(to)} birimine çevrilemez.", "unit_conversion");
            }

            if (density is not > 0)
            {
                throw new BusinessRuleException(
                    $"{Labels.Unit(from)} → {Labels.Unit(to)} dönüşümü için malzemenin yoğunluğu (g/ml) tanımlı olmalı.",
                    "unit_conversion");
            }

            // Hacim (ml) → kütle (g): ml × yoğunluk; kütle (g) → hacim (ml): g ÷ yoğunluk
            baseQty = fromDim == UnitDimension.Volume ? baseQty * density.Value : baseQty / density.Value;
        }

        return baseQty / FactorToBase(to);
    }
}
