using System.Net;
using System.Text.Json.Nodes;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Aracılı satış — iki adım (v2.0):
/// 1) Ana işletme (Satıcı 1) ürünü aracıya (Satıcı 2) satar; fiyat ELLE girilir, stok burada bir kez düşer, aracının carisine borç yazılır.
/// 2) Aracı elindeki üründen kendi müşterisine (Satıcı 3) satar; fiyat ELLE girilir, ana işletmenin stoğu/cirosu/carisi değişmez.
/// Kabul örneği: maliyet 250 · referans 350 · Satıcı 1 → Satıcı 2: 450 (KDV hariç) · Satıcı 2 → Satıcı 3: 600.
/// Beklenen: ana işletme cirosu 450, brüt kârı 200, stok yalnız 1. adımda 1 azalır; aracı cirosu 600, fiyat farkı 150 (ana işletmeye eklenmez).
/// Aracının borcu KDV dahil genel toplamdır (450 + %20 = 540).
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
            paymentTermDays = 30, creditLimit = 0m, loginEmail = email, loginPassword = "Gecici1234",
        });
        return new Setup(admin, await PortalClientAsync(email, "Gecici1234"), created.Int("id"), created.Int("customerId"), variant, main);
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

    /// <summary>1. adım: Satıcı 1 → Satıcı 2, elle girilen birim fiyatla.</summary>
    private static Task<JsonNode> SellToIntermediaryAsync(Setup s, decimal quantity, decimal unitPrice, bool pricesIncludeVat = false,
        string? requestId = null) =>
        s.Admin.PostAsync($"/api/intermediaries/{s.IntermediaryId}/purchases", new
        {
            clientRequestId = requestId ?? Guid.NewGuid().ToString("N"),
            pricesIncludeVat,
            lines = new[] { new { productVariantId = s.VariantId, quantity, unitPrice } },
        });

    private static object EndSale(int variant, decimal quantity, decimal price, string? requestId = null, int? customerId = null, object? collection = null) => new
    {
        clientRequestId = requestId ?? Guid.NewGuid().ToString(),
        customerId,
        lines = new[] { new { productVariantId = variant, quantity, endUnitPrice = price } },
        collection,
    };

    private static async Task<int> MainSalesCountAsync(Setup s) =>
        (await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}")).Arr("recentPurchases").Count;

    [Fact]
    public async Task Acceptance_two_step_sale_keeps_the_sellers_finances_separate_and_stock_drops_once()
    {
        var s = await CreateAsync(stock: 5m);

        // ---- 1. adım: Satıcı 1 → Satıcı 2, fiyat elle 450 (KDV hariç) ----
        var purchaseRequest = Guid.NewGuid().ToString("N");
        var main = await SellToIntermediaryAsync(s, 1m, 450m, requestId: purchaseRequest);
        Assert.Equal("Wholesale", main.Str("channel"));
        Assert.Equal(450m, main.Dec("netTotal"));
        Assert.Equal(540m, main.Dec("grandTotal"));
        Assert.Equal(200m, main.Dec("grossProfit")); // 450 − 250 maliyet
        Assert.Equal("Aracıya elle girilen fiyat", main.Arr("items")[0].Str("priceSource"));
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse)); // stok BURADA düşer

        // Aynı istek tekrar gelirse yeni belge yok, stok tekrar düşmez
        var repeated = await SellToIntermediaryAsync(s, 1m, 450m, requestId: purchaseRequest);
        Assert.Equal(main.Int("id"), repeated.Int("id"));
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));

        var detail = await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}");
        var holding = detail.Arr("holdings").Single()!;
        Assert.Equal(1m, holding.Dec("onHand"));
        Assert.Equal(450m, holding.Dec("averagePurchasePrice"));
        Assert.Equal(540m, detail.Dec("balance"));

        // ---- 2. adım: Satıcı 2 → Satıcı 3, fiyat elle 600 ----
        var customer = await s.Portal.PostAsync("/api/portal/customers", new { name = "Son Müşteri", phone = "05000000000" });
        var endRequest = Guid.NewGuid().ToString();
        var sale = await s.Portal.PostAsync("/api/portal/sales",
            EndSale(s.VariantId, 1m, 600m, endRequest, customer.Int("id"), new { amount = 600m, method = "Cash" }));
        Assert.Equal(600m, sale.Dec("endTotal"));
        Assert.Equal(450m, sale.Dec("purchaseTotal"));
        Assert.Equal(150m, sale.Dec("margin"));
        Assert.Null(sale["mainSaleId"]?.GetValue<int?>()); // ana işletme belgesi OLUŞMAZ
        var line = sale.Arr("lines").Single()!;
        Assert.Equal(350m, line.Dec("referencePrice"));
        Assert.Equal(450m, line.Dec("purchaseUnitPrice"));

        // Ana işletme: stok tekrar düşmedi, yeni satış belgesi yok, ciro/kâr/borç aynı
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        Assert.Equal(1, await MainSalesCountAsync(s));
        detail = await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}");
        Assert.Equal(450m, detail["thisMonth"].Dec("mainRevenue"));
        Assert.Equal(200m, detail.Dec("thisMonthMainProfit"));
        Assert.Equal(600m, detail["thisMonth"].Dec("endTurnover"));
        Assert.Equal(540m, detail.Dec("balance")); // son müşteri tahsilatı aracının ana işletmeye borcunu düşürmez
        Assert.Equal(0m, detail.Arr("holdings").Single()!.Dec("onHand"));

        // Aracının kendi özeti
        var summary = await s.Portal.GetAsync("/api/portal/summary");
        Assert.Equal(540m, summary.Dec("debtToMain"));
        Assert.Equal(600m, summary["today"].Dec("endTurnover"));
        Assert.Equal(150m, summary["today"].Dec("intermediaryMargin"));
        Assert.Equal(600m, summary["today"].Dec("intermediaryCollections"));

        // Aynı bildirim tekrar gelirse yeni satış yok
        var again = await s.Portal.PostAsync("/api/portal/sales", EndSale(s.VariantId, 1m, 600m, endRequest, customer.Int("id")));
        Assert.Equal(sale.Int("id"), again.Int("id"));
        Assert.Single((await s.Portal.GetAsync("/api/portal/sales")).AsArray());

        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Intermediary_cannot_sell_more_than_it_bought_and_nothing_is_written()
    {
        var s = await CreateAsync(stock: 5m);
        // Hiç almadan satış: reddedilir
        var (none, noneBody) = await s.Portal.SendRawAsync(HttpMethod.Post, "/api/portal/sales", EndSale(s.VariantId, 1m, 600m));
        Assert.Equal(HttpStatusCode.BadRequest, none);
        Assert.Equal("intermediary_stock", noneBody.Str("code"));

        await SellToIntermediaryAsync(s, 1m, 450m);
        var (status, body) = await s.Portal.SendRawAsync(HttpMethod.Post, "/api/portal/sales", EndSale(s.VariantId, 2m, 600m));
        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("intermediary_stock", body.Str("code"));
        Assert.Empty((await s.Portal.GetAsync("/api/portal/sales")).AsArray());
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));

        // Ana işletme stoğundan fazlası aracıya satılamaz (stok kontrolü 1. adımda)
        var (over, overBody) = await s.Admin.SendRawAsync(HttpMethod.Post, $"/api/intermediaries/{s.IntermediaryId}/purchases", new
        {
            clientRequestId = Guid.NewGuid().ToString("N"), pricesIncludeVat = false,
            lines = new[] { new { productVariantId = s.VariantId, quantity = 10m, unitPrice = 450m } },
        });
        Assert.Equal(HttpStatusCode.Conflict, over);
        Assert.Equal("insufficient_stock", overBody.Str("code"));
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
    }

    [Fact]
    public async Task Manual_price_can_be_entered_vat_inclusive()
    {
        var s = await CreateAsync(stock: 3m);
        var main = await SellToIntermediaryAsync(s, 1m, 540m, pricesIncludeVat: true);
        Assert.Equal(450m, main.Dec("netTotal"));
        Assert.Equal(540m, main.Dec("grandTotal"));
        Assert.True(main["pricesIncludeVat"]!.GetValue<bool>());
        var holding = (await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}")).Arr("holdings").Single()!;
        Assert.Equal(450m, holding.Dec("averagePurchasePrice")); // aracının alış maliyeti KDV hariç izlenir
    }

    [Fact]
    public async Task Intermediary_never_sees_main_business_cost_profit_or_other_records()
    {
        var s = await CreateAsync();
        await SellToIntermediaryAsync(s, 2m, 450m);
        var all = (await s.Portal.GetAsync("/api/portal/products")).AsArray();
        var mine = all.Single(p => p!.Int("productVariantId") == s.VariantId)!;
        Assert.Equal(450m, mine.Dec("purchasePrice")); // kendi alış fiyatı
        Assert.Equal(2m, mine.Dec("available"));       // elindeki stok (ana işletme deposu değil)
        Assert.Equal(350m, mine.Dec("referencePrice"));
        Assert.DoesNotContain("cost", mine.ToJsonString(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("profit", (await s.Portal.GetAsync("/api/portal/summary")).ToJsonString(), StringComparison.OrdinalIgnoreCase);

        foreach (var path in new[] { "/api/sales", "/api/customers", "/api/cash/accounts", "/api/intermediaries", "/api/reports", "/api/dashboard",
                     "/api/variants", "/api/stock" })
        {
            var (status, _) = await s.Portal.SendRawAsync(HttpMethod.Get, path);
            Assert.Equal(HttpStatusCode.Forbidden, status);
        }

        var (purchase, _) = await s.Portal.SendRawAsync(HttpMethod.Post, $"/api/intermediaries/{s.IntermediaryId}/purchases", new
        {
            clientRequestId = "x", lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, unitPrice = 1m } },
        });
        Assert.Equal(HttpStatusCode.Forbidden, purchase); // aracı kendine fiyat belirleyemez

        // Başka aracının müşterisine satış yazılamaz
        var other = await CreateAsync();
        var otherCustomer = await other.Portal.PostAsync("/api/portal/customers", new { name = "Başkasının Müşterisi" });
        var (notFound, _) = await s.Portal.SendRawAsync(HttpMethod.Post, "/api/portal/sales", EndSale(s.VariantId, 1m, 600m, customerId: otherCustomer.Int("id")));
        Assert.Equal(HttpStatusCode.NotFound, notFound);
        Assert.Empty((await s.Portal.GetAsync("/api/portal/customers")).AsArray());
    }

    [Fact]
    public async Task Admin_can_record_the_intermediarys_own_sale_on_its_behalf()
    {
        var s = await CreateAsync();
        await SellToIntermediaryAsync(s, 2m, 450m);
        var sale = await s.Admin.PostAsync($"/api/intermediaries/{s.IntermediaryId}/end-sales", EndSale(s.VariantId, 1m, 650m));
        Assert.Equal(650m, sale.Dec("endTotal"));
        Assert.Equal(200m, sale.Dec("margin"));
        Assert.Single((await s.Portal.GetAsync("/api/portal/sales")).AsArray()); // aracı kendi geçmişinde görür
        Assert.Equal(1, await MainSalesCountAsync(s));
    }

    [Fact]
    public async Task Channel_split_report_counts_only_the_sale_to_the_intermediary_as_main_revenue()
    {
        var s = await CreateAsync();
        static decimal Total(JsonNode table, string key) => table["totals"]?[key]?.GetValue<decimal>() ?? 0m;
        const string url = "/api/reports/channel-split?preset=Today";
        var before = await s.Admin.GetAsync(url);

        await SellToIntermediaryAsync(s, 1m, 450m);
        var afterStep1 = await s.Admin.GetAsync(url);
        await s.Portal.PostAsync("/api/portal/sales", EndSale(s.VariantId, 1m, 600m));
        var (_, store) = await TestData.WarehousesAsync(s.Admin);
        var (_, retailVariant) = await TestData.CreateProductAsync(s.Admin, TestData.Unique("Doğrudan"), retailPrice: 120m);
        await TestData.OpeningStockAsync(s.Admin, store, retailVariant, 2m, 50m);
        await s.Admin.PostAsync("/api/pos/sales", new
        {
            lines = new[] { new { productVariantId = retailVariant, quantity = 1m, unitPrice = (decimal?)null, discountPercent = 0m } },
            payments = new[] { new { method = "Cash", amount = 120m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });
        var after = await s.Admin.GetAsync(url);

        Assert.Equal(450m, Total(afterStep1, "intermediary") - Total(before, "intermediary"));
        Assert.Equal(450m, Total(after, "intermediary") - Total(before, "intermediary")); // 2. adım ana işletme cirosuna eklenmez
        Assert.Equal(100m, Total(after, "directRetail") - Total(before, "directRetail")); // 120 KDV dahil = 100 net
        Assert.Equal(550m, Total(after, "net") - Total(before, "net"));
        Assert.Equal(600m, Total(after, "endTurnover") - Total(before, "endTurnover"));
        Assert.Equal(200m, Total(after, "intermediaryProfit") - Total(before, "intermediaryProfit"));

        // Maliyet yetkisi olmayan kullanıcı kâr sütunlarını görmez.
        var warehouse = await factory.WarehouseAsync();
        var keys = (await warehouse.GetAsync(url)).Arr("columns").Select(c => c!.Str("key")).ToList();
        Assert.Contains("intermediary", keys);
        Assert.DoesNotContain("directProfit", keys);
        Assert.DoesNotContain("intermediaryProfit", keys);
        Assert.DoesNotContain("profit", keys);
    }

    [Fact]
    public async Task Channel_split_and_intermediary_report_keep_end_turnover_separate()
    {
        var s = await CreateAsync();
        var before = await s.Admin.GetAsync("/api/intermediaries/channel-split");
        await SellToIntermediaryAsync(s, 2m, 450m);
        await s.Portal.PostAsync("/api/portal/sales", EndSale(s.VariantId, 2m, 600m));
        var after = await s.Admin.GetAsync("/api/intermediaries/channel-split");

        Assert.Equal(900m, after.Dec("intermediaryRevenue") - before.Dec("intermediaryRevenue"));
        Assert.Equal(before.Dec("directRevenue"), after.Dec("directRevenue"));
        Assert.Equal(900m, after.Dec("totalRevenue") - before.Dec("totalRevenue")); // 1.200 son müşteri cirosu ana işletmeye girmez
        Assert.Equal(1200m, after.Dec("intermediaryEndTurnover") - before.Dec("intermediaryEndTurnover"));

        var report = await s.Portal.GetAsync("/api/portal/report?groupBy=month");
        Assert.Equal(1200m, report["total"].Dec("endTurnover"));
        Assert.Equal(300m, report["total"].Dec("intermediaryMargin"));
        Assert.Equal(900m, report["total"].Dec("mainRevenue")); // aracının ana işletmeden alışı
    }

    [Fact]
    public async Task Vat_inclusive_end_price_is_split_and_margin_uses_the_net_amount()
    {
        var s = await CreateAsync();
        await SellToIntermediaryAsync(s, 1m, 450m);
        // Aracı son müşteriye KDV DAHİL 720 TL'ye satar → net 600, KDV 120; fiyat farkı net tutardan: 600 − 450 = 150
        var sale = await s.Portal.PostAsync("/api/portal/sales", new
        {
            clientRequestId = Guid.NewGuid().ToString(), pricesIncludeVat = true,
            lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, endUnitPrice = 720m } },
        });
        Assert.True(sale["pricesIncludeVat"]!.GetValue<bool>());
        Assert.Equal(600m, sale.Dec("endTotal"));
        Assert.Equal(120m, sale.Dec("endVatTotal"));
        Assert.Equal(720m, sale.Dec("endGrandTotal"));
        Assert.Equal(150m, sale.Dec("margin"));

        // KDV hariç 600 girilirse: net 600, KDV 120, genel toplam 720
        await SellToIntermediaryAsync(s, 1m, 450m);
        var excl = await s.Portal.PostAsync("/api/portal/sales", EndSale(s.VariantId, 1m, 600m));
        Assert.Equal(600m, excl.Dec("endTotal"));
        Assert.Equal(720m, excl.Dec("endGrandTotal"));
    }

    [Fact]
    public async Task Cancelling_an_end_sale_returns_goods_to_the_intermediary_and_reverses_its_collection_only()
    {
        var s = await CreateAsync();
        await SellToIntermediaryAsync(s, 1m, 450m);
        var sale = await s.Portal.PostAsync("/api/portal/sales", EndSale(s.VariantId, 1m, 600m, collection: new { amount = 600m, method = "Cash" }));
        Assert.Equal(0m, (await s.Portal.GetAsync("/api/portal/stock")).AsArray().Single()!.Dec("onHand"));

        var (noReason, _) = await s.Portal.SendRawAsync(HttpMethod.Post, $"/api/portal/sales/{sale.Int("id")}/cancel", new { reason = "" });
        Assert.Equal(HttpStatusCode.BadRequest, noReason);
        var cancelled = await s.Portal.PostAsync($"/api/portal/sales/{sale.Int("id")}/cancel", new { reason = "Müşteri vazgeçti" });
        Assert.Equal("Cancelled", cancelled.Str("status"));
        Assert.Equal("Müşteri vazgeçti", cancelled.Str("cancelReason"));
        var (again, _) = await s.Portal.SendRawAsync(HttpMethod.Post, $"/api/portal/sales/{sale.Int("id")}/cancel", new { reason = "tekrar" });
        Assert.Equal(HttpStatusCode.BadRequest, again);

        var stock = (await s.Portal.GetAsync("/api/portal/stock")).AsArray().Single()!;
        Assert.Equal(1m, stock.Dec("onHand"));
        Assert.Equal(1m, stock.Dec("available"));
        var summary = await s.Portal.GetAsync("/api/portal/summary");
        Assert.Equal(0m, summary["today"].Dec("endTurnover"));
        Assert.Equal(0m, summary["today"].Dec("intermediaryCollections")); // 600 tahsilat + (−600) iade
        Assert.Equal(540m, summary.Dec("debtToMain"));                    // ana işletmeye borç değişmez
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));

        var history = (await s.Portal.GetAsync($"/api/portal/stock/{s.VariantId}/history")).AsArray();
        Assert.Equal(["purchase", "endSale", "endSaleCancelled"], history.Select(h => h!.Str("kind")));
        Assert.Equal(1m, history.Last()!.Dec("balance"));
    }

    [Fact]
    public async Task Sale_to_intermediary_can_be_cancelled_or_returned_only_while_goods_are_still_with_the_intermediary()
    {
        var s = await CreateAsync(stock: 5m);
        var main = await SellToIntermediaryAsync(s, 2m, 450m);
        Assert.Equal(3m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        var endSale = await s.Portal.PostAsync("/api/portal/sales", EndSale(s.VariantId, 1m, 600m));

        // Aracı 1 adedi sattı: 2 adetlik belge iptal edilemez, 2 adet iade alınamaz
        var (cancelBlocked, cancelBody) = await s.Admin.SendRawAsync(HttpMethod.Post, $"/api/sales/{main.Int("id")}/cancel", new { reason = "Yanlış kayıt" });
        Assert.Equal(HttpStatusCode.BadRequest, cancelBlocked);
        Assert.Equal("intermediary_stock", cancelBody.Str("code"));
        var itemId = main.Arr("items")[0].Int("id");
        var (returnBlocked, _) = await s.Admin.SendRawAsync(HttpMethod.Post, "/api/returns", new
        {
            saleId = main.Int("id"), refundMethod = "OnAccount", reason = "İade",
            lines = new[] { new { saleItemId = itemId, quantity = 2m, condition = "Resellable" } },
        });
        Assert.Equal(HttpStatusCode.BadRequest, returnBlocked);

        // Elindeki 1 adedi ana işletmeye iade edebilir → merkez stok +1, aracının borcu 1 adet kadar azalır
        await s.Admin.PostAsync("/api/returns", new
        {
            saleId = main.Int("id"), refundMethod = "OnAccount", reason = "Aracı iade etti",
            lines = new[] { new { saleItemId = itemId, quantity = 1m, condition = "Resellable" } },
        });
        Assert.Equal(4m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        var detail = await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}");
        Assert.Equal(0m, detail.Arr("holdings").Single()!.Dec("onHand"));
        Assert.Equal(540m, detail.Dec("balance")); // 1.080 − 540 iade

        // Aracının satışı iptal edilince ürün eline döner; ardından ana işletmeye iade edilebilir
        await s.Admin.PostAsync($"/api/intermediaries/{s.IntermediaryId}/end-sales/{endSale.Int("id")}/cancel", new { reason = "Yanlış giriş" });
        await s.Admin.PostAsync("/api/returns", new
        {
            saleId = main.Int("id"), refundMethod = "OnAccount", reason = "Aracı iade etti",
            lines = new[] { new { saleItemId = itemId, quantity = 1m, condition = "Resellable" } },
        });
        Assert.Equal(5m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        Assert.Equal(0m, (await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}")).Dec("balance"));
        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Sale_to_intermediary_cancel_reverses_stock_and_debt_when_nothing_was_sold_on()
    {
        var s = await CreateAsync(stock: 5m);
        var main = await SellToIntermediaryAsync(s, 2m, 450m);
        var cancelled = await s.Admin.PostAsync($"/api/sales/{main.Int("id")}/cancel", new { reason = "Yanlış aracı seçildi" });
        Assert.Equal("Cancelled", cancelled.Str("status"));
        Assert.Equal(5m, await TestData.VariantStockAsync(s.Admin, s.VariantId, s.Warehouse));
        var detail = await s.Admin.GetAsync($"/api/intermediaries/{s.IntermediaryId}");
        Assert.Equal(0m, detail.Dec("balance"));
        Assert.Empty(detail.Arr("holdings")); // iptal edilen alış aracının elindeki stoğa sayılmaz
        Assert.Equal(0m, detail["thisMonth"].Dec("mainRevenue"));
        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Intermediary_sees_only_its_own_stock_and_history()
    {
        var s = await CreateAsync();
        var other = await CreateAsync();
        await SellToIntermediaryAsync(s, 2m, 450m);
        await SellToIntermediaryAsync(other, 1m, 470m);

        var mine = (await s.Portal.GetAsync("/api/portal/stock")).AsArray();
        Assert.Single(mine);
        Assert.Equal(s.VariantId, mine[0]!.Int("productVariantId"));
        Assert.Empty((await s.Portal.GetAsync($"/api/portal/stock/{other.VariantId}/history")).AsArray()); // başkasının ürün hareketi görünmez
        Assert.DoesNotContain("cost", mine.ToJsonString(), StringComparison.OrdinalIgnoreCase);

        // Aracı, başka aracının satışını iptal edemez
        var otherSale = await other.Portal.PostAsync("/api/portal/sales", EndSale(other.VariantId, 1m, 600m));
        var (status, _) = await s.Portal.SendRawAsync(HttpMethod.Post, $"/api/portal/sales/{otherSale.Int("id")}/cancel", new { reason = "deneme" });
        Assert.Equal(HttpStatusCode.NotFound, status);

        // Kasiyer yönetim uçlarını kullanamaz
        var cashier = await factory.CashierAsync();
        var (forbidden, _) = await cashier.SendRawAsync(HttpMethod.Post, $"/api/intermediaries/{s.IntermediaryId}/purchases", new
        {
            clientRequestId = "k1", lines = new[] { new { productVariantId = s.VariantId, quantity = 1m, unitPrice = 1m } },
        });
        Assert.Equal(HttpStatusCode.Forbidden, forbidden);
    }
}