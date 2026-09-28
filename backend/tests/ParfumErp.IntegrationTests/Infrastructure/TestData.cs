using System.Text.Json.Nodes;
using Microsoft.Data.SqlClient;
using ParfumErp.Application.Features.Catalog;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Domain.Enums;

namespace ParfumErp.IntegrationTests.Infrastructure;

/// <summary>Testlerin ortak kurulum adımları (hepsi gerçek API üzerinden).</summary>
public static class TestData
{
    public static string Unique(string prefix) => $"{prefix}-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";

    public static async Task<(int Main, int Store)> WarehousesAsync(ApiClient api)
    {
        var list = (await api.GetAsync("/api/warehouses")).AsArray();
        int IdOf(string code) => list.First(w => w!.Str("code") == code)!.Int("id");
        return (IdOf("MRK"), IdOf("MGZ"));
    }

    /// <summary>Tek varyantlı ürün oluşturur; varyant kimliğini döndürür.</summary>
    public static async Task<(int ProductId, int VariantId)> CreateProductAsync(ApiClient api, string name, decimal retailPrice = 600m,
        decimal wholesalePrice = 300m, int caseSize = 12, int? categoryId = null)
    {
        var sku = Unique("SKU");
        var product = await api.PostAsync("/api/products", new ProductInput(
            name, null, categoryId, Gender.Unisex, FragranceFamily.Woody, "Test ürünü", null, null, null, null, true,
            [new VariantInput(null, "50 ml", sku, null, 50m, retailPrice, wholesalePrice, 6, null, 20m, 5m, caseSize)]));
        return (product.Int("id"), product.Arr("variants")[0]!.Int("id"));
    }

    /// <summary>Açılış stok belgesiyle depoya maliyetli mamul stoğu koyar.</summary>
    public static async Task OpeningStockAsync(ApiClient api, int warehouseId, int variantId, decimal quantity, decimal unitCost)
    {
        await api.PostAsync("/api/stock/documents", new StockDocumentInput(StockDocumentType.Opening, warehouseId, null, null, "Test açılış", null,
            [new StockDocumentLineInput(variantId, null, quantity, null, unitCost, null, null)]));
    }

    public static async Task<decimal> VariantStockAsync(ApiClient api, int variantId, int warehouseId) =>
        (await api.GetAsync($"/api/variants/{variantId}?warehouseId={warehouseId}")).Dec("stock");

    public static object PosSale(int warehouseId, int variantId, decimal quantity, decimal cashAmount, string? requestId = null, int? customerId = null) => new
    {
        warehouseId,
        customerId,
        lines = new[] { new { productVariantId = variantId, quantity, unitPrice = (decimal?)null, discountPercent = 0m } },
        payments = new[] { new { method = "Cash", amount = cashAmount } },
        clientRequestId = requestId,
    };

    /// <summary>
    /// database/scripts/consistency-checks.sql içindeki tüm değişmez kuralları test veritabanında çalıştırır.
    /// Her kontrol 0 satır döndürmelidir; aksi durumda ihlal eden satırlarla birlikte hata verir.
    /// </summary>
    public static async Task AssertDatabaseConsistentAsync()
    {
        var script = await File.ReadAllTextAsync(FindRepoFile("database/scripts/consistency-checks.sql"));
        var chunks = script.Split("PRINT '", StringSplitOptions.RemoveEmptyEntries).Skip(1).ToList();
        Assert.NotEmpty(chunks);

        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        var failures = new List<string>();
        foreach (var chunk in chunks)
        {
            var title = chunk[..chunk.IndexOf('\'')];
            var sql = chunk[(chunk.IndexOf('\n') + 1)..];
            await using var command = connection.CreateCommand();
            command.CommandText = "SET NOCOUNT ON;\n" + sql;
            await using var reader = await command.ExecuteReaderAsync();
            var rows = 0;
            do
            {
                while (await reader.ReadAsync())
                {
                    rows++;
                }
            } while (await reader.NextResultAsync());

            if (rows > 0)
            {
                failures.Add($"{title}: {rows} ihlal");
            }
        }

        Assert.True(failures.Count == 0, "Tutarlılık ihlalleri:\n" + string.Join('\n', failures));
    }

    public static string FindRepoFile(string relative)
    {
        var path = Path.Combine(RepoPaths.Root, relative);
        return File.Exists(path) ? path : throw new FileNotFoundException(relative);
    }

    public static JsonNode Row(JsonNode table, Func<JsonNode, bool> predicate) =>
        table.Arr("rows").FirstOrDefault(r => r is not null && predicate(r)) ?? throw new Xunit.Sdk.XunitException($"Satır bulunamadı: {table.ToJsonString()}");
}
