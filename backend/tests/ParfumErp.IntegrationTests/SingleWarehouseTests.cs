using System.Net;
using Microsoft.Data.SqlClient;
using ParfumErp.Infrastructure.Persistence.Migrations;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Tek depo: depo yönetimi ve transfer kaldırıldı; stok girişi, çıkışı, satış, iade, fire, sayım ve toptan sevkiyat hep merkez depoda.
/// Ayrıca 2.0 öncesi çok depolu verinin "Tek depoya geçiş" betiğiyle kayıpsız birleştirildiği sınanır.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class SingleWarehouseTests(ErpFactory factory)
{
    private static async Task<T> ScalarAsync<T>(string sql, params (string Name, object Value)[] args)
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = new SqlCommand(sql, connection);
        foreach (var (name, value) in args)
        {
            command.Parameters.AddWithValue(name, value);
        }

        return (T)Convert.ChangeType((await command.ExecuteScalarAsync())!, typeof(T));
    }

    private static async Task ExecAsync(string sql, params (string Name, object Value)[] args)
    {
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        await using var command = new SqlCommand(sql, connection) { CommandTimeout = 300 };
        foreach (var (name, value) in args)
        {
            command.Parameters.AddWithValue(name, value);
        }

        await command.ExecuteNonQueryAsync();
    }

    private static Task<int> CentralAsync() =>
        ScalarAsync<int>("SELECT TOP 1 Id FROM Warehouses WHERE IsActive = 1 AND IsDeleted = 0 ORDER BY CASE WHEN [Type] = 'Main' THEN 0 ELSE 1 END, Id");

    [Fact]
    public async Task Warehouse_management_and_transfers_are_removed()
    {
        var admin = await factory.AdminAsync();
        var (list, _) = await admin.SendRawAsync(HttpMethod.Get, "/api/warehouses");
        Assert.Equal(HttpStatusCode.NotFound, list);
        var (create, _) = await admin.SendRawAsync(HttpMethod.Post, "/api/warehouses", new { code = "X", name = "Yeni depo", type = "Store", isActive = true });
        Assert.True(create is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed);

        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Transfer Yok"));
        var (transfer, _) = await admin.SendRawAsync(HttpMethod.Post, "/api/stock/documents",
            new { type = "Transfer", reason = "deneme", lines = new[] { new { productVariantId = variant, quantity = 1m } } });
        Assert.Equal(HttpStatusCode.BadRequest, transfer);
    }

    [Fact]
    public async Task Stock_in_out_sale_return_waste_count_and_shipment_all_use_the_central_warehouse()
    {
        var admin = await factory.AdminAsync();
        var central = await CentralAsync();
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Tek Depo Akış"), retailPrice: 120m, wholesalePrice: 80m, caseSize: 1);

        // Giriş: açılış fişi (depo seçilmez; istemci eski usul depo gönderse bile yok sayılır)
        await admin.PostAsync("/api/stock/documents", new
        {
            type = "Opening", warehouseId = 999999, reason = "Açılış",
            lines = new[] { new { productVariantId = variant, quantity = 20m, unitCost = 50m } },
        });
        Assert.Equal(20m, await TestData.VariantStockAsync(admin, variant, central));

        // Satış (POS) − 3 → 17
        var cashier = await factory.CashierAsync();
        var sale = await cashier.PostAsync("/api/pos/sales", new
        {
            warehouseId = 999999,
            lines = new[] { new { productVariantId = variant, quantity = 3m, unitPrice = (decimal?)null, discountPercent = 0m } },
            payments = new[] { new { method = "Cash", amount = 360m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });
        Assert.Equal(17m, await TestData.VariantStockAsync(admin, variant, central));

        // İade (sağlam) + 1 → 18
        var saleItemId = sale["sale"]!.Arr("items")[0].Int("id");
        await cashier.PostAsync("/api/returns", new
        {
            saleId = sale["sale"].Int("id"), refundMethod = "Cash", reason = "Vazgeçti",
            lines = new[] { new { saleItemId, quantity = 1m, condition = "Resellable" } },
        });
        Assert.Equal(18m, await TestData.VariantStockAsync(admin, variant, central));

        // Fire − 2 → 16, sayım eksiği − 1 → 15
        await admin.PostAsync("/api/stock/documents", new { type = "Waste", reason = "Kırık", lines = new[] { new { productVariantId = variant, quantity = 2m } } });
        await admin.PostAsync("/api/stock/documents", new { type = "Adjustment", reason = "Sayım", lines = new[] { new { productVariantId = variant, quantity = -1m } } });
        Assert.Equal(15m, await TestData.VariantStockAsync(admin, variant, central));

        // Toptan sipariş ve sevkiyat (asgari toptan miktarı 6) − 6 → 9
        var customer = await admin.PostAsync("/api/customers", new
        {
            type = "Wholesale", companyName = TestData.Unique("Tek Depo Bayi"), phone = "02120000000", paymentTermDays = 30, creditLimit = 0m,
        });
        var order = await admin.PostAsync("/api/wholesale-orders", new
        {
            customerId = customer.Int("id"), warehouseId = 999999, confirm = true,
            lines = new[] { new { productVariantId = variant, cases = (int?)null, quantity = 6m } },
        });
        await admin.PostAsync($"/api/wholesale-orders/{order.Int("id")}/ship", new { shippingCompany = (string?)null, trackingNumber = (string?)null, createShipment = false });
        Assert.Equal(9m, await TestData.VariantStockAsync(admin, variant, central));

        // Bu kalemin tüm hareketleri ve lotları merkez depoda
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM StockMovements WHERE ProductVariantId = @v AND WarehouseId <> @c", ("@v", variant), ("@c", central)));
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM StockLots WHERE ProductVariantId = @v AND WarehouseId <> @c", ("@v", variant), ("@c", central)));
        Assert.Equal(6, await ScalarAsync<int>("SELECT COUNT(*) FROM StockMovements WHERE ProductVariantId = @v", ("@v", variant)));
        await TestData.AssertDatabaseConsistentAsync();
    }

    [Fact]
    public async Task Unused_intermediary_warehouse_column_is_removed_and_transfer_archive_is_kept()
    {
        await factory.AdminAsync();
        // Kullanılmayan "aracı deposu" alanı kaldırıldı; eski transfer kayıtları için gereken alanlar (arşiv) duruyor.
        const string exists = "SELECT CASE WHEN COL_LENGTH(@t, @c) IS NULL THEN 0 ELSE 1 END";
        Assert.Equal(0, await ScalarAsync<int>(exists, ("@t", "Intermediaries"), ("@c", "WarehouseId")));
        Assert.Equal(1, await ScalarAsync<int>(exists, ("@t", "StockDocuments"), ("@c", "TargetWarehouseId")));
        Assert.Equal(1, await ScalarAsync<int>(exists, ("@t", "StockMovements"), ("@c", "WarehouseId")));
    }

    [Fact]
    public async Task Legacy_multi_warehouse_stock_is_merged_into_the_central_warehouse_without_losing_anything()
    {
        var admin = await factory.AdminAsync();
        var central = await CentralAsync();
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique("Eski Mağaza Stoğu"), retailPrice: 100m);
        await TestData.OpeningStockAsync(admin, central, variant, 2m, 40m);

        // 2.0 öncesi durum: ikinci depoda (mağaza) 7 adet dolu lot + boşalmış bir lot, tutarlı bakiye ve hareketle.
        var code = "ESK" + Guid.NewGuid().ToString("N")[..5].ToUpperInvariant();
        var store = await ScalarAsync<int>(
            "INSERT INTO Warehouses (Code, Name, [Type], IsActive, IsDeleted, CreatedAt) OUTPUT INSERTED.Id VALUES (@code, N'Eski Mağaza', 'Store', 1, 0, SYSUTCDATETIME())",
            ("@code", code));
        await ExecAsync("""
            DECLARE @lot int;
            INSERT INTO StockLots (WarehouseId, ProductVariantId, LotNo, ReceivedAt, UnitCost, InitialQuantity, RemainingQuantity)
            VALUES (@w, @v, 'ESKI-LOT-1', SYSUTCDATETIME(), 45, 7, 7);
            SET @lot = SCOPE_IDENTITY();
            INSERT INTO StockLots (WarehouseId, ProductVariantId, LotNo, ReceivedAt, UnitCost, InitialQuantity, RemainingQuantity)
            VALUES (@w, @v, 'ESKI-LOT-0', SYSUTCDATETIME(), 45, 3, 0);
            INSERT INTO Stock (WarehouseId, ProductVariantId, Quantity, UpdatedAt) VALUES (@w, @v, 7, SYSUTCDATETIME());
            INSERT INTO StockMovements (CreatedAt, WarehouseId, ProductVariantId, StockLotId, [Type], Quantity, QuantityBefore, QuantityAfter, UnitCost, TotalCost, SourceType)
            VALUES (SYSUTCDATETIME(), @w, @v, @lot, 'TransferIn', 7, 0, 7, 45, 315, 'TestLegacy');
            """, ("@w", store), ("@v", variant));
        await TestData.AssertDatabaseConsistentAsync();

        await ExecAsync(SingleWarehouse.MergeSql);

        Assert.False(await ScalarAsync<bool>("SELECT IsActive FROM Warehouses WHERE Id = @w", ("@w", store)));
        Assert.Equal(1, await ScalarAsync<int>("SELECT COUNT(*) FROM Warehouses WHERE Id = @w", ("@w", store))); // silinmedi
        Assert.Equal(0m, await ScalarAsync<decimal>("SELECT Quantity FROM Stock WHERE WarehouseId = @w AND ProductVariantId = @v", ("@w", store), ("@v", variant)));
        Assert.Equal(9m, await TestData.VariantStockAsync(admin, variant, central));
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM StockLots WHERE WarehouseId = @w", ("@w", store)));
        Assert.Equal(2, await ScalarAsync<int>(
            "SELECT COUNT(*) FROM StockMovements WHERE ProductVariantId = @v AND SourceType = 'SingleWarehouseMigration'", ("@v", variant)));
        Assert.Equal(1, await ScalarAsync<int>("SELECT COUNT(*) FROM StockMovements WHERE ProductVariantId = @v AND SourceType = 'TestLegacy'", ("@v", variant)));
        await TestData.AssertDatabaseConsistentAsync();

        // Tekrar çalıştırmak bir şey değiştirmez.
        await ExecAsync(SingleWarehouse.MergeSql);
        Assert.Equal(2, await ScalarAsync<int>(
            "SELECT COUNT(*) FROM StockMovements WHERE ProductVariantId = @v AND SourceType = 'SingleWarehouseMigration'", ("@v", variant)));

        // Taşınan lot satılabilir: 9 adetin tamamı tek satışta (iki lottan FEFO).
        var cashier = await factory.CashierAsync();
        await cashier.PostAsync("/api/pos/sales", new
        {
            lines = new[] { new { productVariantId = variant, quantity = 9m, unitPrice = (decimal?)null, discountPercent = 0m } },
            payments = new[] { new { method = "Cash", amount = 900m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });
        Assert.Equal(0m, await TestData.VariantStockAsync(admin, variant, central));
        await TestData.AssertDatabaseConsistentAsync();
    }
}
