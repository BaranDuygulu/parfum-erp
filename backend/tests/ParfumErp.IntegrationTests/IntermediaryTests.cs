using System.Net;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// İki satıcının finansal ayrımı. Kabul senaryosu (talimattaki örnek):
/// maliyet 250 TL · referans 350 TL · ana işletme aracıya 450 TL · aracı son müşteriye 600 TL.
/// Beklenen: ana işletme cirosu 450, brüt kârı 200; aracı cirosu 600, fiyat farkı 150; stok yalnız 1 adet azalır.
/// Not: ana işletmenin toptan fiyatları mevcut kuralda KDV hariçtir (KDV politikası kesinleşmeden değiştirilmedi);
/// aracının carisine yazılan borç bu yüzden KDV dahil genel toplamdır (450 + %20 = 540).
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class IntermediaryTests(ErpFactory factory)
{
    private sealed record Setup(ApiClient Admin, ApiClient Portal, int IntermediaryId, int CustomerId, int VariantId, int Warehouse);

    private async Task<Setup> CreateAsync(decimal stock = 5m)
    {
        var admin = await factory.AdminAsync();
        var (main, _) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Aracı Ürünü"), retailPrice: 350m, wholesalePrice: 400m);
        await TestData.OpeningStockAsync(admin, main, variant, stock, 250m);

        var email = $"araci-{Guid.NewGuid():N}"[..20] + "@example.com";
        var created = await admin.PostAsync("/api/intermediaries", new
        {
            name = TestData.Unique("Aracı"), phone = "05551112233", email = (string?)null, notes = (string?)null, isActive = true,
            warehouseId = main, paymentTermDays = 30, creditLimit = 0m, loginEmail = email, loginPassword = "Gecici1234",
        });
        var customerId = created.Int("customerId");
        await admin.PutAsync($"/api/customers/{customerId}/special-prices/{variant}", new { unitPrice = 450m, validUntil = (string?)null, note = "aracı" });

        return new Setup(admin, await PortalClientAsync(email, "Gecici1234"), created.Int("id"), customerId, variant, main);
    }

    /// <summary>Aracı ilk girişte şifresini değiştirmek zorundadır; sonra portal açılır.</summary>
    private async Task<ApiClient> PortalClientAsync(string email, string password)
    {
        var login = await factory.Anonymous().PostAsync("/api/auth/login", new { email, password });
        var temp = new ApiClient(factory.CreateClient(), login.Str("accessToken"));
        var (blocked, _) = await temp.SendRawAsync(HttpMethod.Get, "/api/portal/summary");
        Assert.Equal(HttpStatusCode.Forbidden, blocked); // şifre değişmeden portal kapalı
        var changed = await temp.PostAsync("/api/auth/change-password", new { currentPassword = password, newPassword = "Yeni12345" });
        return new ApiClient(factory.CreateClient(), changed.Str("accessToken"));
    }

    [Fact]
    public async Task Acceptance_scenario_keeps_the_two_sellers_finances_separate()
    {
        var s = await CreateAsync(stock: 5m);
        var requestId = Guid.NewGuid().ToString();
        var customer = await s.Portal.PostAsync("/api/portal/customers", new { name = "Son Müşteri", phone = "05000000000" });

        var sale = await s.Portal.PostAsync("/api/portal/sales", new
        {
            clientRequestId = requestId,
            customerId = customer.Int("id"),
            lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, endUnitPrice = 600m } },
            collection = new { amount = 600m, method = "Cash" },
        });

        // Aracı tarafı
        Assert.Equal(600m, sale.Dec("endTotal"));
        Assert.Equal(450m, sale.Dec("purchaseTotal"));
        Assert.Equal(150m, sale.Dec("margin"));
        var line = sale.Arr("lines").Single()!;
        Assert.Equal(350m, line.Dec("referencePrice"));
        Assert.Equal(450m, line.Dec("purchaseUnitPrice"));

        // Ana işletme tarafı: normal toptan satış belgesi, ciro 450, kâr 200
        var main = await s.Admin.GetAsync($"/api/sales/{sale.Int("mainSaleId")}");
        Assert.Equal("Wholesale", main.Str("channel"));
        Assert.Equal(450m, main.Dec("netTotal"));
        Assert.Equal(200m, main.Dec("grossProfit"));
        Assert.Equal(250m, main.Dec("costTotal"));
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse)); // yalnız 1 adet

        // Aracının ana işletmeye borcu = ana işletme belgesinin genel toplamı (KDV dahil). Son müşteri tahsilatı borcu düşürmez.
        var summary = await s.Portal.GetAsync("/api/portal/summary");
        Assert.Equal(main.Dec("grandTotal"), summary.Dec("debtToMain"));
        Assert.Equal(540m, summary.Dec("debtToMain"));
        Assert.Equal(600m, summary["today"].Dec("endTurnover"));
        Assert.Equal(450m, summary["today"].Dec("mainRevenue"));
        Assert.Equal(150m, summary["today"].Dec("intermediaryMargin"));
        Assert.Equal(600m, summary["today"].Dec("intermediaryCollections"));

        // Yönetim ekranı: ana işletme kârı 200; aracının 600 cirosu ana işletme cirosuna eklenmez
        var detail = await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}");
        Assert.Equal(200m, detail.Dec("thisMonthMainProfit"));
        Assert.Equal(450m, detail["thisMonth"].Dec("mainRevenue"));
        Assert.Equal(600m, detail["thisMonth"].Dec("endTurnover"));

        // Aynı bildirim tekrar gelirse (zayıf bağlantı): yeni satış yok, stok tekrar düşmez
        var again = await s.Portal.PostAsync("/api/portal/sales", new
        {
            clientRequestId = requestId,
            customerId = customer.Int("id"),
            lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, endUnitPrice = 600m } },
        });
        Assert.Equal(sale.Int("id"), again.Int("id"));
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        Assert.Single((await s.Portal.GetAsync("/api/portal/sales")).AsArray());

        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Intermediary_never_sees_cost_profit_or_other_records()
    {
        var s = await CreateAsync();
        var products = (await s.Portal.GetAsync($"/api/portal/products?search={s.VariantId}")).AsArray();
        var all = (await s.Portal.GetAsync("/api/portal/products")).AsArray();
        var mine = all.FirstOrDefault(p => p!.Int("productVariantId") == s.VariantId) ?? products.FirstOrDefault();
        Assert.NotNull(mine);
        Assert.Equal(450m, mine!.Dec("purchasePrice"));
        Assert.Equal(350m, mine.Dec("referencePrice"));
        Assert.Null(mine["unitCost"]);
        Assert.DoesNotContain("cost", mine.ToJsonString(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("profit", (await s.Portal.GetAsync("/api/portal/summary")).ToJsonString(), StringComparison.OrdinalIgnoreCase);

        foreach (var path in new[] { "/api/sales", "/api/customers", "/api/cash/accounts", "/api/intermediaries", "/api/reports", "/api/dashboard", "/api/variants" })
        {
            var (status, _) = await s.Portal.SendRawAsync(HttpMethod.Get, path);
            Assert.Equal(HttpStatusCode.Forbidden, status);
        }

        // Başka aracının müşterisine satış yazılamaz
        var other = await CreateAsync();
        var otherCustomer = await other.Portal.PostAsync("/api/portal/customers", new { name = "Başkasının Müşterisi" });
        var (notFound, _) = await s.Portal.SendRawAsync(HttpMethod.Post, "/api/portal/sales", new
        {
            clientRequestId = Guid.NewGuid().ToString(),
            customerId = otherCustomer.Int("id"),
            lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, endUnitPrice = 600m } },
        });
        Assert.Equal(HttpStatusCode.NotFound, notFound);
        Assert.Empty((await s.Portal.GetAsync("/api/portal/customers")).AsArray());
    }

    [Fact]
    public async Task Insufficient_stock_rejects_the_whole_report_and_writes_nothing()
    {
        var s = await CreateAsync(stock: 1m);
        var (status, body) = await s.Portal.SendRawAsync(HttpMethod.Post, "/api/portal/sales", new
        {
            clientRequestId = Guid.NewGuid().ToString(),
            lines = new[] { new { productVariantId = s.VariantId, quantity = 3m, endUnitPrice = 600m } },
        });
        Assert.Equal(HttpStatusCode.Conflict, status);
        Assert.Equal("insufficient_stock", body.Str("code"));
        Assert.Equal(1m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        Assert.Empty((await s.Portal.GetAsync("/api/portal/sales")).AsArray());
        Assert.Equal(0m, (await s.Portal.GetAsync("/api/portal/summary")).Dec("debtToMain"));
    }

    [Fact]
    public async Task Channel_split_report_separates_direct_and_intermediary_and_hides_profit_without_cost_permission()
    {
        var s = await CreateAsync();
        static decimal Total(System.Text.Json.Nodes.JsonNode table, string key) => table["totals"]?[key]?.GetValue<decimal>() ?? 0m;
        const string url = "/api/reports/channel-split?preset=Today";
        var before = await s.Admin.GetAsync(url);

        // Aracıya doğrudan toptan sipariş/portal dışı satış da aracı kanalıdır: burada portal satışı + doğrudan perakende satış.
        await s.Portal.PostAsync("/api/portal/sales", new
        {
            clientRequestId = Guid.NewGuid().ToString(),
            lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, endUnitPrice = 600m } },
        });
        var (_, store) = await TestData.WarehousesAsync(s.Admin);
        var (_, retailVariant) = await TestData.CreateProductAsync(s.Admin, TestData.Unique("Doğrudan"), retailPrice: 120m);
        await TestData.OpeningStockAsync(s.Admin, store, retailVariant, 2m, 50m);
        await s.Admin.PostAsync("/api/pos/sales", new
        {
            warehouseId = store,
            lines = new[] { new { productVariantId = retailVariant, quantity = 1m, unitPrice = (decimal?)null, discountPercent = 0m } },
            payments = new[] { new { method = "Cash", amount = 120m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });
        var after = await s.Admin.GetAsync(url);

        Assert.Equal(450m, Total(after, "intermediary") - Total(before, "intermediary"));
        Assert.Equal(100m, Total(after, "directRetail") - Total(before, "directRetail")); // 120 KDV dahil = 100 net
        Assert.Equal(550m, Total(after, "net") - Total(before, "net"));
        Assert.Equal(600m, Total(after, "endTurnover") - Total(before, "endTurnover")); // ana işletme cirosuna eklenmez
        Assert.Equal(200m, Total(after, "intermediaryProfit") - Total(before, "intermediaryProfit"));

        // Maliyet yetkisi olmayan kullanıcı kâr sütunlarını görmez.
        var warehouse = await factory.WarehouseAsync();
        var limited = await warehouse.GetAsync(url);
        var keys = limited.Arr("columns").Select(c => c!.Str("key")).ToList();
        Assert.Contains("intermediary", keys);
        Assert.DoesNotContain("directProfit", keys);
        Assert.DoesNotContain("intermediaryProfit", keys);
        Assert.DoesNotContain("profit", keys);
    }

    [Fact]
    public async Task Channel_split_reports_direct_and_intermediary_revenue_separately()
    {
        var s = await CreateAsync();
        var before = await s.Admin.GetAsync("/api/intermediaries/channel-split");
        await s.Portal.PostAsync("/api/portal/sales", new
        {
            clientRequestId = Guid.NewGuid().ToString(),
            lines = new[] { new { productVariantId = s.VariantId, quantity = 2m, endUnitPrice = 600m } },
        });
        var after = await s.Admin.GetAsync("/api/intermediaries/channel-split");

        Assert.Equal(900m, after.Dec("intermediaryRevenue") - before.Dec("intermediaryRevenue"));
        Assert.Equal(before.Dec("directRevenue"), after.Dec("directRevenue"));
        Assert.Equal(900m, after.Dec("totalRevenue") - before.Dec("totalRevenue")); // 1.200 son müşteri cirosu ana işletmeye girmez
        Assert.Equal(1200m, after.Dec("intermediaryEndTurnover") - before.Dec("intermediaryEndTurnover"));

        var report = await s.Portal.GetAsync("/api/portal/report?groupBy=month");
        Assert.Equal(1200m, report["total"].Dec("endTurnover"));
        Assert.Equal(300m, report["total"].Dec("intermediaryMargin"));
    }
}
