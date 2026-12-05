using System.Reflection;

namespace ParfumErp.Desktop.Core;

/// <summary>Uygulamanın dosya konumları. Tümü kullanıcı klasöründedir: kurulum yönetici izni istemez (LocalDB hariç).</summary>
internal static class AppPaths
{
    public const string AppId = "ParfumERP";
    public const string DisplayName = "Altaylı Parfüme";
    /// <summary>1.x sürümlerinin kısayol adı (güncellemede eski kısayollar temizlenir).</summary>
    public const string LegacyDisplayName = "Parfüm ERP";
    public const string ExeFileName = "ParfumERP.exe";

    private static readonly string LocalAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

    /// <summary>Veriler ve ayarlar. Test için PARFUMERP_DATA_ROOT ortam değişkeniyle değiştirilebilir.</summary>
    public static string DataRoot { get; } =
        Environment.GetEnvironmentVariable("PARFUMERP_DATA_ROOT") is { Length: > 0 } custom
            ? Path.GetFullPath(custom)
            : Path.Combine(LocalAppData, AppId);

    /// <summary>Test için ayrı veri klasörüyle çalışan kopya (paylaşılan Windows kayıtlarına dokunmamalı).</summary>
    public static bool IsCustomDataRoot { get; } = Environment.GetEnvironmentVariable("PARFUMERP_DATA_ROOT") is { Length: > 0 };

    public static string ConfigFile =>Path.Combine(DataRoot, "config.json");
    public static string DatabaseDir => Path.Combine(DataRoot, "data");
    public static string UploadsDir => Path.Combine(DataRoot, "uploads");
    public static string LogsDir => Path.Combine(DataRoot, "logs");
    /// <summary>Veritabanı yedekleri. "Tüm verileri sil" ile kaldırmada bile silinmez.</summary>
    public static string BackupsDir => Path.Combine(DataRoot, BackupsFolderName);
    public const string BackupsFolderName = "backups";
    public static string WebViewDir => Path.Combine(DataRoot, "webview");
    public static string SetupWorkDir => Path.Combine(Path.GetTempPath(), AppId + "-kurulum");

    public static string DefaultInstallDir => Path.Combine(LocalAppData, "Programs", AppId);

    /// <summary>Çalışan exe'nin gerçek konumu (tek dosya paketinde AppContext.BaseDirectory geçici çıkarma klasörüdür).</summary>
    public static string CurrentExe => Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, ExeFileName);

    public static string Version { get; } =
        typeof(AppPaths).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0]
        ?? typeof(AppPaths).Assembly.GetName().Version?.ToString(3) ?? "1.0.0";

    public static bool SamePath(string a, string b) =>
        string.Equals(Path.GetFullPath(a).TrimEnd('\\'), Path.GetFullPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
}
