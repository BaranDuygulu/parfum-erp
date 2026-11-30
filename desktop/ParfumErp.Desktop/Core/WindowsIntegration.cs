using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace ParfumErp.Desktop.Core;

/// <summary>Masaüstü / Başlat menüsü kısayolları ve "Uygulamalar ve özellikler" kaldırma kaydı (yalnız bu kullanıcı için).</summary>
internal static class WindowsIntegration
{
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + AppPaths.AppId;

    public static string DesktopShortcut =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppPaths.DisplayName + ".lnk");

    public static string StartMenuShortcut =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppPaths.DisplayName + ".lnk");

    public static void CreateShortcut(string shortcutPath, string targetExe, string description)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(shortcutPath)!);
        var shellType = Type.GetTypeFromProgID("WScript.Shell") ?? throw new InvalidOperationException("WScript.Shell bulunamadı.");
        dynamic shell = Activator.CreateInstance(shellType)!;
        try
        {
            dynamic link = shell.CreateShortcut(shortcutPath);
            try
            {
                link.TargetPath = targetExe;
                link.WorkingDirectory = Path.GetDirectoryName(targetExe);
                link.IconLocation = targetExe + ",0";
                link.Description = description;
                link.Save();
            }
            finally
            {
                Marshal.FinalReleaseComObject(link);
            }
        }
        finally
        {
            Marshal.FinalReleaseComObject(shell);
        }
    }

    public static void RemoveShortcuts()
    {
        foreach (var path in new[] { DesktopShortcut, StartMenuShortcut }.Concat(LegacyShortcuts))
        {
            try
            {
                File.Delete(path);
            }
            catch (Exception ex)
            {
                Log.Warn($"Kısayol silinemedi {path}: {ex.Message}");
            }
        }
    }

    /// <summary>1.x sürümünün "Parfüm ERP" adlı kısayolları (yeni ad: Altaylı Parfüme).</summary>
    private static IEnumerable<string> LegacyShortcuts =>
    [
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppPaths.LegacyDisplayName + ".lnk"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppPaths.LegacyDisplayName + ".lnk"),
    ];

    /// <summary>Güncellemede eski adlı kısayolları kaldırır (yeni adlı kısayollar ayrıca oluşturulur).</summary>
    public static void RemoveLegacyShortcuts()
    {
        foreach (var path in LegacyShortcuts.Where(File.Exists))
        {
            try
            {
                File.Delete(path);
                Log.Info($"Eski kısayol kaldırıldı: {path}");
            }
            catch (Exception ex)
            {
                Log.Warn($"Eski kısayol silinemedi {path}: {ex.Message}");
            }
        }
    }

    public static void RegisterUninstall(string installedExe, long estimatedSizeBytes)
    {
        using var key = Registry.CurrentUser.CreateSubKey(UninstallKey);
        key.SetValue("DisplayName", AppPaths.DisplayName);
        key.SetValue("DisplayVersion", AppPaths.Version);
        key.SetValue("Publisher", "Altaylı Parfüme");
        key.SetValue("DisplayIcon", installedExe + ",0");
        key.SetValue("InstallLocation", Path.GetDirectoryName(installedExe)!);
        key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
        key.SetValue("UninstallString", $"\"{installedExe}\" --uninstall");
        key.SetValue("QuietUninstallString", $"\"{installedExe}\" --uninstall --silent");
        key.SetValue("EstimatedSize", (int)Math.Max(1, estimatedSizeBytes / 1024), RegistryValueKind.DWord);
        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
    }

    public static void UnregisterUninstall() => Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, throwOnMissingSubKey: false);

    /// <summary>Verilen klasördeki (bu süreç dışındaki) çalışan program kopyalarını kapatır.</summary>
    public static void StopRunningCopies(string installDir)
    {
        var self = Environment.ProcessId;
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(AppPaths.ExeFileName)))
        {
            using (process)
            {
                try
                {
                    if (process.Id == self || process.MainModule?.FileName is not { } file ||
                        !AppPaths.SamePath(Path.GetDirectoryName(file)!, installDir))
                    {
                        continue;
                    }

                    process.CloseMainWindow();
                    if (!process.WaitForExit(5000))
                    {
                        process.Kill(entireProcessTree: true);
                        process.WaitForExit(5000);
                    }
                }
                catch (Exception ex)
                {
                    Log.Warn("Çalışan kopya kapatılamadı: " + ex.Message);
                }
            }
        }
    }

    /// <summary>Kaldırma: çalışan exe kendini silemez; kısa bir gecikmeyle klasörü silecek gizli bir komut başlatır.</summary>
    public static void ScheduleDirectoryDeletion(string directory)
    {
        var command = $"/c ping 127.0.0.1 -n 4 > nul & rmdir /s /q \"{directory}\"";
        Process.Start(new ProcessStartInfo("cmd.exe", command) { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
    }

    public static void OpenInShell(string target)
    {
        try
        {
            Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Log.Warn($"Açılamadı {target}: {ex.Message}");
        }
    }
}
