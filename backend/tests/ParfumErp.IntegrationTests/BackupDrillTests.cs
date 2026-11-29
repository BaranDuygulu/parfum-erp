using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using ParfumErp.Application.Features.Backups;
using Xunit.Abstractions;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Yalnız <c>PARFUMERP_DRILL_CONNECTION</c> ve <c>PARFUMERP_DRILL_BACKUP_DIR</c> tanımlıyken çalışır; aksi halde atlanır.
/// Normal test koşusunda hiçbir gerçek veritabanına dokunulmaz.
/// </summary>
public sealed class DrillFactAttribute : FactAttribute
{
    public const string ConnectionVariable = "PARFUMERP_DRILL_CONNECTION";
    public const string DirectoryVariable = "PARFUMERP_DRILL_BACKUP_DIR";

    public DrillFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(ConnectionVariable)) ||
            string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(DirectoryVariable)))
        {
            Skip = $"Gerçek veritabanı tatbikatı yalnız {ConnectionVariable} ve {DirectoryVariable} tanımlıyken çalışır.";
        }
    }
}

/// <summary>
/// Gerçek bir kurulumun veritabanında yedekleme tatbikatı: yedek → doğrulama + geri yükleme testi → geri yükleme.
/// Program başlangıç işlemleri (migration, kurulum verisi, demo verisi) kapalıdır; veritabanına yalnız bu üç işlem dokunur.
/// Sonunda tüm tabloların satır sayısı ve içerik özeti (CHECKSUM_AGG) geri yükleme öncesiyle karşılaştırılır.
/// Çalıştırma (diğer testlerden ayrı): dotnet test --filter FullyQualifiedName~BackupDrillTests
/// </summary>
public sealed class BackupDrillTests(ITestOutputHelper output)
{
    [DrillFact]
    public async Task Backup_test_and_restore_on_a_real_database_keep_every_record()
    {
        var connection = Environment.GetEnvironmentVariable(DrillFactAttribute.ConnectionVariable)!;
        var directory = Environment.GetEnvironmentVariable(DrillFactAttribute.DirectoryVariable)!;

        // Sunucu kurulurken okunan ayarlar ortam değişkenlerinden verilir (bu süreçte başka test çalışmaz).
        Environment.SetEnvironmentVariable("ConnectionStrings__Default", connection);
        Environment.SetEnvironmentVariable("Database__SkipInitialization", "true");
        Environment.SetEnvironmentVariable("Seed__DemoData", "false");
        Environment.SetEnvironmentVariable("Backup__Directory", directory);
        Environment.SetEnvironmentVariable("Backup__SchedulerEnabled", "false");
        Environment.SetEnvironmentVariable("Storage__UploadsPath", Path.Combine(Path.GetTempPath(), "parfumerp-drill-uploads"));
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("Jwt__Secret")))
        {
            Environment.SetEnvironmentVariable("Jwt__Secret", Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48)));
        }

        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.UseEnvironment("Production"));
        _ = factory.Server;
        var backups = factory.Services.GetRequiredService<IDatabaseBackupService>();
        Assert.True(backups.IsEnabled);

        var before = await FingerprintAsync(connection);
        output.WriteLine($"Geri yükleme öncesi: {before.Count} tablo, {before.Values.Sum(v => v.Rows):N0} satır");

        var clock = Stopwatch.StartNew();
        var backup = await backups.CreateAsync(BackupKind.Manual, "Aşama 2a geri yükleme tatbikatı", "Tatbikat", CancellationToken.None);
        var backupSeconds = clock.Elapsed.TotalSeconds;
        output.WriteLine($"Yedek: {backup.FileName} ({backup.SizeBytes:N0} bayt), doğrulandı: {backup.Verified}, SHA-256: {backup.Sha256}");

        clock.Restart();
        var tested = await backups.VerifyAsync(backup.Id, CancellationToken.None);
        var testSeconds = clock.Elapsed.TotalSeconds;
        var test = tested.RestoreTest!;
        output.WriteLine($"Geri yükleme testi: başarılı={test.Success}, bütünlük={test.IntegrityOk}, kontrol={test.ChecksRun}, ihlal={test.Violations.Count}");
        foreach (var violation in test.Violations)
        {
            output.WriteLine("  - " + violation);
        }

        Assert.True(test.IntegrityOk, test.Message);

        clock.Restart();
        var restored = await backups.RestoreAsync(backup.Id, "Tatbikat", CancellationToken.None);
        var restoreSeconds = clock.Elapsed.TotalSeconds;
        output.WriteLine($"Geri yükleme: {restored.RestoredBackupId}; önceki durumun yedeği: {restored.SafetyBackupId}; migration: {restored.MigrationsApplied}");

        var after = await FingerprintAsync(connection);
        var differences = before.Keys.Union(after.Keys)
            .Where(t => !before.TryGetValue(t, out var b) || !after.TryGetValue(t, out var a) || a != b)
            .ToList();

        var report = new
        {
            tarih = DateTime.Now,
            veritabani = new SqlConnectionStringBuilder(connection).InitialCatalog,
            yedek = new { backup.FileName, backup.SizeBytes, backup.Sha256, sureSaniye = Math.Round(backupSeconds, 1) },
            geriYuklemeTesti = new { test.Success, test.IntegrityOk, test.ChecksRun, test.Violations, test.Message, sureSaniye = Math.Round(testSeconds, 1) },
            geriYukleme = new { restored.RestoredBackupId, restored.SafetyBackupId, restored.MigrationsApplied, sureSaniye = Math.Round(restoreSeconds, 1) },
            tabloSayisi = before.Count,
            toplamSatir = before.Values.Sum(v => v.Rows),
            farkliTablolar = differences,
            oncesi = before.ToDictionary(kv => kv.Key, kv => new { kv.Value.Rows, kv.Value.Checksum }),
        };
        var reportPath = Path.Combine(directory, $"tatbikat-raporu-{DateTime.Now:yyyyMMdd-HHmmss}.json");
        await File.WriteAllTextAsync(reportPath, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
        output.WriteLine($"Rapor: {reportPath}");

        Assert.Empty(differences);
    }

    /// <summary>Her kullanıcı tablosu için satır sayısı ve içerik özeti.</summary>
    private static async Task<Dictionary<string, (long Rows, int? Checksum)>> FingerprintAsync(string connectionString)
    {
        var builder = new SqlConnectionStringBuilder(connectionString) { Pooling = false };
        await using var connection = new SqlConnection(builder.ConnectionString);
        await connection.OpenAsync();
        var tables = new List<string>();
        await using (var list = connection.CreateCommand())
        {
            list.CommandText = "SELECT QUOTENAME(s.name) + '.' + QUOTENAME(t.name) FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id ORDER BY 1";
            await using var reader = await list.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                tables.Add(reader.GetString(0));
            }
        }

        var result = new Dictionary<string, (long, int?)>();
        foreach (var table in tables)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = $"SELECT COUNT_BIG(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM {table}";
            await using var reader = await command.ExecuteReaderAsync();
            await reader.ReadAsync();
            result[table] = (reader.GetInt64(0), reader.IsDBNull(1) ? null : reader.GetInt32(1));
        }

        return result;
    }
}
