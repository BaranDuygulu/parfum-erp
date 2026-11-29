namespace ParfumErp.Application.Features.Backups;

/// <summary>Yedeğin neden alındığı. Saklama kuralı türe göre değişir: yalnız otomatik yedekler eskidikçe silinir.</summary>
public enum BackupKind
{
    /// <summary>Zamanlanmış günlük yedek.</summary>
    Automatic,
    /// <summary>Veritabanı yapısı güncellenmeden (migration) hemen önce alınan yedek.</summary>
    PreMigration,
    /// <summary>Kullanıcının "Şimdi yedekle" ile aldığı yedek.</summary>
    Manual,
    /// <summary>Geri yükleme yapılmadan hemen önce mevcut durumun yedeği.</summary>
    PreRestore,
}

/// <summary>
/// Yedekleme ayarları (appsettings / ortam değişkeni <c>Backup__*</c>). <see cref="Directory"/> boşsa yedekleme kapalıdır.
/// </summary>
public sealed class BackupOptions
{
    public const string Section = "Backup";

    /// <summary>Yedek dosyalarının uygulama tarafından okunup yazıldığı klasör.</summary>
    public string? Directory { get; set; }

    /// <summary>
    /// Aynı klasörün SQL Server tarafından görülen yolu. LocalDB ve aynı bilgisayardaki SQL Server'da boş bırakılır
    /// (= <see cref="Directory"/>). SQL Server Docker konteynerindeyse konteyner içindeki yol yazılır.
    /// </summary>
    public string? ServerDirectory { get; set; }

    /// <summary>Bekleyen migration varken yedek alınamazsa veritabanı güncellemesi başlatılmaz (varsayılan: açık).</summary>
    public bool RequiredBeforeMigration { get; set; } = true;

    /// <summary>Otomatik yedekler arası süre (saat).</summary>
    public int AutomaticIntervalHours { get; set; } = 24;

    /// <summary>Zamanlanmış otomatik yedekleme çalışsın mı (testlerde kapalı).</summary>
    public bool SchedulerEnabled { get; set; } = true;

    /// <summary>Program sürümü (yedek bilgisine yazılır).</summary>
    public string? AppVersion { get; set; }

    public bool IsEnabled => !string.IsNullOrWhiteSpace(Directory);
}

/// <summary>Kullanıcının ekrandan değiştirdiği ayarlar (yedek klasöründeki backup-settings.json).</summary>
public sealed record BackupSettings(IReadOnlyList<string> CopyFolders, int KeepAutomatic)
{
    public const int MaxCopyFolders = 5;
    public const int DefaultKeepAutomatic = 30;
    public static BackupSettings Default { get; } = new([], DefaultKeepAutomatic);
}

/// <summary>Yedeğin ek kopya klasörüne (USB disk, ağ klasörü, bulut eşitleme klasörü) kopyalanma sonucu.</summary>
public sealed record BackupCopyStatus(string Folder, bool Success, string? Message, DateTime? CopiedAt);

/// <summary>
/// Geri yükleme testi: yedek geçici bir veritabanına açılır, fiziksel bütünlük (DBCC CHECKDB) ve iş kuralları
/// tutarlılık kontrolleri çalıştırılır, geçici veritabanı silinir. Asıl veritabanına dokunulmaz.
/// </summary>
public sealed record BackupRestoreTest(
    DateTime TestedAt,
    bool Success,
    bool IntegrityOk,
    int ChecksRun,
    IReadOnlyList<string> Violations,
    string? LastMigration,
    string? Message);

public sealed record BackupInfo(
    string Id,
    string FileName,
    BackupKind Kind,
    DateTime CreatedAt,
    long SizeBytes,
    string Sha256,
    string DatabaseName,
    string? AppVersion,
    string? LastMigration,
    string? Note,
    string? CreatedBy,
    bool Verified,
    DateTime? VerifiedAt,
    BackupRestoreTest? RestoreTest,
    IReadOnlyList<BackupCopyStatus> Copies,
    string Location, // yedeğin bulunduğu klasör: ana yedek klasörü ya da bir kopya klasörü
    bool IsInPrimaryFolder);

public sealed record BackupOverview(
    bool Enabled,
    string? Directory,
    BackupSettings Settings,
    int AutomaticIntervalHours,
    DateTime? LastSuccessfulAt,
    DateTime? LastAutomaticAt,
    DateTime? NextAutomaticAt,
    string? LastError,
    DateTime? LastErrorAt,
    bool IsBusy,
    string? SuggestedCloudFolder,
    IReadOnlyList<BackupInfo> Backups);

public sealed record CreateBackupInput(string? Note);

/// <summary>Geri yükleme yanlışlıkla yapılmasın diye onay metni istenir: <see cref="RequiredConfirmation"/>.</summary>
public sealed record RestoreBackupInput(string? Confirmation)
{
    public const string RequiredConfirmation = "GERİ YÜKLE";
}

public sealed record RestoreResult(
    string RestoredBackupId,
    string SafetyBackupId,
    DateTime RestoredAt,
    BackupRestoreTest Test,
    bool MigrationsApplied,
    string? PreMigrationBackupId);

public sealed record CopyFolderTestInput(string? Folder);

public sealed record CopyFolderTestResult(bool Success, string Message, bool SameDiskAsPrimary, bool LooksLikeCloudFolder);

/// <summary>
/// Veritabanı yedekleme, doğrulama ve geri yükleme. Tüm işlemler tek sırada çalışır (aynı anda iki yedek ya da
/// yedek + geri yükleme olmaz). Hiçbir işlem mevcut veriyi silmez: geri yükleme öncesinde her zaman mevcut durumun
/// yedeği alınır ve doğrulanır; bu yedek alınamazsa geri yükleme başlamaz.
/// </summary>
public interface IDatabaseBackupService
{
    bool IsEnabled { get; }

    /// <summary>Geri yükleme sürerken true: API yeni istekleri "bakımda" yanıtıyla bekletir.</summary>
    bool IsRestoring { get; }

    Task<BackupOverview> GetOverviewAsync(CancellationToken ct);

    /// <summary>Yedek alır, SQL Server sağlama toplamıyla doğrular, SHA-256 özetini kaydeder ve kopya klasörlerine kopyalar.</summary>
    Task<BackupInfo> CreateAsync(BackupKind kind, string? note, string? createdBy, CancellationToken ct);

    /// <summary>Dosya özetini ve yedeği doğrular, ardından geçici veritabanına geri yükleme testi yapar.</summary>
    Task<BackupInfo> VerifyAsync(string id, CancellationToken ct);

    /// <summary>
    /// Yedeği asıl veritabanına geri yükler: önce geri yükleme testi, sonra mevcut durumun yedeği, sonra geri yükleme.
    /// Geri yükleme başarısız olursa mevcut durum yedeği otomatik olarak geri yüklenir.
    /// </summary>
    Task<RestoreResult> RestoreAsync(string id, string? requestedBy, CancellationToken ct);

    Task<BackupSettings> UpdateSettingsAsync(BackupSettings settings, CancellationToken ct);

    Task<CopyFolderTestResult> TestCopyFolderAsync(string folder, CancellationToken ct);

    Task<bool> DatabaseExistsAsync(CancellationToken ct);

    /// <summary>Otomatik yedeğin zamanı geldi mi (son otomatik yedekten bu yana geçen süreye göre).</summary>
    Task<bool> IsAutomaticBackupDueAsync(CancellationToken ct);

    /// <summary>Zamanlanmış yedekleme hatasını kaydeder (ekranda gösterilir).</summary>
    void RecordFailure(string message);
}
