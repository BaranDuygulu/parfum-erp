using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Inventory;
using ParfumErp.Domain.Platform;
using ParfumErp.Domain.Pricing;
using ParfumErp.Infrastructure.Persistence;

namespace ParfumErp.Api.Seeding;

public sealed record DemoAccount(string Email, string Password, string FullName, string Role);

/// <summary>Güncelleme öncesi yedek alınamadığı için veritabanı güncellemesi başlatılmadı. Mesaj doğrudan kullanıcıya gösterilir.</summary>
public sealed class DatabaseUpdateBlockedException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Açılışta: (1) veritabanı hazır olana kadar bekler, (2) migration'ları uygular, (3) kurulum verisini
/// (roller, kullanıcılar, ayarlar, depolar, kasalar, fiyat listeleri) eksikse ekler, (4) veritabanı boşsa
/// ve açıksa demo işletme geçmişini üretir. Her adım tekrar çalıştırılabilir (idempotent).
/// </summary>
public sealed class DatabaseInitializer(
    AppDbContext db,
    IPasswordHasher hasher,
    IConfiguration configuration,
    IHostEnvironment environment,
    BusinessClock clock,
    DemoDataSeeder demo,
    ILogger<DatabaseInitializer> logger,
    IDatabaseBackupService backups,
    IOptions<BackupOptions> backupOptions)
{
    public static readonly IReadOnlyList<DemoAccount> DemoAccounts =
    [
        new("admin@example.com", "Admin123!", "Admin Yönetici", SystemRoles.Admin),
        new("cashier@example.com", "Cashier123!", "Kasiyer Elif Yılmaz", SystemRoles.Cashier),
        new("warehouse@example.com", "Warehouse123!", "Depo Murat Kaya", SystemRoles.Warehouse),
        new("production@example.com", "Production123!", "Üretim Selin Aydın", SystemRoles.Production),
        new("accounting@example.com", "Accounting123!", "Muhasebe Can Demir", SystemRoles.Accounting),
    ];

    public async Task InitializeAsync(CancellationToken ct)
    {
        await WaitForDatabaseAsync(ct);

        // Geliştirmede demo veriyi bugüne göre sıfırdan üretmek için: dotnet run -- --Database:ResetOnStartup=true
        if (configuration.GetValue("Database:ResetOnStartup", false))
        {
            if (!environment.IsDevelopment())
            {
                throw new InvalidOperationException("Database:ResetOnStartup yalnızca Development ortamında kullanılabilir.");
            }

            // Silmeden önce mevcut verinin doğrulanmış yedeği alınır; alınamazsa hiçbir şey silinmez.
            if (await backups.DatabaseExistsAsync(ct))
            {
                await BackupOrBlockAsync(BackupKind.PreMigration, "Database:ResetOnStartup ile silinmeden önce", ct);
            }

            logger.LogWarning("Database:ResetOnStartup=true → veritabanı silinip yeniden oluşturuluyor.");
            await db.Database.EnsureDeletedAsync(ct);
        }

        await BackupBeforeMigrationAsync(ct);

        logger.LogInformation("Veritabanı migration'ları uygulanıyor...");
        await db.Database.MigrateAsync(ct);

        await SeedRolesAsync(ct);
        await SeedUsersAsync(ct);
        await SeedSettingsAsync(ct);
        await SeedReferenceDataAsync(ct);

        if (configuration.GetValue("Seed:DemoData", true) && !await db.Products.AnyAsync(ct))
        {
            logger.LogInformation("Veritabanı boş: demo işletme verisi üretiliyor (birkaç dakika sürebilir)...");
            var started = DateTime.UtcNow;
            await demo.RunAsync(ct);
            logger.LogInformation("Demo veri hazır ({Seconds:0} sn).", (DateTime.UtcNow - started).TotalSeconds);
        }
    }

    /// <summary>
    /// Veritabanı varsa ve uygulanmamış migration bekliyorsa önce doğrulanmış bir yedek alır. Yedek alınamazsa
    /// <see cref="DatabaseUpdateBlockedException"/> fırlatır: migration hiç başlamaz, veri değişmez.
    /// Yeni kurulumda (veritabanı yok) ya da bekleyen migration yoksa yedek gerekmez ve null döner.
    /// </summary>
    public async Task<BackupInfo?> BackupBeforeMigrationAsync(CancellationToken ct)
    {
        if (!await backups.DatabaseExistsAsync(ct))
        {
            return null;
        }

        var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToList();
        if (pending.Count == 0)
        {
            return null;
        }

        // Hiç migration uygulanmamış veritabanı = yeni kurulumun az önce oluşturduğu boş veritabanı (masaüstü kurulumu dosyayı önceden
        // açar). Korunacak veri yoktur: bu bir güncelleme değil, şemanın sıfırdan oluşturulmasıdır; "güncelleme öncesi yedek" alınmaz.
        if (!(await db.Database.GetAppliedMigrationsAsync(ct)).Any())
        {
            logger.LogInformation("Yeni ve boş veritabanı: şema sıfırdan oluşturuluyor (güncelleme / yedek senaryosu çalışmaz).");
            return null;
        }

        logger.LogInformation("{Count} veritabanı güncellemesi bekliyor ({Migrations}); önce yedek alınıyor...", pending.Count, string.Join(", ", pending));
        return await BackupOrBlockAsync(BackupKind.PreMigration, "Güncelleme öncesi: " + string.Join(", ", pending), ct);
    }

    private async Task<BackupInfo?> BackupOrBlockAsync(BackupKind kind, string note, CancellationToken ct)
    {
        var required = backupOptions.Value.RequiredBeforeMigration;
        if (!backups.IsEnabled)
        {
            if (required)
            {
                throw new DatabaseUpdateBlockedException(
                    "Veritabanı güncellemesi bekliyor ama yedekleme yapılandırılmamış (Backup:Directory). Veri güvenliği için güncelleme " +
                    "başlatılmadı; verileriniz değiştirilmedi.");
            }

            logger.LogWarning("Yedekleme kapalı ve Backup:RequiredBeforeMigration=false: yedeksiz devam ediliyor.");
            return null;
        }

        try
        {
            var backup = await backups.CreateAsync(kind, note, "Sistem", ct);
            logger.LogInformation("Güncelleme öncesi yedek hazır ve doğrulandı: {File}", backup.FileName);
            return backup;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            if (!required)
            {
                logger.LogWarning(ex, "Güncelleme öncesi yedek alınamadı; Backup:RequiredBeforeMigration=false olduğu için devam ediliyor.");
                return null;
            }

            logger.LogError(ex, "Güncelleme öncesi yedek alınamadı; veritabanı güncellemesi başlatılmadı.");
            throw new DatabaseUpdateBlockedException(
                $"Veritabanı yedeği alınamadığı için güncelleme başlatılmadı. Verileriniz değiştirilmedi. Neden: {ex.Message}", ex);
        }
    }

    private async Task WaitForDatabaseAsync(CancellationToken ct)
    {
        for (var attempt = 1; attempt <= 30; attempt++)
        {
            try
            {
                // Veritabanı yoksa bile sunucuya bağlanabiliyorsak MigrateAsync onu oluşturur.
                var builder = new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(db.Database.GetConnectionString())
                {
                    InitialCatalog = "master",
                    ConnectTimeout = 5,
                };
                await using var connection = new Microsoft.Data.SqlClient.SqlConnection(builder.ConnectionString);
                await connection.OpenAsync(ct);
                return;
            }
            catch (Exception ex) when (attempt < 30 && ex is not OperationCanceledException)
            {
                logger.LogWarning("Veritabanına bağlanılamadı (deneme {Attempt}/30): {Message}", attempt, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(2), ct);
            }
        }
    }

    private async Task SeedRolesAsync(CancellationToken ct)
    {
        foreach (var def in SystemRoles.Definitions)
        {
            var role = await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Name == def.Name, ct);
            if (role is null)
            {
                role = new Role { Name = def.Name, DisplayName = def.DisplayName, Description = def.Description, IsSystem = true };
                role.Permissions.AddRange(def.Permissions.Select(p => new RolePermission { Permission = p }));
                db.Roles.Add(role);
            }
            else if (def.Name == SystemRoles.Admin)
            {
                // Yönetici her zaman tüm yetkilere sahip olur (yeni eklenen yetkiler dahil).
                var missing = def.Permissions.Except(role.Permissions.Select(p => p.Permission)).ToList();
                role.Permissions.AddRange(missing.Select(p => new RolePermission { Permission = p }));
            }
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task SeedUsersAsync(CancellationToken ct)
    {
        // Kurulum hesapları yalnız kullanıcı tablosu tamamen boşken (yeni veritabanı) oluşturulur. E-postaya göre bakılsaydı, yönetici
        // kullanıcı adını değiştirdikten sonraki her açılışta "admin@example.com" bilinen demo şifresiyle yeniden oluşurdu (güvenlik açığı).
        if (await db.Users.AnyAsync(ct))
        {
            return;
        }

        var forceChange = configuration.GetValue("Security:ForcePasswordChangeForSeedUsers", environment.IsProduction());
        var roles = await db.Roles.ToDictionaryAsync(r => r.Name, ct);

        var demoMode = configuration.GetValue("Seed:DemoData", true);
        var accounts = demoMode ? DemoAccounts : DemoAccounts.Where(account => account.Role == SystemRoles.Admin);
        var initialAdminPassword = configuration["Security:InitialAdminPassword"];

        foreach (var account in accounts)
        {
            if (await db.Users.AnyAsync(u => u.Email == account.Email, ct))
            {
                continue;
            }

            var user = new User
            {
                Email = account.Email,
                FullName = account.FullName,
                PasswordHash = hasher.Hash(!demoMode && account.Role == SystemRoles.Admin && !string.IsNullOrWhiteSpace(initialAdminPassword)
                    ? initialAdminPassword
                    : account.Password),
                IsActive = true,
                IsSeedUser = true,
                MustChangePassword = forceChange,
            };
            user.UserRoles.Add(new UserRole { Role = roles[account.Role] });
            db.Users.Add(user);
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task SeedSettingsAsync(CancellationToken ct)
    {
        var existing = await db.Settings.Select(s => s.Key).ToListAsync(ct);
        // Daha önce kurulmuş (ayarları olan) veritabanı ilk kurulum sihirbazını yeniden görmez.
        var upgradedInstall = existing.Count > 0;
        foreach (var (key, value) in SettingKeys.Defaults.Where(kv => !existing.Contains(kv.Key)))
        {
            var initial = key == SettingKeys.SetupCompleted && upgradedInstall ? "true" : value;
            db.Settings.Add(new Setting { Key = key, Value = initial, UpdatedAt = clock.UtcNow });
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task SeedReferenceDataAsync(CancellationToken ct)
    {
        if (!await db.Warehouses.AnyAsync(ct))
        {
            // Tek depo: tüm stok (ürün, hammadde, ambalaj, mamul) merkez depoda tutulur.
            db.Warehouses.Add(new Warehouse { Code = "MRK", Name = "Merkez Depo", Type = WarehouseType.Main });
            await db.SaveChangesAsync(ct);
        }

        if (!await db.CashAccounts.AnyAsync(ct))
        {
            db.CashAccounts.AddRange(
                new CashAccount { Name = "Merkez Kasa", Type = CashAccountType.Cash },
                new CashAccount { Name = "POS Hesabı (Kart)", Type = CashAccountType.PosTerminal },
                new CashAccount { Name = "Banka Hesabı", Type = CashAccountType.Bank });
            await db.SaveChangesAsync(ct);
        }

        if (!await db.PriceLists.AnyAsync(ct))
        {
            db.PriceLists.AddRange(
                new PriceList
                {
                    Name = "Perakende Etiket Fiyatı", Type = PriceListType.Retail, PricesIncludeVat = true, IsDefault = true,
                    Description = "Mağaza ve POS satışlarında kullanılan KDV dahil fiyatlar.",
                },
                new PriceList
                {
                    Name = "Toptan Standart", Type = PriceListType.Wholesale, PricesIncludeVat = false, IsDefault = true,
                    Description = "Miktar kademeli toptan fiyatlar (KDV hariç).",
                },
                new PriceList
                {
                    Name = "Toptan Bayi (Anlaşmalı)", Type = PriceListType.Wholesale, PricesIncludeVat = false,
                    Description = "Yıllık hacim anlaşması olan bayiler için kademeli fiyatlar (KDV hariç).",
                });
            await db.SaveChangesAsync(ct);
        }

        // Varsayılan kasa / fiyat listesi ayarlarını doldur (depo ayarı yok: tek merkez depo).
        var cash = await db.CashAccounts.Where(a => a.Type == CashAccountType.Cash).Select(a => a.Id).FirstAsync(ct);
        var pos = await db.CashAccounts.Where(a => a.Type == CashAccountType.PosTerminal).Select(a => a.Id).FirstAsync(ct);
        var bank = await db.CashAccounts.Where(a => a.Type == CashAccountType.Bank).Select(a => a.Id).FirstAsync(ct);
        var retailList = await db.PriceLists.Where(p => p.Type == PriceListType.Retail && p.IsDefault).Select(p => p.Id).FirstAsync(ct);
        var wholesaleList = await db.PriceLists.Where(p => p.Type == PriceListType.Wholesale && p.IsDefault).Select(p => p.Id).FirstAsync(ct);

        var defaults = new Dictionary<string, int>
        {
            [SettingKeys.CashAccountForCash] = cash,
            [SettingKeys.CashAccountForCard] = pos,
            [SettingKeys.CashAccountForTransfer] = bank,
            [SettingKeys.DefaultRetailPriceListId] = retailList,
            [SettingKeys.DefaultWholesalePriceListId] = wholesaleList,
        };

        var settings = await db.Settings.Where(s => defaults.Keys.Contains(s.Key)).ToDictionaryAsync(s => s.Key, ct);
        foreach (var (key, value) in defaults)
        {
            if (!settings.TryGetValue(key, out var setting))
            {
                db.Settings.Add(new Setting { Key = key, Value = value.ToString(), UpdatedAt = clock.UtcNow });
            }
            else if (string.IsNullOrWhiteSpace(setting.Value))
            {
                setting.Value = value.ToString();
            }
        }

        await db.SaveChangesAsync(ct);
    }
}
