using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using ParfumErp.Api.Infrastructure;
using ParfumErp.Api.Security;
using ParfumErp.Application.Features.Mobile;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

public sealed record ApkInfo(int VersionCode, string VersionName, string Url, string? Sha256, long? Size);

public sealed record MobileInfoDto(string App, string ServerVersion, ApkInfo? Apk, string? PublicUrl);

public sealed record MobileConnectionDto(IReadOnlyList<string> LanUrls, string? LanFingerprint, string? PublicUrl, string TunnelState);

public sealed record CloudflareInput(string TunnelToken, string PublicUrl);

public sealed record LanInput(bool Enabled);

public sealed record MobileAccessInput(bool Enabled);

public sealed record HttpsCheckResult(bool Ok, string Url, int? StatusCode, string Message, long ElapsedMs);

/// <summary>Mobil uygulamanın kullandığı uç noktalar.</summary>
[ApiController]
[Route("api/mobile")]
public sealed class MobileController(MobileService mobile, IRemoteAccessHost remote, IWebHostEnvironment environment, IConfiguration configuration)
    : ControllerBase
{
    /// <summary>Sunucu kimliği ve indirilebilir Android uygulamasının sürümü (uygulama güncelleme denetimi; oturum gerekmez).</summary>
    [HttpGet("info")]
    [AllowAnonymous]
    public MobileInfoDto Info() =>
        new("ParfumERP", configuration["Backup:AppVersion"] ?? typeof(MobileController).Assembly.GetName().Version?.ToString() ?? "",
            ReadApk(environment), remote.GetStatus().PublicUrl);

    /// <summary>Bağlantı adresleri (yerel ağ + uzak). Uygulama mağazadayken yerel ağı, dışarıdayken uzak adresi seçer.</summary>
    [HttpGet("connection")]
    public MobileConnectionDto Connection()
    {
        var status = remote.GetStatus();
        return new MobileConnectionDto(status.LanEnabled ? status.LanUrls : [], status.LanEnabled ? status.LanFingerprint : null, status.PublicUrl,
            status.TunnelState);
    }

    [HttpPost("heartbeat")]
    public Task<HeartbeatResult> Heartbeat(HeartbeatRequest request, CancellationToken ct) => mobile.HeartbeatAsync(request, ct);

    internal static ApkInfo? ReadApk(IWebHostEnvironment environment)
    {
        var root = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
        var manifest = Path.Combine(root, "indir", "apk.json");
        if (!System.IO.File.Exists(manifest))
        {
            return null;
        }

        try
        {
            using var stream = System.IO.File.OpenRead(manifest);
            var info = JsonSerializer.Deserialize<ApkInfo>(stream, new JsonSerializerOptions(JsonSerializerDefaults.Web));
            return info is null ? null : info with { Url = "/indir/altayli-parfume.apk" };
        }
        catch (JsonException)
        {
            return null;
        }
    }
}

/// <summary>Yönetici: mobil bağlantı ve senkronizasyon yönetimi, uzak erişim (Cloudflare Tunnel) ve yerel ağ ayarı.</summary>
[ApiController]
[Route("api/mobile/admin")]
[HasPermission(P.UsersManage)]
public sealed class MobileAdminController(MobileService mobile, IRemoteAccessHost remote, IMemoryCache cache, IHttpClientFactory httpFactory)
    : ControllerBase
{
    [HttpGet]
    public Task<MobileOverviewDto> Overview(CancellationToken ct) => mobile.OverviewAsync(ct);

    [HttpGet("events")]
    public Task<IReadOnlyList<MobileSyncEventDto>> Events([FromQuery] MobileSyncStatus? status, [FromQuery] int take = 200, CancellationToken ct = default) =>
        mobile.EventsAsync(status, take, ct);

    [HttpPost("sessions/{id:guid}/revoke")]
    public async Task<IActionResult> Revoke(Guid id, CancellationToken ct)
    {
        await mobile.RevokeSessionAsync(id, ct);
        SessionValidationMiddleware.Forget(cache, id);
        return NoContent();
    }

    [HttpPut("users/{id:int}/mobile-access")]
    public async Task<IActionResult> MobileAccess(int id, MobileAccessInput input, CancellationToken ct)
    {
        await mobile.SetMobileAccessAsync(id, input.Enabled, ct);
        return NoContent();
    }

    [HttpPost("reset-requests/{id:int}/handled")]
    public async Task<IActionResult> ResetHandled(int id, CancellationToken ct)
    {
        await mobile.HandleResetRequestAsync(id, ct);
        return NoContent();
    }

    [HttpGet("connection")]
    public ConnectionStatus Connection() => remote.GetStatus();

    /// <summary>Cloudflare Tunnel'ı yapılandırır. Anahtar ekrana ve kayıtlara yazılmaz; bilgisayarda şifreli saklanır.</summary>
    [HttpPut("remote/cloudflare"), HasPermission(P.SettingsManage)]
    public async Task<ConnectionStatus> Cloudflare(CloudflareInput input, CancellationToken ct)
    {
        var token = input.TunnelToken?.Trim() ?? "";
        if (!LooksLikeTunnelToken(token))
        {
            throw new BusinessRuleException("Tünel anahtarı geçersiz görünüyor. Cloudflare panelinde tünelin \"Install connector\" ekranındaki " +
                                            "uzun anahtarı (eyJ… ile başlar) yapıştırın.", "invalid_token");
        }

        if (!Uri.TryCreate(input.PublicUrl?.Trim(), UriKind.Absolute, out var url) || url.Scheme != Uri.UriSchemeHttps || url.IsLoopback ||
            url.HostNameType != UriHostNameType.Dns || !url.Host.Contains('.'))
        {
            throw new BusinessRuleException("Genel adres https:// ile başlayan bir alan adı olmalı (ör. https://erp.alanadiniz.com).", "invalid_url");
        }

        return await remote.ConfigureCloudflareAsync(token, $"https://{url.Host}", ct);
    }

    [HttpDelete("remote"), HasPermission(P.SettingsManage)]
    public Task<ConnectionStatus> DisableRemote(CancellationToken ct) => remote.DisableRemoteAsync(ct);

    [HttpPut("lan"), HasPermission(P.SettingsManage)]
    public Task<ConnectionStatus> Lan(LanInput input, CancellationToken ct) => remote.SetLanEnabledAsync(input.Enabled, ct);

    /// <summary>HTTPS kontrolü: sunucu kendi genel adresine internet üzerinden bağlanır (Cloudflare → tünel → bu bilgisayar).</summary>
    [HttpPost("remote/check")]
    public async Task<HttpsCheckResult> CheckRemote(CancellationToken ct)
    {
        var publicUrl = remote.GetStatus().PublicUrl;
        if (publicUrl is null)
        {
            return new HttpsCheckResult(false, "", null, "Uzak erişim adresi yapılandırılmadı.", 0);
        }

        var url = publicUrl.TrimEnd('/') + "/health";
        var watch = System.Diagnostics.Stopwatch.StartNew();
        try
        {
            using var http = httpFactory.CreateClient("remote-check");
            http.Timeout = TimeSpan.FromSeconds(12);
            using var response = await http.GetAsync(url, ct);
            var body = await response.Content.ReadAsStringAsync(ct);
            var ok = response.IsSuccessStatusCode && body.Contains("\"app\":\"ParfumERP\"", StringComparison.Ordinal);
            return new HttpsCheckResult(ok, url, (int)response.StatusCode,
                ok ? "Genel https adresi bu sunucuya ulaşıyor." : $"Adres yanıt verdi ama bu sunucu değil ya da hata döndü (HTTP {(int)response.StatusCode}).",
                watch.ElapsedMilliseconds);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return new HttpsCheckResult(false, url, null, "Adrese ulaşılamadı: " + ex.Message, watch.ElapsedMilliseconds);
        }
    }

    /// <summary>Cloudflare tünel anahtarı: base64 JSON { a: hesap, t: tünel kimliği, s: gizli }.</summary>
    internal static bool LooksLikeTunnelToken(string token)
    {
        if (token.Length is < 50 or > 4000 || token.Any(char.IsWhiteSpace))
        {
            return false;
        }

        try
        {
            var padded = token.Replace('-', '+').Replace('_', '/');
            padded = padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '=');
            using var doc = JsonDocument.Parse(Convert.FromBase64String(padded));
            return doc.RootElement.TryGetProperty("a", out _) && doc.RootElement.TryGetProperty("t", out _) && doc.RootElement.TryGetProperty("s", out _);
        }
        catch (Exception ex) when (ex is FormatException or JsonException)
        {
            return false;
        }
    }
}
