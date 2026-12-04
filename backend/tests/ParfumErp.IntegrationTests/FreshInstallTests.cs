using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using ParfumErp.Application.Abstractions;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Temiz kurulum (masaüstü kurulumunun "boş işletme" yapılandırması): yeni ve boş veritabanı, kurulumun oluşturduğu yer tutucu yönetici
/// hesabı, kurulum anahtarıyla sihirbazda yönetici oluşturma, merkez depo ve "kurulum tamamlandı". Kendi ayrı veritabanını kullanır.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class FreshInstallTests
{
    private const string Token = "kurulum-anahtari-0123456789abcdefghijklmnop";

    private sealed class FreshFactory : WebApplicationFactory<Program>
    {
        public const string DatabaseName = "ParfumErp_FreshInstallTests";
        public static readonly string ConnectionString =
            new SqlConnectionStringBuilder(ErpFactory.ConnectionString) { InitialCatalog = DatabaseName }.ConnectionString;

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Production");
            builder.UseSetting("ConnectionStrings:Default", ConnectionString);
            builder.UseSetting("Seed:DemoData", "false");
            builder.UseSetting("Security:ForcePasswordChangeForSeedUsers", "true");
            builder.UseSetting("Security:InitialAdminPassword", "Rastgele-" + Guid.NewGuid().ToString("N"));
            builder.UseSetting("Security:SetupToken", Token);
            builder.UseSetting("Security:AuthAttemptsPerMinute", "1000");
            builder.UseSetting("Jwt:Secret", Convert.ToBase64String(Guid.NewGuid().ToByteArray().Concat(Guid.NewGuid().ToByteArray()).Concat(Guid.NewGuid().ToByteArray()).ToArray()));
            builder.UseSetting("Backup:Directory", ErpFactory.BackupDirectory);
            builder.UseSetting("Backup:SchedulerEnabled", "false");
            builder.UseSetting("Storage:UploadsPath", Path.Combine(Path.GetTempPath(), "parfumerp-test-uploads"));
            builder.ConfigureTestServices(services => services.AddScoped<ICardPaymentTerminal, TestCardTerminal>());
        }

        public static async Task DropAsync()
        {
            SqlConnection.ClearAllPools();
            await using var connection = new SqlConnection(new SqlConnectionStringBuilder(ConnectionString) { InitialCatalog = "master" }.ConnectionString);
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = $"IF DB_ID('{DatabaseName}') IS NOT NULL BEGIN ALTER DATABASE [{DatabaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{DatabaseName}]; END";
            await command.ExecuteNonQueryAsync();
        }
    }

    private static async Task<long> CountAsync(string table)
    {
        await using var connection = new SqlConnection(FreshFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = new SqlCommand($"SELECT COUNT_BIG(*) FROM [{table}]", connection);
        return (long)(await command.ExecuteScalarAsync())!;
    }

    [Fact]
    public async Task Fresh_install_starts_empty_and_the_wizard_creates_the_administrator_once()
    {
        await FreshFactory.DropAsync();
        await using var factory = new FreshFactory();
        var http = factory.CreateClient();
        try
        {
            // Yeni veritabanı: yalnız kurulumun yer tutucu yöneticisi, iş kaydı yok, tek merkez depo.
            Assert.Equal(1, await CountAsync("Users"));
            foreach (var table in new[] { "Products", "ProductVariants", "Customers", "Suppliers", "Sales", "StockMovements", "StockLots", "Accounts",
                         "AccountTransactions", "CashTransactions", "Intermediaries", "IntermediarySales", "ProductionOrders", "PurchaseOrders" })
            {
                Assert.True(await CountAsync(table) == 0, $"{table} boş olmalı");
            }

            Assert.Equal(1, await CountAsync("Warehouses"));

            // Hazır demo şifresiyle ve rastgele başlangıç şifresi bilinmeden giriş yapılamaz.
            var demoLogin = await http.PostAsJsonAsync("/api/auth/login", new { email = "admin@example.com", password = "Admin123!" });
            Assert.Equal(HttpStatusCode.BadRequest, demoLogin.StatusCode);

            var firstRun = await http.GetFromJsonAsync<Dictionary<string, bool>>("/api/auth/first-run");
            Assert.True(firstRun!["available"]);

            var wrong = await http.PostAsJsonAsync("/api/auth/first-admin", new { token = "yanlis-anahtar", fullName = "X", email = "x@example.com", password = "Sifre1234" });
            Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);

            var weak = await http.PostAsJsonAsync("/api/auth/first-admin", new { token = Token, fullName = "Ayşe Altaylı", email = "ayse@altayli.test", password = "kisa" });
            Assert.Equal(HttpStatusCode.BadRequest, weak.StatusCode);

            var claim = await http.PostAsJsonAsync("/api/auth/first-admin", new { token = Token, fullName = "Ayşe Altaylı", email = "Ayse@Altayli.test", password = "GucluSifre2026" });
            Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
            var session = (await claim.Content.ReadFromJsonAsync<System.Text.Json.Nodes.JsonObject>())!;
            Assert.Equal("ayse@altayli.test", session["user"]!["email"]!.GetValue<string>());
            Assert.False(session["user"]!["mustChangePassword"]!.GetValue<bool>());

            // Tek seferlik: ikinci kez yapılamaz, sihirbaz artık anahtarla açılmaz.
            var again = await http.PostAsJsonAsync("/api/auth/first-admin", new { token = Token, fullName = "Başka", email = "baska@example.com", password = "GucluSifre2026" });
            Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
            Assert.False((await http.GetFromJsonAsync<Dictionary<string, bool>>("/api/auth/first-run"))!["available"]);
            Assert.Equal(1, await CountAsync("Users"));

            // Yeni hesapla giriş; sihirbaz adımları: firma, merkez depo, tamamla.
            var api = new ApiClient(factory.CreateClient(), session["accessToken"]!.GetValue<string>());
            var login = await http.PostAsJsonAsync("/api/auth/login", new { email = "ayse@altayli.test", password = "GucluSifre2026" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var status = await api.GetAsync("/api/setup");
            Assert.False(status["completed"]!.GetValue<bool>());
            Assert.Equal("Merkez Depo", status["warehouse"]!["name"]!.GetValue<string>());
            Assert.Equal("ayse@altayli.test", status["adminEmail"]!.GetValue<string>());

            await api.PutAsync("/api/setup/company", new
            {
                companyName = "Altaylı Parfüme", companyLegalName = (string?)null, companyTaxNumber = (string?)null, companyTaxOffice = (string?)null,
                companyAddress = "Örnek adres", companyPhone = "0555 000 00 00", companyEmail = (string?)null, posReceiptFooter = (string?)null,
            });
            var warehouse = await api.PutAsync("/api/setup/warehouse", new { name = "Merkez Depo (Mağaza)", address = "Örnek adres" });
            Assert.Equal("Merkez Depo (Mağaza)", warehouse["warehouse"]!["name"]!.GetValue<string>());
            var done = await api.PostAsync("/api/setup/complete", new { });
            Assert.True(done["completed"]!.GetValue<bool>());
            Assert.Equal(1, await CountAsync("Warehouses"));
            Assert.Equal("Altaylı Parfüme", (await api.GetAsync("/api/setup"))["company"]!["companyName"]!.GetValue<string>());

            // Yeniden başlatma: kurulum hesapları tekrar oluşturulmaz (admin@example.com bilinen şifreyle geri gelmez), veriler korunur.
            await factory.DisposeAsync();
            await using var restarted = new FreshFactory();
            var http2 = restarted.CreateClient();
            Assert.Equal(1, await CountAsync("Users"));
            Assert.Equal(HttpStatusCode.BadRequest,
                (await http2.PostAsJsonAsync("/api/auth/login", new { email = "admin@example.com", password = "Admin123!" })).StatusCode);
            Assert.Equal(HttpStatusCode.OK,
                (await http2.PostAsJsonAsync("/api/auth/login", new { email = "ayse@altayli.test", password = "GucluSifre2026" })).StatusCode);
            Assert.False((await http2.GetFromJsonAsync<Dictionary<string, bool>>("/api/auth/first-run"))!["available"]);
            await restarted.DisposeAsync();
        }
        finally
        {
            await factory.DisposeAsync();
            await FreshFactory.DropAsync();
        }
    }
}
