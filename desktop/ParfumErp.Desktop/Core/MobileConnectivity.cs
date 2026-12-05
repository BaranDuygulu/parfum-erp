using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using ParfumErp.Api.Infrastructure;
using ParfumErp.Domain.Common;

namespace ParfumErp.Desktop.Core;

/// <summary>Sunucunun yeniden başlatılması (yerel ağ ayarı değişince). Pencere ya da arka plan modu sunucuyu yeniden kurar.</summary>
internal static class ServerRestart
{
    public static event Action? Requested;

    public static void Request() => Task.Run(async () =>
    {
        await Task.Delay(1500); // yanıt istemciye ulaşsın
        Requested?.Invoke();
    });
}

/// <summary>Bu bilgisayarın yerel ağ (Wi-Fi / kablolu) IPv4 adresleri: yalnız özel ağ aralıkları ve varsayılan ağ geçidi olan bağdaştırıcılar.</summary>
internal static class LanNetwork
{
    public static IReadOnlyList<IPAddress> Addresses()
    {
        var list = new List<(IPAddress Ip, bool Wireless)>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
            {
                continue;
            }

            var name = nic.Name + " " + nic.Description;
            if (name.Contains("vEthernet", StringComparison.OrdinalIgnoreCase) || name.Contains("Virtual", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("VMware", StringComparison.OrdinalIgnoreCase) || name.Contains("WSL", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var props = nic.GetIPProperties();
            if (!props.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any)))
            {
                continue;
            }

            foreach (var unicast in props.UnicastAddresses)
            {
                if (unicast.Address.AddressFamily == AddressFamily.InterNetwork && IsPrivate(unicast.Address))
                {
                    list.Add((unicast.Address, nic.NetworkInterfaceType == NetworkInterfaceType.Wireless80211));
                }
            }
        }

        // Kablolu bağlantı önce (mağaza bilgisayarı genelde kablolu), sonra Wi-Fi.
        return list.OrderBy(x => x.Wireless).Select(x => x.Ip).Distinct().ToList();
    }

    public static bool IsPrivate(IPAddress ip)
    {
        var b = ip.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168);
    }

    public static IReadOnlyList<string> Urls(int port) => Addresses().Select(ip => $"https://{ip}:{port}").ToList();
}

/// <summary>
/// Yerel ağ https sertifikası: bu bilgisayarda bir kez üretilir (ECDSA P-256, 10 yıl), dosyada bu Windows kullanıcısına bağlı şifreyle
/// (DPAPI) saklanır. Telefon uygulaması sertifikayı SHA-256 parmak iziyle tanır (QR kod / ilk bağlantıda onay); tarayıcılar uyarı gösterir.
/// </summary>
internal static class LanCertificate
{
    private static string FilePath => Path.Combine(AppPaths.DataRoot, "certs", "lan-https.pfx.dpapi");

    public static X509Certificate2 LoadOrCreate()
    {
        if (File.Exists(FilePath))
        {
            try
            {
                var bytes = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), Entropy, DataProtectionScope.CurrentUser);
                var existing = X509CertificateLoader.LoadPkcs12(bytes, null, TlsKeyFlags);
                if (existing.NotAfter > DateTime.Now.AddDays(30))
                {
                    return existing;
                }
            }
            catch (CryptographicException ex)
            {
                Log.Warn("Yerel ağ sertifikası okunamadı, yenisi üretilecek: " + ex.Message);
            }
        }

        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var request = new CertificateRequest($"CN=Altayli Parfume ({Environment.MachineName})", key, HashAlgorithmName.SHA256);
        var san = new SubjectAlternativeNameBuilder();
        san.AddDnsName(Environment.MachineName.ToLowerInvariant());
        san.AddDnsName("localhost");
        foreach (var ip in LanNetwork.Addresses())
        {
            san.AddIpAddress(ip);
        }

        san.AddIpAddress(IPAddress.Loopback);
        request.CertificateExtensions.Add(san.Build());
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature, true));
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([new Oid("1.3.6.1.5.5.7.3.1")], false));
        using var created = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddYears(10));
        var pfx = created.Export(X509ContentType.Pkcs12);
        Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
        File.WriteAllBytes(FilePath, ProtectedData.Protect(pfx, Entropy, DataProtectionScope.CurrentUser));
        Log.Info("Yerel ağ https sertifikası üretildi: " + Fingerprint(created));
        return X509CertificateLoader.LoadPkcs12(pfx, null, TlsKeyFlags);
    }

    /// <summary>SHA-256 parmak izi (büyük harf onaltılık, ayraçsız). Uygulama aynı biçimde karşılaştırır.</summary>
    public static string Fingerprint(X509Certificate2 certificate) => Convert.ToHexString(SHA256.HashData(certificate.RawData));

    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("ParfumERP.LanHttps.v1");

    // Windows TLS (SChannel) bellekte tutulan (ephemeral) anahtarla sunucu el sıkışması yapamaz: anahtar kullanıcı anahtar deposuna yüklenir.
    // PersistKeySet verilmediği için sertifika nesnesi atılınca anahtar dosyası da silinir; kalıcı kopya yalnız DPAPI'li dosyadır.
    private const X509KeyStorageFlags TlsKeyFlags = X509KeyStorageFlags.UserKeySet;
}

/// <summary>Gizli değerleri (Cloudflare tünel anahtarı) bu Windows kullanıcısına bağlı şifreyle saklar.</summary>
internal static class Secrets
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("ParfumERP.Secrets.v1");

    public static string Protect(string value) =>
        Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(value), Entropy, DataProtectionScope.CurrentUser));

    public static string? Unprotect(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return null;
        }

        try
        {
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(value), Entropy, DataProtectionScope.CurrentUser));
        }
        catch (Exception ex) when (ex is CryptographicException or FormatException)
        {
            Log.Warn("Saklanan anahtar çözülemedi (farklı Windows kullanıcısı?): " + ex.Message);
            return null;
        }
    }
}

/// <summary>
/// Cloudflare Tunnel bağlayıcısı (cloudflared): sunucuyla birlikte başlar, bağlantı koparsa kendisi yeniden bağlanır; süreç kapanırsa
/// artan beklemeyle yeniden başlatılır. Tünel anahtarı komut satırına değil ortam değişkenine (TUNNEL_TOKEN) verilir ve kayda yazılmaz.
/// cloudflared yoksa resmî GitHub sürümünden indirilir ve "Cloudflare, Inc." imzası doğrulanır. SQL Server / LocalDB portları açılmaz:
/// tünel yalnız 127.0.0.1'deki web sunucusuna yönlenir.
/// </summary>
internal sealed class CloudflareTunnel : IDisposable
{
    private const string DownloadUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";
    private readonly object _gate = new();
    private CancellationTokenSource? _cts;
    private Process? _process;

    public static CloudflareTunnel Instance { get; } = new();

    public static string ExePath => Path.Combine(AppPaths.DataRoot, "tools", "cloudflared.exe");

    public string State { get; private set; } = "off";
    public string? Message { get; private set; }

    public void Start(string token, int port)
    {
        Stop();
        lock (_gate)
        {
            _cts = new CancellationTokenSource();
            State = "starting";
            Message = "Tünel başlatılıyor…";
            var ct = _cts.Token;
            _ = Task.Run(() => RunLoopAsync(token, port, ct), ct);
        }
    }

    public void Stop()
    {
        lock (_gate)
        {
            _cts?.Cancel();
            _cts = null;
            KillProcess();
            State = "off";
            Message = null;
        }
    }

    public void Dispose() => Stop();

    private async Task RunLoopAsync(string token, int port, CancellationToken ct)
    {
        var delay = TimeSpan.FromSeconds(5);
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await EnsureBinaryAsync(ct);
                var started = DateTime.UtcNow;
                await RunOnceAsync(token, port, ct);
                if (DateTime.UtcNow - started > TimeSpan.FromMinutes(5))
                {
                    delay = TimeSpan.FromSeconds(5);
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                State = "error";
                Message = ex.Message;
                Log.Warn("Cloudflare Tunnel: " + ex.Message);
            }

            if (ct.IsCancellationRequested)
            {
                return;
            }

            State = "error";
            Message ??= "Tünel bağlantısı kesildi; yeniden deneniyor.";
            await Task.Delay(delay, ct).ContinueWith(_ => { }, CancellationToken.None);
            delay = TimeSpan.FromSeconds(Math.Min(60, delay.TotalSeconds * 2));
        }
    }

    private async Task RunOnceAsync(string token, int port, CancellationToken ct)
    {
        var info = new ProcessStartInfo(ExePath, $"tunnel --no-autoupdate --loglevel info run")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            RedirectStandardOutput = true,
            StandardErrorEncoding = Encoding.UTF8,
            StandardOutputEncoding = Encoding.UTF8,
        };
        info.Environment["TUNNEL_TOKEN"] = token;
        // Tünel panelde hedefi http://localhost:<port> olarak tanımlanır; burada yalnız bilgi amaçlı.
        info.Environment["TUNNEL_ORIGIN_CERT"] = "";
        using var process = new Process { StartInfo = info, EnableRaisingEvents = true };
        void OnLine(string? line)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                return;
            }

            var clean = line.Replace(token, "***", StringComparison.Ordinal);
            if (clean.Contains("Registered tunnel connection", StringComparison.OrdinalIgnoreCase) ||
                clean.Contains("Connection registered", StringComparison.OrdinalIgnoreCase))
            {
                State = "connected";
                Message = "Tünel bağlı.";
            }
            else if (clean.Contains(" ERR ", StringComparison.Ordinal) || clean.Contains("error=", StringComparison.OrdinalIgnoreCase))
            {
                if (State != "connected")
                {
                    State = "error";
                }

                Message = Shorten(clean);
                Log.Warn("cloudflared: " + Shorten(clean));
            }
        }

        process.OutputDataReceived += (_, e) => OnLine(e.Data);
        process.ErrorDataReceived += (_, e) => OnLine(e.Data);
        process.Start();
        lock (_gate)
        {
            _process = process;
        }

        process.BeginErrorReadLine();
        process.BeginOutputReadLine();
        Log.Info($"Cloudflare Tunnel başlatıldı (yerel hedef http://127.0.0.1:{port}).");
        try
        {
            await process.WaitForExitAsync(ct);
        }
        finally
        {
            lock (_gate)
            {
                if (ReferenceEquals(_process, process))
                {
                    _process = null;
                }
            }

            if (!process.HasExited)
            {
                try { process.Kill(entireProcessTree: true); } catch { /* kapanmış */ }
            }
        }

        if (!ct.IsCancellationRequested)
        {
            Message = $"cloudflared kapandı (kod {process.ExitCode}). Anahtarı ve internet bağlantısını kontrol edin.";
        }
    }

    private async Task EnsureBinaryAsync(CancellationToken ct)
    {
        if (File.Exists(ExePath) && Authenticode.IsSignedBy(ExePath, "Cloudflare, Inc.", out _))
        {
            return;
        }

        State = "starting";
        Message = "Cloudflare bağlayıcısı (cloudflared) indiriliyor…";
        Directory.CreateDirectory(Path.GetDirectoryName(ExePath)!);
        var temp = ExePath + ".download";
        using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) })
        {
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"ParfumERP/{AppPaths.Version}");
            await using var source = await http.GetStreamAsync(DownloadUrl, ct);
            await using var target = File.Create(temp);
            await source.CopyToAsync(target, ct);
        }

        if (!Authenticode.IsSignedBy(temp, "Cloudflare, Inc.", out var detail))
        {
            File.Delete(temp);
            throw new InvalidOperationException("İndirilen cloudflared dosyasının imzası doğrulanamadı; çalıştırılmadı. " + detail);
        }

        File.Move(temp, ExePath, overwrite: true);
    }

    private void KillProcess()
    {
        var process = _process;
        _process = null;
        if (process is { HasExited: false })
        {
            try { process.Kill(entireProcessTree: true); } catch { /* kapanmış */ }
        }
    }

    private static string Shorten(string line) => line.Length > 300 ? line[..300] : line;
}

/// <summary>Masaüstü kurulumunun bağlantı yönetimi: yerel ağ (https) + Cloudflare Tunnel. Ayarlar config.json'da saklanır.</summary>
internal sealed class DesktopRemoteAccessHost(AppConfig config, string? lanFingerprint, bool lanListening) : IRemoteAccessHost
{
    public ConnectionStatus GetStatus()
    {
        var tunnel = CloudflareTunnel.Instance;
        var configured = config.TunnelEnabled && !string.IsNullOrEmpty(config.TunnelTokenProtected) && config.PublicUrl is { Length: > 0 };
        return new ConnectionStatus(
            config.LanEnabled && lanListening,
            config.LanEnabled && lanListening ? LanNetwork.Urls(config.LanPort) : [],
            config.LanEnabled && lanListening ? lanFingerprint : null,
            configured,
            configured ? config.PublicUrl : null,
            configured ? tunnel.State : "not-configured",
            configured ? tunnel.Message : "Cloudflare Tunnel yapılandırılmadı (Cloudflare hesabı, alan adı ve tünel anahtarı gerekir).",
            true,
            config.LanEnabled != lanListening);
    }

    public async Task<ConnectionStatus> ConfigureCloudflareAsync(string tunnelToken, string publicUrl, CancellationToken ct)
    {
        config.TunnelTokenProtected = Secrets.Protect(tunnelToken);
        config.PublicUrl = publicUrl;
        config.TunnelEnabled = true;
        config.Save();
        Log.Info($"Cloudflare Tunnel yapılandırıldı: {publicUrl}");
        CloudflareTunnel.Instance.Start(tunnelToken, config.Port);
        // Bağlantı kurulana kadar kısa bir süre bekle (ekranda doğru durum görünsün).
        for (var i = 0; i < 40 && CloudflareTunnel.Instance.State is "starting"; i++)
        {
            await Task.Delay(500, ct);
        }

        return GetStatus();
    }

    public Task<ConnectionStatus> DisableRemoteAsync(CancellationToken ct)
    {
        CloudflareTunnel.Instance.Stop();
        config.TunnelEnabled = false;
        config.TunnelTokenProtected = null;
        config.PublicUrl = null;
        config.Save();
        Log.Info("Cloudflare Tunnel kapatıldı ve anahtar silindi.");
        return Task.FromResult(GetStatus());
    }

    public Task<ConnectionStatus> SetLanEnabledAsync(bool enabled, CancellationToken ct)
    {
        if (config.LanEnabled != enabled)
        {
            config.LanEnabled = enabled;
            config.Save();
            Log.Info($"Yerel ağ erişimi {(enabled ? "açıldı" : "kapatıldı")}; sunucu yeniden başlatılıyor.");
            ServerRestart.Request();
        }

        return Task.FromResult(GetStatus());
    }

    /// <summary>Sunucu başlarken: yapılandırılmışsa tüneli başlatır.</summary>
    public static void StartTunnelIfConfigured(AppConfig config)
    {
        if (config.TunnelEnabled && Secrets.Unprotect(config.TunnelTokenProtected) is { } token)
        {
            CloudflareTunnel.Instance.Start(token, config.Port);
        }
    }
}

/// <summary>Windows güvenlik duvarı: yerel ağdan (özel/etki alanı profili) https portuna gelen bağlantılara izin. Genel (Public) ağda kapalı kalır.</summary>
internal static class Firewall
{
    public const string RuleName = "Altayli Parfume - yerel ag (https)";

    public static bool IsRulePresent(int port)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("netsh.exe", $"advfirewall firewall show rule name=\"{RuleName}\"")
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
            })!;
            var output = p.StandardOutput.ReadToEnd();
            p.WaitForExit(10000);
            return p.ExitCode == 0 && output.Contains(port.ToString(), StringComparison.Ordinal);
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return false;
        }
    }

    public static async Task<string> AllowLanPortAsync(int port, CancellationToken ct)
    {
        if (IsRulePresent(port))
        {
            return "Güvenlik duvarı izni mevcut";
        }

        try
        {
            var args = $"advfirewall firewall add rule name=\"{RuleName}\" dir=in action=allow protocol=TCP localport={port} profile=private,domain";
            using var p = Process.Start(new ProcessStartInfo("netsh.exe", args) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden })!;
            await p.WaitForExitAsync(ct);
            return p.ExitCode == 0 ? $"Güvenlik duvarında yerel ağ izni eklendi (TCP {port}, özel ağ)" : $"Güvenlik duvarı izni eklenemedi (kod {p.ExitCode})";
        }
        catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            return "Güvenlik duvarı izni için Windows onayı verilmedi (yerel ağ erişimi engellenebilir)";
        }
    }
}

/// <summary>Güç ayarı: prize takılıyken uyku kapatılır (pil ve ekran ayarları değişmez). Yönetici yetkisi gerekmez.</summary>
internal static class Power
{
    public static string PreventSleepOnAc()
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("powercfg.exe", "/change standby-timeout-ac 0") { UseShellExecute = false, CreateNoWindow = true })!;
            p.WaitForExit(15000);
            return p.ExitCode == 0 ? "Prizdeyken uyku kapatıldı" : $"Uyku ayarı değiştirilemedi (kod {p.ExitCode})";
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return "Uyku ayarı değiştirilemedi: " + ex.Message;
        }
    }
}