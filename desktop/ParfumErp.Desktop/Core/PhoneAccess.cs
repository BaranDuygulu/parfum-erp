using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// Telefon erişimi (aracı portalı): Tailscale ile güvenli (https) adres. Adımlar: Tailscale yoksa resmî MSI'ı indir, "Tailscale Inc."
/// imzasını doğrula, yönetici onayıyla kur → hesap girişi gerekiyorsa tarayıcıda aç ve bekle → cihaz adını ayarla → programın sunucusunu
/// <c>tailscale serve</c> ile https olarak yayınla → adresi döndür. Hesap girişi ve tailnet'te "Serve" özelliğinin açılması kullanıcının
/// kendi Tailscale hesabında yapılır; bu adımlarda sayfa tarayıcıda açılır ve tamamlanması beklenir (en fazla birkaç dakika).
/// </summary>
/// <summary>Telefon erişiminin tamamı: arka plan sunucusu kaydı → Tailscale → adresin kaydı → sunucunun arka planda başlatılması.</summary>
internal static class PhoneAccessSetup
{
    public static async Task<string> RunAsync(AppConfig config, IProgress<string> progress, CancellationToken ct)
    {
        progress.Report("Sunucunun pencere kapalıyken de çalışması ayarlanıyor…");
        if (BackgroundTask.Run(register: true) != 0)
        {
            throw new InstallException("Arka plan sunucusu kaydı yapılamadı.");
        }

        var url = await PhoneAccess.SetupAsync(config.Port, progress, ct);
        config.PhoneUrl = url;
        config.Save();
        Log.Info($"Telefon erişimi hazır: {url}");

        // Sunucu şimdi arka planda çalışsın (oturum açılışını beklemeden); program penceresi açılınca ona bağlanır.
        if (await ServerHost.FindRunningAsync(config.Port, ct) is null && config.InstallDir is { Length: > 0 } dir)
        {
            var exe = Path.Combine(dir, AppPaths.ExeFileName);
            if (File.Exists(exe))
            {
                Process.Start(new ProcessStartInfo(exe, "--app --headless") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = dir });
            }
        }

        return url;
    }

    /// <summary>Prize takılıyken uyku kapatılır (pil ve ekran ayarları değişmez). Yönetici yetkisi gerekmez.</summary>
    public static string PreventSleepOnAc()
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("powercfg.exe", "/change standby-timeout-ac 0") { UseShellExecute = false, CreateNoWindow = true })!;
            p.WaitForExit(15000);
            return p.ExitCode == 0 ? "Prizdeyken uyku kapatıldı" : $"Uyku ayarı değiştirilemedi (kod {p.ExitCode})";
        }
        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException)
        {
            return "Uyku ayarı değiştirilemedi: " + ex.Message;
        }
    }
}

internal static partial class PhoneAccess
{
    private const string MsiUrl = "https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi";
    private static readonly TimeSpan UserWait = TimeSpan.FromMinutes(10);

    public static string TailscaleExe => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Tailscale", "tailscale.exe");

    public static bool IsInstalled => File.Exists(TailscaleExe);

    /// <summary>Tailscale'i kurar (gerekirse), bağlar ve yerel sunucuyu https ile yayınlar. Dönen: telefon adresi (https://...).</summary>
    public static async Task<string> SetupAsync(int port, IProgress<string> progress, CancellationToken ct)
    {
        await EnsureInstalledAsync(progress, ct);
        await EnsureConnectedAsync(progress, ct);

        // Cihaz adı zaten "altayli-..." ise dokunulmaz (adres değişmesin); değilse altayli-<bilgisayar adı> yapılır.
        var current = (await StatusAsync(ct))?.RootElement.GetProperty("Self").GetProperty("HostName").GetString() ?? "";
        if (!current.StartsWith("altayli-", StringComparison.OrdinalIgnoreCase))
        {
            await RunAsync($"set --hostname {Hostname()}", TimeSpan.FromSeconds(30), null, ct); // değiştirilemezse mevcut ad kalır
        }

        progress.Report("Portal güvenli (https) adresle yayınlanıyor…");
        var (code, output) = await RunAsync($"serve --bg --https=443 http://127.0.0.1:{port}", UserWait,
            url => progress.Report("Tailscale hesabınızda \"Serve\" özelliğini açın (tarayıcıda açıldı), sonra bekleyin…"), ct);
        if (code != 0)
        {
            throw new InstallException("Tailscale yayınlama (serve) tamamlanamadı: " + Last(output));
        }

        var dns = (await StatusAsync(ct))?.RootElement.GetProperty("Self").GetProperty("DNSName").GetString()?.TrimEnd('.');
        if (string.IsNullOrWhiteSpace(dns))
        {
            throw new InstallException("Tailscale adresi okunamadı.");
        }

        return "https://" + dns;
    }

    private static async Task EnsureInstalledAsync(IProgress<string> progress, CancellationToken ct)
    {
        if (IsInstalled)
        {
            return;
        }

        progress.Report("Tailscale indiriliyor (resmî adres: pkgs.tailscale.com)…");
        Directory.CreateDirectory(AppPaths.SetupWorkDir);
        var msi = Path.Combine(AppPaths.SetupWorkDir, "tailscale-setup.msi");
        using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) })
        {
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"ParfumERP-Setup/{AppPaths.Version}");
            await using var source = await http.GetStreamAsync(MsiUrl, ct);
            await using var target = File.Create(msi);
            await source.CopyToAsync(target, ct);
        }

        if (!Authenticode.IsSignedBy(msi, "Tailscale Inc.", out var signer))
        {
            File.Delete(msi);
            throw new InstallException("İndirilen Tailscale dosyasının imzası doğrulanamadı; kurulmadı. " + signer);
        }

        progress.Report("Tailscale kuruluyor. Windows onay isterse \"Evet\"i seçin…");
        try
        {
            using var process = Process.Start(new ProcessStartInfo("msiexec.exe", $"/i \"{msi}\" /quiet /norestart")
            {
                UseShellExecute = true,
                Verb = "runas",
            })!;
            await process.WaitForExitAsync(ct);
            if (process.ExitCode is not (0 or 3010))
            {
                throw new InstallException($"Tailscale kurulumu başarısız (kod {process.ExitCode}).");
            }
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            throw new InstallException("Tailscale kurulumu için Windows onayı verilmedi.");
        }

        for (var i = 0; i < 30 && !IsInstalled; i++)
        {
            await Task.Delay(1000, ct);
        }

        if (!IsInstalled)
        {
            throw new InstallException("Tailscale kuruldu ama tailscale.exe bulunamadı.");
        }
    }

    private static async Task EnsureConnectedAsync(IProgress<string> progress, CancellationToken ct)
    {
        if (await BackendStateAsync(ct) == "Running")
        {
            return;
        }

        progress.Report("Tailscale hesabına giriş bekleniyor (tarayıcıda açılır)…");
        // "up" oturum açılana kadar bekler; giriş adresi yazılınca tarayıcıda açılır.
        var up = RunAsync("up --unattended", UserWait, _ => progress.Report("Tarayıcıda açılan sayfadan Tailscale hesabınıza giriş yapın…"), ct);
        var deadline = DateTime.UtcNow + UserWait;
        while (DateTime.UtcNow < deadline)
        {
            if (await BackendStateAsync(ct) == "Running")
            {
                return;
            }

            if (up.IsCompleted && (await up).Code != 0)
            {
                throw new InstallException("Tailscale bağlanamadı: " + Last((await up).Output));
            }

            await Task.Delay(2000, ct);
        }

        throw new InstallException("Tailscale hesabına giriş yapılmadı (süre doldu).");
    }

    private static async Task<string?> BackendStateAsync(CancellationToken ct) =>
        (await StatusAsync(ct))?.RootElement.TryGetProperty("BackendState", out var s) == true ? s.GetString() : null;

    private static async Task<JsonDocument?> StatusAsync(CancellationToken ct)
    {
        var (_, output) = await RunAsync("status --json", TimeSpan.FromSeconds(20), null, ct);
        var start = output.IndexOf('{');
        if (start < 0)
        {
            return null;
        }

        try
        {
            return JsonDocument.Parse(output[start..]);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>Tailscale komutu çalıştırır; çıktıda bir giriş/onay adresi görünürse tarayıcıda açar.</summary>
    private static async Task<(int Code, string Output)> RunAsync(string arguments, TimeSpan timeout, Action<string>? onUrl, CancellationToken ct)
    {
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo(TailscaleExe, arguments)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            },
        };
        var output = new StringBuilder();
        var opened = false;
        void OnLine(string? line)
        {
            if (line is null)
            {
                return;
            }

            lock (output)
            {
                output.AppendLine(line);
            }

            if (!opened && onUrl is not null && LoginUrl().Match(line) is { Success: true } m)
            {
                opened = true;
                Log.Info($"Tailscale: tarayıcıda açılıyor: {m.Value}");
                WindowsIntegration.OpenInShell(m.Value);
                onUrl(m.Value);
            }
        }

        process.OutputDataReceived += (_, e) => OnLine(e.Data);
        process.ErrorDataReceived += (_, e) => OnLine(e.Data);
        process.Start();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try
        {
            await process.WaitForExitAsync(cts.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            try { process.Kill(entireProcessTree: true); } catch { /* kapanmış */ }
            return (-1, output + "(zaman aşımı)");
        }

        return (process.ExitCode, output.ToString());
    }

    /// <summary>Cihaz adı: altayli-&lt;bilgisayar adı&gt; (küçük harf, yalnız harf/rakam/-).</summary>
    private static string Hostname()
    {
        var name = Regex.Replace(Environment.MachineName.ToLowerInvariant(), "[^a-z0-9-]", "-").Trim('-');
        var host = "altayli-" + (name.Length == 0 ? "dukkan" : name);
        return host.Length > 40 ? host[..40].TrimEnd('-') : host;
    }

    private static string Last(string output) =>
        output.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).LastOrDefault() ?? "";

    [GeneratedRegex(@"https://login\.tailscale\.com/\S+")]
    private static partial Regex LoginUrl();
}
