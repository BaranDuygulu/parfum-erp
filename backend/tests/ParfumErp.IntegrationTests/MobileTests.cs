using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Android uygulaması: gövdede yenileme anahtarı, oturum iptali (kaybolan telefon), mobil erişimin kapatılması, senkronizasyon geçmişi
/// (başarılı / tekrar gönderim / reddedildi), cihaz durum bildirimi ve "şifremi unuttum" talebi.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class MobileTests(ErpFactory factory)
{
    private sealed record Phone(ApiClient Api, string RefreshToken, string SessionId, string Email);

    private static object AndroidLogin(string email, string password) =>
        new { email, password, client = "android", deviceName = "Test Telefonu", appVersion = "2.0.0", rememberMe = true };

    /// <summary>Aracı oluşturur, Android uygulamasından giriş yapar ve ilk girişte şifreyi değiştirir.</summary>
    private async Task<(Phone Phone, ApiClient Admin, int IntermediaryId, int VariantId, int Warehouse)> IntermediaryPhoneAsync(decimal stock = 3m)
    {
        var admin = await factory.AdminAsync();
        var (main, _) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Mobil Ürün"), retailPrice: 350m, wholesalePrice: 400m);
        await TestData.OpeningStockAsync(admin, main, variant, 10m, 250m);
        var email = $"mobil-{Guid.NewGuid():N}"[..20] + "@example.com";
        var created = await admin.PostAsync("/api/intermediaries", new
        {
            name = TestData.Unique("Mobil Aracı"), phone = "05551112233", email = (string?)null, notes = (string?)null, isActive = true,
            paymentTermDays = 30, creditLimit = 0m, loginEmail = email, loginPassword = "Gecici1234",
        });
        var id = created.Int("id");
        await admin.PostAsync($"/api/intermediaries/{id}/purchases", new
        {
            clientRequestId = Guid.NewGuid().ToString("N"), pricesIncludeVat = false,
            lines = new[] { new { productVariantId = variant, quantity = stock, unitPrice = 450m } },
        });

        var login = await factory.Anonymous().PostAsync("/api/auth/login", AndroidLogin(email, "Gecici1234"));
        var temp = new ApiClient(factory.CreateClient(), login.Str("accessToken"));
        var changed = await temp.PostAsync("/api/auth/change-password", new { currentPassword = "Gecici1234", newPassword = "Yeni12345" });
        Assert.False(string.IsNullOrEmpty(changed.Str("refreshToken"))); // şifre değişince yeni anahtar yine gövdede
        Assert.Equal(login.Str("sessionId"), changed.Str("sessionId")); // aynı cihaz oturumu devam eder
        return (new Phone(new ApiClient(factory.CreateClient(), changed.Str("accessToken")), changed.Str("refreshToken"), changed.Str("sessionId"), email),
            admin, id, variant, main);
    }

    [Fact]
    public async Task Android_login_returns_refresh_token_in_body_without_cookie_and_body_refresh_and_logout_work()
    {
        var http = factory.CreateClient(new() { HandleCookies = true });
        var response = await http.PostAsJsonAsync("/api/auth/login", AndroidLogin("warehouse@example.com", "Warehouse123!"));
        response.EnsureSuccessStatusCode();
        Assert.False(response.Headers.Contains("Set-Cookie")); // uygulama çerez kullanmaz
        var login = JsonNode.Parse(await response.Content.ReadAsStringAsync())!;
        var refreshToken = login.Str("refreshToken");

        var anon = factory.Anonymous();
        var refreshed = await anon.PostAsync("/api/auth/refresh", new { refreshToken });
        Assert.NotEqual(refreshToken, refreshed.Str("refreshToken")); // döndürüldü
        Assert.Equal(login.Str("sessionId"), refreshed.Str("sessionId"));

        await anon.PostAsync("/api/auth/logout", new { refreshToken = refreshed.Str("refreshToken") });
        var (status, body) = await anon.SendRawAsync(HttpMethod.Post, "/api/auth/refresh", new { refreshToken = refreshed.Str("refreshToken") });
        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("session_expired", body.Str("code"));

        // Web girişi gövdede yenileme anahtarı vermez (httpOnly çerez)
        var web = await factory.Anonymous().PostAsync("/api/auth/login", new { email = "warehouse@example.com", password = "Warehouse123!" });
        Assert.Null(web["refreshToken"]?.GetValue<string>());
    }

    [Fact]
    public async Task Web_login_without_remember_me_sets_a_browser_session_cookie()
    {
        var http = factory.CreateClient(new() { HandleCookies = false });
        var keep = await http.PostAsJsonAsync("/api/auth/login", new { email = "accounting@example.com", password = "Accounting123!", rememberMe = true });
        Assert.Contains("expires=", string.Join(";", keep.Headers.GetValues("Set-Cookie")), StringComparison.OrdinalIgnoreCase);

        var once = await http.PostAsJsonAsync("/api/auth/login", new { email = "accounting@example.com", password = "Accounting123!", rememberMe = false });
        Assert.DoesNotContain("expires=", string.Join(";", once.Headers.GetValues("Set-Cookie")), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Admin_can_revoke_a_lost_phone_session_and_its_access_token_stops_working_immediately()
    {
        var (phone, admin, _, _, _) = await IntermediaryPhoneAsync();
        await phone.Api.GetAsync("/api/portal/summary");

        var overview = await admin.GetAsync("/api/mobile/admin");
        var session = overview.Arr("sessions").First(s => s!.Str("id") == phone.SessionId)!;
        Assert.Equal("android", session.Str("client"));
        Assert.Equal("Test Telefonu", session.Str("deviceName"));

        await admin.PostAsync($"/api/mobile/admin/sessions/{phone.SessionId}/revoke");

        var (status, body) = await phone.Api.SendRawAsync(HttpMethod.Get, "/api/portal/summary");
        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("session_revoked", body.Str("code"));
        var (refresh, refreshBody) = await factory.Anonymous().SendRawAsync(HttpMethod.Post, "/api/auth/refresh", new { refreshToken = phone.RefreshToken });
        Assert.Equal(HttpStatusCode.BadRequest, refresh);
        Assert.Contains(refreshBody.Str("code"), new[] { "session_revoked", "session_expired" });
    }

    [Fact]
    public async Task Disabling_mobile_access_blocks_android_but_not_web_and_deactivation_rejects_tokens_at_once()
    {
        var (phone, admin, _, _, _) = await IntermediaryPhoneAsync();
        var users = (await admin.GetAsync("/api/mobile/admin")).Arr("users");
        var userId = users.First(u => u!.Str("email") == phone.Email)!.Int("id");

        await admin.PutAsync($"/api/mobile/admin/users/{userId}/mobile-access", new { enabled = false });
        var (status, body) = await phone.Api.SendRawAsync(HttpMethod.Get, "/api/portal/summary");
        Assert.Equal(HttpStatusCode.Unauthorized, status); // açık mobil oturum kapandı
        var (login, loginBody) = await factory.Anonymous().SendRawAsync(HttpMethod.Post, "/api/auth/login", AndroidLogin(phone.Email, "Yeni12345"));
        Assert.Equal(HttpStatusCode.BadRequest, login);
        Assert.Equal("mobile_disabled", loginBody.Str("code"));
        var web = await factory.Anonymous().PostAsync("/api/auth/login", new { email = phone.Email, password = "Yeni12345" });
        var webClient = new ApiClient(factory.CreateClient(), web.Str("accessToken"));
        await webClient.GetAsync("/api/portal/summary"); // web portalı çalışır

        // Kullanıcı pasife alınınca mevcut erişim anahtarı da hemen reddedilir (30 dk beklenmez).
        var user = (await admin.GetAsync("/api/users")).AsArray().First(u => u!.Int("id") == userId)!;
        await admin.PutAsync($"/api/users/{userId}", new
        {
            email = user.Str("email"), fullName = user.Str("fullName"), phone = (string?)null, isActive = false,
            roleIds = user.Arr("roleIds").Select(r => r!.GetValue<int>()).ToArray(), password = (string?)null,
        });
        var (afterDeactivate, _) = await webClient.SendRawAsync(HttpMethod.Get, "/api/portal/summary");
        Assert.Equal(HttpStatusCode.Unauthorized, afterDeactivate);
        _ = body;
    }

    [Fact]
    public async Task Phone_sales_are_logged_as_success_duplicate_or_rejected_and_resend_never_creates_a_second_sale()
    {
        var (phone, admin, intermediaryId, variant, _) = await IntermediaryPhoneAsync(stock: 1m);
        var requestId = Guid.NewGuid().ToString();
        object Sale(string id, decimal qty) => new
        {
            clientRequestId = id, customerId = (int?)null,
            lines = new[] { new { productVariantId = variant, quantity = qty, endUnitPrice = 600m } }, collection = (object?)null,
        };

        var first = await phone.Api.PostAsync("/api/portal/sales", Sale(requestId, 1m));
        var again = await phone.Api.PostAsync("/api/portal/sales", Sale(requestId, 1m)); // bağlantı koptu, uygulama yeniden gönderdi
        Assert.Equal(first.Int("id"), again.Int("id"));
        Assert.Single((await phone.Api.GetAsync("/api/portal/sales")).AsArray());

        var (rejected, _) = await phone.Api.SendRawAsync(HttpMethod.Post, "/api/portal/sales", Sale(Guid.NewGuid().ToString(), 1m)); // stok bitti
        Assert.Equal(HttpStatusCode.BadRequest, rejected);

        await phone.Api.PostAsync("/api/mobile/heartbeat", new { pending = 2, failed = 1, appVersion = "2.0.1", deviceName = "Test Telefonu" });

        var events = (await admin.GetAsync("/api/mobile/admin/events")).AsArray()
            .Where(e => e!.Str("client") == "android" && e!.Str("kind") == "sale").Take(3).ToList();
        Assert.Contains(events, e => e!.Str("status") == "Success" && e.Str("clientRequestId") == requestId);
        Assert.Contains(events, e => e!.Str("status") == "Duplicate" && e.Str("clientRequestId") == requestId);
        Assert.Contains(events, e => e!.Str("status") == "Rejected");

        var session = (await admin.GetAsync("/api/mobile/admin")).Arr("sessions").First(s => s!.Str("id") == phone.SessionId)!;
        Assert.Equal(2, session.Int("pendingOperations"));
        Assert.Equal(1, session.Int("failedOperations"));
        Assert.Equal("2.0.1", session.Str("appVersion"));

        // Masaüstünde (yönetici) aracının satışı görünür; ana işletmenin satış sayısı değişmez (yalnız 1 aracıya satış).
        var detail = await admin.GetAsync($"/api/intermediaries/{intermediaryId}");
        Assert.Single(detail.Arr("recentPurchases"));
        Assert.Single((await admin.GetAsync($"/api/intermediaries/{intermediaryId}/sales")).AsArray());
    }

    [Fact]
    public async Task Forgot_password_does_not_reveal_accounts_and_reaches_the_admin()
    {
        var anon = factory.Anonymous();
        var known = await anon.PostAsync("/api/auth/forgot-password", new { email = "cashier@example.com" });
        var unknown = await anon.PostAsync("/api/auth/forgot-password", new { email = $"yok-{Guid.NewGuid():N}@example.com" });
        Assert.Equal(known.Str("message"), unknown.Str("message"));

        var admin = await factory.AdminAsync();
        var requests = (await admin.GetAsync("/api/mobile/admin")).Arr("resetRequests");
        var request = requests.First(r => r!.Str("email") == "cashier@example.com")!;
        Assert.False(string.IsNullOrEmpty(request.Str("userName")));
        await admin.PostAsync($"/api/mobile/admin/reset-requests/{request.Int("id")}/handled");
        Assert.DoesNotContain((await admin.GetAsync("/api/mobile/admin")).Arr("resetRequests"), r => r!.Int("id") == request.Int("id"));
    }

    [Fact]
    public async Task Mobile_admin_requires_user_management_and_remote_access_is_not_faked()
    {
        var cashier = await factory.CashierAsync();
        var (forbidden, _) = await cashier.SendRawAsync(HttpMethod.Get, "/api/mobile/admin");
        Assert.Equal(HttpStatusCode.Forbidden, forbidden);

        var info = await factory.Anonymous().GetAsync("/api/mobile/info");
        Assert.Equal("ParfumERP", info.Str("app"));

        var admin = await factory.AdminAsync();
        var connection = await admin.GetAsync("/api/mobile/admin/connection");
        Assert.False(connection["remoteConfigured"]!.GetValue<bool>()); // Cloudflare yapılandırılmadan "bağlı" gösterilmez
        Assert.Equal("not-configured", connection.Str("tunnelState"));
        var check = await admin.PostAsync("/api/mobile/admin/remote/check");
        Assert.False(check["ok"]!.GetValue<bool>());

        var (bad, badBody) = await admin.SendRawAsync(HttpMethod.Put, "/api/mobile/admin/remote/cloudflare",
            new { tunnelToken = "uydurma", publicUrl = "https://erp.example.com" });
        Assert.Equal(HttpStatusCode.BadRequest, bad);
        Assert.Equal("invalid_token", badBody.Str("code"));
    }
}
