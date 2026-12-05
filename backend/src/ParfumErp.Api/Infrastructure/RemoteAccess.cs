namespace ParfumErp.Api.Infrastructure;

/// <summary>
/// Mobil bağlantı durumu. Yerel ağ (Wi-Fi): mağazadaki telefonlar bilgisayarın yerel adresine https ile bağlanır (kendinden imzalı
/// sertifika, uygulama parmak iziyle doğrular). Uzak erişim: Cloudflare Tunnel ile genel https adresi.
/// </summary>
public sealed record ConnectionStatus(
    bool LanEnabled,
    IReadOnlyList<string> LanUrls,
    string? LanFingerprint,
    bool RemoteConfigured,
    string? PublicUrl,
    /// <summary>off | starting | connected | error | not-configured</summary>
    string TunnelState,
    string? TunnelMessage,
    /// <summary>Bu sunucu uzak erişimi / yerel ağı programdan yapılandırabilir mi (masaüstü kurulumu evet; Docker hayır).</summary>
    bool CanConfigure,
    bool RestartRequired = false);

/// <summary>Bağlantı ayarlarını barındıran uygulama (masaüstü programı) sağlar; Docker/geliştirmede ayarlardan okunur.</summary>
public interface IRemoteAccessHost
{
    ConnectionStatus GetStatus();

    /// <summary>Cloudflare Tunnel: Cloudflare panelinden alınan tünel anahtarı ve o tünele bağlı genel adres (https://erp.alanadiniz.com).</summary>
    Task<ConnectionStatus> ConfigureCloudflareAsync(string tunnelToken, string publicUrl, CancellationToken ct);

    Task<ConnectionStatus> DisableRemoteAsync(CancellationToken ct);

    /// <summary>Yerel ağ erişimini açar/kapatır (sunucu yeniden başlayınca geçerli olur).</summary>
    Task<ConnectionStatus> SetLanEnabledAsync(bool enabled, CancellationToken ct);
}

/// <summary>Varsayılan: ayarlardan okur (Portal:PublicUrl, Mobile:LanUrls, Mobile:LanFingerprint); programdan yapılandırma yoktur.</summary>
public sealed class ConfigurationRemoteAccessHost(IConfiguration configuration) : IRemoteAccessHost
{
    public ConnectionStatus GetStatus()
    {
        var lan = (configuration["Mobile:LanUrls"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var publicUrl = configuration["Portal:PublicUrl"] is { Length: > 0 } p ? p.TrimEnd('/') : null;
        return new ConnectionStatus(lan.Length > 0, lan, configuration["Mobile:LanFingerprint"], publicUrl is not null, publicUrl,
            publicUrl is null ? "not-configured" : "connected", publicUrl is null ? "Uzak erişim adresi tanımlı değil." : null, false);
    }

    public Task<ConnectionStatus> ConfigureCloudflareAsync(string tunnelToken, string publicUrl, CancellationToken ct) => throw NotSupported();

    public Task<ConnectionStatus> DisableRemoteAsync(CancellationToken ct) => throw NotSupported();

    public Task<ConnectionStatus> SetLanEnabledAsync(bool enabled, CancellationToken ct) => throw NotSupported();

    private static Domain.Common.BusinessRuleException NotSupported() =>
        new("Bu kurulumda bağlantı ayarları programdan değiştirilemez (sunucu ayarlarından yapılır).", "not_supported");
}
