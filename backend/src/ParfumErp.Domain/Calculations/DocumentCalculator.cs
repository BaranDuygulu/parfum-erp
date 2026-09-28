using ParfumErp.Domain.Common;

namespace ParfumErp.Domain.Calculations;

public sealed record LineInput(decimal Quantity, decimal UnitPrice, decimal DiscountPercent, decimal VatRate);

public sealed record LineResult(
    decimal Quantity,
    decimal UnitPrice,
    decimal DiscountPercent,
    /// <summary>Toplam iskonto (satır iskontosu + belge iskontosundan düşen pay), belgenin fiyat esasında.</summary>
    decimal DiscountAmount,
    decimal VatRate,
    /// <summary>İskonto öncesi tutar, belgenin fiyat esasında.</summary>
    decimal GrossAmount,
    decimal NetAmount,
    decimal VatAmount,
    decimal LineTotal);

public sealed record DocumentResult(
    IReadOnlyList<LineResult> Lines,
    decimal GrossAmount,
    decimal DiscountTotal,
    decimal NetTotal,
    decimal VatTotal,
    decimal GrandTotal);

/// <summary>
/// Satır ve belge toplamlarını hesaplar. Tek doğruluk kaynağıdır: POS, toptan sipariş ve iade aynı kuralı kullanır.
/// <para>
/// KDV dahil fiyatta (perakende): tutar = fiyat × miktar − iskonto; net = tutar ÷ (1 + KDV); KDV = tutar − net.<br/>
/// KDV hariç fiyatta (toptan): net = fiyat × miktar − iskonto; KDV = net × oran; toplam = net + KDV.
/// </para>
/// Hediye satırı = %100 iskontolu satırdır.
/// </summary>
public static class DocumentCalculator
{
    public static LineResult CalculateLine(LineInput line, bool pricesIncludeVat, decimal extraDiscount = 0m)
    {
        Validate(line);

        var gross = Money.Round(line.Quantity * line.UnitPrice);
        var lineDiscount = Money.Round(gross * line.DiscountPercent / 100m);
        var discount = Math.Min(gross, lineDiscount + Money.Round(extraDiscount));
        var afterDiscount = gross - discount;

        decimal net, vat, total;
        if (pricesIncludeVat)
        {
            total = afterDiscount;
            net = Money.Round(total / (1m + line.VatRate / 100m));
            vat = total - net;
        }
        else
        {
            net = afterDiscount;
            vat = Money.Round(net * line.VatRate / 100m);
            total = net + vat;
        }

        return new LineResult(line.Quantity, line.UnitPrice, line.DiscountPercent, discount, line.VatRate,
            gross, net, vat, total);
    }

    /// <summary>
    /// Belgeyi hesaplar. <paramref name="documentDiscountAmount"/> (belgenin fiyat esasında) veya
    /// <paramref name="documentDiscountPercent"/> verilirse satır iskontosundan sonraki tutarlara oransal dağıtılır;
    /// yuvarlama farkı en büyük satıra yazılır.
    /// </summary>
    public static DocumentResult Calculate(
        IReadOnlyList<LineInput> lines,
        bool pricesIncludeVat,
        decimal documentDiscountAmount = 0m,
        decimal documentDiscountPercent = 0m)
    {
        if (documentDiscountAmount < 0 || documentDiscountPercent is < 0 or > 100)
        {
            throw new BusinessRuleException("Belge iskontosu geçersiz.");
        }

        var baseResults = lines.Select(l => CalculateLine(l, pricesIncludeVat)).ToList();
        var afterLineDiscount = baseResults.Select(r => r.GrossAmount - r.DiscountAmount).ToList();
        var subtotal = afterLineDiscount.Sum();

        var docDiscount = documentDiscountAmount > 0
            ? Money.Round(documentDiscountAmount)
            : Money.Round(subtotal * documentDiscountPercent / 100m);

        if (docDiscount > subtotal)
        {
            throw new BusinessRuleException("İndirim tutarı sepet toplamından büyük olamaz.");
        }

        var results = baseResults;
        if (docDiscount > 0 && subtotal > 0)
        {
            var shares = afterLineDiscount.Select(v => Money.Round(docDiscount * v / subtotal)).ToArray();
            var diff = docDiscount - shares.Sum();
            if (diff != 0)
            {
                var largest = afterLineDiscount.IndexOf(afterLineDiscount.Max());
                shares[largest] += diff;
            }

            results = lines.Select((l, i) => CalculateLine(l, pricesIncludeVat, shares[i])).ToList();
        }

        return new DocumentResult(
            results,
            results.Sum(r => r.GrossAmount),
            results.Sum(r => r.DiscountAmount),
            results.Sum(r => r.NetAmount),
            results.Sum(r => r.VatAmount),
            results.Sum(r => r.LineTotal));
    }

    private static void Validate(LineInput line)
    {
        if (line.Quantity <= 0)
        {
            throw new BusinessRuleException("Miktar sıfırdan büyük olmalı.");
        }

        if (line.UnitPrice < 0)
        {
            throw new BusinessRuleException("Birim fiyat negatif olamaz.");
        }

        if (line.DiscountPercent is < 0 or > 100)
        {
            throw new BusinessRuleException("İskonto oranı 0 ile 100 arasında olmalı.");
        }

        if (line.VatRate is < 0 or > 100)
        {
            throw new BusinessRuleException("KDV oranı geçersiz.");
        }
    }
}
