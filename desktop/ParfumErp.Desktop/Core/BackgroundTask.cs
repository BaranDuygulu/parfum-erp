using System.Diagnostics;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// Arka plan sunucusu: Windows oturumu açılınca <c>ParfumERP.exe --app --headless</c> çalıştıran, yalnız mevcut kullanıcıya ait
/// zamanlanmış görev. Böylece program penceresi kapalıyken de sunucu (127.0.0.1:port) çalışır ve bir tünel (Tailscale / Cloudflare)
/// aracı portalını telefona açabilir. Görev yönetici yetkisi istemez; <c>--unregister-background</c> ile kaldırılır.
/// </summary>
internal static class BackgroundTask
{
    public const string TaskName = @"AltayliParfume\Sunucu";

    public static int Run(bool register)
    {
        var config = AppConfig.Load();
        if (register && config is null)
        {
            Log.Error("Program kurulu değil; arka plan görevi oluşturulmadı.");
            return 1;
        }

        var exe = config is { InstallDir.Length: > 0 } ? Path.Combine(config.InstallDir, Path.GetFileName(AppPaths.CurrentExe)) : AppPaths.CurrentExe;
        var arguments = register
            ? $"/Create /F /SC ONLOGON /RL LIMITED /TN \"{TaskName}\" /TR \"\\\"{exe}\\\" --app --headless\""
            : $"/Delete /F /TN \"{TaskName}\"";
        var start = new ProcessStartInfo("schtasks.exe", arguments)
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        using var process = Process.Start(start)!;
        var output = process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd();
        process.WaitForExit();
        if (process.ExitCode == 0)
        {
            Log.Info(register
                ? $"Arka plan sunucusu görevi oluşturuldu ({TaskName}). Bir sonraki oturum açılışında başlar; hemen başlatmak için: \"{exe}\" --app --headless"
                : $"Arka plan sunucusu görevi kaldırıldı ({TaskName}).");
            return 0;
        }

        Log.Error($"schtasks başarısız (kod {process.ExitCode}): {output.Trim()}");
        return process.ExitCode;
    }
}
