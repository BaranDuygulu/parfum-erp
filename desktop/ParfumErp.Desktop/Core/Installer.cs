using System.Diagnostics;
using Microsoft.Data.SqlClient;

namespace ParfumErp.Desktop.Core;

internal sealed record InstallOptions(
    string InstallDir,
    bool DemoData = true,
    string? InitialAdminPassword = null,
    bool DesktopShortcut = true,
    bool StartMenuShortcut = true,
    bool RegisterUninstall = true,
    /// <summary>LocalDB yerine başka bir SQL Server (test / ağ sunucusu).</summary>
    string? ConnectionOverride = null);

internal enum StepState { Pending, Running, Done, Skipped, Failed }

internal sealed record StepUpdate(int Step, StepState State, string? Detail = null, double? Fraction = null);

/// <summary>
/// Tek tuşla kurulum: sistem kontrolü → WebView2 → SQL Server LocalDB → uygulama dosyaları → veritabanı → kısayollar.
/// Yeniden çalıştırıldığında güncelleme yapar; ayarlar ve veriler korunur.
/// </summary>
internal sealed class Installer(InstallOptions options, IProgress<StepUpdate> progress)
{
    public static readonly string[] Steps =
    [
        "Sistem kontrolü",
        "Uygulama penceresi bileşeni (Microsoft Edge WebView2)",
        "Veritabanı motoru (Microsoft SQL Server LocalDB)",
        "Uygulama dosyaları",
        "Veritabanı ve başlangıç ayarları",
        "Kısayollar",
    ];

    public string InstalledExe => Path.Combine(options.InstallDir, AppPaths.ExeFileName);

    public async Task RunAsync(CancellationToken ct)
    {
        Log.Info($"Kurulum başladı: sürüm {AppPaths.Version}, hedef {options.InstallDir}, demo={options.DemoData}");
        await StepAsync(0, CheckSystemAsync, ct);
        await StepAsync(1, EnsureWebView2Async, ct);
        await StepAsync(2, EnsureLocalDbAsync, ct);
        await StepAsync(3, CopyFilesAsync, ct);
        await StepAsync(4, PrepareDatabaseAsync, ct);
        await StepAsync(5, CreateShortcutsAsync, ct);
        Log.Info("Kurulum tamamlandı.");
    }

    private async Task StepAsync(int index, Func<CancellationToken, Task<string?>> action, CancellationToken ct)
    {
        progress.Report(new StepUpdate(index, StepState.Running));
        try
        {
            var detail = await action(ct);
            progress.Report(new StepUpdate(index, detail?.StartsWith("Gerekmedi", StringComparison.Ordinal) == true ? StepState.Skipped : StepState.Done, detail));
            Log.Info($"Adım {index + 1} ({Steps[index]}): {detail ?? "tamam"}");
        }
        catch (Exception ex)
        {
            Log.Error($"Adım {index + 1} ({Steps[index]}) başarısız", ex);
            progress.Report(new StepUpdate(index, StepState.Failed, ex is InstallException ? ex.Message : ex.Message));
            throw;
        }
    }

    private Task<string?> CheckSystemAsync(CancellationToken ct)
    {
        if (!Environment.Is64BitOperatingSystem || Environment.OSVersion.Version.Major < 10)
        {
            throw new InstallException($"{AppPaths.DisplayName} için 64 bit Windows 10 veya Windows 11 gerekir.");
        }

        var drive = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(options.InstallDir))!);
        const long required = 1_500L * 1024 * 1024;
        if (drive.IsReady && drive.AvailableFreeSpace < required)
        {
            throw new InstallException($"{drive.Name} sürücüsünde en az 1,5 GB boş alan gerekir.");
        }

        return Task.FromResult<string?>($"Windows {Environment.OSVersion.Version.Build}, {drive.AvailableFreeSpace / 1024 / 1024 / 1024} GB boş alan");
    }

    private async Task<string?> EnsureWebView2Async(CancellationToken ct)
    {
        if (Prerequisites.WebView2Version() is { } version)
        {
            return $"Gerekmedi — zaten kurulu ({version})";
        }

        progress.Report(new StepUpdate(1, StepState.Running, "İndiriliyor ve kuruluyor…"));
        await Prerequisites.InstallWebView2Async(ct);
        return $"Kuruldu ({Prerequisites.WebView2Version()})";
    }

    private async Task<string?> EnsureLocalDbAsync(CancellationToken ct)
    {
        if (options.ConnectionOverride is not null)
        {
            return "Gerekmedi — harici SQL Server kullanılıyor";
        }

        if (Prerequisites.IsLocalDbInstalled())
        {
            return $"Gerekmedi — zaten kurulu (sürüm {string.Join(", ", Prerequisites.InstalledLocalDbVersions())})";
        }

        progress.Report(new StepUpdate(2, StepState.Running,
            "Microsoft'tan indiriliyor ve kuruluyor (~60 MB, birkaç dakika). Windows onay isterse \"Evet\"i seçin…"));
        await Prerequisites.InstallLocalDbAsync(ct);
        return $"Kuruldu (sürüm {string.Join(", ", Prerequisites.InstalledLocalDbVersions())})";
    }

    private Task<string?> CopyFilesAsync(CancellationToken ct)
    {
        Directory.CreateDirectory(options.InstallDir);
        var source = AppPaths.CurrentExe;
        if (AppPaths.SamePath(source, InstalledExe))
        {
            return Task.FromResult<string?>("Gerekmedi — uygulama zaten bu konumda");
        }

        WindowsIntegration.StopRunningCopies(options.InstallDir);
        var temp = InstalledExe + ".new";
        File.Copy(source, temp, overwrite: true);
        File.Move(temp, InstalledExe, overwrite: true);
        Log.Info($"Kopyalandı: {InstalledExe}");
        return Task.FromResult<string?>($"{AppPaths.ExeFileName} kopyalandı ({new FileInfo(InstalledExe).Length / 1024 / 1024} MB)");
    }

    private async Task<string?> PrepareDatabaseAsync(CancellationToken ct)
    {
        var existing = AppConfig.Load();
        var config = existing ?? new AppConfig
        {
            JwtSecret = AppConfig.NewSecret(),
            DemoData = options.DemoData,
            // Demo verisiz (gerçek kullanım) kurulumda hazır hesaplar ilk girişte şifre değiştirmek zorundadır.
            ForcePasswordChange = !options.DemoData,
            InitialAdminPassword = options.InitialAdminPassword,
            InstalledAt = DateTime.Now,
        };

        if (options.ConnectionOverride is { } custom)
        {
            config.ConnectionString = custom;
            config.UsesLocalDb = false;
            config.DatabaseName = new SqlConnectionStringBuilder(custom).InitialCatalog;
        }
        else if (existing is null || string.IsNullOrWhiteSpace(config.ConnectionString))
        {
            config.ConnectionString = AppConfig.LocalDbConnection(config.DatabaseName);
            config.UsesLocalDb = true;
        }

        config.InstallDir = options.InstallDir;
        config.InstalledVersion = AppPaths.Version;
        config.Save();

        if (config.UsesLocalDb)
        {
            progress.Report(new StepUpdate(4, StepState.Running, "Veritabanı motoru başlatılıyor…"));
            await Prerequisites.StartLocalDbAsync(ct);
        }

        var dbProgress = new Progress<ServerProgress>(p => progress.Report(new StepUpdate(4, StepState.Running, p.Message, p.Fraction)));
        await using var server = new ServerHost();
        server.Build(config, ServerHost.PickPort(config.Port), dbProgress);
        await server.InitializeDatabaseAsync(config, dbProgress, ct);
        config.InitialAdminPassword = null;

        return existing is null
            ? config.DemoData ? "Veritabanı oluşturuldu, demo veriler yüklendi" : "Veritabanı oluşturuldu (boş işletme)"
            : "Mevcut veritabanı korundu ve güncellendi";
    }

    private Task<string?> CreateShortcutsAsync(CancellationToken ct)
    {
        var created = new List<string>();
        WindowsIntegration.RemoveLegacyShortcuts();
        if (options.DesktopShortcut)
        {
            WindowsIntegration.CreateShortcut(WindowsIntegration.DesktopShortcut, InstalledExe, AppPaths.DisplayName);
            created.Add("masaüstü");
        }

        if (options.StartMenuShortcut)
        {
            WindowsIntegration.CreateShortcut(WindowsIntegration.StartMenuShortcut, InstalledExe, AppPaths.DisplayName);
            created.Add("Başlat menüsü");
        }

        if (options.RegisterUninstall)
        {
            WindowsIntegration.RegisterUninstall(InstalledExe, new FileInfo(InstalledExe).Length);
            created.Add("Uygulamalar ve özellikler");
        }

        return Task.FromResult<string?>(created.Count == 0 ? "Gerekmedi — kısayol istenmedi" : string.Join(", ", created));
    }

    public void LaunchInstalledApp() =>
        Process.Start(new ProcessStartInfo(InstalledExe) { UseShellExecute = true, WorkingDirectory = options.InstallDir });
}

/// <summary>Kaldırma: kısayollar, kayıt, (isteğe bağlı) veritabanı ve veriler, uygulama klasörü.</summary>
internal static class Uninstaller
{
    public static async Task RunAsync(bool deleteData)
    {
        var config = AppConfig.Load();
        var installDir = config?.InstallDir is { Length: > 0 } dir ? dir : Path.GetDirectoryName(AppPaths.CurrentExe)!;
        Log.Info($"Kaldırma başladı: {installDir}, verileri sil={deleteData}");

        WindowsIntegration.StopRunningCopies(installDir);
        WindowsIntegration.RemoveShortcuts();
        WindowsIntegration.UnregisterUninstall();

        if (deleteData && config is not null)
        {
            if (config.UsesLocalDb)
            {
                await DropLocalDatabaseAsync(config);
            }

            SqlConnection.ClearAllPools();
            DeleteDataKeepingBackups();
        }

        if (Directory.Exists(installDir) && AppPaths.SamePath(Path.GetDirectoryName(AppPaths.CurrentExe)!, installDir))
        {
            WindowsIntegration.ScheduleDirectoryDeletion(installDir);
        }
        else if (Directory.Exists(installDir))
        {
            Directory.Delete(installDir, recursive: true);
        }
    }

    /// <summary>
    /// Veri klasörünü siler ama yedek klasörünü korur: "tüm verileri sil" yanlışlıkla seçilse bile son yedeklerden geri dönülebilir.
    /// Yedekleri silmek isteyen kullanıcı klasörü elle siler (kaldırma ekranında yolu gösterilir).
    /// </summary>
    private static void DeleteDataKeepingBackups()
    {
        if (!Directory.Exists(AppPaths.DataRoot))
        {
            return;
        }

        foreach (var entry in Directory.EnumerateFileSystemEntries(AppPaths.DataRoot))
        {
            if (AppPaths.SamePath(entry, AppPaths.BackupsDir))
            {
                continue;
            }

            try
            {
                if (Directory.Exists(entry))
                {
                    Directory.Delete(entry, recursive: true);
                }
                else
                {
                    File.Delete(entry);
                }
            }
            catch (Exception ex)
            {
                Log.Warn($"Silinemedi ({entry}): {ex.Message}");
            }
        }

        Log.Info($"Veriler silindi; yedekler korundu: {AppPaths.BackupsDir}");
    }

    private static async Task DropLocalDatabaseAsync(AppConfig config)
    {
        try
        {
            await Prerequisites.StartLocalDbAsync(CancellationToken.None);
            var master = new SqlConnectionStringBuilder(config.ConnectionString) { InitialCatalog = "master" }.ConnectionString;
            await using var connection = new SqlConnection(master);
            await connection.OpenAsync();
            var name = "[" + config.DatabaseName.Replace("]", "]]") + "]";
            await using var command = connection.CreateCommand();
            command.CommandText = $"IF DB_ID(@n) IS NOT NULL BEGIN ALTER DATABASE {name} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE {name}; END";
            command.Parameters.AddWithValue("@n", config.DatabaseName);
            await command.ExecuteNonQueryAsync();
            Log.Info("Veritabanı silindi.");
        }
        catch (Exception ex)
        {
            Log.Warn("Veritabanı silinemedi (dosyalar klasörle birlikte silinecek): " + ex.Message);
        }
    }
}
