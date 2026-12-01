using System.Net;
using Microsoft.Data.SqlClient;
using ParfumErp.Application.Abstractions;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>
/// e-Fatura / e-Arşiv altyapısı. Entegratör yapılandırılmadan hiçbir belge "kesilmiş" görünmez ve satışa fatura numarası yazılmaz.
/// Gönderim sahte bir entegratörle (<see cref="TestEDocumentProvider"/>) sınanır; ETTN yeniden denemede değişmez.
/// </summary>
[Collection(ErpCollection.Name)]
public sealed class EDocumentTests(ErpFactory factory)
{
    private async Task<int> RetailSaleAsync(string name, int? customerId = null)
    {
        var admin = await factory.AdminAsync();
        var (_, store) = await TestData.WarehousesAsync(admin);
        var (_, variant) = await TestData.CreateProductAsync(admin, TestData.Unique(name), retailPrice: 240m);
        await TestData.OpeningStockAsync(admin, store, variant, 3m, 100m);
        var result = await admin.PostAsync("/api/pos/sales", new
        {
            warehouseId = store,
            customerId,
            lines = new[] { new { productVariantId = variant, quantity = 1m, unitPrice = (decimal?)null, discountPercent = 0m } },
            payments = new[] { new { method = "Cash", amount = 240m } },
            clientRequestId = Guid.NewGuid().ToString(),
        });
        return result["sale"].Int("id");
    }

    [Fact]
    public async Task Without_a_provider_only_a_draft_is_prepared_and_nothing_is_sent_or_numbered()
    {
        var saleId = await RetailSaleAsync("e-Arşiv Taslak");
        var admin = await factory.AdminAsync();

        var info = await admin.GetAsync($"/api/edocuments/sale/{saleId}");
        Assert.False(info["provider"]!["isConfigured"]!.GetValue<bool>());
        Assert.Equal("EArchive", info.Str("suggestedType"));
        Assert.True(info["canPrepare"]!.GetValue<bool>());

        var draft = await admin.PostAsync($"/api/edocuments/sale/{saleId}", new { });
        Assert.Equal("Draft", draft.Str("status"));
        var ettn = draft.Str("ettn");
        Assert.True(Guid.TryParse(ettn, out _));

        // Tekrar hazırlamak yeni belge / yeni ETTN üretmez.
        var again = await admin.PostAsync($"/api/edocuments/sale/{saleId}", new { });
        Assert.Equal(draft.Int("id"), again.Int("id"));
        Assert.Equal(ettn, again.Str("ettn"));

        var (code, body) = await admin.SendRawAsync(HttpMethod.Post, $"/api/edocuments/{draft.Int("id")}/send");
        Assert.Equal(HttpStatusCode.BadRequest, code);
        Assert.Equal("edocument_provider_not_configured", body!.Str("code"));

        var after = await admin.GetAsync($"/api/edocuments/sale/{saleId}");
        Assert.Equal("Draft", after["document"].Str("status"));
        Assert.Equal(0, after["document"].Int("attempts"));
        Assert.Null(after["document"]!["documentNo"]?.GetValue<string>());
        Assert.Null((await admin.GetAsync($"/api/sales/{saleId}"))["invoiceNo"]?.GetValue<string>());
    }

    [Fact]
    public async Task Missing_company_information_is_listed_and_blocks_sending()
    {
        var saleId = await RetailSaleAsync("e-Arşiv Eksik");
        var admin = await factory.AdminAsync();
        await using var settings = await CompanySettingsAsync(taxNumber: "");
        using var provider = TestEDocumentProvider.Enable(EDocumentOutcome.Accepted);

        var info = await admin.GetAsync($"/api/edocuments/sale/{saleId}");
        Assert.Contains(info.Arr("missingInfo"), m => m!.GetValue<string>().Contains("vergi numarası"));

        var draft = await admin.PostAsync($"/api/edocuments/sale/{saleId}", new { });
        var (code, body) = await admin.SendRawAsync(HttpMethod.Post, $"/api/edocuments/{draft.Int("id")}/send");
        Assert.Equal(HttpStatusCode.BadRequest, code);
        Assert.Equal("edocument_missing_info", body!.Str("code"));
    }

    [Fact]
    public async Task Failed_send_is_retried_with_the_same_ettn_and_acceptance_writes_the_official_number()
    {
        var saleId = await RetailSaleAsync("e-Arşiv Gönderim");
        var admin = await factory.AdminAsync();
        await using var settings = await CompanySettingsAsync(taxNumber: "1234567890");
        using var provider = TestEDocumentProvider.Enable(EDocumentOutcome.Failed, EDocumentOutcome.Accepted);

        var draft = await admin.PostAsync($"/api/edocuments/sale/{saleId}", new { });
        var id = draft.Int("id");
        var ettn = Guid.Parse(draft.Str("ettn"));

        var failed = await admin.PostAsync($"/api/edocuments/{id}/send");
        Assert.Equal("Failed", failed.Str("status"));
        Assert.Equal(1, failed.Int("attempts"));
        Assert.Null((await admin.GetAsync($"/api/sales/{saleId}"))["invoiceNo"]?.GetValue<string>());

        var accepted = await admin.PostAsync($"/api/edocuments/{id}/send");
        Assert.Equal("Accepted", accepted.Str("status"));
        Assert.Equal(2, accepted.Int("attempts"));
        Assert.Equal(ettn, Guid.Parse(accepted.Str("ettn")));
        Assert.StartsWith("TST2026", accepted.Str("documentNo"));
        Assert.Equal(accepted.Str("documentNo"), (await admin.GetAsync($"/api/sales/{saleId}")).Str("invoiceNo"));

        var payloads = TestEDocumentProvider.Sent.Where(p => p.Ettn == ettn).ToList();
        Assert.Equal(2, payloads.Count);
        Assert.All(payloads, p => Assert.Equal(240m, p.GrandTotal));
        Assert.All(payloads, p => Assert.Equal(EDocumentProviderConstants.UnknownConsumer, p.Buyer.TaxNumber));

        // Kesilmiş belge programdan iptal edilemez; ikinci kez gönderilemez.
        var (code, _) = await admin.SendRawAsync(HttpMethod.Post, $"/api/edocuments/{id}/cancel", new { reason = "deneme" });
        Assert.Equal(HttpStatusCode.BadRequest, code);
        (code, _) = await admin.SendRawAsync(HttpMethod.Post, $"/api/edocuments/{id}/send");
        Assert.Equal(HttpStatusCode.BadRequest, code);
    }

    [Fact]
    public async Task Cancelled_draft_allows_a_new_draft_with_a_new_ettn_and_cashier_cannot_prepare()
    {
        var saleId = await RetailSaleAsync("e-Arşiv İptal");
        var admin = await factory.AdminAsync();
        var first = await admin.PostAsync($"/api/edocuments/sale/{saleId}", new { });
        var cancelled = await admin.PostAsync($"/api/edocuments/{first.Int("id")}/cancel", new { reason = "Yanlış müşteri" });
        Assert.Equal("Cancelled", cancelled.Str("status"));

        var second = await admin.PostAsync($"/api/edocuments/sale/{saleId}", new { });
        Assert.NotEqual(first.Str("ettn"), second.Str("ettn"));

        var cashier = await factory.CashierAsync();
        var (code, _) = await cashier.SendRawAsync(HttpMethod.Post, $"/api/edocuments/sale/{saleId}", new { });
        Assert.Equal(HttpStatusCode.Forbidden, code);
    }

    [Fact]
    public async Task E_invoice_requires_the_customer_tax_number()
    {
        var admin = await factory.AdminAsync();
        var customer = await admin.PostAsync("/api/customers", new
        {
            type = "Retail", firstName = "Vergisiz", lastName = TestData.Unique("Müşteri"), phone = "05550000001", paymentTermDays = 0, creditLimit = 0m,
        });
        var saleId = await RetailSaleAsync("e-Fatura VKN", customer.Int("id"));
        var (code, body) = await admin.SendRawAsync(HttpMethod.Post, $"/api/edocuments/sale/{saleId}", new { documentType = "EInvoice" });
        Assert.Equal(HttpStatusCode.BadRequest, code);
        Assert.Equal("receiver_tax_number_required", body!.Str("code"));
    }

    /// <summary>Firma bilgilerini geçici olarak ayarlar; test bitince eski değerlere döndürür.</summary>
    private static async Task<IAsyncDisposable> CompanySettingsAsync(string taxNumber)
    {
        var values = new Dictionary<string, string>
        {
            ["company.legalName"] = "Test Ticaret Ltd. Şti.",
            ["company.taxNumber"] = taxNumber,
            ["company.taxOffice"] = "Test VD",
            ["company.address"] = "Test Mah. 1 Sok. No:1 İstanbul",
        };
        var previous = new Dictionary<string, string?>();
        await using var connection = new SqlConnection(ErpFactory.ConnectionString);
        await connection.OpenAsync();
        foreach (var (key, value) in values)
        {
            await using (var read = new SqlCommand("SELECT [Value] FROM Settings WHERE [Key] = @k", connection))
            {
                read.Parameters.AddWithValue("@k", key);
                previous[key] = await read.ExecuteScalarAsync() as string;
            }

            await SetAsync(connection, key, value);
        }

        return new Restore(previous);
    }

    private static async Task SetAsync(SqlConnection connection, string key, string? value)
    {
        await using var command = new SqlCommand(
            "IF EXISTS (SELECT 1 FROM Settings WHERE [Key] = @k) UPDATE Settings SET [Value] = @v WHERE [Key] = @k " +
            "ELSE INSERT INTO Settings ([Key], [Value], UpdatedAt) VALUES (@k, @v, SYSUTCDATETIME())", connection);
        command.Parameters.AddWithValue("@k", key);
        command.Parameters.AddWithValue("@v", (object?)value ?? DBNull.Value);
        await command.ExecuteNonQueryAsync();
    }

    private sealed class Restore(Dictionary<string, string?> previous) : IAsyncDisposable
    {
        public async ValueTask DisposeAsync()
        {
            await using var connection = new SqlConnection(ErpFactory.ConnectionString);
            await connection.OpenAsync();
            foreach (var (key, value) in previous)
            {
                await SetAsync(connection, key, value);
            }
        }
    }
}

internal static class EDocumentProviderConstants
{
    public const string UnknownConsumer = ParfumErp.Application.Features.Sales.EDocumentService.UnknownConsumerId;
}
