using System.Reflection;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Domain.Common;
using ParfumErp.Infrastructure.Persistence;

namespace ParfumErp.Infrastructure.Backups;

/// <summary>
/// SQL Server (LocalDB dahil) yedekleme servisi.
/// <list type="bullet">
/// <item>Yedek: <c>BACKUP DATABASE … WITH COPY_ONLY, CHECKSUM</c> → <c>RESTORE VERIFYONLY</c> → SHA-256 → bilgi dosyası → kopya klasörleri.</item>
/// <item>Geri yükleme testi: yedek geçici bir veritabanına açılır, <c>DBCC CHECKDB</c> ve iş kuralı kontrolleri çalışır, geçici veritabanı silinir.</item>
/// <item>Geri yükleme: test → mevcut durumun yedeği → geri yükleme; hata olursa mevcut durum yedeği otomatik geri yüklenir.</item>
/// </list>
/// Tüm işlemler tek sırada çalışır. Hiçbir işlem mevcut veriyi yedeği alınmadan değiştirmez.
/// </summary>
public sealed class SqlServerBackupService : IDatabaseBackupService
{
    private const string BusyCode = "backup_busy";

    private readonly BackupOptions _options;
    private readonly IServiceScopeFactory _scopes;
    private readonly ILogger<SqlServerBackupService> _logger;
    private readonly string _connectionString;
    private readonly string _masterConnectionString;
    private readonly BackupFileStore? _store;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private volatile bool _restoring;

    public SqlServerBackupService(IOptions<BackupOptions> options, IConfiguration configuration, IServiceScopeFactory scopes,
        ILogger<SqlServerBackupService> logger)
    {
        _options = options.Value;
        _scopes = scopes;
        _logger = logger;
        _connectionString = configuration.GetConnectionString("Default")
                            ?? throw new InvalidOperationException("ConnectionStrings:Default tanımlı değil.");
        var builder = new SqlConnectionStringBuilder(_connectionString);
        DatabaseName = builder.InitialCatalog;
        builder.InitialCatalog = "master";
        builder.Pooling = false; // geri yükleme sırasında bağlantı havuzunda asılı bağlantı kalmasın
        _masterConnectionString = builder.ConnectionString;
        _store = _options.IsEnabled ? new BackupFileStore(_options.Directory!) : null;
        AppVersion = _options.AppVersion
                     ?? Assembly.GetEntryAssembly()?.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0];
    }

    public string DatabaseName { get; }
    public string? AppVersion { get; }
    public bool IsEnabled => _store is not null;
    public bool IsRestoring => _restoring;

    private BackupFileStore Store => _store ?? throw new BusinessRuleException(
        "Yedekleme yapılandırılmamış (yedek klasörü tanımlı değil).", "backup_disabled");

    // =====================================================================================================
    // Genel bakış
    // =====================================================================================================

    public Task<BackupOverview> GetOverviewAsync(CancellationToken ct)
    {
        if (_store is null)
        {
            return Task.FromResult(new BackupOverview(false, null, BackupSettings.Default, _options.AutomaticIntervalHours, null, null, null,
                null, null, false, null, []));
        }

        var settings = _store.LoadSettings();
        var all = _store.ListAll(settings.CopyFolders);
        var infos = all.Select(x => ToInfo(x.Manifest, x.Folder)).ToList();
        var lastSuccess = infos.Where(b => b.Verified).Select(b => (DateTime?)b.CreatedAt).Max();
        var lastAutomatic = LastAutomatic(all.Select(x => x.Manifest));
        var status = _store.LoadStatus();
        var suggestion = BackupFileStore.SuggestCloudFolder();
        if (suggestion is not null && settings.CopyFolders.Any(f => BackupFileStore.SamePath(f, suggestion)))
        {
            suggestion = null;
        }

        var showError = status.LastErrorAt is { } errorAt && (lastSuccess is null || errorAt > lastSuccess);
        return Task.FromResult(new BackupOverview(
            true,
            _store.PrimaryDirectory,
            settings,
            _options.AutomaticIntervalHours,
            lastSuccess,
            lastAutomatic,
            _options.SchedulerEnabled ? (lastAutomatic ?? DateTime.UtcNow).AddHours(lastAutomatic is null ? 0 : _options.AutomaticIntervalHours) : null,
            showError ? status.LastError : null,
            showError ? status.LastErrorAt : null,
            _gate.CurrentCount == 0,
            suggestion,
            infos));
    }

    private static DateTime? LastAutomatic(IEnumerable<BackupManifest> manifests) =>
        manifests.Where(m => m.Kind == BackupKind.Automatic && m.Verified).Select(m => (DateTime?)m.CreatedAt).Max();

    public async Task<bool> IsAutomaticBackupDueAsync(CancellationToken ct)
    {
        if (_store is null || !await DatabaseExistsAsync(ct))
        {
            return false;
        }

        var last = LastAutomatic(BackupFileStore.ListFolder(_store.PrimaryDirectory));
        return last is null || DateTime.UtcNow - last.Value >= TimeSpan.FromHours(Math.Max(1, _options.AutomaticIntervalHours));
    }

    public void RecordFailure(string message)
    {
        _store?.SaveStatus(new BackupStatusFile { LastErrorAt = DateTime.UtcNow, LastError = message });
    }

    public async Task<bool> DatabaseExistsAsync(CancellationToken ct)
    {
        await using var connection = new SqlConnection(_masterConnectionString);
        await connection.OpenAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT DB_ID(@db)";
        command.Parameters.AddWithValue("@db", DatabaseName);
        return await command.ExecuteScalarAsync(ct) is not (null or DBNull);
    }

    // =====================================================================================================
    // Yedek alma
    // =====================================================================================================

    public async Task<BackupInfo> CreateAsync(BackupKind kind, string? note, string? createdBy, CancellationToken ct)
    {
        var store = Store;
        // Kullanıcı istekleri beklemez ("şu an başka işlem sürüyor"); güncelleme öncesi ve otomatik yedek sırasını bekler.
        var wait = kind == BackupKind.Manual ? TimeSpan.Zero : TimeSpan.FromMinutes(30);
        if (!await _gate.WaitAsync(wait, ct))
        {
            throw new BusinessRuleException("Şu anda başka bir yedekleme işlemi sürüyor. Birkaç dakika sonra tekrar deneyin.", BusyCode);
        }

        try
        {
            var manifest = await CreateCoreAsync(kind, note, createdBy, ct);
            return ToInfo(manifest, store.PrimaryDirectory);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            RecordFailure(Describe(ex, "Yedek alınamadı"));
            throw ToBusiness(ex, "Yedek alınamadı");
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task<BackupManifest> CreateCoreAsync(BackupKind kind, string? note, string? createdBy, CancellationToken ct)
    {
        var store = Store;
        if (!await DatabaseExistsAsync(ct))
        {
            throw new BusinessRuleException($"Yedeklenecek veritabanı bulunamadı ({DatabaseName}).");
        }

        Directory.CreateDirectory(store.PrimaryDirectory);
        await EnsureFreeSpaceAsync(store.PrimaryDirectory, ct);

        var createdAt = DateTime.UtcNow;
        var id = BackupFileStore.NewId(createdAt, kind);
        var fileName = id + ".bak";
        var appPath = Path.Combine(store.PrimaryDirectory, fileName);
        var serverPath = ServerPath(fileName);
        var migrations = await ReadMigrationsAsync(DatabaseName, ct);

        _logger.LogInformation("Veritabanı yedeği alınıyor ({Kind}): {File}", kind, appPath);
        try
        {
            await ExecuteMasterAsync(
                "BACKUP DATABASE @db TO DISK = @path WITH COPY_ONLY, FORMAT, INIT, CHECKSUM, NAME = @name, DESCRIPTION = @description",
                ct,
                ("@db", DatabaseName), ("@path", serverPath), ("@name", id),
                ("@description", Truncate($"Parfüm ERP {BackupFileStore.KindSlug(kind)} yedeği", 255)));

            if (!File.Exists(appPath))
            {
                throw new BusinessRuleException(
                    "Yedek dosyası oluşturuldu ama program tarafından bulunamadı. Backup:Directory ile Backup:ServerDirectory aynı klasörü göstermeli.");
            }

            await VerifyOnlyAsync(serverPath, ct);
        }
        catch
        {
            BackupFileStore.TryDelete(appPath);
            throw;
        }

        var manifest = new BackupManifest
        {
            Id = id,
            FileName = fileName,
            Kind = kind,
            CreatedAt = createdAt,
            SizeBytes = new FileInfo(appPath).Length,
            Sha256 = BackupFileStore.ComputeSha256(appPath),
            DatabaseName = DatabaseName,
            AppVersion = AppVersion,
            LastMigration = migrations.LastOrDefault(),
            Migrations = migrations,
            Note = string.IsNullOrWhiteSpace(note) ? null : Truncate(note.Trim(), 300),
            CreatedBy = createdBy,
            Verified = true,
            VerifiedAt = DateTime.UtcNow,
        };

        // Önce ana klasöre kaydedilir: kopyalama yarıda kalsa da yedek geçerli ve listede olur.
        store.SaveManifest(manifest, store.PrimaryDirectory);

        var settings = store.LoadSettings();
        if (settings.CopyFolders.Count > 0)
        {
            manifest.Copies = store.CopyToFolders(manifest, store.PrimaryDirectory, settings.CopyFolders);
            store.SaveManifest(manifest, store.PrimaryDirectory);
            store.WriteManifestToCopies(manifest);
            foreach (var failed in manifest.Copies.Where(c => !c.Success))
            {
                _logger.LogWarning("Yedek kopyası oluşturulamadı ({Folder}): {Message}", failed.Folder, failed.Message);
            }
        }

        var expired = store.ApplyRetention(settings);
        if (expired.Count > 0)
        {
            _logger.LogInformation("Saklama süresi dolan {Count} otomatik yedek silindi.", expired.Count);
        }

        store.SaveStatus(new BackupStatusFile());
        _logger.LogInformation("Yedek hazır ve doğrulandı: {File} ({Size:N0} bayt, SHA-256 {Hash})", fileName, manifest.SizeBytes, manifest.Sha256);
        return manifest;
    }

    // =====================================================================================================
    // Doğrulama ve geri yükleme testi
    // =====================================================================================================

    public async Task<BackupInfo> VerifyAsync(string id, CancellationToken ct)
    {
        var store = Store;
        if (!BackupFileStore.IsValidId(id))
        {
            throw new NotFoundException("Yedek bulunamadı.");
        }

        if (!await _gate.WaitAsync(TimeSpan.FromSeconds(1), ct))
        {
            throw new BusinessRuleException("Şu anda başka bir yedekleme işlemi sürüyor. Birkaç dakika sonra tekrar deneyin.", BusyCode);
        }

        try
        {
            var found = store.Find(id, store.LoadSettings().CopyFolders) ?? throw new NotFoundException("Yedek bulunamadı.");
            var (manifest, folder) = EnsureInPrimary(found.Manifest, found.Folder);
            var test = await RestoreTestCoreAsync(manifest, ct);
            SaveTestResult(manifest, test);
            if (!test.Success)
            {
                RecordFailure($"{manifest.FileName} geri yükleme testinden geçemedi: {test.Message}");
            }

            return ToInfo(manifest, folder);
        }
        finally
        {
            _gate.Release();
        }
    }

    private void SaveTestResult(BackupManifest manifest, BackupRestoreTest test)
    {
        manifest.RestoreTest = test;
        Store.SaveManifest(manifest, Store.PrimaryDirectory);
        Store.WriteManifestToCopies(manifest);
    }

    /// <summary>Yedek bir kopya klasöründeyse (ör. yeni bilgisayarda USB diskten) önce ana klasöre alınır ve özeti doğrulanır.</summary>
    private (BackupManifest Manifest, string Folder) EnsureInPrimary(BackupManifest manifest, string folder)
    {
        var store = Store;
        if (store.IsPrimary(folder))
        {
            return (manifest, folder);
        }

        var target = Path.Combine(store.PrimaryDirectory, manifest.FileName);
        var temp = target + ".kopyalaniyor";
        Directory.CreateDirectory(store.PrimaryDirectory);
        File.Copy(Path.Combine(folder, manifest.FileName), temp, overwrite: true);
        if (!string.Equals(BackupFileStore.ComputeSha256(temp), manifest.Sha256, StringComparison.OrdinalIgnoreCase))
        {
            BackupFileStore.TryDelete(temp);
            throw new BusinessRuleException("Kopya klasöründeki yedek dosyası bozuk ya da değiştirilmiş (özet uyuşmuyor). Bu yedek kullanılamaz.",
                "backup_corrupt");
        }

        File.Move(temp, target, overwrite: true);
        store.SaveManifest(manifest, store.PrimaryDirectory);
        _logger.LogInformation("Yedek kopya klasöründen ana yedek klasörüne alındı: {Folder} → {File}", folder, target);
        return (manifest, store.PrimaryDirectory);
    }

    private async Task<BackupRestoreTest> RestoreTestCoreAsync(BackupManifest manifest, CancellationToken ct)
    {
        var store = Store;
        var appPath = Path.Combine(store.PrimaryDirectory, manifest.FileName);
        var testedAt = DateTime.UtcNow;

        BackupRestoreTest Fail(string message) => new(testedAt, false, false, 0, [], manifest.LastMigration, message);

        if (!File.Exists(appPath))
        {
            return Fail("Yedek dosyası bulunamadı.");
        }

        if (!string.Equals(BackupFileStore.ComputeSha256(appPath), manifest.Sha256, StringComparison.OrdinalIgnoreCase))
        {
            return Fail("Dosya özeti (SHA-256) kayıtlı değerle uyuşmuyor: yedek dosyası bozulmuş ya da değiştirilmiş.");
        }

        var serverPath = ServerPath(manifest.FileName);
        var timer = System.Diagnostics.Stopwatch.StartNew();
        void Step(string name)
        {
            _logger.LogInformation("Geri yükleme testi adımı: {Step} ({Ms} ms)", name, timer.ElapsedMilliseconds);
            timer.Restart();
        }

        try
        {
            await VerifyOnlyAsync(serverPath, ct);
            Step("RESTORE VERIFYONLY");
        }
        catch (SqlException ex)
        {
            return Fail("SQL Server yedeği doğrulayamadı: " + ex.Message);
        }

        // Önceki bir test yarıda kaldıysa (elektrik kesintisi, program kapatıldı) kalan geçici veritabanları temizlenir.
        await DropOrphanedTestDatabasesAsync();
        Step("eski geçici veritabanı temizliği");
        var tempDb = $"{DatabaseName}{TestDatabaseSuffix}{Guid.NewGuid():N}"[..Math.Min(DatabaseName.Length + 20, 120)];
        Directory.CreateDirectory(Path.Combine(store.PrimaryDirectory, BackupFileStore.RestoreTestFolderName));
        try
        {
            var files = await FileListAsync(serverPath, ct);
            var moves = files.Select((f, i) => (f.LogicalName,
                    ServerPath($"{BackupFileStore.RestoreTestFolderName}/{tempDb}_{i}{(f.Type == "L" ? ".ldf" : ".mdf")}")))
                .ToList();
            await RestoreAsync(tempDb, serverPath, moves, replace: false, ct);
            Step("geçici veritabanına açma");

            var integrityOk = true;
            string? integrityMessage = null;
            try
            {
                await ExecuteMasterAsync("DBCC CHECKDB (@db) WITH NO_INFOMSGS, ALL_ERRORMSGS", ct, ("@db", tempDb));
            }
            catch (SqlException ex)
            {
                integrityOk = false;
                integrityMessage = "Fiziksel bütünlük kontrolü (DBCC CHECKDB) hata buldu: " + ex.Message;
            }

            Step("DBCC CHECKDB");

            var tempConnection = new SqlConnectionStringBuilder(_connectionString) { InitialCatalog = tempDb, Pooling = false }.ConnectionString;
            var lastMigration = (await ReadMigrationsAsync(tempDb, ct)).LastOrDefault();
            var checks = await ConsistencyChecks.RunAsync(tempConnection, ct);
            Step("tutarlılık kontrolleri");
            var violations = checks
                .Where(c => c.Violations > 0 || c.Error is not null)
                .Select(c => c.Error is null ? $"{c.Title}: {c.Violations} ihlal" : $"{c.Title}: kontrol çalıştırılamadı ({c.Error})")
                .ToList();

            var success = integrityOk && violations.Count == 0;
            var message = integrityMessage
                          ?? (violations.Count == 0
                              ? $"Yedek geçici veritabanına açıldı; bütünlük kontrolü ve {checks.Count} tutarlılık kontrolü sorunsuz."
                              : $"Yedek açıldı ve fiziksel olarak sağlam, ancak {violations.Count} tutarlılık kontrolünde uyarı var.");
            return new BackupRestoreTest(testedAt, success, integrityOk, checks.Count, violations, lastMigration, message);
        }
        catch (SqlException ex)
        {
            return Fail("Yedek geçici veritabanına açılamadı: " + ex.Message);
        }
        finally
        {
            await DropDatabaseQuietlyAsync(tempDb);
        }
    }

    // =====================================================================================================
    // Geri yükleme
    // =====================================================================================================

    public async Task<RestoreResult> RestoreAsync(string id, string? requestedBy, CancellationToken ct)
    {
        var store = Store;
        if (!BackupFileStore.IsValidId(id))
        {
            throw new NotFoundException("Yedek bulunamadı.");
        }

        if (!await _gate.WaitAsync(TimeSpan.FromSeconds(1), ct))
        {
            throw new BusinessRuleException("Şu anda başka bir yedekleme işlemi sürüyor. Birkaç dakika sonra tekrar deneyin.", BusyCode);
        }

        try
        {
            var found = store.Find(id, store.LoadSettings().CopyFolders) ?? throw new NotFoundException("Yedek bulunamadı.");
            var (manifest, _) = EnsureInPrimary(found.Manifest, found.Folder);

            // 1) Önce test: bozuk ya da açılamayan yedekle mevcut veriye dokunulmaz.
            var test = await RestoreTestCoreAsync(manifest, ct);
            SaveTestResult(manifest, test);
            if (!test.IntegrityOk)
            {
                throw new BusinessRuleException($"Yedek geri yükleme testinden geçemedi; mevcut verileriniz değiştirilmedi. {test.Message}",
                    "backup_test_failed");
            }

            await EnsureCompatibleAsync(test.LastMigration, ct);

            // 2) Mevcut durumun yedeği. Alınamazsa geri yükleme başlamaz.
            BackupManifest safety;
            try
            {
                safety = await CreateCoreAsync(BackupKind.PreRestore, $"{manifest.FileName} geri yüklenmeden önceki durum", requestedBy, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                throw new BusinessRuleException(
                    $"Mevcut verilerin yedeği alınamadığı için geri yükleme başlatılmadı. Verileriniz değiştirilmedi. Neden: {Describe(ex, "")}",
                    "backup_safety_failed");
            }

            // 3) Geri yükleme. Hata olursa mevcut durum yedeği geri yüklenir.
            _restoring = true;
            try
            {
                await RestoreOverLiveAsync(ServerPath(manifest.FileName), ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogError(ex, "Geri yükleme başarısız: {File}. Önceki durum geri yükleniyor: {Safety}", manifest.FileName, safety.FileName);
                try
                {
                    await RestoreOverLiveAsync(ServerPath(safety.FileName), CancellationToken.None);
                }
                catch (Exception rollbackError)
                {
                    _logger.LogCritical(rollbackError, "Önceki durum otomatik geri yüklenemedi. Elle geri yüklenecek yedek: {Safety}", safety.FileName);
                    RecordFailure($"Geri yükleme başarısız oldu ve önceki durum otomatik geri yüklenemedi. Önceki durumun yedeği: {safety.FileName}");
                    throw new BusinessRuleException(
                        $"Geri yükleme başarısız oldu ve önceki durum otomatik olarak geri yüklenemedi. Önceki durumun doğrulanmış yedeği: {safety.FileName}. " +
                        "Bu yedeği Yedekleme ekranından geri yükleyin ya da destek alın.", "restore_failed");
                }

                throw new BusinessRuleException(
                    $"Geri yükleme başarısız oldu; veritabanı geri yükleme öncesindeki durumuna döndürüldü. Ayrıntı: {Describe(ex, "")}", "restore_failed");
            }

            // 4) Eski bir sürümün yedeğiyse veritabanı yapısı güncellenir (önce yine yedek alınır).
            var (migrated, preMigrationId) = await MigrateRestoredDatabaseAsync(manifest.FileName, requestedBy, ct);
            _logger.LogWarning("Veritabanı yedekten geri yüklendi: {File} (isteyen: {User}); önceki durum yedeği: {Safety}",
                manifest.FileName, requestedBy, safety.FileName);
            return new RestoreResult(manifest.Id, safety.Id, DateTime.UtcNow, test, migrated, preMigrationId);
        }
        catch (Exception ex) when (ex is not (BusinessRuleException or NotFoundException or OperationCanceledException))
        {
            RecordFailure(Describe(ex, "Geri yükleme yapılamadı"));
            throw ToBusiness(ex, "Geri yükleme yapılamadı");
        }
        finally
        {
            _restoring = false;
            SqlConnection.ClearAllPools();
            _gate.Release();
        }
    }

    /// <summary>Programın tanımadığı (daha yeni bir sürümde oluşturulmuş) veritabanı yapısı geri yüklenmez.</summary>
    private async Task EnsureCompatibleAsync(string? backupLastMigration, CancellationToken ct)
    {
        if (backupLastMigration is null)
        {
            return;
        }

        await using var scope = _scopes.CreateAsyncScope();
        var known = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.GetMigrations().ToList();
        if (!known.Contains(backupLastMigration, StringComparer.Ordinal))
        {
            throw new BusinessRuleException(
                "Bu yedek programın daha yeni bir sürümünde alınmış; bu sürümle geri yüklenemez. Önce programı güncelleyin. Mevcut verileriniz değiştirilmedi.",
                "backup_newer_version");
        }
    }

    private async Task<(bool Migrated, string? BackupId)> MigrateRestoredDatabaseAsync(string restoredFile, string? requestedBy, CancellationToken ct)
    {
        await using var scope = _scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToList();
        if (pending.Count == 0)
        {
            return (false, null);
        }

        var preMigration = await CreateCoreAsync(BackupKind.PreMigration,
            $"{restoredFile} geri yüklendikten sonra, güncelleme öncesi ({string.Join(", ", pending)})", requestedBy, ct);
        await db.Database.MigrateAsync(ct);
        return (true, preMigration.Id);
    }

    private async Task RestoreOverLiveAsync(string serverPath, CancellationToken ct)
    {
        var backupFiles = await FileListAsync(serverPath, ct);
        var current = await CurrentFilesAsync(ct);
        var moves = new List<(string Logical, string Physical)>();
        foreach (var group in backupFiles.GroupBy(f => f.Type))
        {
            var targets = current.Where(c => c.Type == group.Key).ToList();
            var index = 0;
            foreach (var file in group)
            {
                var target = targets.FirstOrDefault(t => string.Equals(t.LogicalName, file.LogicalName, StringComparison.OrdinalIgnoreCase))
                             ?? targets.ElementAtOrDefault(index)
                             ?? throw new InvalidOperationException($"Veritabanı dosyası eşleştirilemedi: {file.LogicalName}");
                moves.Add((file.LogicalName, target.PhysicalName));
                index++;
            }
        }

        SqlConnection.ClearAllPools();
        await using var connection = new SqlConnection(_masterConnectionString);
        await connection.OpenAsync(ct);
        try
        {
            // Tek kullanıcı moduna alma ve geri yükleme aynı komut grubunda: arada başka bağlantı veritabanını kapamasın.
            // Önceki bir geri yükleme yarıda kaldıysa veritabanı çevrimdışı/geri yükleniyor durumunda olabilir; o zaman mod değiştirilmez.
            const string singleUser =
                "IF DATABASEPROPERTYEX(@db, 'Status') = 'ONLINE' BEGIN DECLARE @sql nvarchar(max) = N'ALTER DATABASE ' + QUOTENAME(@db) + " +
                "N' SET SINGLE_USER WITH ROLLBACK IMMEDIATE'; EXEC (@sql); END; ";
            await RestoreOnConnectionAsync(connection, DatabaseName, serverPath, moves, replace: true, ct, singleUser);
        }
        finally
        {
            try
            {
                await ExecuteAsync(connection,
                    "IF DB_ID(@db) IS NOT NULL AND DATABASEPROPERTYEX(@db, 'UserAccess') = 'SINGLE_USER' AND DATABASEPROPERTYEX(@db, 'Status') = 'ONLINE' " +
                    "BEGIN DECLARE @sql nvarchar(max) = N'ALTER DATABASE ' + QUOTENAME(@db) + N' SET MULTI_USER'; EXEC (@sql); END",
                    CancellationToken.None, ("@db", DatabaseName));
            }
            catch (SqlException ex)
            {
                _logger.LogWarning(ex, "Veritabanı çok kullanıcılı moda alınamadı.");
            }
        }

        SqlConnection.ClearAllPools();
    }

    // =====================================================================================================
    // Ayarlar
    // =====================================================================================================

    public async Task<BackupSettings> UpdateSettingsAsync(BackupSettings settings, CancellationToken ct)
    {
        var store = Store;
        var folders = new List<string>();
        foreach (var raw in settings.CopyFolders ?? [])
        {
            if (string.IsNullOrWhiteSpace(raw))
            {
                continue;
            }

            var test = await TestCopyFolderAsync(raw, ct);
            if (!test.Success)
            {
                throw new BusinessRuleException($"{raw.Trim()}: {test.Message}", "copy_folder_invalid");
            }

            var folder = NormalizeFolder(raw);
            if (!folders.Any(f => BackupFileStore.SamePath(f, folder)))
            {
                folders.Add(folder);
            }
        }

        if (folders.Count > BackupSettings.MaxCopyFolders)
        {
            throw new BusinessRuleException($"En fazla {BackupSettings.MaxCopyFolders} kopya klasörü eklenebilir.");
        }

        if (settings.KeepAutomatic is < 7 or > 365)
        {
            throw new BusinessRuleException("Saklanacak otomatik yedek sayısı 7 ile 365 arasında olmalı.");
        }

        var saved = new BackupSettings(folders, settings.KeepAutomatic);
        store.SaveSettings(saved);
        _logger.LogInformation("Yedekleme ayarları güncellendi: {Count} kopya klasörü, {Keep} otomatik yedek saklanır.", folders.Count, saved.KeepAutomatic);
        return saved;
    }

    public Task<CopyFolderTestResult> TestCopyFolderAsync(string folder, CancellationToken ct)
    {
        var store = Store;
        if (string.IsNullOrWhiteSpace(folder))
        {
            return Task.FromResult(new CopyFolderTestResult(false, "Klasör yolu girin.", false, false));
        }

        string path;
        try
        {
            path = NormalizeFolder(folder);
        }
        catch (BusinessRuleException ex)
        {
            return Task.FromResult(new CopyFolderTestResult(false, ex.Message, false, false));
        }

        if (BackupFileStore.SamePath(path, store.PrimaryDirectory) || BackupFileStore.IsInside(path, store.PrimaryDirectory) ||
            BackupFileStore.IsInside(store.PrimaryDirectory, path))
        {
            return Task.FromResult(new CopyFolderTestResult(false, "Kopya klasörü ana yedek klasörünün içinde ya da üstünde olamaz.", false, false));
        }

        var sameDrive = BackupFileStore.SameDrive(path, store.PrimaryDirectory);
        var cloud = BackupFileStore.LooksLikeCloudFolder(path);
        var probe = Path.Combine(path, $".parfumerp-yazma-testi-{Guid.NewGuid():N}.tmp");
        try
        {
            Directory.CreateDirectory(path);
            var payload = Guid.NewGuid().ToByteArray();
            File.WriteAllBytes(probe, payload);
            var ok = File.ReadAllBytes(probe).AsSpan().SequenceEqual(payload);
            File.Delete(probe);
            if (!ok)
            {
                return Task.FromResult(new CopyFolderTestResult(false, "Klasöre yazılan deneme dosyası geri okunamadı.", sameDrive, cloud));
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or ArgumentException)
        {
            BackupFileStore.TryDelete(probe);
            // Windows'un İngilizce hata metni yerine anlaşılır Türkçe neden.
            var reason = ex switch
            {
                DirectoryNotFoundException => "klasör ya da sürücü bulunamadı (USB / ağ sürücüsü takılı mı, yol doğru mu?)",
                UnauthorizedAccessException => "bu klasöre yazma izni yok",
                PathTooLongException => "klasör yolu çok uzun",
                NotSupportedException or ArgumentException => "klasör yolu geçersiz",
                IOException io when io.HResult == unchecked((int)0x80070070) => "diskte yeterli boş alan yok",
                _ => ex.Message,
            };
            return Task.FromResult(new CopyFolderTestResult(false, "Klasöre yazılamıyor: " + reason + ".", sameDrive, cloud));
        }

        var message = cloud
            ? "Klasöre yazılabiliyor. Bulut eşitleme klasörü gibi görünüyor: buraya kopyalanan yedekler eşitleme programı tarafından buluta gönderilir."
            : sameDrive
                ? "Klasöre yazılabiliyor, ancak ana yedeklerle aynı sürücüde. Disk arızasına karşı korumaz; USB disk ya da bulut klasörü önerilir."
                : "Klasöre yazılabiliyor. Ana yedeklerden farklı bir sürücüde.";
        return Task.FromResult(new CopyFolderTestResult(true, message, sameDrive, cloud));
    }

    private static string NormalizeFolder(string folder)
    {
        var trimmed = folder.Trim().Trim('"');
        if (!Path.IsPathFullyQualified(trimmed))
        {
            throw new BusinessRuleException("Klasör yolunu tam olarak yazın (örn. D:\\ParfumERP-Yedekler).");
        }

        return Path.GetFullPath(trimmed).TrimEnd('\\', '/');
    }

    // =====================================================================================================
    // SQL yardımcıları
    // =====================================================================================================

    private sealed record BackupFile(string LogicalName, string Type);

    private sealed record DatabaseFile(string LogicalName, string PhysicalName, string Type);

    /// <summary>Dosya adını SQL Server'ın gördüğü yola çevirir (Docker'daki SQL Server için farklı klasör olabilir).</summary>
    private string ServerPath(string relative)
    {
        var root = string.IsNullOrWhiteSpace(_options.ServerDirectory) ? Store.PrimaryDirectory : _options.ServerDirectory!;
        var separator = root.Contains('/') && !root.Contains('\\') ? '/' : '\\';
        return root.TrimEnd('\\', '/') + separator + relative.Replace('/', separator).Replace('\\', separator);
    }

    private async Task VerifyOnlyAsync(string serverPath, CancellationToken ct) =>
        await ExecuteMasterAsync("RESTORE VERIFYONLY FROM DISK = @path WITH CHECKSUM", ct, ("@path", serverPath));

    private async Task<List<BackupFile>> FileListAsync(string serverPath, CancellationToken ct)
    {
        await using var connection = new SqlConnection(_masterConnectionString);
        await connection.OpenAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText = "RESTORE FILELISTONLY FROM DISK = @path";
        command.CommandTimeout = 600;
        command.Parameters.AddWithValue("@path", serverPath);
        var files = new List<BackupFile>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            files.Add(new BackupFile(reader.GetString(reader.GetOrdinal("LogicalName")), reader.GetString(reader.GetOrdinal("Type"))));
        }

        return files;
    }

    private async Task<List<DatabaseFile>> CurrentFilesAsync(CancellationToken ct)
    {
        await using var connection = new SqlConnection(_masterConnectionString);
        await connection.OpenAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT name, physical_name, CASE type WHEN 1 THEN 'L' ELSE 'D' END FROM sys.master_files WHERE database_id = DB_ID(@db) ORDER BY file_id";
        command.Parameters.AddWithValue("@db", DatabaseName);
        var files = new List<DatabaseFile>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            files.Add(new DatabaseFile(reader.GetString(0), reader.GetString(1), reader.GetString(2)));
        }

        return files.Count > 0 ? files : throw new InvalidOperationException("Mevcut veritabanının dosyaları bulunamadı.");
    }

    private async Task RestoreAsync(string database, string serverPath, IReadOnlyList<(string Logical, string Physical)> moves, bool replace,
        CancellationToken ct)
    {
        await using var connection = new SqlConnection(_masterConnectionString);
        await connection.OpenAsync(ct);
        await RestoreOnConnectionAsync(connection, database, serverPath, moves, replace, ct);
    }

    private static async Task RestoreOnConnectionAsync(SqlConnection connection, string database, string serverPath,
        IReadOnlyList<(string Logical, string Physical)> moves, bool replace, CancellationToken ct, string prefixSql = "")
    {
        await using var command = connection.CreateCommand();
        var moveSql = string.Join(", ", moves.Select((_, i) => $"MOVE @l{i} TO @p{i}"));
        command.CommandText = prefixSql + $"RESTORE DATABASE @db FROM DISK = @path WITH {(replace ? "REPLACE, " : "")}RECOVERY, CHECKSUM, {moveSql}";
        command.CommandTimeout = 0;
        command.Parameters.AddWithValue("@db", database);
        command.Parameters.AddWithValue("@path", serverPath);
        for (var i = 0; i < moves.Count; i++)
        {
            command.Parameters.AddWithValue($"@l{i}", moves[i].Logical);
            command.Parameters.AddWithValue($"@p{i}", moves[i].Physical);
        }

        await command.ExecuteNonQueryAsync(ct);
    }

    private const string TestDatabaseSuffix = "_YedekTesti_";

    /// <summary>
    /// Yalnız bu servisin oluşturduğu geçici test veritabanlarını (ad: &lt;veritabanı&gt;_YedekTesti_&lt;8 hane&gt;) siler.
    /// Ad kalıbı birebir kontrol edilir; başka hiçbir veritabanına dokunulmaz.
    /// </summary>
    private async Task DropOrphanedTestDatabasesAsync()
    {
        var prefix = DatabaseName + TestDatabaseSuffix;
        var orphans = new List<string>();
        try
        {
            await using var connection = new SqlConnection(_masterConnectionString);
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT name FROM sys.databases WHERE LEFT(name, LEN(@prefix)) = @prefix";
            command.Parameters.AddWithValue("@prefix", prefix);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                orphans.Add(reader.GetString(0));
            }
        }
        catch (SqlException ex)
        {
            _logger.LogWarning(ex, "Eski geçici test veritabanları listelenemedi.");
            return;
        }

        foreach (var name in orphans.Where(n => n.Length == prefix.Length + 8 && n[prefix.Length..].All(Uri.IsHexDigit)))
        {
            _logger.LogInformation("Yarım kalmış geri yükleme testinin geçici veritabanı siliniyor: {Database}", name);
            await DropDatabaseQuietlyAsync(name);
        }
    }

    private async Task DropDatabaseQuietlyAsync(string database)
    {
        try
        {
            SqlConnection.ClearAllPools();
            await ExecuteMasterAsync(
                "IF DB_ID(@db) IS NOT NULL BEGIN DECLARE @sql nvarchar(max) = N'ALTER DATABASE ' + QUOTENAME(@db) + " +
                "N' SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ' + QUOTENAME(@db); EXEC (@sql); END",
                CancellationToken.None, ("@db", database));
        }
        catch (SqlException ex)
        {
            _logger.LogWarning(ex, "Geçici test veritabanı silinemedi: {Database}", database);
        }
    }

    private async Task<List<string>> ReadMigrationsAsync(string database, CancellationToken ct)
    {
        var builder = new SqlConnectionStringBuilder(_connectionString) { InitialCatalog = database, Pooling = false };
        await using var connection = new SqlConnection(builder.ConnectionString);
        await connection.OpenAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText = "IF OBJECT_ID(N'[__EFMigrationsHistory]') IS NOT NULL SELECT MigrationId FROM [__EFMigrationsHistory] ORDER BY MigrationId";
        var list = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            list.Add(reader.GetString(0));
        }

        return list;
    }

    /// <summary>Yedek klasörünün bulunduğu sürücüde veritabanının kullanılan boyutunun en az 1,2 katı + 50 MB boş yer olmalı.</summary>
    private async Task EnsureFreeSpaceAsync(string directory, CancellationToken ct)
    {
        long used;
        try
        {
            var builder = new SqlConnectionStringBuilder(_connectionString) { Pooling = false };
            await using var connection = new SqlConnection(builder.ConnectionString);
            await connection.OpenAsync(ct);
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT SUM(CAST(FILEPROPERTY(name, 'SpaceUsed') AS bigint)) * 8192 FROM sys.database_files";
            used = Convert.ToInt64(await command.ExecuteScalarAsync(ct) ?? 0L);
        }
        catch (SqlException)
        {
            return;
        }

        long free;
        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(directory));
            if (string.IsNullOrEmpty(root) || root.StartsWith(@"\\", StringComparison.Ordinal))
            {
                return;
            }

            free = new DriveInfo(root).AvailableFreeSpace;
        }
        catch (Exception ex) when (ex is IOException or ArgumentException or UnauthorizedAccessException)
        {
            return;
        }

        var required = (long)(used * 1.2) + 50L * 1024 * 1024;
        if (free < required)
        {
            throw new BusinessRuleException(
                $"Yedek için diskte yeterli boş yer yok. Gereken yaklaşık {required / 1024 / 1024:N0} MB, boş {free / 1024 / 1024:N0} MB.",
                "backup_no_space");
        }
    }

    private async Task ExecuteMasterAsync(string sql, CancellationToken ct, params (string Name, object Value)[] parameters)
    {
        await using var connection = new SqlConnection(_masterConnectionString);
        await connection.OpenAsync(ct);
        await ExecuteAsync(connection, sql, ct, parameters);
    }

    private static async Task ExecuteAsync(SqlConnection connection, string sql, CancellationToken ct, params (string Name, object Value)[] parameters)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.CommandTimeout = 0;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }

        await command.ExecuteNonQueryAsync(ct);
    }

    // =====================================================================================================
    // Dönüştürme ve hata metinleri
    // =====================================================================================================

    private BackupInfo ToInfo(BackupManifest m, string folder) => new(
        m.Id, m.FileName, m.Kind, m.CreatedAt, m.SizeBytes, m.Sha256, m.DatabaseName, m.AppVersion, m.LastMigration, m.Note, m.CreatedBy,
        m.Verified, m.VerifiedAt, m.RestoreTest, m.Copies, folder, _store?.IsPrimary(folder) ?? false);

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];

    private static string Describe(Exception ex, string prefix)
    {
        var detail = ex switch
        {
            BusinessRuleException business => business.Message,
            SqlException sql when sql.Number is 3201 or 3013 && sql.Message.Contains("Operating system error", StringComparison.OrdinalIgnoreCase) =>
                "SQL Server yedek klasörüne yazamadı (klasör izni ya da yol hatalı). " + sql.Message,
            SqlException sql => "Veritabanı hatası: " + sql.Message,
            IOException io => "Dosya hatası: " + io.Message,
            UnauthorizedAccessException access => "Klasör izni yok: " + access.Message,
            _ => ex.Message,
        };
        return string.IsNullOrEmpty(prefix) ? detail : $"{prefix}: {detail}";
    }

    private static Exception ToBusiness(Exception ex, string prefix) =>
        ex is BusinessRuleException or NotFoundException ? ex : new BusinessRuleException(Describe(ex, prefix), "backup_failed");
}
