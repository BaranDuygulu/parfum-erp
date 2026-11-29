using Microsoft.Data.SqlClient;

namespace ParfumErp.Infrastructure.Backups;

/// <summary>
/// database/scripts/consistency-checks.sql içindeki iş kuralı kontrolleri (lot = bakiye, cari = hareketler, kasa = hareketler...).
/// Betik derlemeye gömülüdür; tek kaynak depodaki dosyadır. Her kontrol 0 satır döndürmelidir.
/// </summary>
public static class ConsistencyChecks
{
    private const string ResourceName = "ParfumErp.ConsistencyChecks.sql";

    public sealed record Check(string Title, string Sql);

    public sealed record CheckResult(string Title, int Violations, string? Error);

    private static readonly Lazy<IReadOnlyList<Check>> Cached = new(Load);

    public static IReadOnlyList<Check> All => Cached.Value;

    private static IReadOnlyList<Check> Load()
    {
        using var stream = typeof(ConsistencyChecks).Assembly.GetManifestResourceStream(ResourceName)
                           ?? throw new InvalidOperationException("Tutarlılık kontrol betiği derlemede bulunamadı.");
        using var reader = new StreamReader(stream);
        return Parse(reader.ReadToEnd());
    }

    /// <summary>Betiği "PRINT 'başlık';" satırlarına göre kontrollere böler (son "tamamlandı" satırı hariç).</summary>
    public static IReadOnlyList<Check> Parse(string script) =>
        script.Replace("\r\n", "\n").Split("PRINT '", StringSplitOptions.RemoveEmptyEntries)
            .Skip(1)
            .Select(chunk =>
            {
                var title = chunk[..chunk.IndexOf('\'')];
                var newline = chunk.IndexOf('\n');
                var sql = newline < 0 ? "" : chunk[(newline + 1)..].Trim();
                return new Check(title, sql);
            })
            .Where(c => c.Sql.Length > 0)
            .ToList();

    public static async Task<IReadOnlyList<CheckResult>> RunAsync(string connectionString, CancellationToken ct)
    {
        var results = new List<CheckResult>();
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(ct);
        foreach (var check in All)
        {
            try
            {
                await using var command = connection.CreateCommand();
                command.CommandText = "SET NOCOUNT ON;\n" + check.Sql;
                command.CommandTimeout = 300;
                await using var reader = await command.ExecuteReaderAsync(ct);
                var rows = 0;
                do
                {
                    while (await reader.ReadAsync(ct))
                    {
                        rows++;
                    }
                } while (await reader.NextResultAsync(ct));

                results.Add(new CheckResult(check.Title, rows, null));
            }
            catch (SqlException ex)
            {
                results.Add(new CheckResult(check.Title, 0, ex.Message));
            }
        }

        return results;
    }
}
