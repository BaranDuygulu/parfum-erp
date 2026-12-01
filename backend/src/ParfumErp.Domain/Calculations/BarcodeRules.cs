using System.Text.RegularExpressions;

namespace ParfumErp.Domain.Calculations;

/// <summary>
/// Barkod biçim kuralları. İşletmenin eski barkodları harf ya da tire içerebilir (Code128); rakamlı EAN-8 / UPC-A / EAN-13
/// kodlarında kontrol hanesi ayrıca denetlenir (tutmuyorsa uyarı verilir: kod yine Code128 olarak okunabilir ama EAN olarak okunmaz).
/// </summary>
public static partial class BarcodeRules
{
    [GeneratedRegex(@"^[0-9A-Za-z][0-9A-Za-z\-._]{2,39}$")]
    private static partial Regex Allowed();

    public sealed record Result(bool Valid, string Code, string? Error, string? Warning, string Kind);

    /// <summary>Boşlukları atar, biçimi ve (rakamlı kodlarda) kontrol hanesini denetler.</summary>
    public static Result Check(string? raw)
    {
        var code = (raw ?? "").Trim().Replace(" ", "");
        // Excel bilimsel gösterim / ondalık bozulması (örn. 8.69E+12, 8690001000134.0)
        if (code.Contains("E+", StringComparison.OrdinalIgnoreCase))
        {
            return new Result(false, code, "Hücre bilimsel sayı biçiminde (örn. 8,69E+12). Excel'de sütunu 'Metin' yapıp yeniden kaydedin.", null, "");
        }

        if (code.EndsWith(".0", StringComparison.Ordinal) && code[..^2].All(char.IsDigit))
        {
            code = code[..^2];
        }

        if (code.Length == 0)
        {
            return new Result(false, code, "Barkod boş.", null, "");
        }

        if (!Allowed().IsMatch(code))
        {
            return new Result(false, code, "Barkod 3–40 karakter olmalı; yalnız harf, rakam, tire, nokta ve alt çizgi içerebilir.", null, "");
        }

        if (!code.All(char.IsDigit))
        {
            return new Result(true, code, null, null, "CODE128");
        }

        return code.Length switch
        {
            13 => Ean13.IsValid(code)
                ? new Result(true, code, null, null, "EAN13")
                : new Result(true, code, null, "13 haneli ama EAN-13 kontrol hanesi tutmuyor; etikete Code128 olarak basılır.", "CODE128"),
            8 => IsValidEan8(code)
                ? new Result(true, code, null, null, "EAN8")
                : new Result(true, code, null, "8 haneli ama EAN-8 kontrol hanesi tutmuyor; etikete Code128 olarak basılır.", "CODE128"),
            12 => Ean13.IsValid("0" + code)
                ? new Result(true, code, null, null, "UPC")
                : new Result(true, code, null, "12 haneli ama UPC-A kontrol hanesi tutmuyor; etikete Code128 olarak basılır.", "CODE128"),
            _ => new Result(true, code, null, null, "CODE128"),
        };
    }

    public static bool IsValidEan8(string code)
    {
        if (code.Length != 8 || !code.All(char.IsDigit))
        {
            return false;
        }

        var sum = 0;
        for (var i = 0; i < 7; i++)
        {
            sum += (code[i] - '0') * (i % 2 == 0 ? 3 : 1);
        }

        return (10 - sum % 10) % 10 == code[7] - '0';
    }
}
