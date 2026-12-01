using System.Net;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>İlk kurulum sihirbazı: firma bilgileri doğrulanır ve kaydedilir; yalnız yönetici erişir. Test sonunda eski değerler geri yazılır.</summary>
[Collection(ErpCollection.Name)]
public sealed class SetupTests(ErpFactory factory)
{
    [Fact]
    public async Task Admin_saves_company_information_and_completes_setup()
    {
        var admin = await factory.AdminAsync();
        var original = (await admin.GetAsync("/api/setup"))["company"]!.DeepClone();
        try
        {
            var (bad, body) = await admin.SendRawAsync(HttpMethod.Put, "/api/setup/company", new { companyName = "Test", companyTaxNumber = "12AB" });
            Assert.Equal(HttpStatusCode.BadRequest, bad);
            Assert.Equal("validation", body!.Str("code"));

            var saved = await admin.PutAsync("/api/setup/company", new
            {
                companyName = "Kurulum Testi Parfüm", companyLegalName = (string?)null, companyTaxNumber = "1234567890", companyTaxOffice = "Test VD",
                companyAddress = "", companyPhone = (string?)null, companyEmail = (string?)null, posReceiptFooter = (string?)null,
            });
            Assert.Equal("Kurulum Testi Parfüm", saved["company"].Str("companyName"));
            Assert.Null(saved["company"]!["companyAddress"]?.GetValue<string>()); // boş alan boş kalır, örnek bilgi doldurulmaz
            Assert.Equal("Kurulum Testi Parfüm", (await admin.GetAsync("/api/settings/public")).Str("companyName"));

            var completed = await admin.PostAsync("/api/setup/complete");
            Assert.True(completed["completed"]!.GetValue<bool>());
            Assert.True((await admin.GetAsync("/api/settings/public"))["setupCompleted"]!.GetValue<bool>());

            var cashier = await factory.CashierAsync();
            var (forbidden, _) = await cashier.SendRawAsync(HttpMethod.Get, "/api/setup");
            Assert.Equal(HttpStatusCode.Forbidden, forbidden);
        }
        finally
        {
            await admin.PutAsync("/api/setup/company", original);
        }
    }
}
