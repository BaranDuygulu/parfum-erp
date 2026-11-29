using System.Net;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ParfumErp.Api.Seeding;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Domain.Common;
using ParfumErp.Infrastructure.Persistence;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Yedekleme güvenlik ağı: yedek + doğrulama, geri yükleme testi, geri yükleme ve geri dönüş, bozuk yedek, kopya klasörleri,
/// yetki ve "yedek alınamazsa veritabanı güncellemesi başlamaz" kuralı. Gerçek SQL Server üzerinde, test veritabanında çalışır.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class BackupTests(ErpFactory factory)
{
    [Fact]
    public async Task Manual_backup_is_written_verified_hashed_and_listed()
    {
        var api = await factory.AdminAsync();

        var backup = await api.PostAsync("/api/backups", new { note = "test yedeği" });

        Assert.Equal("Manual", backup.Str("kind"));
        Assert.True(backup["verified"]!.GetValue<bool>());
        Assert.Equal(64, backup.Str("sha256").Length);
        var file = Path.Combine(ErpFactory.BackupDirectory, backup.Str("fileName"));
        Assert.True(File.Exists(file));
        Assert.True(File.Exists(Path.ChangeExtension(file, ".json")));
        Assert.Equal(backup.Str("sha256"), Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(file))));

        var overview = await api.GetAsync("/api/backups");
        Assert.True(overview["enabled"]!.GetValue<bool>());
        Assert.Contains(overview.Arr("backups"), b => b!.Str("id") == backup.Str("id"));
        Assert.NotNull(overview["lastSuccessfulAt"]);
    }

    [Fact]
    public async Task Restore_test_opens_backup_in_a_temporary_database_runs_all_checks_and_drops_it()
    {
        var api = await factory.AdminAsync();
        var backup = await api.PostAsync("/api/backups", new { note = "geri yükleme testi" });

        var tested = await api.PostAsync($"/api/backups/{backup.Str("id")}/verify");

        var test = tested["restoreTest"]!;
        Assert.True(test["integrityOk"]!.GetValue<bool>(), test.ToJsonString());
        Assert.True(test["success"]!.GetValue<bool>(), test.ToJsonString());
        Assert.Equal(11, test.Int("checksRun"));
        Assert.Empty(test.Arr("violations"));
        Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM sys.databases WHERE name LIKE '{ErpFactory.DatabaseName}[_]YedekTesti[_]%'"));
    }

    [Fact]
    public async Task Restore_returns_database_to_backup_and_previous_state_can_be_restored_back()
    {
        var api = await factory.AdminAsync();
        var backup = await api.PostAsync("/api/backups", new { note = "geri yükleme öncesi" });

        // Yedekten sonra eklenen kayıt
        var brand = TestData.Unique("Yedek Sonrası Marka");
        await api.PostAsync("/api/catalog/brands", new { name = brand, description = (string?)null, isActive = true });
        Assert.Equal(1, await BrandCountAsync(brand));

        // Küçük harfle yazılan onay da kabul edilir (Türkçe büyük harf dönüşümü)
        var result = await api.PostAsync($"/api/backups/{backup.Str("id")}/restore", new { confirmation = "geri yükle" });

        Assert.Equal(0, await BrandCountAsync(brand));
        Assert.True(result["test"]!["integrityOk"]!.GetValue<bool>());
        var safetyId = result.Str("safetyBackupId");
        var overview = await api.GetAsync("/api/backups");
        var safety = overview.Arr("backups").Single(b => b!.Str("id") == safetyId)!;
        Assert.Equal("PreRestore", safety.Str("kind"));
        Assert.Equal(1, await ScalarAsync<int>(
            "SELECT COUNT(*) FROM AuditLogs WHERE Description LIKE N'Veritabanı yedekten geri yüklendi: ' + @id + N'%'", ("@id", backup.Str("id"))));

        // Geri yükleme öncesi durum kaybolmadı: o yedeğe geri dönülünce kayıt geri gelir.
        await api.PostAsync($"/api/backups/{safetyId}/restore", new { confirmation = "GERİ YÜKLE" });
        Assert.Equal(1, await BrandCountAsync(brand));
        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Restore_requires_typed_confirmation_and_changes_nothing_without_it()
    {
        var api = await factory.AdminAsync();
        var backup = await api.PostAsync("/api/backups", new { note = "onay testi" });
        var before = (await api.GetAsync("/api/backups")).Arr("backups").Count;

        var (status, body) = await api.SendRawAsync(HttpMethod.Post, $"/api/backups/{backup.Str("id")}/restore", new { confirmation = "evet" });

        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("confirmation_required", body.Str("code"));
        Assert.Equal(before, (await api.GetAsync("/api/backups")).Arr("backups").Count); // geri yükleme öncesi yedek bile alınmadı
    }

    [Fact]
    public async Task Corrupted_backup_fails_the_test_and_is_never_restored()
    {
        var api = await factory.AdminAsync();
        var backup = await api.PostAsync("/api/backups", new { note = "bozulacak yedek" });
        var file = Path.Combine(ErpFactory.BackupDirectory, backup.Str("fileName"));
        await using (var stream = new FileStream(file, FileMode.Open, FileAccess.ReadWrite))
        {
            stream.Seek(stream.Length / 2, SeekOrigin.Begin);
            stream.Write([0xDE, 0xAD, 0xBE, 0xEF, 0x00, 0x11, 0x22, 0x33]);
        }

        var brand = TestData.Unique("Bozuk Yedek Sonrası");
        await api.PostAsync("/api/catalog/brands", new { name = brand, description = (string?)null, isActive = true });
        var countBefore = (await api.GetAsync("/api/backups")).Arr("backups").Count;

        var tested = await api.PostAsync($"/api/backups/{backup.Str("id")}/verify");
        Assert.False(tested["restoreTest"]!["success"]!.GetValue<bool>());
        Assert.Contains("SHA-256", tested["restoreTest"].Str("message"));

        var (status, body) = await api.SendRawAsync(HttpMethod.Post, $"/api/backups/{backup.Str("id")}/restore", new { confirmation = "GERİ YÜKLE" });
        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("backup_test_failed", body.Str("code"));
        Assert.Equal(1, await BrandCountAsync(brand)); // mevcut veri yerinde
        Assert.Equal(countBefore, (await api.GetAsync("/api/backups")).Arr("backups").Count);
    }

    [Fact]
    public async Task Backups_are_copied_to_copy_folders_and_the_copy_is_verified()
    {
        var api = await factory.AdminAsync();
        var copyFolder = Path.Combine(Path.GetTempPath(), "parfumerp-test-copy", Guid.NewGuid().ToString("N")[..8]);
        try
        {
            var probe = await api.PostAsync("/api/backups/settings/test-folder", new { folder = copyFolder });
            Assert.True(probe["success"]!.GetValue<bool>(), probe.ToJsonString());

            await api.PutAsync("/api/backups/settings", new { copyFolders = new[] { copyFolder }, keepAutomatic = 30 });
            var backup = await api.PostAsync("/api/backups", new { note = "kopya testi" });

            var copy = backup.Arr("copies").Single()!;
            Assert.True(copy["success"]!.GetValue<bool>(), copy.ToJsonString());
            var copied = Path.Combine(copyFolder, backup.Str("fileName"));
            Assert.True(File.Exists(copied));
            Assert.True(File.Exists(Path.ChangeExtension(copied, ".json")));
            Assert.Equal(backup.Str("sha256"), Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(copied))));
        }
        finally
        {
            await api.PutAsync("/api/backups/settings", new { copyFolders = Array.Empty<string>(), keepAutomatic = 30 });
            if (Directory.Exists(copyFolder))
            {
                Directory.Delete(copyFolder, recursive: true);
            }
        }
    }

    [Fact]
    public async Task Invalid_copy_folders_are_rejected()
    {
        var api = await factory.AdminAsync();

        var (relative, relativeBody) = await api.SendRawAsync(HttpMethod.Put, "/api/backups/settings",
            new { copyFolders = new[] { "yedekler" }, keepAutomatic = 30 });
        Assert.Equal(HttpStatusCode.BadRequest, relative);
        Assert.Equal("copy_folder_invalid", relativeBody.Str("code"));

        var (inside, _) = await api.SendRawAsync(HttpMethod.Put, "/api/backups/settings",
            new { copyFolders = new[] { Path.Combine(ErpFactory.BackupDirectory, "alt") }, keepAutomatic = 30 });
        Assert.Equal(HttpStatusCode.BadRequest, inside);

        var (keep, _) = await api.SendRawAsync(HttpMethod.Put, "/api/backups/settings", new { copyFolders = Array.Empty<string>(), keepAutomatic = 2 });
        Assert.Equal(HttpStatusCode.BadRequest, keep);
    }

    [Theory]
    [InlineData("cashier")]
    [InlineData("accounting")]
    [InlineData("warehouse")]
    public async Task Only_admin_can_manage_backups(string role)
    {
        var api = role switch
        {
            "cashier" => await factory.CashierAsync(),
            "accounting" => await factory.AccountingAsync(),
            _ => await factory.WarehouseAsync(),
        };

        var (status, _) = await api.SendRawAsync(HttpMethod.Get, "/api/backups");
        Assert.Equal(HttpStatusCode.Forbidden, status);
        var (post, _) = await api.SendRawAsync(HttpMethod.Post, "/api/backups", new { note = "yetkisiz" });
        Assert.Equal(HttpStatusCode.Forbidden, post);
    }

    [Fact]
    public async Task Pending_migration_takes_a_backup_first_and_is_blocked_when_backup_fails()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var last = db.Database.GetMigrations().Last();
        var productVersion = await ScalarAsync<string>("SELECT ProductVersion FROM __EFMigrationsHistory WHERE MigrationId = @id", ("@id", last));
        var brandsBefore = await ScalarAsync<int>("SELECT COUNT(*) FROM Brands");

        // Bekleyen migration varmış gibi: son migration kaydı geçici olarak kaldırılır (tablolara dokunulmaz).
        await ExecuteAsync("DELETE FROM __EFMigrationsHistory WHERE MigrationId = @id", ("@id", last));
        try
        {
            // 1) Yedek alınabiliyorsa: önce doğrulanmış "güncelleme öncesi" yedek alınır.
            var initializer = scope.ServiceProvider.GetRequiredService<DatabaseInitializer>();
            var backup = await initializer.BackupBeforeMigrationAsync(CancellationToken.None);
            Assert.NotNull(backup);
            Assert.Equal(BackupKind.PreMigration, backup.Kind);
            Assert.True(backup.Verified);
            Assert.Contains(last, backup.Note);

            // 2) Yedek alınamıyorsa: güncelleme hiç başlamaz (MigrateAsync çağrılmadan durur), veri değişmez.
            var failing = ActivatorUtilities.CreateInstance<DatabaseInitializer>(scope.ServiceProvider, new FailingBackupService(enabled: true));
            var blocked = await Assert.ThrowsAsync<DatabaseUpdateBlockedException>(() => failing.InitializeAsync(CancellationToken.None));
            Assert.Contains("güncelleme başlatılmadı", blocked.Message);
            Assert.Contains("Disk dolu", blocked.Message);

            // 3) Yedekleme hiç yapılandırılmamışsa da güncelleme başlamaz.
            var disabled = ActivatorUtilities.CreateInstance<DatabaseInitializer>(scope.ServiceProvider, new FailingBackupService(enabled: false));
            await Assert.ThrowsAsync<DatabaseUpdateBlockedException>(() => disabled.InitializeAsync(CancellationToken.None));

            Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM __EFMigrationsHistory WHERE MigrationId = @id", ("@id", last)));
            Assert.Equal(brandsBefore, await ScalarAsync<int>("SELECT COUNT(*) FROM Brands"));
        }
        finally
        {
            await ExecuteAsync("INSERT INTO __EFMigrationsHistory (MigrationId, ProductVersion) VALUES (@id, @v)", ("@id", last), ("@v", productVersion));
        }

        // Bekleyen migration yoksa her açılışta gereksiz yedek alınmaz.
        Assert.Null(await scope.ServiceProvider.GetRequiredService<DatabaseInitializer>().BackupBeforeMigrationAsync(CancellationToken.None));
    }

    // ---------------- yardımcılar ----------------

    private static Task<int> BrandCountAsync(string name) => ScalarAsync<int>("SELECT COUNT(*) FROM Brands WHERE Name = @n", ("@n", name));

    private static async Task<T> ScalarAsync<T>(string sql, params (string Name, object Value)[] parameters)
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }

        return (T)(await command.ExecuteScalarAsync())!;
    }

    private static async Task ExecuteAsync(string sql, params (string Name, object Value)[] parameters)
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }

        await command.ExecuteNonQueryAsync();
    }

    /// <summary>Yedek alamayan (disk dolu) ya da hiç yapılandırılmamış yedekleme.</summary>
    private sealed class FailingBackupService(bool enabled) : IDatabaseBackupService
    {
        public bool IsEnabled => enabled;
        public bool IsRestoring => false;
        public Task<bool> DatabaseExistsAsync(CancellationToken ct) => Task.FromResult(true);

        public Task<BackupInfo> CreateAsync(BackupKind kind, string? note, string? createdBy, CancellationToken ct) =>
            throw new BusinessRuleException("Yedek alınamadı: Disk dolu (test).");

        public Task<BackupOverview> GetOverviewAsync(CancellationToken ct) => throw new NotSupportedException();
        public Task<BackupInfo> VerifyAsync(string id, CancellationToken ct) => throw new NotSupportedException();
        public Task<RestoreResult> RestoreAsync(string id, string? requestedBy, CancellationToken ct) => throw new NotSupportedException();
        public Task<BackupSettings> UpdateSettingsAsync(BackupSettings settings, CancellationToken ct) => throw new NotSupportedException();
        public Task<CopyFolderTestResult> TestCopyFolderAsync(string folder, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> IsAutomaticBackupDueAsync(CancellationToken ct) => Task.FromResult(false);
        public void RecordFailure(string message) { }
    }
}
