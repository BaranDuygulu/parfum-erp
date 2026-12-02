namespace ParfumErp.Desktop.Core;

/// <summary>
/// Tek dosyalık program her sürümde kendini %TEMP%\.net\ParfumERP\&lt;özet&gt; klasörüne açar (sürüm başına 150–300 MB) ve .NET eski
/// sürümlerin klasörlerini silmez. Her güncellemede disk dolmasın diye, program açıldıktan sonra eski klasörler arka planda silinir.
/// Güvenlik: yalnız ".net" çıkarma klasörünün kardeşleri, en az 1 gün önce açılmış olanlar ve dosyaları hiçbir süreçte açık olmayanlar.
/// </summary>
internal static class ExtractionCleanup
{
    public static void RemoveStale()
    {
        try
        {
            var current = new DirectoryInfo(Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory));
            var appFolder = current.Parent;
            if (appFolder?.Parent is null || !string.Equals(appFolder.Parent.Name, ".net", StringComparison.OrdinalIgnoreCase))
            {
                return; // Tek dosya çıkarması değil (geliştirme / kurulum klasöründen çalışıyor).
            }

            foreach (var dir in appFolder.GetDirectories())
            {
                if (string.Equals(dir.FullName, current.FullName, StringComparison.OrdinalIgnoreCase) ||
                    dir.LastWriteTimeUtc > DateTime.UtcNow.AddDays(-1) || IsInUse(dir))
                {
                    continue;
                }

                try
                {
                    dir.Delete(recursive: true);
                    Log.Info($"Eski sürümün geçici dosyaları silindi: {dir.FullName}");
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // Kullanımdaysa ya da izin yoksa bir sonraki açılışta yeniden denenir.
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Eski geçici dosyalar temizlenemedi: " + ex.Message);
        }
    }

    /// <summary>Klasördeki program dosyalarından biri açık mı (başka bir süreç bu sürümle çalışıyor mu)?</summary>
    private static bool IsInUse(DirectoryInfo dir)
    {
        foreach (var file in dir.EnumerateFiles("*.dll").Take(5))
        {
            try
            {
                using var _ = file.Open(FileMode.Open, FileAccess.ReadWrite, FileShare.None);
            }
            catch (IOException)
            {
                return true;
            }
            catch (UnauthorizedAccessException)
            {
                return true;
            }
        }

        return false;
    }
}
