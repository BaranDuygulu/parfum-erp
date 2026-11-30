using System.Net;
using Microsoft.Data.SqlClient;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// 2.0 POS revizyonu: satışta fiyat değiştirme (referans fiyat + denetim kaydı), harf içeren barkodla bulma ve
/// ters kayıtlı satış iptali (stok, kasa, cari geri döner; satış silinmez).
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class PosRevisionTests(ErpFactory factory)
{
    [Fact]
    public async Task Cashier_can_change_the_price_and_the_change_is_recorded_with_the_reference_price()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Fiyat Değişimi"), retailPrice: 350m);
        await TestData.OpeningStockAsync(admin, store, variant, 3m, 250m);

        var cashier = await factory.CashierAsync();
        var result = await cashier.PostAsync("/api/pos/sales", new
        {
            warehouseId = store,
            lines = new[] { new { productVariantId = variant, quantity = 1m, unitPrice = (decimal?)300m, discountPercent = 0m } },
            payments = new[] { new { method = "Cash", amount = 300m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });

        var sale = result["sale"]!;
        var line = sale.Arr("items").Single()!;
        Assert.Equal(300m, line.Dec("unitPrice"));
        Assert.Equal(350m, line.Dec("referencePrice"));
        Assert.Equal("Elle girilen fiyat", line.Str("priceSource"));
        Assert.Equal(300m, sale.Dec("grandTotal"));

        var (user, description) = await AuditAsync(sale.Int("id"), "fiyat değiştirildi");
        Assert.Equal("Kasiyer Elif Yılmaz", user);
        Assert.Contains("350,00", description);
        Assert.Contains("300,00", description);
    }

    [Fact]
    public async Task Barcodes_with_letters_are_found_exactly()
    {
        var admin = await factory.AdminAsync();
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Harfli Barkod"));
        var code = "AP-" + Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
        await admin.PostAsync($"/api/variants/{variant}/barcodes", new { code, multiplier = 1, description = "eski barkod" });

        var cashier = await factory.CashierAsync();
        var found = await cashier.GetAsync($"/api/variants/barcode/{code}");
        Assert.Equal(variant, found["variant"].Int("id"));
    }

    [Fact]
    public async Task Cancelling_a_sale_reverses_stock_cash_and_customer_account_without_deleting_it()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("İptal"), retailPrice: 600m);
        await TestData.OpeningStockAsync(admin, store, variant, 5m, 250m);
        var customer = await admin.PostAsync("/api/customers", new
        {
            type = "Retail", firstName = "İptal", lastName = TestData.Unique("Müşteri"), phone = "05550000000", paymentTermDays = 30, creditLimit = 0m,
        });
        var customerId = customer.Int("id");
        var cashBefore = await ScalarAsync<decimal>("SELECT SUM(Balance) FROM CashAccounts");

        // 2 adet = 1.200 TL: 500 nakit + 700 açık hesap
        var cashier = await factory.CashierAsync();
        var result = await cashier.PostAsync("/api/pos/sales", new
        {
            warehouseId = store,
            customerId,
            lines = new[] { new { productVariantId = variant, quantity = 2m, unitPrice = (decimal?)null, discountPercent = 0m } },
            payments = new object[] { new { method = "Cash", amount = 500m }, new { method = "OnAccount", amount = 700m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });
        var saleId = result["sale"].Int("id");
        Assert.Equal(3m, await TestData.VariantStockAsync(admin, variant, store));
        Assert.Equal(700m, (await admin.GetAsync($"/api/customers/{customerId}"))["analytics"].Dec("balance"));

        // Kasiyer iptal edemez (yetki yalnız yönetici / muhasebe)
        var (forbidden, _) = await cashier.SendRawAsync(HttpMethod.Post, $"/api/sales/{saleId}/cancel", new { reason = "deneme" });
        Assert.Equal(HttpStatusCode.Forbidden, forbidden);

        var (noReason, noReasonBody) = await admin.SendRawAsync(HttpMethod.Post, $"/api/sales/{saleId}/cancel", new { reason = "" });
        Assert.Equal(HttpStatusCode.BadRequest, noReason);

        var cancelled = await admin.PostAsync($"/api/sales/{saleId}/cancel", new { reason = "Yanlış ürün okutuldu" });

        Assert.Equal("Cancelled", cancelled.Str("status"));
        Assert.Equal(5m, await TestData.VariantStockAsync(admin, variant, store));
        Assert.Equal(0m, (await admin.GetAsync($"/api/customers/{customerId}"))["analytics"].Dec("balance"));
        Assert.Equal(cashBefore, await ScalarAsync<decimal>("SELECT SUM(Balance) FROM CashAccounts"));
        Assert.Equal(1, await ScalarAsync<int>("SELECT COUNT(*) FROM Sales WHERE Id = @id", ("@id", saleId))); // silinmedi
        var (_, audit) = await AuditAsync(saleId, "iptal edildi");
        Assert.Contains("Yanlış ürün okutuldu", audit);

        var (again, againBody) = await admin.SendRawAsync(HttpMethod.Post, $"/api/sales/{saleId}/cancel", new { reason = "ikinci kez" });
        Assert.Equal(HttpStatusCode.BadRequest, again);
        Assert.Equal("already_cancelled", againBody.Str("code"));

        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Returned_sales_cannot_be_cancelled()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("İadeli"));
        await TestData.OpeningStockAsync(admin, store, variant, 2m, 250m);
        var sale = (await admin.PostAsync("/api/pos/sales", TestData.PosSale(store, variant, 2m, 1200m, Guid.NewGuid().ToString())))["sale"]!;
        var itemId = sale.Arr("items")[0]!.Int("id");
        await admin.PostAsync("/api/returns", new
        {
            saleId = sale.Int("id"), reason = "Müşteri vazgeçti", refundMethod = "Cash",
            lines = new[] { new { saleItemId = itemId, quantity = 1m, condition = "Resellable" } },
        });

        var (status, body) = await admin.SendRawAsync(HttpMethod.Post, $"/api/sales/{sale.Int("id")}/cancel", new { reason = "deneme" });

        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("cancel_not_allowed", body.Str("code"));
    }

    private static async Task<(string? User, string Description)> AuditAsync(int saleId, string contains)
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT TOP 1 UserName, Description FROM AuditLogs WHERE EntityType = 'Sale' AND EntityId = @id AND Description LIKE @like ORDER BY Id DESC";
        command.Parameters.AddWithValue("@id", saleId.ToString());
        command.Parameters.AddWithValue("@like", "%" + contains + "%");
        await using var reader = await command.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync(), $"Denetim kaydı bulunamadı: {contains}");
        return (reader.IsDBNull(0) ? null : reader.GetString(0), reader.GetString(1));
    }

    private static async Task<T> ScalarAsync<T>(string sql, params (string Name, object Value)[] parameters)
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }

        return (T)Convert.ChangeType((await command.ExecuteScalarAsync())!, typeof(T));
    }
}
