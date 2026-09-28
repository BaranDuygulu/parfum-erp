using System.Net;
using System.Net.Http.Json;
using Microsoft.Data.SqlClient;
using ParfumErp.Application.Features.Materials;
using ParfumErp.Domain.Enums;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>Kimlik doğrulama, rol yetkileri, maliyet gizliliği ve doğrulama hataları.</summary>
[Collection(ErpCollection.Name)]
public sealed class SecurityTests(ErpFactory factory)
{
    [Fact]
    public async Task Anonymous_requests_are_rejected()
    {
        var (status, _) = await factory.Anonymous().SendRawAsync(HttpMethod.Get, "/api/products");
        Assert.Equal(HttpStatusCode.Unauthorized, status);
    }

    [Fact]
    public async Task Wrong_password_returns_friendly_error_without_revealing_which_field_is_wrong()
    {
        // 400 (401 değil): ön yüz 401'i "oturum süresi doldu" olarak yorumlar; hatalı giriş bir form hatasıdır.
        var (status, body) = await factory.Anonymous().SendRawAsync(HttpMethod.Post, "/api/auth/login",
            new { email = "warehouse@example.com", password = "yanlis-sifre" });
        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("invalid_credentials", body.Str("code"));
        Assert.Contains("E-posta veya şifre", body.Str("title"));
    }

    [Fact]
    public async Task Passwords_are_stored_as_salted_hashes()
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = new SqlCommand("SELECT Email, PasswordHash FROM Users", connection);
        await using var reader = await command.ExecuteReaderAsync();
        var hashes = new List<string>();
        while (await reader.ReadAsync())
        {
            var hash = reader.GetString(1);
            Assert.DoesNotContain("123!", hash);
            Assert.True(hash.Length >= 60, "Şifre özeti beklenenden kısa: " + reader.GetString(0));
            hashes.Add(hash);
        }

        Assert.Equal(hashes.Count, hashes.Distinct().Count()); // her kullanıcıya ayrı tuz
    }

    [Fact]
    public async Task Refresh_cookie_issues_a_new_access_token_and_logout_revokes_it()
    {
        var client = factory.Anonymous();
        var login = await client.PostAsync("/api/auth/login", new { email = "production@example.com", password = "Production123!" });
        Assert.False(string.IsNullOrEmpty(login.Str("accessToken")));

        var refreshed = await client.PostAsync("/api/auth/refresh");
        Assert.False(string.IsNullOrEmpty(refreshed.Str("accessToken")));

        await client.PostAsync("/api/auth/logout");
        var (status, _) = await client.SendRawAsync(HttpMethod.Post, "/api/auth/refresh");
        Assert.Equal(HttpStatusCode.Unauthorized, status);
    }

    [Fact]
    public async Task Two_tabs_refreshing_at_the_same_time_do_not_log_the_user_out()
    {
        var http = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions { HandleCookies = false });
        var login = await http.PostAsJsonAsync("/api/auth/login", new { email = "accounting@example.com", password = "Accounting123!" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var original = RefreshCookie(login);

        async Task<HttpResponseMessage> Refresh(string cookie)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/refresh");
            request.Headers.Add("Cookie", cookie);
            return await http.SendAsync(request);
        }

        // İki sekme aynı (henüz döndürülmüş) anahtarla yeniler: ikisi de başarılı olmalı, oturumlar kapanmamalı.
        var first = await Refresh(original);
        var second = await Refresh(original);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Refresh(RefreshCookie(first))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Refresh(RefreshCookie(second))).StatusCode);
    }

    private static string RefreshCookie(HttpResponseMessage response) =>
        response.Headers.GetValues("Set-Cookie").First(c => c.StartsWith("perp_rt=", StringComparison.Ordinal)).Split(';')[0];

    [Theory]
    [InlineData("cashier", "/api/purchasing/orders")]
    [InlineData("cashier", "/api/reports/profit")]
    [InlineData("cashier", "/api/accounts")]
    [InlineData("cashier", "/api/users")]
    [InlineData("warehouse", "/api/accounts")]
    [InlineData("warehouse", "/api/cash/accounts")]
    [InlineData("production", "/api/customers")]
    [InlineData("accounting", "/api/users")]
    [InlineData("production", "/api/audit-logs")]
    public async Task Roles_cannot_reach_other_modules(string role, string path)
    {
        var api = await ClientFor(role);
        var (status, _) = await api.SendRawAsync(HttpMethod.Get, path);
        Assert.Equal(HttpStatusCode.Forbidden, status);
    }

    [Theory]
    [InlineData("cashier", "/api/variants")]
    [InlineData("warehouse", "/api/stock")]
    [InlineData("production", "/api/production/orders")]
    [InlineData("accounting", "/api/accounts")]
    [InlineData("accounting", "/api/reports/profit")]
    public async Task Roles_can_reach_their_own_modules(string role, string path)
    {
        var api = await ClientFor(role);
        var (status, _) = await api.SendRawAsync(HttpMethod.Get, path);
        Assert.Equal(HttpStatusCode.OK, status);
    }

    [Fact]
    public async Task Cashier_never_sees_cost_or_profit()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Gizli Maliyet"));
        await TestData.OpeningStockAsync(admin, store, variant, 10m, 55m);

        var cashier = await factory.CashierAsync();
        var lookup = await cashier.GetAsync($"/api/variants/{variant}?warehouseId={store}");
        Assert.Null(lookup["unitCost"]?.GetValue<decimal?>());

        var sale = await cashier.PostAsync("/api/pos/sales", TestData.PosSale(store, variant, 1m, 600m));
        var detail = await cashier.GetAsync($"/api/sales/{sale["sale"].Int("id")}");
        Assert.Null(detail["costTotal"]?.GetValue<decimal?>());
        Assert.Null(detail["grossProfit"]?.GetValue<decimal?>());
        Assert.All(detail.Arr("items"), i => Assert.Null(i!["unitCost"]?.GetValue<decimal?>()));

        // Yönetici aynı satışın kârını görür.
        var adminDetail = await admin.GetAsync($"/api/sales/{sale["sale"].Int("id")}");
        Assert.Equal(445m, adminDetail.Dec("grossProfit")); // 500 net − 55 maliyet
    }

    [Fact]
    public async Task Validation_errors_are_returned_per_field_in_turkish()
    {
        var admin = await factory.AdminAsync();
        var (status, body) = await admin.SendRawAsync(HttpMethod.Post, "/api/materials",
            new MaterialInput(null, "", MaterialKind.Raw, MaterialType.Essence, UnitOfMeasure.Milliliter, null, -1m, null, null, null, null));
        Assert.Equal(HttpStatusCode.BadRequest, status);
        var errors = body!["errors"]!.AsObject();
        Assert.True(errors.ContainsKey("name"), body.ToJsonString());
    }

    [Fact]
    public async Task Unknown_records_return_not_found_with_turkish_message()
    {
        var admin = await factory.AdminAsync();
        var (status, body) = await admin.SendRawAsync(HttpMethod.Get, "/api/products/999999");
        Assert.Equal(HttpStatusCode.NotFound, status);
        Assert.Contains("bulunamadı", body.Str("title"));
    }

    [Theory]
    [InlineData("logo.svg", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")]
    [InlineData("sahte.png", "<html><script>alert(1)</script></html>")]
    public async Task Image_upload_rejects_scriptable_or_disguised_files(string fileName, string content)
    {
        var admin = await factory.AdminAsync();
        var (productId, _) = await TestData.CreateProductAsync(admin, TestData.Unique("Görsel"));
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(System.Text.Encoding.UTF8.GetBytes(content)), "file", fileName);

        var response = await admin.Http.PostAsync($"/api/products/{productId}/image", form);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Image_upload_accepts_real_png()
    {
        var admin = await factory.AdminAsync();
        var (productId, _) = await TestData.CreateProductAsync(admin, TestData.Unique("Görsel"));
        // 1×1 piksel PNG
        var png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(png), "file", "urun.png");

        var response = await admin.Http.PostAsync($"/api/products/{productId}/image", form);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var url = (await response.Content.ReadFromJsonAsync<System.Text.Json.Nodes.JsonObject>())!["url"]!.GetValue<string>();
        var file = await admin.Http.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, file.StatusCode);
        Assert.Equal("nosniff", file.Headers.GetValues("X-Content-Type-Options").Single());
    }

        [Theory]
    [InlineData("stock-valuation")]
    [InlineData("material-consumption")]
    [InlineData("product-sales")]
    public async Task Reports_hide_cost_columns_and_cost_charts_from_users_without_cost_permission(string key)
    {
        var warehouse = await factory.WarehouseAsync(); // rapor görebilir, maliyet göremez
        var table = await warehouse.GetAsync($"/api/reports/{key}?preset=ThisYear");

        string[] costKeys = ["cost", "profit", "margin", "value", "unitCost", "totalCost"];
        Assert.DoesNotContain(table.Arr("columns"), c => costKeys.Contains(c!.Str("key")));
        var chart = table["chart"]?.AsArray();
        if (key != "product-sales")
        {
            Assert.True(chart is null || chart.Count == 0, "Maliyet grafiği yetkisiz kullanıcıya gönderilmemeli.");
        }
        else
        {
            Assert.All(chart ?? [], p => Assert.Null(p!["value2"]?.GetValue<decimal?>()));
        }
    }

    [Fact]
    public async Task Report_list_only_contains_reports_the_user_can_open()
    {
        var warehouse = await factory.WarehouseAsync();
        foreach (var report in (await warehouse.GetAsync("/api/reports")).AsArray())
        {
            var (status, _) = await warehouse.SendRawAsync(HttpMethod.Get, $"/api/reports/{report.Str("key")}?preset=Today");
            Assert.Equal(HttpStatusCode.OK, status);
        }
    }

        private Task<ApiClient> ClientFor(string role) => role switch
    {
        "cashier" => factory.CashierAsync(),
        "warehouse" => factory.WarehouseAsync(),
        "production" => factory.ProductionAsync(),
        "accounting" => factory.AccountingAsync(),
        _ => factory.AdminAsync(),
    };
}
