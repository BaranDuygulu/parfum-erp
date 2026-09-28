using System.Net;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// Ekranların kullandığı tüm okuma uçları, raporlar ve dışa aktarımlar hatasız çalışır (katı sorgu modunda:
/// belirsiz sonuç verebilecek bir sorgu hata üretir).
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class ReadEndpointsTests(ErpFactory factory)
{
    public static TheoryData<string> Paths =>
    [
        "/api/dashboard?preset=Today", "/api/dashboard?preset=ThisMonth", "/api/dashboard?preset=ThisYear", "/api/dashboard/alerts",
        "/api/products", "/api/variants?pageSize=5", "/api/catalog/brands", "/api/catalog/categories", "/api/materials",
        "/api/recipes", "/api/production/orders", "/api/production/batches", "/api/stock/overview", "/api/stock",
        "/api/stock?status=critical", "/api/stock/movements", "/api/stock/lots?expiringWithinDays=90", "/api/stock/documents",
        "/api/warehouses", "/api/purchasing/orders", "/api/purchasing/receipts", "/api/purchasing/suggestions", "/api/sales",
        "/api/sales?channel=Wholesale", "/api/returns", "/api/wholesale-orders", "/api/customers", "/api/customers?overdueOnly=true",
        "/api/suppliers", "/api/accounts", "/api/accounts/aging", "/api/accounts/transactions", "/api/payments",
        "/api/cash/overview", "/api/cash/accounts", "/api/cash/transactions", "/api/price-lists", "/api/reports",
        "/api/search?q=a", "/api/assistant/info", "/api/settings", "/api/settings/public", "/api/settings/integration-logs",
        "/api/users", "/api/roles", "/api/roles/permissions", "/api/audit-logs",
    ];

    [Theory]
    [MemberData(nameof(Paths))]
    public async Task Screen_endpoints_respond(string path)
    {
        var admin = await factory.AdminAsync();
        var (status, body) = await admin.SendRawAsync(HttpMethod.Get, path);
        Assert.True(status == HttpStatusCode.OK, $"{path} → {(int)status}: {body?.ToJsonString()}");
    }

    [Fact]
    public async Task Every_report_runs_and_exports_to_excel_and_pdf()
    {
        var admin = await factory.AdminAsync();
        var reports = (await admin.GetAsync("/api/reports")).AsArray();
        Assert.True(reports.Count >= 10);

        foreach (var report in reports)
        {
            var key = report.Str("key");
            var table = await admin.GetAsync($"/api/reports/{key}?preset=ThisYear");
            Assert.Equal(key, table.Str("key"));
            Assert.NotEmpty(table.Arr("columns"));
        }

        foreach (var format in new[] { "xlsx", "pdf" })
        {
            var response = await admin.Http.GetAsync($"/api/reports/sales-summary/export?preset=ThisYear&format={format}");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var bytes = await response.Content.ReadAsByteArrayAsync();
            Assert.True(bytes.Length > 1000, $"{format} dosyası boş görünüyor ({bytes.Length} bayt).");
            // xlsx = zip (PK), pdf = %PDF
            Assert.Equal(format == "pdf" ? (byte)'%' : (byte)'P', bytes[0]);
        }
    }

    [Fact]
    public async Task Assistant_answers_from_data_and_admits_when_it_does_not_know()
    {
        var admin = await factory.AdminAsync();
        var answer = await admin.PostAsync("/api/assistant/ask", new { question = "Kritik stoktaki ürünler neler?" });
        Assert.False(string.IsNullOrWhiteSpace(answer.Str("answer")));

        var unknown = await admin.PostAsync("/api/assistant/ask", new { question = "Yarın İstanbul'da hava nasıl olacak?" });
        Assert.Null(unknown["intent"]?.GetValue<string>());
        Assert.Contains("tahmin yürütmüyorum", unknown.Str("answer"));
        Assert.Empty(unknown.Arr("sources"));
    }
}
