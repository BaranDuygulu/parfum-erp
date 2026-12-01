using System.Net;
using System.Text.Json.Nodes;
using ParfumErp.Application.Abstractions;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Kart POS altyapısı. Varsayılan (cihaz bağlı değil) manuel onay modu ve bir terminal adaptörü bağlandığında izlenecek kurallar.
/// Terminal testi sahte bir adaptörle (<see cref="TestCardTerminal"/>) yapılır; hiçbir gerçek banka/cihaz bağlantısı yoktur.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class CardPaymentTests(ErpFactory factory)
{
    private async Task<(int Store, int Variant)> ProductAsync(string name, decimal price, decimal stock = 5m)
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique(name), retailPrice: price);
        await TestData.OpeningStockAsync(admin, store, variant, stock, 100m);
        return (store, variant);
    }

    private static object Sale(int store, int variant, params object[] payments) => new
    {
        warehouseId = store,
        lines = new[] { new { productVariantId = variant, quantity = 1m, unitPrice = (decimal?)null, discountPercent = 0m } },
        payments,
        clientRequestId = Guid.NewGuid().ToString(),
    };

    private static async Task<JsonNode> TransactionOfSaleAsync(ApiClient api, int saleId) =>
        (await api.GetAsync("/api/card-payments")).AsArray().First(t => t!["saleId"]?.GetValue<int?>() == saleId)!;

    [Fact]
    public async Task Default_terminal_is_reported_as_not_connected_and_cannot_charge()
    {
        var cashier = await factory.CashierAsync();
        var status = await cashier.GetAsync("/api/card-payments/terminal");
        Assert.False(status["isConfigured"]!.GetValue<bool>());
        Assert.Equal("Manual", status.Str("mode"));

        var (code, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/card-payments/charge", new { amount = 100m, installments = 1 });
        Assert.Equal(HttpStatusCode.BadRequest, code);
        Assert.Equal("terminal_not_configured", body!.Str("code"));
    }

    [Fact]
    public async Task Card_payment_without_device_confirmation_is_rejected_and_nothing_is_written()
    {
        var (store, variant) = await ProductAsync("Kart Onaysız", 400m);
        var admin = await factory.AdminAsync();
        var cashier = await factory.CashierAsync();

        var (code, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/pos/sales",
            Sale(store, variant, new { method = "Card", amount = 400m }));

        Assert.Equal(HttpStatusCode.BadRequest, code);
        Assert.Equal("card_not_confirmed", body!.Str("code"));
        Assert.Equal(5m, await TestData.VariantStockAsync(admin, variant, store));
    }

    [Fact]
    public async Task Manually_confirmed_card_payment_is_recorded_and_cancel_makes_it_refund_pending()
    {
        var (store, variant) = await ProductAsync("Kart Manuel", 450m);
        var cashier = await factory.CashierAsync();
        var result = await cashier.PostAsync("/api/pos/sales",
            Sale(store, variant, new { method = "Cash", amount = 50m }, new { method = "Card", amount = 400m, reference = "SLIP-778899", cardConfirmed = true }));
        var saleId = result["sale"].Int("id");

        var admin = await factory.AdminAsync();
        var transaction = await TransactionOfSaleAsync(admin, saleId);
        Assert.Equal("ManuallyConfirmed", transaction.Str("status"));
        Assert.Equal("Manual", transaction.Str("mode"));
        Assert.Equal(400m, transaction.Dec("amount"));
        Assert.Equal("SLIP-778899", transaction.Str("authCode"));

        await admin.PostAsync($"/api/sales/{saleId}/cancel", new { reason = "Kart testi iptal" });
        transaction = await TransactionOfSaleAsync(admin, saleId);
        Assert.Equal("RefundPending", transaction.Str("status"));

        // Kasiyer iade işaretleyemez; yetkili kullanıcı iade slip numarasıyla işaretler.
        var (forbidden, _) = await cashier.SendRawAsync(HttpMethod.Post, $"/api/card-payments/{transaction.Int("id")}/refunded", new { reference = "IADE-1" });
        Assert.Equal(HttpStatusCode.Forbidden, forbidden);
        var refunded = await admin.PostAsync($"/api/card-payments/{transaction.Int("id")}/refunded", new { reference = "IADE-1" });
        Assert.Equal("Refunded", refunded.Str("status"));
        Assert.Equal("IADE-1", refunded.Str("refundReference"));

        var (again, _) = await admin.SendRawAsync(HttpMethod.Post, $"/api/card-payments/{transaction.Int("id")}/refunded", new { reference = "IADE-2" });
        Assert.Equal(HttpStatusCode.BadRequest, again);
        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Connected_terminal_sale_requires_an_approved_unused_transaction_with_the_same_amount()
    {
        var (store, variant) = await ProductAsync("Kart Terminal", 300m);
        var cashier = await factory.CashierAsync();
        using var _ = TestCardTerminal.Enable();

        // Reddedilen çekim satışta kullanılamaz.
        TestCardTerminal.SetOutcome(CardChargeOutcome.Declined);
        var declined = await cashier.PostAsync("/api/card-payments/charge", new { amount = 300m, installments = 1, clientRequestId = Guid.NewGuid().ToString() });
        Assert.Equal("Declined", declined.Str("status"));
        var (code, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/pos/sales",
            Sale(store, variant, new { method = "Card", amount = 300m, cardTransactionId = declined.Int("id") }));
        Assert.Equal(HttpStatusCode.BadRequest, code);
        Assert.Equal("card_not_approved", body!.Str("code"));

        // Onaylı çekim: aynı istek tekrar gelirse yeni çekim yapılmaz.
        TestCardTerminal.SetOutcome(CardChargeOutcome.Approved);
        var requestId = Guid.NewGuid().ToString();
        var approved = await cashier.PostAsync("/api/card-payments/charge", new { amount = 300m, installments = 1, clientRequestId = requestId });
        var repeated = await cashier.PostAsync("/api/card-payments/charge", new { amount = 300m, installments = 1, clientRequestId = requestId });
        Assert.Equal("Approved", approved.Str("status"));
        Assert.Equal(approved.Int("id"), repeated.Int("id"));

        // Tutar uyuşmazlığı reddedilir.
        (code, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/pos/sales",
            Sale(store, variant, new { method = "Cash", amount = 10m }, new { method = "Card", amount = 290m, cardTransactionId = approved.Int("id") }));
        Assert.Equal("card_amount_mismatch", body!.Str("code"));

        var sale = await cashier.PostAsync("/api/pos/sales", Sale(store, variant, new { method = "Card", amount = 300m, cardTransactionId = approved.Int("id") }));
        var saleId = sale["sale"].Int("id");

        // Aynı işlem ikinci satışta kullanılamaz.
        (code, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/pos/sales",
            Sale(store, variant, new { method = "Card", amount = 300m, cardTransactionId = approved.Int("id") }));
        Assert.Equal("card_not_approved", body!.Str("code"));

        // İptalde terminal iadeyi destekliyorsa iade otomatik yapılır.
        var admin = await factory.AdminAsync();
        await admin.PostAsync($"/api/sales/{saleId}/cancel", new { reason = "Terminal iade testi" });
        var transaction = await TransactionOfSaleAsync(admin, saleId);
        Assert.Equal("Refunded", transaction.Str("status"));
        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Refund_to_card_on_return_is_tracked_as_refund_pending()
    {
        var (store, variant) = await ProductAsync("Kart İade", 250m);
        var cashier = await factory.CashierAsync();
        var sale = await cashier.PostAsync("/api/pos/sales", Sale(store, variant, new { method = "Card", amount = 250m, cardConfirmed = true }));
        var saleId = sale["sale"].Int("id");
        var itemId = sale["sale"]!.Arr("items")[0].Int("id");

        await cashier.PostAsync("/api/returns", new
        {
            saleId,
            refundMethod = "Card",
            reason = "Beğenmedi",
            lines = new[] { new { saleItemId = itemId, quantity = 1m, condition = "Resellable" } },
        });

        var admin = await factory.AdminAsync();
        var list = (await admin.GetAsync("/api/card-payments?status=RefundPending")).AsArray();
        Assert.Contains(list, t => t!["saleId"]?.GetValue<int?>() == saleId && t.Dec("amount") == 250m);
    }
}
