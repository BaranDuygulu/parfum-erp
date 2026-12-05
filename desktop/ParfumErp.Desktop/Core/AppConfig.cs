using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Data.SqlClient;

namespace ParfumErp.Desktop.Core;

/// <summary>Kurulumda oluşturulan kalıcı ayarlar (%LOCALAPPDATA%\ParfumERP\config.json). Yeniden kurulumda korunur.</summary>
internal sealed class AppConfig
{
    /// <summary>Eski (1.x – 2.0 ilk) kurulumların veritabanı adı; eski config dosyaları okunurken varsayılan.</summary>
    public const string DefaultDatabaseName = "ParfumErp";
    /// <summary>Yeni / temiz kurulumların veritabanı adı (eski "ParfumErp" ile karışmasın diye farklı).</summary>
    public const string FreshDatabaseName = "AltayliParfume";
    public const string LocalDbServer = @"(localdb)\MSSQLLocalDB";

    /// <summary>
    /// Temiz kurulumun tek kullanımlık kurulum anahtarı: ilk açılışta sihirbazda yönetici hesabını oluşturmak için kullanılır,
    /// yönetici oluşturulunca etkisizdir (sunucu yalnız sahiplenilmemiş yer tutucu yönetici varken kabul eder).
    /// </summary>
    public string? SetupToken { get; set; }

    public static string NewSetupToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();

    public string InstallDir { get; set; } = "";
    public string ConnectionString { get; set; } = "";
    public string DatabaseName { get; set; } = DefaultDatabaseName;
    /// <summary>Veritabanı bu bilgisayardaki SQL Server LocalDB'de mi (dosyalar data klasöründe).</summary>
    public bool UsesLocalDb { get; set; } = true;
    public string JwtSecret { get; set; } = "";
    public int Port { get; set; } = 5095;
    public bool DemoData { get; set; } = true;
    public bool ForcePasswordChange { get; set; }
    [JsonIgnore]
    public string? InitialAdminPassword { get; set; }
    /// <summary>İsteğe bağlı: yedek klasörü (boşsa veri klasöründeki "backups").</summary>
    public string? BackupDirectory { get; set; }
    /// <summary>İsteğe bağlı: SQL Server başka bir bilgisayardaysa aynı klasörün o sunucudan görülen yolu.</summary>
    public string? BackupServerDirectory { get; set; }
    /// <summary>Mağaza Wi-Fi'ındaki telefonlar için yerel ağdan https erişimi (kendinden imzalı sertifika; uygulama parmak iziyle doğrular).</summary>
    public bool LanEnabled { get; set; } = true;
    public int LanPort { get; set; } = 5443;

    /// <summary>Cloudflare Tunnel (uzak erişim). Anahtar bu Windows kullanıcısına bağlı şifreyle (DPAPI) saklanır.</summary>
    public bool TunnelEnabled { get; set; }
    public string? TunnelTokenProtected { get; set; }
    /// <summary>Tünelin genel https adresi (ör. https://erp.alanadiniz.com).</summary>
    public string? PublicUrl { get; set; }

    public string InstalledVersion { get; set; } = "";
    public DateTime InstalledAt { get; set; }

    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public static AppConfig? Load()
    {
        try
        {
            return File.Exists(AppPaths.ConfigFile)
                ? JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(AppPaths.ConfigFile))
                : null;
        }
        catch (Exception ex)
        {
            Log.Error("config.json okunamadı", ex);
            return null;
        }
    }

    public void Save()
    {
        Directory.CreateDirectory(AppPaths.DataRoot);
        var temp = AppPaths.ConfigFile + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(this, Json));
        File.Move(temp, AppPaths.ConfigFile, overwrite: true);
    }

    public static string NewSecret() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));

    public static string NewTemporaryPassword() => RandomNumberGenerator.GetString("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@$", 18);

    public static string LocalDbConnection(string database) => new SqlConnectionStringBuilder
    {
        DataSource = LocalDbServer,
        InitialCatalog = database,
        IntegratedSecurity = true,
        TrustServerCertificate = true,
        ConnectTimeout = 60,
        MultipleActiveResultSets = false,
    }.ConnectionString;
}
