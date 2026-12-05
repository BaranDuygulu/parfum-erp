using Microsoft.Win32;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// Arka plan sunucusu: Windows oturumu açılınca <c>ParfumERP.exe --app --headless</c> çalışır. Böylece program penceresi kapalıyken de
/// sunucu (127.0.0.1:port) çalışır ve bir uzak erişim tüneli aracı portalını telefona açabilir.
/// Yalnız mevcut kullanıcının "oturum açılışında çalıştır" kaydı (HKCU\...\Run) kullanılır: yönetici yetkisi istemez
/// (Görev Zamanlayıcı'nın "oturum açılışında" görevi yönetici yetkisi istiyordu). <c>--unregister-background</c> ile kaldırılır.
/// </summary>
internal static class BackgroundTask
{
    public const string RunValueName = "AltayliParfume-Sunucu";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static int Run(bool register)
    {
        // Ayrı veri klasörlü (test) kopya, asıl kurulumun ortak "oturum açılışında çalıştır" kaydını değiştirmez.
        if (AppPaths.IsCustomDataRoot)
        {
            Log.Info("Ayrı veri klasörüyle çalışılıyor; arka plan sunucusu kaydına dokunulmadı.");
            return 0;
        }

        var config = AppConfig.Load();
        if (register && config is null)
        {
            Log.Error("Program kurulu değil; arka plan sunucusu kaydı oluşturulmadı.");
            return 1;
        }

        var exe = config is { InstallDir.Length: > 0 } ? Path.Combine(config.InstallDir, AppPaths.ExeFileName) : AppPaths.CurrentExe;
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(RunKey, writable: true);
            if (register)
            {
                key.SetValue(RunValueName, $"\"{exe}\" --app --headless", RegistryValueKind.String);
                Log.Info($"Arka plan sunucusu kaydı oluşturuldu (oturum açılışında başlar). Hemen başlatmak için: \"{exe}\" --app --headless");
            }
            else
            {
                key.DeleteValue(RunValueName, throwOnMissingValue: false);
                Log.Info("Arka plan sunucusu kaydı kaldırıldı.");
            }

            return 0;
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or System.Security.SecurityException or IOException)
        {
            Log.Error("Arka plan sunucusu kaydı yapılamadı: " + ex.Message);
            return 1;
        }
    }

    public static bool IsRegistered()
    {
        if (AppPaths.IsCustomDataRoot)
        {
            return false;
        }

        using var key = Registry.CurrentUser.OpenSubKey(RunKey);
        return key?.GetValue(RunValueName) is string;
    }
}
