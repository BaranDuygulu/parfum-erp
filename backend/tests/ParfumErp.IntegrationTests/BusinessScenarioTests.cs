using System.Text.RegularExpressions;
using ParfumErp.Application.Features.Catalog;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Materials;
using ParfumErp.Application.Features.Parties;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Production;
using ParfumErp.Application.Features.Purchasing;
using ParfumErp.Application.Features.Recipes;
using ParfumErp.Application.Features.Sales;
using ParfumErp.Application.Features.Wholesale;
using ParfumErp.Domain.Enums;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Görevde istenen uçtan uca öz-test senaryosu (tek merkez depo): hammadde → satın alma → reçete/maliyet → üretim/parti →
/// perakende satış → toptan kademe fiyatı → sevk → cari → tahsilat → iade → rapor. Her adımın sonucunu doğrular.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class BusinessScenarioTests(ErpFactory factory)
{
    [Fact]
    public async Task Full_business_flow_from_raw_material_to_profit_report()
    {
        // 1) Yönetici girişi
        var api = await factory.AdminAsync();
        var me = await api.GetAsync("/api/auth/me");
        Assert.Contains("costs.view", me.Arr("permissions").Select(p => p!.GetValue<string>()));
        var (main, store) = await TestData.WarehousesAsync(api);

        // 2) Tedarikçi
        var supplier = await api.PostAsync("/api/suppliers", new SupplierInput(TestData.Unique("Esans Tedarik"), "Ali Veli", "02125550000",
            "tedarik@example.com", null, "İstanbul", null, null, 30, null));
        var supplierId = supplier.Int("id");

        // 3) Hammadde ve ambalaj kartları
        async Task<int> Material(string name, MaterialKind kind, MaterialType type, UnitOfMeasure unit, int? shelfLife = null) =>
            (await api.PostAsync("/api/materials", new MaterialInput(null, TestData.Unique(name), kind, type, unit, null, 10m, null, shelfLife,
                supplierId, null))).Int("id");

        var essence = await Material("Esans", MaterialKind.Raw, MaterialType.Essence, UnitOfMeasure.Milliliter, 730);
        var alcohol = await Material("Alkol", MaterialKind.Raw, MaterialType.Alcohol, UnitOfMeasure.Liter, 1095);
        var bottle = await Material("Şişe 50 ml", MaterialKind.Packaging, MaterialType.Bottle, UnitOfMeasure.Piece);
        var pump = await Material("Pompa", MaterialKind.Packaging, MaterialType.Pump, UnitOfMeasure.Piece);
        var box = await Material("Kutu", MaterialKind.Packaging, MaterialType.Box, UnitOfMeasure.Piece);

        // 4) Siparişsiz mal kabul (fatura) → stok girişi + tedarikçi borcu
        var receipt = await api.PostAsync("/api/purchasing/receipts", new QuickPurchaseInput(supplierId, main, "FTR-001", null, null,
        [
            new ReceiveLineInput(null, essence, 1000m, 2m, 20m, null, null),
            new ReceiveLineInput(null, alcohol, 20m, 50m, 20m, null, null),
            new ReceiveLineInput(null, bottle, 200m, 10m, 20m, null, null),
            new ReceiveLineInput(null, pump, 200m, 3m, 20m, null, null),
            new ReceiveLineInput(null, box, 200m, 5m, 20m, null, null),
        ]));
        Assert.Equal(7920m, receipt.Dec("grandTotal")); // 6.600 + %20 KDV
        Assert.Equal(7920m, (await api.GetAsync($"/api/suppliers/{supplierId}")).Dec("balance"));
        var essenceCard = await api.GetAsync($"/api/materials/{essence}");
        Assert.Equal(1000m, essenceCard.Dec("stock"));
        Assert.Equal(2m, essenceCard.Dec("unitCost"));

        // 5) Ürün (kendi kategorisinde, rapor filtrelemesi için)
        var category = await api.PostAsync("/api/catalog/categories", new CategoryInput(TestData.Unique("Test Kategori"), null, null));
        var (_, variant) = await TestData.CreateProductAsync(api, TestData.Unique("Senaryo Parfüm"), retailPrice: 600m, wholesalePrice: 300m,
            caseSize: 12, categoryId: category.Int("id"));

        // 6) Reçete: alkol litre bazlı kartta mililitre ile girilir (birim dönüşümü)
        var recipe = await api.PostAsync("/api/recipes", new RecipeInput(variant, null, null, 14,
        [
            new RecipeItemInput(essence, 15m, UnitOfMeasure.Milliliter, null),
            new RecipeItemInput(alcohol, 35m, UnitOfMeasure.Milliliter, null),
            new RecipeItemInput(bottle, 1m, UnitOfMeasure.Piece, null),
            new RecipeItemInput(pump, 1m, UnitOfMeasure.Piece, null),
            new RecipeItemInput(box, 1m, UnitOfMeasure.Piece, null),
        ]));

        // 7) Reçete maliyeti: 15×2 + 0,035 L×50 + 10 + 3 + 5 = 49,75
        var cost = recipe.Arr("versions")[0]!["cost"];
        Assert.Equal(49.75m, cost.Dec("unitCost"));

        // 8) Yetersiz hammadde uyarısı (1.000 adet için 15 L esans gerekir, 1 L var)
        var preview = await api.PostAsync("/api/production/preview", new { productVariantId = variant, quantity = 1000m });
        Assert.False(preview["canProduce"]!.GetValue<bool>());
        Assert.StartsWith("Üretim için yeterli hammadde bulunmuyor.", preview.Str("message"));
        Assert.Equal(66m, preview.Dec("maxProducible")); // 1000 ml ÷ 15 ml
        var shortage = await api.SendRawAsync(HttpMethod.Post, "/api/production/orders",
            new ProductionOrderInput(variant, 1000m, null, main, main, null, null, CompleteImmediately: true));
        Assert.Equal(System.Net.HttpStatusCode.Conflict, shortage.Status);
        Assert.Equal("insufficient_stock", shortage.Body.Str("code"));

        // 9) Üretim: 50 adet, hemen tamamla → parti numarası PRF-YYYY-NNNNN
        var production = await api.PostAsync("/api/production/orders", new ProductionOrderInput(variant, 50m, null, main, main, null, "Test üretimi",
            CompleteImmediately: true));
        Assert.Equal("Completed", production.Str("status"));
        Assert.Matches(new Regex(@"^PRF-\d{4}-\d{5}$"), production["batch"].Str("batchNo"));
        Assert.Equal(49.75m, production.Dec("actualUnitCost"));

        // 10) Stok etkisi: mamul +50, hammaddeler düştü
        Assert.Equal(50m, await TestData.VariantStockAsync(api, variant, main));
        Assert.Equal(250m, (await api.GetAsync($"/api/materials/{essence}")).Dec("stock"));
        Assert.Equal(18.25m, (await api.GetAsync($"/api/materials/{alcohol}")).Dec("stock"));
        Assert.Equal(150m, (await api.GetAsync($"/api/materials/{bottle}")).Dec("stock"));

        // 11) Tek depo: depolar arası transfer yapılamaz; stok tek merkez depoda kalır.
        var transfer = await api.SendRawAsync(HttpMethod.Post, "/api/stock/documents", new
        {
            type = "Transfer", reason = "Mağaza ikmali",
            lines = new[] { new { productVariantId = variant, quantity = 20m } },
        });
        Assert.Equal(System.Net.HttpStatusCode.BadRequest, transfer.Status);
        Assert.Equal(50m, await TestData.VariantStockAsync(api, variant, main));

        // 12) Perakende POS satışı (2 adet, nakit 1.500 → para üstü 300)
        var cashier = await factory.CashierAsync();
        var pos = await cashier.PostAsync("/api/pos/sales", TestData.PosSale(store, variant, 2m, 1500m));
        var retailSale = pos["sale"]!;
        Assert.Equal(1200m, retailSale.Dec("grandTotal"));
        Assert.Equal(1000m, retailSale.Dec("netTotal"));
        Assert.Equal(300m, pos.Dec("changeAmount"));
        Assert.Matches(new Regex(@"^PS-\d{4}-\d{5}$"), retailSale.Str("saleNo"));
        Assert.Null(retailSale["grossProfit"]?.GetValue<decimal?>()); // kasiyer kâr göremez
        Assert.Equal(48m, await TestData.VariantStockAsync(api, variant, main));
        var retailDetail = await api.GetAsync($"/api/sales/{retailSale.Int("id")}");
        Assert.Equal(900.5m, retailDetail.Dec("grossProfit")); // 1.000 − 2×49,75

        // 13) Toptan müşteri + kademeli fiyat listesi
        var customer = await api.PostAsync("/api/customers", new CustomerInput(CustomerType.Wholesale, null, null, TestData.Unique("Güzellik Dünyası"),
            "02165550000", null, null, "İstanbul", null, "1234567890", "Kadıköy", null, 30, 0m, null));
        var customerId = customer.Int("id");
        var priceLists = (await api.GetAsync("/api/price-lists")).AsArray();
        var wholesaleList = priceLists.First(p => p!.Str("type") == "Wholesale" && p!["isDefault"]!.GetValue<bool>())!.Int("id");
        await api.PutAsync($"/api/price-lists/{wholesaleList}/variants/{variant}/tiers",
            new[] { new TierInput(1, 300m), new TierInput(10, 280m), new TierInput(24, 260m) });

        var quote = await api.PostAsync("/api/pricing/quote", new QuoteRequest(customerId, null, [new QuoteLineInput(variant, 12m)]));
        var quoteLine = quote.Arr("lines")[0]!;
        Assert.Equal(280m, quoteLine.Dec("unitPrice"));
        Assert.Equal(24, quoteLine.Int("nextTierQuantity"));

        // 14) Toptan sipariş: 2 koli × 12 = 24 adet → 24+ kademesi (260 TL)
        var order = await api.PostAsync("/api/wholesale-orders", new WholesaleOrderInput(customerId, main, null, null, null, null, null, null,
            [new WholesaleLineInput(variant, null, 2, null, null)]));
        var orderItem = order.Arr("items")[0]!;
        Assert.Equal(24m, orderItem.Dec("quantity"));
        Assert.Equal(260m, orderItem.Dec("unitPrice"));
        Assert.Equal(7488m, order.Dec("grandTotal")); // 6.240 + %20 KDV
        Assert.Equal("Confirmed", order.Str("status"));

        // 15) Sevkiyat → toptan satış belgesi + müşteri borcu + stok düşümü
        var warehouseUser = await factory.WarehouseAsync();
        var shipped = await warehouseUser.PostAsync($"/api/wholesale-orders/{order.Int("id")}/ship", new ShipInput(null, "Test Kargo", "TRK1"));
        Assert.Equal("Shipped", shipped.Str("status"));
        Assert.Equal(24m, await TestData.VariantStockAsync(api, variant, main));
        Assert.Equal(7488m, (await api.GetAsync($"/api/customers/{customerId}"))["analytics"].Dec("balance"));

        // 16) Tahsilat (havale 5.000) → bakiye 2.488
        var accounting = await factory.AccountingAsync();
        var collection = await accounting.PostAsync("/api/payments/collections",
            new CollectionInput(customerId, 5000m, PaymentMethod.BankTransfer, null, null, "Kısmi ödeme", order.Int("id"), null));
        Assert.Equal(2488m, collection.Dec("partyBalance"));
        var openInvoices = (await api.GetAsync($"/api/customers/{customerId}/open-invoices")).AsArray();
        Assert.Equal(2488m, openInvoices.Sum(i => i!.Dec("remaining")));

        // 17) İade: perakende satıştan 1 adet sağlam iade → stoğa geri döner
        var saleItemId = retailDetail.Arr("items")[0]!.Int("id");
        var refund = await cashier.PostAsync("/api/returns", new ReturnInput(retailSale.Int("id"),
            [new ReturnLineInput(saleItemId, 1m, ReturnCondition.Resellable)], PaymentMethod.Cash, "Müşteri vazgeçti", null));
        Assert.Equal(600m, refund.Dec("grandTotal"));
        Assert.Equal(25m, await TestData.VariantStockAsync(api, variant, main));

        // 18) Rapor: ürün satışları (kategoriyle yalnız bu ürün) — iade orijinal satıştan düşülür
        var report = await api.GetAsync($"/api/reports/product-sales?preset=Today&categoryId={category.Int("id")}");
        var row = TestData.Row(report, _ => true);
        Assert.Equal(25m, row.Dec("units"));      // 2 − 1 + 24
        Assert.Equal(6740m, row.Dec("net"));      // 1.000 − 500 + 6.240
        Assert.Equal(1243.75m, row.Dec("cost"));  // 25 × 49,75
        Assert.Equal(5496.25m, row.Dec("profit"));

        // 19) Tüm defterler tutarlı
        await TestData.AssertDatabaseConsistentAsync();
    }
}
