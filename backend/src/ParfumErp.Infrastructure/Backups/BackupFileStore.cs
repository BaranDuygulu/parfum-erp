using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using ParfumErp.Application.Features.Backups;

namespace ParfumErp.Infrastructure.Backups;

/// <summary>Yedek dosyasının yanında duran bilgi dosyası (&lt;yedek&gt;.json). Bilgi dosyası olmayan .bak dosyası yarım kalmış sayılır.</summary>
public sealed class BackupManifest
{
    public int FormatVersion { get; set; } = 1;
    public string Id { get; set; } = "";
    public string FileName { get; set; } = "";
    public BackupKind Kind { get; set; }
    public DateTime CreatedAt { get; set; }
    public long SizeBytes { get; set; }
    public string Sha256 { get; set; } = "";
    public string DatabaseName { get; set; } = "";
    public string? AppVersion { get; set; }
    public string? LastMigration { get; set; }
    public List<string> Migrations { get; set; } = [];
    public string? Note { get; set; }
    public string? CreatedBy { get; set; }
    public bool Verified { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public BackupRestoreTest? RestoreTest { get; set; }
    public List<BackupCopyStatus> Copies { get; set; } = [];
}

/// <summary>Yedekleme durumunun kalıcı kaydı (son hata). Yedek klasöründeki backup-status.json.</summary>
public sealed class BackupStatusFile
{
    public DateTime? LastErrorAt { get; set; }
    public string? LastError { get; set; }
}

/// <summary>
/// Yedek klasörüyle ilgili dosya işlemleri: bilgi dosyaları, ayarlar, SHA-256 özeti, kopya klasörleri ve saklama kuralı.
/// Yalnız bu sınıfın oluşturduğu adlandırmaya uyan dosyalara dokunur; klasördeki başka dosyalar (eski yedekler vb.) korunur.
/// </summary>
public sealed partial class BackupFileStore(string primaryDirectory)
{
    public const string FilePrefix = "ParfumErp_";
    public const string SettingsFileName = "backup-settings.json";
    public const string StatusFileName = "backup-status.json";
    public const string RestoreTestFolderName = "_geri-yukleme-testi";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter() },
    };

    public string PrimaryDirectory { get; } = Path.GetFullPath(primaryDirectory);

    // ---------------- Adlandırma ----------------

    public static string KindSlug(BackupKind kind) => kind switch
    {
        BackupKind.Automatic => "otomatik",
        BackupKind.PreMigration => "guncelleme-oncesi",
        BackupKind.Manual => "elle",
        BackupKind.PreRestore => "geri-yukleme-oncesi",
        _ => "yedek",
    };

    /// <summary>Örn. ParfumErp_20261130-153012_elle_3f9a (dosya adı = kimlik + ".bak").</summary>
    public static string NewId(DateTime createdAtUtc, BackupKind kind) =>
        $"{FilePrefix}{createdAtUtc.ToLocalTime():yyyyMMdd-HHmmss}_{KindSlug(kind)}_{Convert.ToHexString(RandomNumberGenerator.GetBytes(2)).ToLowerInvariant()}";

    /// <summary>API'den gelen kimlik yalnız bu biçimde olabilir (klasör dışına çıkma girişimlerini engeller).</summary>
    public static bool IsValidId(string? id) => id is { Length: > 0 and <= 120 } && IdPattern().IsMatch(id);

    [GeneratedRegex(@"^ParfumErp_[0-9]{8}-[0-9]{6}_[a-z\-]+_[0-9a-f]{4}$")]
    private static partial Regex IdPattern();

    // ---------------- Bilgi dosyaları ----------------

    public void SaveManifest(BackupManifest manifest, string folder)
    {
        Directory.CreateDirectory(folder);
        WriteAtomic(Path.Combine(folder, manifest.Id + ".json"), JsonSerializer.Serialize(manifest, Json));
    }

    public static BackupManifest? ReadManifest(string path)
    {
        try
        {
            var manifest = JsonSerializer.Deserialize<BackupManifest>(File.ReadAllText(path), Json);
            return manifest is not null && IsValidId(manifest.Id) && manifest.FileName == manifest.Id + ".bak" ? manifest : null;
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>Bir klasördeki geçerli yedekler (bilgi dosyası ve .bak dosyası birlikte olanlar).</summary>
    public static IReadOnlyList<BackupManifest> ListFolder(string folder)
    {
        if (!Directory.Exists(folder))
        {
            return [];
        }

        try
        {
            return Directory.EnumerateFiles(folder, FilePrefix + "*.json")
                .Select(ReadManifest)
                .Where(m => m is not null && File.Exists(Path.Combine(folder, m.FileName)))
                .Select(m => m!)
                .OrderByDescending(m => m.CreatedAt)
                .ToList();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return [];
        }
    }

    /// <summary>Ana klasör + kopya klasörleri. Aynı yedek birden çok yerde varsa ana klasördeki esas alınır.</summary>
    public IReadOnlyList<(BackupManifest Manifest, string Folder)> ListAll(IEnumerable<string> copyFolders)
    {
        var result = new Dictionary<string, (BackupManifest, string)>(StringComparer.Ordinal);
        foreach (var folder in new[] { PrimaryDirectory }.Concat(copyFolders))
        {
            foreach (var manifest in ListFolder(folder))
            {
                result.TryAdd(manifest.Id, (manifest, folder));
            }
        }

        return result.Values.OrderByDescending(v => v.Item1.CreatedAt).ToList();
    }

    public (BackupManifest Manifest, string Folder)? Find(string id, IEnumerable<string> copyFolders)
    {
        foreach (var folder in new[] { PrimaryDirectory }.Concat(copyFolders))
        {
            var path = Path.Combine(folder, id + ".json");
            if (File.Exists(path) && ReadManifest(path) is { } manifest && File.Exists(Path.Combine(folder, manifest.FileName)))
            {
                return (manifest, folder);
            }
        }

        return null;
    }

    public bool IsPrimary(string folder) => SamePath(folder, PrimaryDirectory);

    // ---------------- Ayarlar ve durum ----------------

    public BackupSettings LoadSettings()
    {
        try
        {
            var path = Path.Combine(PrimaryDirectory, SettingsFileName);
            var settings = File.Exists(path) ? JsonSerializer.Deserialize<BackupSettings>(File.ReadAllText(path), Json) : null;
            return settings is null
                ? BackupSettings.Default
                : settings with { CopyFolders = settings.CopyFolders ?? [], KeepAutomatic = settings.KeepAutomatic <= 0 ? BackupSettings.DefaultKeepAutomatic : settings.KeepAutomatic };
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            return BackupSettings.Default;
        }
    }

    public void SaveSettings(BackupSettings settings)
    {
        Directory.CreateDirectory(PrimaryDirectory);
        WriteAtomic(Path.Combine(PrimaryDirectory, SettingsFileName), JsonSerializer.Serialize(settings, Json));
    }

    public BackupStatusFile LoadStatus()
    {
        try
        {
            var path = Path.Combine(PrimaryDirectory, StatusFileName);
            return File.Exists(path) ? JsonSerializer.Deserialize<BackupStatusFile>(File.ReadAllText(path), Json) ?? new() : new();
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            return new();
        }
    }

    public void SaveStatus(BackupStatusFile status)
    {
        try
        {
            Directory.CreateDirectory(PrimaryDirectory);
            WriteAtomic(Path.Combine(PrimaryDirectory, StatusFileName), JsonSerializer.Serialize(status, Json));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Durum dosyası yazılamazsa yedeklemenin kendisi etkilenmez.
        }
    }

    // ---------------- Özet ve kopyalar ----------------

    public static string ComputeSha256(string path)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 20, FileOptions.SequentialScan);
        return Convert.ToHexString(SHA256.HashData(stream));
    }

    /// <summary>
    /// Yedeği kopya klasörlerine kopyalar. Her kopya önce geçici adla yazılır, SHA-256 özeti doğrulanır, sonra asıl adını alır.
    /// Bir klasöre kopyalanamaması yedeği geçersiz kılmaz; sonuç ekranda uyarı olarak gösterilir.
    /// </summary>
    public List<BackupCopyStatus> CopyToFolders(BackupManifest manifest, string sourceFolder, IEnumerable<string> folders)
    {
        var source = Path.Combine(sourceFolder, manifest.FileName);
        var results = new List<BackupCopyStatus>();
        foreach (var folder in folders.Where(f => !SamePath(f, sourceFolder)))
        {
            var temp = Path.Combine(folder, manifest.FileName + ".kopyalaniyor");
            try
            {
                Directory.CreateDirectory(folder);
                File.Copy(source, temp, overwrite: true);
                var hash = ComputeSha256(temp);
                if (!string.Equals(hash, manifest.Sha256, StringComparison.OrdinalIgnoreCase))
                {
                    File.Delete(temp);
                    results.Add(new BackupCopyStatus(folder, false, "Kopya doğrulanamadı (özet uyuşmuyor).", null));
                    continue;
                }

                File.Move(temp, Path.Combine(folder, manifest.FileName), overwrite: true);
                results.Add(new BackupCopyStatus(folder, true, "Kopyalandı ve doğrulandı.", DateTime.UtcNow));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
            {
                TryDelete(temp);
                results.Add(new BackupCopyStatus(folder, false, "Kopyalanamadı: " + ex.Message, null));
            }
        }

        return results;
    }

    /// <summary>Bilgi dosyasını başarılı kopya klasörlerine de yazar (yedek başka bilgisayarda da tanınsın).</summary>
    public void WriteManifestToCopies(BackupManifest manifest)
    {
        foreach (var copy in manifest.Copies.Where(c => c.Success))
        {
            try
            {
                SaveManifest(manifest, copy.Folder);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // Kopya dosyası zaten doğrulandı; bilgi dosyası yazılamazsa bir sonraki yedekte yeniden denenir.
            }
        }
    }

    // ---------------- Saklama ----------------

    /// <summary>
    /// Silinecek yedekleri seçer: yalnız <see cref="BackupKind.Automatic"/> türündekiler, en yeni <paramref name="keepAutomatic"/>
    /// tanesi korunur. Güncelleme öncesi, elle alınan ve geri yükleme öncesi yedekler hiçbir zaman otomatik silinmez.
    /// </summary>
    public static IReadOnlyList<string> SelectExpired(IEnumerable<(string Id, BackupKind Kind, DateTime CreatedAt)> backups, int keepAutomatic) =>
        backups.Where(b => b.Kind == BackupKind.Automatic)
            .OrderByDescending(b => b.CreatedAt)
            .ThenByDescending(b => b.Id, StringComparer.Ordinal)
            .Skip(Math.Max(1, keepAutomatic))
            .Select(b => b.Id)
            .ToList();

    /// <summary>Saklama kuralını ana klasöre ve kopya klasörlerine uygular. Silinen yedek kimliklerini döndürür.</summary>
    public IReadOnlyList<string> ApplyRetention(BackupSettings settings)
    {
        var deleted = new List<string>();
        foreach (var folder in new[] { PrimaryDirectory }.Concat(settings.CopyFolders))
        {
            var manifests = ListFolder(folder);
            foreach (var id in SelectExpired(manifests.Select(m => (m.Id, m.Kind, m.CreatedAt)), settings.KeepAutomatic))
            {
                if (TryDelete(Path.Combine(folder, id + ".bak")) && TryDelete(Path.Combine(folder, id + ".json")))
                {
                    deleted.Add(id);
                }
            }
        }

        return deleted;
    }

    // ---------------- Klasör yardımcıları ----------------

    public static bool SamePath(string a, string b)
    {
        try
        {
            return string.Equals(Path.GetFullPath(a).TrimEnd('\\', '/'), Path.GetFullPath(b).TrimEnd('\\', '/'),
                OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return false;
        }
    }

    public static bool IsInside(string path, string folder)
    {
        var full = Path.GetFullPath(path).TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
        var parent = Path.GetFullPath(folder).TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
        return full.StartsWith(parent, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
    }

    /// <summary>Aynı sürücü harfinde mi (ağ yolları her zaman farklı sayılır).</summary>
    public static bool SameDrive(string a, string b)
    {
        var rootA = Path.GetPathRoot(Path.GetFullPath(a));
        var rootB = Path.GetPathRoot(Path.GetFullPath(b));
        if (string.IsNullOrEmpty(rootA) || rootA.StartsWith(@"\\", StringComparison.Ordinal))
        {
            return false;
        }

        return string.Equals(rootA, rootB, StringComparison.OrdinalIgnoreCase);
    }

    private static readonly string[] CloudMarkers = ["OneDrive", "Google Drive", "GoogleDrive", "My Drive", "Dropbox", "iCloudDrive", "iCloud Drive", "Yandex.Disk"];

    /// <summary>Bulut eşitleme istemcisinin klasörü gibi görünüyor mu (OneDrive, Google Drive, Dropbox, iCloud...).</summary>
    public static bool LooksLikeCloudFolder(string path)
    {
        var oneDrive = Environment.GetEnvironmentVariable("OneDrive");
        if (!string.IsNullOrWhiteSpace(oneDrive) && Directory.Exists(oneDrive) && IsInside(path, oneDrive))
        {
            return true;
        }

        return CloudMarkers.Any(m => path.Contains(m, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>Bu bilgisayarda OneDrive klasörü varsa önerilen bulut kopya klasörü.</summary>
    public static string? SuggestCloudFolder()
    {
        var oneDrive = Environment.GetEnvironmentVariable("OneDrive");
        return !string.IsNullOrWhiteSpace(oneDrive) && Directory.Exists(oneDrive) ? Path.Combine(oneDrive, "ParfumERP-Yedekler") : null;
    }

    public static bool TryDelete(string path)
    {
        try
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }

            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private static void WriteAtomic(string path, string content)
    {
        var temp = path + ".tmp";
        File.WriteAllText(temp, content);
        File.Move(temp, path, overwrite: true);
    }
}
