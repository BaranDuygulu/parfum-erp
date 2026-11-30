using System.ComponentModel;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// Önkoşullar: Microsoft SQL Server Express LocalDB (veritabanı motoru) ve Microsoft Edge WebView2 (uygulama penceresi).
/// Eksikse Microsoft'un resmi adreslerinden indirilir, imzası doğrulanır ve sessizce kurulur.
/// </summary>
internal static class Prerequisites
{
    // Microsoft'un kalıcı yönlendirme bağlantıları (sabit indirme adresleri zamanla değişiyor): SQL Server 2022, 2025, 2019
    // Express önyükleyicileri. LocalDB kurulum paketini (SqlLocalDB.msi) Microsoft'tan önyükleyici indirir; ilki olmazsa sıradaki denenir.
    private static readonly string[] SqlExpressBootstrapperUrls =
    [
        "https://go.microsoft.com/fwlink/?LinkID=2215160",
        "https://go.microsoft.com/fwlink/p/?linkid=2216019",
        "https://go.microsoft.com/fwlink/?linkid=866658",
    ];

    public const string ManualLocalDbHelp =
        "Elle kurmak için: https://www.microsoft.com/tr-tr/sql-server/sql-server-downloads adresinden SQL Server Express'i indirip \"Medya indir → LocalDB\" seçeneğiyle " +
        "SqlLocalDB.msi'yi kurun, sonra Altaylı Parfüme kurulumunu yeniden çalıştırın.";

    // Microsoft Edge WebView2 Evergreen önyükleyicisi.
    private const string WebView2BootstrapperUrl = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

    // ---------------------------------------------------------------- LocalDB

    public static bool IsLocalDbInstalled() => InstalledLocalDbVersions().Count > 0;

    public static IReadOnlyList<string> InstalledLocalDbVersions()
    {
        using var root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Microsoft SQL Server Local DB\Installed Versions");
        return key?.GetSubKeyNames() ?? [];
    }

    public static string? FindSqlLocalDbExe()
    {
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var root = Path.Combine(programFiles, "Microsoft SQL Server");
        if (!Directory.Exists(root))
        {
            return null;
        }

        return Directory.EnumerateDirectories(root)
            .Select(d => Path.Combine(d, "Tools", "Binn", "SqlLocalDB.exe"))
            .Where(File.Exists)
            .OrderByDescending(p => p, StringComparer.OrdinalIgnoreCase)
            .FirstOrDefault();
    }

    /// <summary>MSSQLLocalDB örneğini başlatır (yoksa oluşturur). Başarısız olsa da ilk bağlantı örneği başlatmayı dener.</summary>
    public static async Task StartLocalDbAsync(CancellationToken ct)
    {
        var exe = FindSqlLocalDbExe();
        if (exe is null)
        {
            return;
        }

        var (code, output) = await RunAsync(exe, "start MSSQLLocalDB", TimeSpan.FromMinutes(2), ct);
        if (code != 0)
        {
            Log.Warn($"SqlLocalDB start: {code} {output}");
            (code, output) = await RunAsync(exe, "create MSSQLLocalDB -s", TimeSpan.FromMinutes(2), ct);
            Log.Info($"SqlLocalDB create: {code} {output}");
        }
    }

    /// <summary>
    /// LocalDB'yi kurar. İndirme + kurulum tek bir yönetici işleminde yapılır (kullanıcı bir kez Windows onayı verir):
    /// bu exe "--setup-localdb" ile yükseltilmiş olarak yeniden çalışır.
    /// </summary>
    public static async Task InstallLocalDbAsync(CancellationToken ct)
    {
        Directory.CreateDirectory(AppPaths.SetupWorkDir);
        var resultFile = Path.Combine(AppPaths.SetupWorkDir, "localdb-result.txt");
        File.Delete(resultFile);

        var start = new ProcessStartInfo(AppPaths.CurrentExe, $"--setup-localdb \"{AppPaths.SetupWorkDir}\"")
        {
            UseShellExecute = true,
            Verb = "runas",
            WindowStyle = ProcessWindowStyle.Hidden,
        };

        Process process;
        try
        {
            process = Process.Start(start) ?? throw new InvalidOperationException("Kurulum işlemi başlatılamadı.");
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            throw new InstallException("Windows yönetici onayı verilmedi. Veritabanı motoru (SQL Server LocalDB) kurulamadı; " +
                                       "kurulumu tekrar başlatıp onay penceresinde \"Evet\"i seçin.");
        }

        using (process)
        {
            await process.WaitForExitAsync(ct);
            var detail = File.Exists(resultFile) ? await File.ReadAllTextAsync(resultFile, ct) : "";
            if (process.ExitCode != 0 || !IsLocalDbInstalled())
            {
                throw new InstallException($"SQL Server LocalDB kurulamadı (kod {process.ExitCode}). {detail} {ManualLocalDbHelp}".Trim());
            }
        }
    }

    /// <summary>Yükseltilmiş (yönetici) süreçte çalışır: önyükleyiciyi indirir, LocalDB paketini indirir, kurar.</summary>
    public static async Task<int> RunElevatedLocalDbSetupAsync(string workDir)
    {
        var resultFile = Path.Combine(workDir, "localdb-result.txt");
        try
        {
            Directory.CreateDirectory(workDir);
            var msi = await DownloadLocalDbPackageAsync(workDir);
            EnsureMicrosoftSigned(msi);
            int code;
            string output;

            var msiLog = Path.Combine(workDir, "SqlLocalDB-kurulum.log");
            Log.Info($"LocalDB kuruluyor: {msi}");
            (code, output) = await RunAsync("msiexec.exe",
                $"/i \"{msi}\" /qn /norestart IACCEPTSQLLOCALDBLICENSETERMS=YES /l*v \"{msiLog}\"",
                TimeSpan.FromMinutes(20), CancellationToken.None);
            Log.Info($"SqlLocalDB.msi kurulum sonucu: {code}");
            if (code is not (0 or 3010 or 1641))
            {
                await File.WriteAllTextAsync(resultFile, $"msiexec hata kodu {code}. Ayrıntı: {msiLog}");
                return code;
            }

            await File.WriteAllTextAsync(resultFile, "OK");
            return 0;
        }
        catch (Exception ex)
        {
            Log.Error("LocalDB kurulumu", ex);
            await File.WriteAllTextAsync(resultFile, ex.Message);
            return 1;
        }
    }

    /// <summary>Önyükleyiciyi indirir (imzasını doğrular) ve LocalDB medyasını indirtir; bir sürüm olmazsa sıradakini dener.</summary>
    private static async Task<string> DownloadLocalDbPackageAsync(string workDir)
    {
        var errors = new List<string>();
        for (var i = 0; i < SqlExpressBootstrapperUrls.Length; i++)
        {
            try
            {
                var bootstrapper = Path.Combine(workDir, $"SQL-SSEI-Expr-{i}.exe");
                await DownloadAsync(SqlExpressBootstrapperUrls[i], bootstrapper, CancellationToken.None);
                EnsureMicrosoftSigned(bootstrapper);

                var media = Path.Combine(workDir, $"media-{i}");
                Directory.CreateDirectory(media);
                var (code, output) = await RunAsync(bootstrapper, $"/Action=Download /MediaPath=\"{media}\" /MediaType=LocalDB /Quiet",
                    TimeSpan.FromMinutes(20), CancellationToken.None);
                Log.Info($"LocalDB medyası indirme ({SqlExpressBootstrapperUrls[i]}): kod {code} {output}");

                var msi = Directory.EnumerateFiles(media, "SqlLocalDB.msi", SearchOption.AllDirectories).FirstOrDefault();
                if (msi is not null)
                {
                    return msi;
                }

                errors.Add($"önyükleyici {i + 1}: SqlLocalDB.msi oluşmadı (kod {code})");
            }
            catch (Exception ex)
            {
                errors.Add($"önyükleyici {i + 1}: {ex.Message}");
                Log.Warn($"LocalDB medyası indirilemedi ({SqlExpressBootstrapperUrls[i]}): {ex.Message}");
            }
        }

        throw new InstallException("SQL Server LocalDB indirilemedi (" + string.Join("; ", errors) + "). İnternet bağlantınızı kontrol edin. " +
                                   ManualLocalDbHelp);
    }

    // ---------------------------------------------------------------- WebView2

    public static string? WebView2Version()
    {
        try
        {
            return CoreWebView2Environment.GetAvailableBrowserVersionString();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            return null;
        }
    }

    public static async Task InstallWebView2Async(CancellationToken ct)
    {
        Directory.CreateDirectory(AppPaths.SetupWorkDir);
        var setup = Path.Combine(AppPaths.SetupWorkDir, "MicrosoftEdgeWebview2Setup.exe");
        await DownloadAsync(WebView2BootstrapperUrl, setup, ct);
        EnsureMicrosoftSigned(setup);
        var (code, _) = await RunAsync(setup, "/silent /install", TimeSpan.FromMinutes(15), ct);
        if (WebView2Version() is null)
        {
            throw new InstallException($"Microsoft Edge WebView2 kurulamadı (kod {code}).");
        }
    }

    // ---------------------------------------------------------------- yardımcılar

    private static void EnsureMicrosoftSigned(string path)
    {
        if (!Authenticode.IsSignedByMicrosoft(path, out var detail))
        {
            File.Delete(path);
            throw new InstallException($"{Path.GetFileName(path)} Microsoft imzalı değil, güvenlik nedeniyle çalıştırılmadı. {detail}");
        }

        Log.Info($"İmza doğrulandı: {Path.GetFileName(path)} — {detail}");
    }

    private static async Task DownloadAsync(string url, string target, CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(15) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"ParfumERP-Setup/{AppPaths.Version}");
        try
        {
            using var response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
            response.EnsureSuccessStatusCode();
            await using var source = await response.Content.ReadAsStreamAsync(ct);
            await using var file = File.Create(target);
            await source.CopyToAsync(file, ct);
        }
        catch (HttpRequestException ex)
        {
            throw new InstallException("İndirme başarısız. İnternet bağlantınızı kontrol edip tekrar deneyin. (" + ex.Message + ")");
        }

        Log.Info($"İndirildi: {url} → {target} ({new FileInfo(target).Length / 1024} KB)");
    }

    internal static async Task<(int Code, string Output)> RunAsync(string file, string arguments, TimeSpan timeout, CancellationToken ct)
    {
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo(file, arguments)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            },
        };
        process.Start();
        var stdout = process.StandardOutput.ReadToEndAsync(ct);
        var stderr = process.StandardError.ReadToEndAsync(ct);
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try
        {
            await process.WaitForExitAsync(cts.Token);
        }
        catch (OperationCanceledException)
        {
            try
            {
                process.Kill(entireProcessTree: true);
            }
            catch
            {
                // süreç zaten kapanmış olabilir
            }

            throw new InstallException($"{Path.GetFileName(file)} zaman aşımına uğradı.");
        }

        return (process.ExitCode, ((await stdout) + " " + (await stderr)).Trim());
    }
}

/// <summary>Kullanıcıya olduğu gibi gösterilecek kurulum hatası.</summary>
internal sealed class InstallException(string message) : Exception(message);
