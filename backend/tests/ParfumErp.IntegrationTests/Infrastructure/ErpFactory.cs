using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Runtime.CompilerServices;
using ParfumErp.Api.Infrastructure;
using ParfumErp.Api.Seeding;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Identity;
using ParfumErp.Infrastructure.Persistence;

namespace ParfumErp.IntegrationTests.Infrastructure;

/// <summary>
/// Gerçek SQL Server üzerinde, geliştirme veritabanından AYRI bir test veritabanıyla (ParfumErp_IntegrationTests) API'yi ayağa kaldırır.
/// Her test koşusunun başında veritabanı silinip migration + kurulum verisiyle (roller, yönetici, depolar, kasalar,
/// fiyat listeleri) sıfırdan oluşturulur. Demo işletme geçmişi üretilmez; testler kendi verisini API üzerinden kurar.
/// Demo kapalıyken kurulum yalnız yönetici hesabını açtığı için rol testlerinin kullandığı demo rol hesapları burada eklenir.
/// Bağlantı bilgisi depo kökündeki .env dosyasından (ConnectionStrings__Default) alınır; yalnızca veritabanı adı değiştirilir.
/// </summary>
public sealed class ErpFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string DatabaseName = "ParfumErp_IntegrationTests";
    public static readonly string ConnectionString = BuildConnectionString();

    /// <summary>
    /// Testlerin yedek klasörü. SQL Server Docker'daysa .env içindeki Backup__Directory / Backup__ServerDirectory kullanılır;
    /// yoksa (LocalDB / yerel SQL Server) geçici klasör.
    /// </summary>
    public static readonly string BackupDirectory = BuildBackupDirectory();

    private readonly Dictionary<string, string> _tokens = [];
    private readonly SemaphoreSlim _tokenLock = new(1, 1);

    private static string BuildConnectionString()
    {
        // Test çıktısı depo dışında da olabilir: .env önce depo kökünde, sonra çıktı klasöründen yukarı doğru aranır.
        DotEnv.Load(RepoPaths.Root);
        DotEnv.Load(AppContext.BaseDirectory);
        var baseConnection = Environment.GetEnvironmentVariable("ConnectionStrings__Default")
                             ?? throw new InvalidOperationException(
                                 "ConnectionStrings__Default bulunamadı. Depo kökündeki .env dosyasını oluşturun (.env.example) ve SQL Server'ı başlatın: docker compose up -d db");
        var builder = new SqlConnectionStringBuilder(baseConnection) { InitialCatalog = DatabaseName };
        var connection = builder.ConnectionString;

        // Program.cs içindeki DotEnv yalnızca tanımsız değişkenleri yükler; test değerleri önceliklidir.
        Environment.SetEnvironmentVariable("ConnectionStrings__Default", connection);
        Environment.SetEnvironmentVariable("Seed__DemoData", "false");
        Environment.SetEnvironmentVariable("Security__ForcePasswordChangeForSeedUsers", "false");
        Environment.SetEnvironmentVariable("Database__ResetOnStartup", "false");
        Environment.SetEnvironmentVariable("Ai__Provider", "RuleBased");
        Environment.SetEnvironmentVariable("Database__StrictQueries", "true");
        Environment.SetEnvironmentVariable("Backup__SchedulerEnabled", "false");
        return connection;
    }

    private static string BuildBackupDirectory()
    {
        _ = ConnectionString; // .env önce yüklensin
        var directory = Environment.GetEnvironmentVariable("Backup__Directory") is { Length: > 0 } configured
            ? Path.Combine(configured, "integration-tests")
            : Path.Combine(Path.GetTempPath(), "parfumerp-test-backups", Guid.NewGuid().ToString("N")[..8]);
        if (Environment.GetEnvironmentVariable("Backup__ServerDirectory") is { Length: > 0 } server)
        {
            Environment.SetEnvironmentVariable("Backup__ServerDirectory", server.TrimEnd('/') + "/integration-tests");
        }

        Directory.CreateDirectory(directory);
        Environment.SetEnvironmentVariable("Backup__Directory", directory);
        return directory;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Default", ConnectionString);
        builder.UseSetting("Seed:DemoData", "false");
        builder.UseSetting("Storage:UploadsPath", Path.Combine(Path.GetTempPath(), "parfumerp-test-uploads"));
        builder.UseSetting("Backup:Directory", BackupDirectory);
        builder.UseSetting("Backup:SchedulerEnabled", "false");
        // Testler çok sayıda aracı hesabıyla giriş yapar; üretimdeki giriş hız sınırı (dakikada 20) testleri yavaşlatmasın.
        builder.UseSetting("Security:AuthAttemptsPerMinute", "1000");
        builder.ConfigureTestServices(services =>
        {
            services.AddScoped<ICardPaymentTerminal, TestCardTerminal>();
            services.AddScoped<IEDocumentProvider, TestEDocumentProvider>();
        });
    }

    public async Task InitializeAsync()
    {
        await DropDatabaseAsync();
        // Sunucu oluşturulurken Program.cs veritabanını migration + kurulum verisiyle hazırlar.
        _ = Server;
        await SeedRoleAccountsAsync();
    }

    /// <summary>
    /// Kurulum, demo verisi kapalıyken yalnız yönetici hesabını açar (müşteri kurulumu). Testler kasiyer, depo, üretim ve
    /// muhasebe hesaplarıyla da giriş yaptığı için bu hesaplar demo kurulumundakiyle aynı bilgilerle eklenir.
    /// </summary>
    private async Task SeedRoleAccountsAsync()
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
        var roles = await db.Roles.ToDictionaryAsync(r => r.Name);

        foreach (var account in DatabaseInitializer.DemoAccounts)
        {
            if (await db.Users.AnyAsync(u => u.Email == account.Email))
            {
                continue;
            }

            var user = new User
            {
                Email = account.Email,
                FullName = account.FullName,
                PasswordHash = hasher.Hash(account.Password),
                IsActive = true,
                IsSeedUser = true,
                MustChangePassword = false,
            };
            user.UserRoles.Add(new UserRole { Role = roles[account.Role] });
            db.Users.Add(user);
        }

        await db.SaveChangesAsync();
    }

    public new async Task DisposeAsync()
    {
        await base.DisposeAsync();
        SqlConnection.ClearAllPools();
        try
        {
            // Yalnız testlerin kendi geçici yedek klasörü silinir.
            if (BackupDirectory.Contains("parfumerp-test-backups", StringComparison.OrdinalIgnoreCase) && Directory.Exists(BackupDirectory))
            {
                Directory.Delete(BackupDirectory, recursive: true);
            }
        }
        catch (IOException)
        {
        }
    }

    private static async Task DropDatabaseAsync()
    {
        var master = new SqlConnectionStringBuilder(ConnectionString) { InitialCatalog = "master" }.ConnectionString;
        await using var connection = new SqlConnection(master);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = $"""
            IF DB_ID('{DatabaseName}') IS NOT NULL
            BEGIN
                ALTER DATABASE [{DatabaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
                DROP DATABASE [{DatabaseName}];
            END
            """;
        await command.ExecuteNonQueryAsync();
    }

    /// <summary>Demo hesabıyla oturum açmış istemci. Erişim anahtarları önbelleğe alınır (giriş hız sınırına takılmamak için).</summary>
    public async Task<ApiClient> ClientAsync(string email, string password)
    {
        await _tokenLock.WaitAsync();
        try
        {
            if (!_tokens.TryGetValue(email, out var token))
            {
                var anonymous = new ApiClient(CreateClient(), null);
                var result = await anonymous.PostAsync("/api/auth/login", new { email, password });
                token = result["accessToken"]!.GetValue<string>();
                _tokens[email] = token;
            }

            return new ApiClient(LongClient(), token);
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    public Task<ApiClient> AdminAsync() => ClientAsync("admin@example.com", "Admin123!");
    public Task<ApiClient> CashierAsync() => ClientAsync("cashier@example.com", "Cashier123!");
    public Task<ApiClient> WarehouseAsync() => ClientAsync("warehouse@example.com", "Warehouse123!");
    public Task<ApiClient> ProductionAsync() => ClientAsync("production@example.com", "Production123!");
    public Task<ApiClient> AccountingAsync() => ClientAsync("accounting@example.com", "Accounting123!");
    public ApiClient Anonymous() => new(LongClient(), null);

    /// <summary>Yedek geri yükleme gibi uzun süren işlemler için 100 sn yerine 5 dk zaman aşımı (uygulamanın kendisinde sınır yoktur).</summary>
    public HttpClient LongClient()
    {
        var client = CreateClient();
        client.Timeout = TimeSpan.FromMinutes(5);
        return client;
    }
}

[CollectionDefinition(Name)]
public sealed class ErpCollection : ICollectionFixture<ErpFactory>
{
    public const string Name = "erp";
}

/// <summary>Depo kökü: bu kaynak dosyanın derleme anındaki konumundan bulunur (test çıktısı nereye yazılırsa yazılsın).</summary>
public static class RepoPaths
{
    public static string Root { get; } = Find();

    private static string Find([CallerFilePath] string sourceFile = "")
    {
        var dir = new DirectoryInfo(Path.GetDirectoryName(sourceFile) ?? AppContext.BaseDirectory);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "database")))
        {
            dir = dir.Parent;
        }

        return dir?.FullName ?? AppContext.BaseDirectory;
    }
}
