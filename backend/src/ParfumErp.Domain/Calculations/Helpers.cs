using ParfumErp.Domain.Common;

namespace ParfumErp.Domain.Calculations;

public sealed record PriceTier(int MinQuantity, decimal UnitPrice);

/// <summary>Kademeli fiyat: miktar q için MinQuantity ≤ q olan en büyük kademe geçerlidir.</summary>
public static class TierPricing
{
    public static PriceTier? Resolve(IEnumerable<PriceTier> tiers, decimal quantity) =>
        tiers.Where(t => t.MinQuantity <= quantity).MaxBy(t => t.MinQuantity);

    /// <summary>Kademe aralığının okunur hâli: "10–49", "250+".</summary>
    public static string Describe(IReadOnlyList<PriceTier> orderedTiers, PriceTier tier)
    {
        var next = orderedTiers.Where(t => t.MinQuantity > tier.MinQuantity).MinBy(t => t.MinQuantity);
        return next is null ? $"{tier.MinQuantity}+" : $"{tier.MinQuantity}–{next.MinQuantity - 1}";
    }
}

/// <summary>Koli ↔ adet hesabı. Örn. koli içi 24: 5 koli = 120 adet; 130 adet = 5 koli + 10 adet.</summary>
public static class CaseMath
{
    public static decimal ToUnits(int cases, int caseSize, decimal looseUnits = 0)
    {
        if (caseSize <= 0)
        {
            throw new BusinessRuleException("Koli içi adet sıfırdan büyük olmalı.");
        }

        if (cases < 0 || looseUnits < 0)
        {
            throw new BusinessRuleException("Koli ve adet negatif olamaz.");
        }

        return cases * caseSize + looseUnits;
    }

    public static (int Cases, decimal Loose) Split(decimal units, int caseSize)
    {
        if (caseSize <= 0)
        {
            return (0, units);
        }

        var cases = (int)Math.Floor(units / caseSize);
        return (cases, units - cases * caseSize);
    }

    /// <summary>"5 koli (120 adet)" / "5 koli + 10 adet (130 adet)" / "12 adet".</summary>
    public static string Describe(decimal units, int caseSize)
    {
        var (cases, loose) = Split(units, caseSize);
        var total = units.ToString("0.###");
        if (cases == 0)
        {
            return $"{total} adet";
        }

        return loose == 0
            ? $"{cases} koli ({total} adet)"
            : $"{cases} koli + {loose:0.###} adet ({total} adet)";
    }
}

/// <summary>EAN-13 barkod doğrulama ve üretimi.</summary>
public static class Ean13
{
    public static int CheckDigit(string first12)
    {
        if (first12.Length != 12 || !first12.All(char.IsAsciiDigit))
        {
            throw new BusinessRuleException("EAN-13 için 12 haneli rakam gerekir.");
        }

        var sum = 0;
        for (var i = 0; i < 12; i++)
        {
            var digit = first12[i] - '0';
            sum += i % 2 == 0 ? digit : digit * 3;
        }

        return (10 - sum % 10) % 10;
    }

    public static bool IsValid(string? code) =>
        code is { Length: 13 } && code.All(char.IsAsciiDigit) && CheckDigit(code[..12]) == code[12] - '0';

    /// <summary>Önek + sıra numarasından geçerli bir EAN-13 üretir (örn. önek "869" + firma kodu).</summary>
    public static string Generate(string prefix, long sequence)
    {
        if (!prefix.All(char.IsAsciiDigit) || prefix.Length is < 2 or > 11)
        {
            throw new BusinessRuleException("Barkod öneki 2–11 haneli rakam olmalı.");
        }

        var body = prefix + sequence.ToString().PadLeft(12 - prefix.Length, '0');
        if (body.Length != 12)
        {
            throw new BusinessRuleException("Barkod sıra numarası öneke sığmıyor.");
        }

        return body + CheckDigit(body);
    }
}

/// <summary>Kâr marjı / fiyat hesaplama aracı. Karar önermez; yalnızca hesaplar.</summary>
public static class MarginMath
{
    /// <summary>Satış fiyatı üzerinden kâr marjı hedefi: fiyat = maliyet ÷ (1 − marj).</summary>
    public static decimal PriceForMargin(decimal cost, decimal marginPercent)
    {
        if (marginPercent is < 0 or >= 100)
        {
            throw new BusinessRuleException("Kâr marjı 0 ile 100 arasında (100 hariç) olmalı.");
        }

        return Money.Round(cost / (1m - marginPercent / 100m));
    }

    /// <summary>Maliyet üzerine kâr (markup): fiyat = maliyet × (1 + oran).</summary>
    public static decimal PriceForMarkup(decimal cost, decimal markupPercent) =>
        Money.Round(cost * (1m + markupPercent / 100m));

    public static decimal? MarginPercent(decimal netPrice, decimal cost) =>
        netPrice == 0 ? null : Math.Round((netPrice - cost) / netPrice * 100m, 2, MidpointRounding.AwayFromZero);

    public static decimal? MarkupPercent(decimal netPrice, decimal cost) =>
        cost == 0 ? null : Math.Round((netPrice - cost) / cost * 100m, 2, MidpointRounding.AwayFromZero);

    public static decimal AddVat(decimal net, decimal vatRate) => Money.Round(net * (1m + vatRate / 100m));

    public static decimal RemoveVat(decimal gross, decimal vatRate) => Money.Round(gross / (1m + vatRate / 100m));
}

/// <summary>
/// Stok tahmini: geçmiş satış hızına göre kaç günlük stok kaldığı. Kesin bir gelecek tahmini değildir.
/// </summary>
public static class StockForecast
{
    public static decimal? DaysOfCover(decimal currentQuantity, decimal averageDailyUsage)
    {
        if (averageDailyUsage <= 0)
        {
            return null;
        }

        return Math.Round(Math.Max(0, currentQuantity) / averageDailyUsage, 1, MidpointRounding.AwayFromZero);
    }

    public static decimal AverageDaily(decimal totalQuantity, int days) =>
        days <= 0 ? 0 : Math.Round(totalQuantity / days, 3, MidpointRounding.AwayFromZero);
}

public static class DocumentNumbers
{
    /// <summary>Belge numarası: ÖNEK-YIL-SIRA (örn. PRF-2026-00001).</summary>
    public static string Format(string prefix, int year, int sequence) => $"{prefix}-{year}-{sequence:D5}";
}
