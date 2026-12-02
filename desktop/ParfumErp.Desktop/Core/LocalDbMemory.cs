using Microsoft.Data.SqlClient;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// Düşük RAM'li bilgisayarlar için LocalDB bellek üst sınırı. SQL Server varsayılan olarak sınırsızdır ve ön belleğini kullandıkça büyütür;
/// 4 GB RAM'de program, tarayıcı bileşeni ve Windows ile yarışır. Yalnız şu durumda ayarlanır: LocalDB kullanılıyor, bilgisayarda
/// ≤ 8 GB RAM var ve sınır hâlâ varsayılan (sınırsız). Elle değiştirilmiş bir sınıra ve büyük bilgisayarlara dokunulmaz.
/// </summary>
internal static class LocalDbMemory
{
    private const long Unlimited = 2147483647;

    /// <summary>Önerilen üst sınır (MB) ya da ayar gerekmiyorsa null.</summary>
    public static int? TargetMb(long totalRamBytes)
    {
        var gb = totalRamBytes / (1024d * 1024 * 1024);
        return gb switch
        {
            <= 0 => null,
            <= 4.5 => 512,
            <= 8.5 => 1024,
            _ => null,
        };
    }

    /// <summary>Bilgisayarın fiziksel belleği (test için PARFUMERP_ASSUME_RAM_MB ile değiştirilebilir).</summary>
    public static long TotalRamBytes() =>
        long.TryParse(Environment.GetEnvironmentVariable("PARFUMERP_ASSUME_RAM_MB"), out var mb) && mb > 0
            ? mb * 1024 * 1024
            : GC.GetGCMemoryInfo().TotalAvailableMemoryBytes;

    /// <summary>Gerekirse sınırı uygular. Hata olursa program çalışmaya devam eder (yalnız günlüğe yazılır).</summary>
    public static async Task ApplyAsync(SqlConnection master, CancellationToken ct)
    {
        try
        {
            if (TargetMb(TotalRamBytes()) is not { } target)
            {
                return;
            }

            await using var read = master.CreateCommand();
            read.CommandText = "SELECT CAST(value_in_use AS bigint) FROM sys.configurations WHERE name = 'max server memory (MB)'";
            if (await read.ExecuteScalarAsync(ct) is not long current || current != Unlimited)
            {
                return; // Daha önce ayarlanmış (elle ya da önceki açılışta): dokunulmaz.
            }

            await using var write = master.CreateCommand();
            write.CommandText = """
                EXEC sp_configure 'show advanced options', 1; RECONFIGURE;
                EXEC sp_configure 'max server memory (MB)', @target; RECONFIGURE;
                """;
            write.Parameters.AddWithValue("@target", target);
            await write.ExecuteNonQueryAsync(ct);
            Log.Info($"Düşük bellekli bilgisayar: veritabanı motoru bellek üst sınırı {target} MB olarak ayarlandı.");
        }
        catch (Exception ex) when (ex is SqlException or InvalidOperationException)
        {
            Log.Warn("Veritabanı bellek sınırı ayarlanamadı: " + ex.Message);
        }
    }
}
