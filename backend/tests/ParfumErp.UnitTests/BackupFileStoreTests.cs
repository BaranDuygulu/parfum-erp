using System.Runtime.CompilerServices;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Infrastructure.Backups;

namespace ParfumErp.UnitTests;

public sealed class BackupFileStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "parfumerp-unit-backups", Guid.NewGuid().ToString("N")[..8]);

    public void Dispose()
    {
        if (Directory.Exists(_root))
        {
            Directory.Delete(_root, recursive: true);
        }
    }

    [Fact]
    public void Retention_deletes_only_the_oldest_automatic_backups()
    {
        var now = new DateTime(2026, 11, 30, 12, 0, 0, DateTimeKind.Utc);
        var backups = new List<(string, BackupKind, DateTime)>();
        for (var i = 0; i < 10; i++)
        {
            backups.Add(($"auto-{i}", BackupKind.Automatic, now.AddDays(-i)));
        }

        backups.Add(("pre-migration-old", BackupKind.PreMigration, now.AddYears(-2)));
        backups.Add(("manual-old", BackupKind.Manual, now.AddYears(-3)));
        backups.Add(("pre-restore-old", BackupKind.PreRestore, now.AddYears(-1)));

        var expired = BackupFileStore.SelectExpired(backups, keepAutomatic: 7);

        Assert.Equal(["auto-7", "auto-8", "auto-9"], expired);
    }

    [Fact]
    public void Retention_always_keeps_at_least_one_automatic_backup()
    {
        var backups = new[] { ("a", BackupKind.Automatic, DateTime.UtcNow), ("b", BackupKind.Automatic, DateTime.UtcNow.AddDays(-1)) };
        Assert.Equal(["b"], BackupFileStore.SelectExpired(backups, keepAutomatic: 0));
    }

    [Theory]
    [InlineData(BackupKind.Automatic, "otomatik")]
    [InlineData(BackupKind.PreMigration, "guncelleme-oncesi")]
    [InlineData(BackupKind.Manual, "elle")]
    [InlineData(BackupKind.PreRestore, "geri-yukleme-oncesi")]
    public void New_ids_are_valid_and_carry_the_kind(BackupKind kind, string slug)
    {
        var id = BackupFileStore.NewId(DateTime.UtcNow, kind);
        Assert.True(BackupFileStore.IsValidId(id), id);
        Assert.Contains($"_{slug}_", id);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("..\\..\\Windows\\win")]
    [InlineData("ParfumErp_20261130-120000_elle_abcd/../x")]
    [InlineData("ParfumErp_20261130-120000_elle_ABCD")]
    [InlineData("baska-dosya")]
    public void Ids_from_outside_cannot_point_to_other_files(string? id) => Assert.False(BackupFileStore.IsValidId(id));

    [Fact]
    public void Manifests_round_trip_and_files_without_a_bak_are_ignored()
    {
        var store = new BackupFileStore(_root);
        var complete = Manifest(BackupKind.Manual, DateTime.UtcNow);
        var orphan = Manifest(BackupKind.Manual, DateTime.UtcNow.AddMinutes(-1));
        WriteBackup(_root, complete);
        store.SaveManifest(orphan, _root); // .bak dosyası yok → yarım kalmış yedek

        var listed = BackupFileStore.ListFolder(_root);

        var only = Assert.Single(listed);
        Assert.Equal(complete.Id, only.Id);
        Assert.Equal(complete.Sha256, only.Sha256);
        Assert.Equal(BackupKind.Manual, only.Kind);
    }

    [Fact]
    public void Copies_are_verified_and_listing_prefers_the_primary_folder()
    {
        var store = new BackupFileStore(Path.Combine(_root, "ana"));
        var copyFolder = Path.Combine(_root, "kopya");
        var manifest = Manifest(BackupKind.Automatic, DateTime.UtcNow);
        WriteBackup(store.PrimaryDirectory, manifest);

        manifest.Copies = store.CopyToFolders(manifest, store.PrimaryDirectory, [copyFolder]);
        store.WriteManifestToCopies(manifest);

        var copy = Assert.Single(manifest.Copies);
        Assert.True(copy.Success, copy.Message);
        Assert.Equal(manifest.Sha256, BackupFileStore.ComputeSha256(Path.Combine(copyFolder, manifest.FileName)));
        Assert.Empty(Directory.GetFiles(copyFolder, "*.kopyalaniyor"));
        var all = store.ListAll([copyFolder]);
        Assert.True(store.IsPrimary(Assert.Single(all).Folder));
    }

    [Fact]
    public void Retention_never_touches_files_it_did_not_create()
    {
        var store = new BackupFileStore(_root);
        Directory.CreateDirectory(_root);
        var foreign = Path.Combine(_root, "ParfumERP-yedek-20261006-224436-26340cf057aa.zip");
        File.WriteAllText(foreign, "eski yedek");
        for (var i = 0; i < 9; i++)
        {
            WriteBackup(_root, Manifest(BackupKind.Automatic, DateTime.UtcNow.AddDays(-i)));
        }

        var manual = Manifest(BackupKind.Manual, DateTime.UtcNow.AddYears(-1));
        WriteBackup(_root, manual);

        var deleted = store.ApplyRetention(new BackupSettings([], 7));

        Assert.Equal(2, deleted.Count);
        Assert.True(File.Exists(foreign));
        Assert.True(File.Exists(Path.Combine(_root, manual.FileName)));
        Assert.Equal(8, BackupFileStore.ListFolder(_root).Count);
    }

    [Fact]
    public void Settings_default_when_missing_and_round_trip()
    {
        var store = new BackupFileStore(_root);
        Assert.Equal(BackupSettings.DefaultKeepAutomatic, store.LoadSettings().KeepAutomatic);
        Assert.Empty(store.LoadSettings().CopyFolders);

        store.SaveSettings(new BackupSettings([@"E:\Yedek"], 45));

        var loaded = store.LoadSettings();
        Assert.Equal([@"E:\Yedek"], loaded.CopyFolders);
        Assert.Equal(45, loaded.KeepAutomatic);
    }

    [Theory]
    [InlineData(@"C:\Users\x\OneDrive\ParfumERP-Yedekler", true)]
    [InlineData(@"G:\My Drive\Yedek", true)]
    [InlineData(@"C:\Users\x\Dropbox\Yedek", true)]
    [InlineData(@"E:\ParfumERP-Yedekler", false)]
    public void Cloud_sync_folders_are_recognised(string path, bool expected) =>
        Assert.Equal(expected, BackupFileStore.LooksLikeCloudFolder(path));

    [Fact]
    public void Same_drive_detection()
    {
        Assert.True(BackupFileStore.SameDrive(@"C:\a", @"c:\b\c"));
        Assert.False(BackupFileStore.SameDrive(@"D:\a", @"C:\b"));
        Assert.False(BackupFileStore.SameDrive(@"\\sunucu\yedek", @"C:\b"));
    }

    [Fact]
    public void Embedded_consistency_checks_match_the_repository_script()
    {
        Assert.Equal(11, ConsistencyChecks.All.Count);
        Assert.All(ConsistencyChecks.All, c => Assert.Contains("SELECT", c.Sql, StringComparison.OrdinalIgnoreCase));

        var root = RepoRoot();
        var repoScript = File.ReadAllText(Path.Combine(root, "database", "scripts", "consistency-checks.sql")).Replace("\r\n", "\n").Trim();
        var embedded = File.ReadAllText(Path.Combine(root, "backend", "src", "ParfumErp.Infrastructure", "Backups", "consistency-checks.sql"))
            .Replace("\r\n", "\n").Trim();
        Assert.Equal(repoScript, embedded);
    }

    private static string RepoRoot([CallerFilePath] string source = "")
    {
        var dir = new DirectoryInfo(Path.GetDirectoryName(source)!);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "database")))
        {
            dir = dir.Parent;
        }

        return dir?.FullName ?? throw new DirectoryNotFoundException("Depo kökü bulunamadı.");
    }

    private static BackupManifest Manifest(BackupKind kind, DateTime createdAt)
    {
        var id = BackupFileStore.NewId(createdAt, kind);
        return new BackupManifest { Id = id, FileName = id + ".bak", Kind = kind, CreatedAt = createdAt, DatabaseName = "Test", Verified = true };
    }

    private static void WriteBackup(string folder, BackupManifest manifest)
    {
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, manifest.FileName);
        File.WriteAllBytes(path, Guid.NewGuid().ToByteArray());
        manifest.SizeBytes = new FileInfo(path).Length;
        manifest.Sha256 = BackupFileStore.ComputeSha256(path);
        new BackupFileStore(folder).SaveManifest(manifest, folder);
    }
}
