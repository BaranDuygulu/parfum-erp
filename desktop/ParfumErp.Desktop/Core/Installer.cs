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
    string? ConnectionOverride = null,
    /// <summary>
    /// Temiz kurulum: mevcut kurulum güncellenmez. Eski veritabanı doğrulanmış olarak yedeklenir, LocalDB'den ayrılır (silinmez) ve eski
    /// veri klasörü bütünüyle arşive taşınır; yeni program yeni adlı, boş bir veritabanıyla başlar. Eski veriler aktarılmaz.
    /// </summary>
    bool FreshInstall = false,
    /// <summary>Telefon erişimi: arka plan sunucusu + Tailscale kurulumu/bağlantısı + https yayını (aracı portalı için).</summary>
    bool PhoneAccess = false,
    /// <summary>Prize takılıyken bilgisayar uykuya geçmesin (telefon erişimi kesilmesin). Pil ve ekran ayarlarına dokunulmaz.</summary>
    bool PreventSleepOnAc = false);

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
        "Eski kurulumun yedeklenmesi ve arşivlenmesi (temiz kurulum)",
        "Uygulama dosyaları",
        "Veritabanı ve başlangıç ayarları",
        "Kısayollar",
        "Telefon erişimi (Tailscale)",
    ];

    public string InstalledExe => Path.Combine(options.InstallDir, AppPaths.ExeFileName);

    public async Task RunAsync(CancellationToken ct)
    {
        Log.Info($"Kurulum başladı: sürüm {AppPaths.Version}, hedef {options.InstallDir}, demo={options.DemoData}, temiz kurulum={options.FreshInstall}");
        await StepAsync(0, CheckSystemAsync, ct);
        await StepAsync(1, EnsureWebView2Async, ct);
        await StepAsync(2, EnsureLocalDbAsync, ct);
        await StepAsync(3, ArchiveExistingAsync, ct);
        await StepAsync(4, CopyFilesAsync, ct);
        await StepAsync(5, PrepareDatabaseAsync, ct);
        await StepAsync(6, CreateShortcutsAsync, ct);
        await StepAsync(7, PhoneAccessStepAsync, ct);
        Log.Info("Kurulum tamamlandı.");
    }

    /// <summary>Telefon erişimi kurulduysa adresi (https://...).</summary>
    public string? PhoneUrl { get; private set; }

    /// <summary>Telefon erişimi adımı. Başarısız olursa kurulumun geri kalanı bozulmaz; neden ekranda yazar (sonra --setup-phone-access).</summary>
    private async Task<string?> PhoneAccessStepAsync(CancellationToken ct)
    {
        if (!options.PhoneAccess && !options.PreventSleepOnAc)
        {
            return "Gerekmedi — seçilmedi";
        }

        var config = AppConfig.Load() ?? throw new InstallException("Ayar dosyası bulunamadı.");
        var notes = new List<string>();
        if (options.PreventSleepOnAc)
        {
            notes.Add(PhoneAccessSetup.PreventSleepOnAc());
        }

        if (options.PhoneAccess)
        {
            try
            {
                PhoneUrl = await PhoneAccessSetup.RunAsync(config, new Progress<string>(m => progress.Report(new StepUpdate(7, StepState.Running, m))), ct);
                notes.Add("Telefon adresi: " + PhoneUrl);
            }
            catch (Exception ex) when (ex is InstallException or IOException or HttpRequestException or InvalidOperationException)
            {
                Log.Error("Telefon erişimi kurulamadı", ex);
                notes.Add($"Telefon erişimi tamamlanamadı: {ex.Message} Sonra tekrar denemek için: ParfumERP.exe --setup-phone-access");
            }
        }

        return string.Join(" · ", notes);
    }

    /// <summary>Kurulumun sonucu (kullanıcıya gösterilir).</summary>
    public string? DatabaseSummary { get; private set; }
    public string? ArchiveFolder { get; private set; }
    public bool UsesSetupWizardAdmin { get; private set; }

    /// <summary>Eski kurulumların arşiv kökü: %LOCALAPPDATA%\ParfumERP-Arsiv (veri klasörünün kardeşi; yeni kurulum ona dokunmaz).</summary>
    public static string ArchiveRoot => Path.Combine(Path.GetDirectoryName(AppPaths.DataRoot)!, AppPaths.AppId + "-Arsiv");

    /// <summary>
    /// Temiz kurulumda eski kurulumu güvenle kenara alır. Sıra: çalışan programı kapat → eski veritabanının yedeği (COPY_ONLY + CHECKSUM)
    /// → yedeği doğrula (RESTORE VERIFYONLY) ve SHA-256 yaz → veritabanını LocalDB'den ayır (silinmez) → veri klasörünü arşive taşı.
    /// Herhangi bir adım başarısız olursa kurulum durur; hiçbir dosya ya da veritabanı silinmez (ayrılan veritabanı geri bağlanır).
    /// </summary>
    private async Task<string?> ArchiveExistingAsync(CancellationToken ct)
    {
        if (!options.FreshInstall)
        {
            return "Gerekmedi — güncelleme / ilk kurulum";
        }

        var old = AppConfig.Load();
        if (old is null && !Directory.Exists(AppPaths.DataRoot))
        {
            return "Gerekmedi — bu bilgisayarda eski kurulum yok";
        }

        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
        var archive = Path.Combine(ArchiveRoot, "temiz-kurulum-oncesi-" + stamp);
        Directory.CreateDirectory(archive);
        ArchiveFolder = archive;
        var notes = new List<string>
        {
            $"Altaylı Parfüme temiz kurulum arşivi — {DateTime.Now:dd.MM.yyyy HH:mm:ss}",
            $"Yeni sürüm: {AppPaths.Version}. Eski veriler yeni programa AKTARILMADI; bu klasör geri dönüş içindir.",
            "",
        };

        if (old?.InstallDir is { Length: > 0 } oldDir)
        {
            WindowsIntegration.StopRunningCopies(oldDir);
        }

        string? detachedName = null;
        string? oldMaster = null;
        if (old is { UsesLocalDb: true } && !string.IsNullOrWhiteSpace(old.ConnectionString))
        {
            progress.Report(new StepUpdate(3, StepState.Running, $"Eski veritabanı ({old.DatabaseName}) yedekleniyor…"));
            await Prerequisites.StartLocalDbAsync(ct);
            oldMaster = new SqlConnectionStringBuilder(old.ConnectionString) { InitialCatalog = "master" }.ConnectionString;
            await using var connection = new SqlConnection(oldMaster);
            await connection.OpenAsync(ct);
            if (await DatabaseExistsAsync(connection, old.DatabaseName, ct))
            {
                var bak = Path.Combine(archive, $"{old.DatabaseName}-temiz-kurulum-oncesi-{stamp}.bak");
                var quoted = Quote(old.DatabaseName);
                await ExecAsync(connection, $"BACKUP DATABASE {quoted} TO DISK = @f WITH COPY_ONLY, CHECKSUM, INIT, NAME = N'Temiz kurulum öncesi'", ct, ("@f", bak));
                await ExecAsync(connection, "RESTORE VERIFYONLY FROM DISK = @f WITH CHECKSUM", ct, ("@f", bak));
                var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(bak)));
                await File.WriteAllTextAsync(bak + ".sha256", $"{hash}  {Path.GetFileName(bak)}{Environment.NewLine}", ct);
                notes.Add($"Eski veritabanı yedeği (doğrulandı): {Path.GetFileName(bak)}  SHA-256 {hash}");
                Log.Info($"Eski veritabanı yedeklendi ve doğrulandı: {bak}");

                progress.Report(new StepUpdate(3, StepState.Running, "Eski veritabanı LocalDB'den ayrılıyor (silinmez)…"));
                await ExecAsync(connection, $"ALTER DATABASE {quoted} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; EXEC sp_detach_db @n, 'true';", ct,
                    ("@n", old.DatabaseName));
                detachedName = old.DatabaseName;
                notes.Add($"Eski veritabanı '{old.DatabaseName}' LocalDB'den ayrıldı; .mdf/.ldf dosyaları aşağıdaki 'eski-veri-klasoru\\data' içindedir.");
            }
            else
            {
                notes.Add($"Eski config'teki veritabanı '{old.DatabaseName}' LocalDB'de bulunamadı (yedek alınacak bir şey yok).");
            }
        }
        else if (old is not null)
        {
            notes.Add($"Eski kurulum harici SQL Server kullanıyordu; o veritabanına dokunulmadı: {new SqlConnectionStringBuilder(old.ConnectionString).DataSource} / {old.DatabaseName}");
        }

        SqlConnection.ClearAllPools();
        var movedData = Path.Combine(archive, "eski-veri-klasoru");
        try
        {
            if (Directory.Exists(AppPaths.DataRoot))
            {
                progress.Report(new StepUpdate(3, StepState.Running, "Eski veri klasörü arşive taşınıyor…"));
                // Kapatılan programın tarayıcı bileşeni (WebView2) dosyaları birkaç saniye tutabilir: kısa aralıklarla yeniden denenir.
                for (var attempt = 1; ; attempt++)
                {
                    try
                    {
                        Directory.Move(AppPaths.DataRoot, movedData);
                        break;
                    }
                    catch (Exception ex) when (attempt < 15 && ex is IOException or UnauthorizedAccessException)
                    {
                        await Task.Delay(TimeSpan.FromSeconds(1), ct);
                    }
                }

                notes.Add($"Eski veri klasörü (ayarlar, veritabanı dosyaları, eski yedekler, günlükler): eski-veri-klasoru  (önceki yeri: {AppPaths.DataRoot})");
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Taşınamadıysa eski kurulum bozulmasın: ayrılan veritabanı geri bağlanır, kurulum durur.
            if (detachedName is not null && oldMaster is not null)
            {
                await ReattachAsync(oldMaster, detachedName, Path.Combine(AppPaths.DatabaseDir, detachedName + ".mdf"),
                    Path.Combine(AppPaths.DatabaseDir, detachedName + "_log.ldf"));
            }

            throw new InstallException(
                $"Eski veri klasörü arşive taşınamadı ({ex.Message}). Kurulum durduruldu; eski kurulum ve veritabanı olduğu gibi duruyor. " +
                "Açık programları (ParfumERP, Gezgin pencereleri) kapatıp tekrar deneyin.");
        }

        notes.Add("");
        notes.Add("Geri dönmek için: eski-veri-klasoru içindeki .mdf/.ldf dosyalarını SQL Server LocalDB'ye bağlayın ya da .bak yedeğini geri yükleyin.");
        await File.WriteAllLinesAsync(Path.Combine(archive, "BENIOKU.txt"), notes, new System.Text.UTF8Encoding(encoderShouldEmitUTF8Identifier: true), ct);
        return $"Eski veriler yedeklendi ve arşivlendi (silinmedi): {archive}";
    }

    private static string Quote(string name) => "[" + name.Replace("]", "]]") + "]";

    private static async Task<bool> DatabaseExistsAsync(SqlConnection master, string name, CancellationToken ct)
    {
        await using var command = master.CreateCommand();
        command.CommandText = "SELECT DB_ID(@n)";
        command.Parameters.AddWithValue("@n", name);
        return await command.ExecuteScalarAsync(ct) is not (null or DBNull);
    }

    private static async Task ExecAsync(SqlConnection connection, string sql, CancellationToken ct, params (string Name, object Value)[] args)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.CommandTimeout = 600;
        foreach (var (name, value) in args)
        {
            command.Parameters.AddWithValue(name, value);
        }

        await command.ExecuteNonQueryAsync(ct);
    }

    private static async Task ReattachAsync(string master, string name, string mdf, string ldf)
    {
        try
        {
            await using var connection = new SqlConnection(master);
            await connection.OpenAsync();
            await ExecAsync(connection, $"CREATE DATABASE {Quote(name)} ON (FILENAME = @m), (FILENAME = @l) FOR ATTACH", CancellationToken.None,
                ("@m", mdf), ("@l", ldf));
            Log.Info($"Eski veritabanı geri bağlandı: {name}");
        }
        catch (Exception ex)
        {
            Log.Error($"Eski veritabanı geri bağlanamadı ({name}); dosyalar yerinde: {mdf}", ex);
        }
    }

    /// <summary>
    /// Yeni kurulum için kullanılmayan bir veritabanı adı: LocalDB'de bu adla bağlı veritabanı ya da veri klasöründe bu adla dosya varsa
    /// sonuna sayı eklenir (eski bir veritabanına asla bağlanılmaz / dosyası yeniden bağlanmaz).
    /// </summary>
    private static async Task<string> FreeDatabaseNameAsync(CancellationToken ct)
    {
        await Prerequisites.StartLocalDbAsync(ct);
        await using var connection = new SqlConnection(new SqlConnectionStringBuilder(AppConfig.LocalDbConnection("master")).ConnectionString);
        await connection.OpenAsync(ct);
        for (var i = 1; i < 100; i++)
        {
            var name = i == 1 ? AppConfig.FreshDatabaseName : $"{AppConfig.FreshDatabaseName}_{i}";
            if (!await DatabaseExistsAsync(connection, name, ct) && !File.Exists(Path.Combine(AppPaths.DatabaseDir, name + ".mdf")))
            {
                return name;
            }
        }

        throw new InstallException("Yeni veritabanı için kullanılabilir bir ad bulunamadı.");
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
        // Temiz kurulumda eski veri klasörü arşive taşındığı için burada config yoktur: her şey sıfırdan oluşturulur.
        var existing = AppConfig.Load();
        if (options.FreshInstall && existing is not null)
        {
            throw new InstallException("Temiz kurulum: eski ayar dosyası hâlâ yerinde. Güvenlik için kurulum durduruldu (eski veritabanına bağlanılmadı).");
        }

        // Demo verisiz yeni kurulumda yönetici hesabını kullanıcı ilk açılış sihirbazında kendisi oluşturur (kurulum anahtarıyla).
        // Yer tutucu yöneticinin şifresi rastgele ve kimseye gösterilmez.
        var wizardAdmin = existing is null && !options.DemoData && options.ConnectionOverride is null;
        var config = existing ?? new AppConfig
        {
            JwtSecret = AppConfig.NewSecret(),
            DemoData = options.DemoData,
            // Demo verisiz (gerçek kullanım) kurulumda hazır hesaplar ilk girişte şifre değiştirmek zorundadır.
            ForcePasswordChange = !options.DemoData,
            InitialAdminPassword = wizardAdmin ? AppConfig.NewTemporaryPassword() : options.InitialAdminPassword,
            SetupToken = wizardAdmin ? AppConfig.NewSetupToken() : null,
            InstalledAt = DateTime.Now,
        };
        UsesSetupWizardAdmin = wizardAdmin;

        if (options.ConnectionOverride is { } custom)
        {
            config.ConnectionString = custom;
            config.UsesLocalDb = false;
            config.DatabaseName = new SqlConnectionStringBuilder(custom).InitialCatalog;
        }
        else if (existing is null || string.IsNullOrWhiteSpace(config.ConnectionString))
        {
            // Yeni kurulum: eski "ParfumErp" adından farklı, kullanılmayan bir ad ve yeni veri klasöründe yeni dosyalar.
            config.DatabaseName = await FreeDatabaseNameAsync(ct);
            config.ConnectionString = AppConfig.LocalDbConnection(config.DatabaseName);
            config.UsesLocalDb = true;
        }

        DatabaseSummary = config.UsesLocalDb
            ? $"{AppConfig.LocalDbServer} › {config.DatabaseName}  ({Path.Combine(AppPaths.DatabaseDir, config.DatabaseName + ".mdf")})"
            : $"{new SqlConnectionStringBuilder(config.ConnectionString).DataSource} › {config.DatabaseName}";

        config.InstallDir = options.InstallDir;
        config.InstalledVersion = AppPaths.Version;
        config.Save();

        if (config.UsesLocalDb)
        {
            progress.Report(new StepUpdate(5, StepState.Running, "Veritabanı motoru başlatılıyor…"));
            await Prerequisites.StartLocalDbAsync(ct);
        }

        var dbProgress = new Progress<ServerProgress>(p => progress.Report(new StepUpdate(5, StepState.Running, p.Message, p.Fraction)));
        await using var server = new ServerHost();
        server.Build(config, ServerHost.PickPort(config.Port), dbProgress);
        await server.InitializeDatabaseAsync(config, dbProgress, ct);
        config.InitialAdminPassword = null;

        return existing is null
            ? (config.DemoData ? "Yeni veritabanı oluşturuldu, demo veriler yüklendi: " : "Yeni ve boş veritabanı oluşturuldu: ") + DatabaseSummary
            : "Mevcut veritabanı korundu ve güncellendi: " + DatabaseSummary;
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
        BackgroundTask.Run(register: false); // oturum açılışında arka plan sunucusu kaydı (varsa)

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
