namespace ParfumErp.Infrastructure.Reporting;

/// <summary>PDF belgelerinde kullanılan Altaylı Parfüme logosu (derlemeye gömülü PNG). Kaynak: desktop/tools/make-brand-assets.ps1.</summary>
public static class BrandLogo
{
    private static readonly Lazy<string?> Cached = new(() =>
    {
        using var stream = typeof(BrandLogo).Assembly.GetManifestResourceStream("ParfumErp.BrandLogo.png");
        if (stream is null)
        {
            return null;
        }

        using var memory = new MemoryStream();
        stream.CopyTo(memory);
        return Convert.ToBase64String(memory.ToArray());
    });

    /// <summary>PNG içeriği (base64). Kaynak bulunamazsa null; PDF logosuz üretilir.</summary>
    public static string? Base64 => Cached.Value;
}
