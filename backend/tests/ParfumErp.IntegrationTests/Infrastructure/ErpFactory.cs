using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using System.Runtime.CompilerServices;
using ParfumErp.Api.Infrastructure;

namespace ParfumErp.IntegrationTests.Infrastructure;

/// <summary>
/// Gerçek SQL Server üzerinde, geliştirme veritabanından AYRI bir test veritabanıyla (ParfumErp_IntegrationTests) API'yi ayağa kaldırır.
/// Her test koşusunun başında veritabanı silinip migration + kurulum verisiyle (roller, kullanıcılar, depolar, kasalar,
/// fiyat listeleri) sıfırdan oluşturulur. Demo işletme geçmişi üretilmez; testler kendi verisini API üzerinden kurar.
/// Bağlantı bilgisi depo kökündeki .env dosyasından (ConnectionStrings__Default) alınır; yalnızca veritabanı adı değiştirilir.
/// </summary>
public sealed class ErpFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string DatabaseName = "ParfumErp_IntegrationTests";
    public static readonly string ConnectionString = BuildConnectionString();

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
        return connection;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Default", ConnectionString);
        builder.UseSetting("Seed:DemoData", "false");
        builder.UseSetting("Storage:UploadsPath", Path.Combine(Path.GetTempPath(), "parfumerp-test-uploads"));
    }

    public async Task InitializeAsync()
    {
        await DropDatabaseAsync();
        // Sunucu oluşturulurken Program.cs veritabanını migration + kurulum verisiyle hazırlar.
        _ = Server;
    }

    public new async Task DisposeAsync()
    {
        await base.DisposeAsync();
        SqlConnection.ClearAllPools();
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

            return new ApiClient(CreateClient(), token);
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
    public ApiClient Anonymous() => new(CreateClient(), null);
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
