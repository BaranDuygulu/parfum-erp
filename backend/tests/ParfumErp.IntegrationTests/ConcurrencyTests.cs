using System.Net;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Aynı anda gelen satışlarda stok asla eksiye düşmez, belge numaraları çakışmaz ve aynı istek iki kez işlenmez.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class ConcurrencyTests(ErpFactory factory)
{
    [Fact]
    public async Task Parallel_sales_never_oversell_and_get_unique_numbers()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Eşzamanlı"));
        await TestData.OpeningStockAsync(admin, store, variant, 20m, 50m);

        // 14 kasa aynı anda 2'şer adet satmaya çalışır: 20 adet stokla en fazla 10 satış başarılı olabilir.
        var cashiers = await Task.WhenAll(Enumerable.Range(0, 14).Select(_ => factory.CashierAsync()));
        var results = await Task.WhenAll(cashiers.Select(c =>
            c.SendRawAsync(HttpMethod.Post, "/api/pos/sales", TestData.PosSale(store, variant, 2m, 1200m, Guid.NewGuid().ToString()))));

        var succeeded = results.Where(r => r.Status == HttpStatusCode.OK).ToList();
        var failed = results.Where(r => r.Status != HttpStatusCode.OK).ToList();

        Assert.Equal(10, succeeded.Count);
        Assert.All(failed, f =>
        {
            Assert.Equal(HttpStatusCode.Conflict, f.Status);
            Assert.Equal("insufficient_stock", f.Body.Str("code"));
        });
        var numbers = succeeded.Select(s => s.Body!["sale"].Str("saleNo")).ToList();
        Assert.Equal(numbers.Count, numbers.Distinct().Count());
        Assert.Equal(0m, await TestData.VariantStockAsync(admin, variant, store));

        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Same_request_id_is_processed_only_once()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Tekrar"));
        await TestData.OpeningStockAsync(admin, store, variant, 5m, 50m);

        var cashier = await factory.CashierAsync();
        var requestId = Guid.NewGuid().ToString();
        var first = await cashier.PostAsync("/api/pos/sales", TestData.PosSale(store, variant, 1m, 600m, requestId));
        var second = await cashier.PostAsync("/api/pos/sales", TestData.PosSale(store, variant, 1m, 600m, requestId));

        Assert.Equal(first["sale"].Int("id"), second["sale"].Int("id"));
        Assert.Equal(4m, await TestData.VariantStockAsync(admin, variant, store));
    }

    [Fact]
    public async Task Insufficient_stock_is_rejected_with_shortage_details()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Az Stok"));
        await TestData.OpeningStockAsync(admin, store, variant, 1m, 50m);

        var cashier = await factory.CashierAsync();
        var (status, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/pos/sales", TestData.PosSale(store, variant, 3m, 1800m));

        Assert.Equal(HttpStatusCode.Conflict, status);
        Assert.Equal("insufficient_stock", body.Str("code"));
        var shortage = body.Arr("shortages")[0]!;
        Assert.Equal(3m, shortage.Dec("required"));
        Assert.Equal(1m, shortage.Dec("available"));
        Assert.Equal(1m, await TestData.VariantStockAsync(admin, variant, store)); // hiçbir şey düşmedi
    }

    [Fact]
    public async Task Short_payment_is_rejected_and_nothing_is_written()
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Eksik Ödeme"));
        await TestData.OpeningStockAsync(admin, store, variant, 3m, 50m);

        var cashier = await factory.CashierAsync();
        var (status, body) = await cashier.SendRawAsync(HttpMethod.Post, "/api/pos/sales", TestData.PosSale(store, variant, 1m, 100m));

        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("payment_short", body.Str("code"));
        Assert.Equal(3m, await TestData.VariantStockAsync(admin, variant, store));
    }
}
