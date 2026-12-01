using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
using ParfumErp.Domain.Calculations;
using ParfumErp.IntegrationTests.Infrastructure;

namespace ParfumErp.IntegrationTests;

/// <summary>Eski barkodların içe aktarılması: dosya okuma, doğrulama (kuru çalıştırma), çakışma önleme, ya hep ya hiç kayıt.</summary>
[Collection(ErpCollection.Name)]
public sealed class BarcodeImportTests(ErpFactory factory)
{
    [Fact]
    public async Task Csv_is_parsed_with_turkish_characters_and_leading_zeros()
    {
        var admin = await factory.AdminAsync();
        var csv = "Barkod;Ürün Adı;Stok Kodu\r\n00123456;Şık Gül İğde 50 ml;A-1\r\n\"8690001000134\";\"Ağaç; Kokusu\";A-2\r\n";
        using var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        content.Add(file, "file", "eski-barkodlar.csv");

        var response = await admin.Http.PostAsync("/api/barcodes/import/parse", content);
        var body = JsonNode.Parse(await response.Content.ReadAsStringAsync())!;

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(["Barkod", "Ürün Adı", "Stok Kodu"], body.Arr("headers").Select(h => h!.GetValue<string>()));
        Assert.Equal(2, body.Int("totalRows"));
        Assert.Equal("00123456", body.Arr("rows")[0]![0]!.GetValue<string>());
        Assert.Equal("Şık Gül İğde 50 ml", body.Arr("rows")[0]![1]!.GetValue<string>());
        Assert.Equal("Ağaç; Kokusu", body.Arr("rows")[1]![1]!.GetValue<string>());
    }

    [Fact]
    public async Task Validation_reports_each_row_and_commit_is_all_or_nothing()
    {
        var admin = await factory.AdminAsync();
        var nameA = TestData.Unique("İçe Aktarma A");
        var nameB = TestData.Unique("İçe Aktarma B");
        var (_, variantA) = await TestData.CreateProductAsync(admin, nameA);
        var (_, variantB) = await TestData.CreateProductAsync(admin, nameB);
        var skuA = (await admin.GetAsync($"/api/variants/{variantA}")).Str("sku");
        var skuB = (await admin.GetAsync($"/api/variants/{variantB}")).Str("sku");
        var existing = "ESKI-" + Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
        await admin.PostAsync($"/api/variants/{variantA}/barcodes", new { code = existing, multiplier = 1 });

        var ean = Ean13.Generate("299", Random.Shared.NextInt64(1, 999_999_999));
        var letters = "AP-" + Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
        object Row(int no, string code, string? sku = null, string? name = null) =>
            new { rowNo = no, barcode = code, sku, productName = name, productVariantId = (int?)null, multiplier = (int?)null };
        var rows = new[]
        {
            Row(2, ean, sku: skuA),                       // SKU ile → eklenecek
            Row(3, letters, name: $"{nameB} 50 ml"),       // ad ile → eklenecek
            Row(4, existing, sku: skuB),                  // A'ya kayıtlı barkod B'ye → çakışma
            Row(5, ean, sku: skuA),                       // dosyada tekrar
            Row(6, "x"),                                  // geçersiz
            Row(7, "UNK-" + Guid.NewGuid().ToString("N")[..6], name: "Böyle bir ürün yok"), // bulunamadı
            Row(8, existing, sku: skuA),                  // zaten bağlı
        };

        var result = await admin.PostAsync("/api/barcodes/import/validate", new { rows });
        string Status(int rowNo) => result.Arr("rows").Single(r => r!.Int("rowNo") == rowNo)!.Str("status");
        Assert.Equal("Ready", Status(2));
        Assert.Equal("Ready", Status(3));
        Assert.Equal("Conflict", Status(4));
        Assert.Equal("Duplicate", Status(5));
        Assert.Equal("Invalid", Status(6));
        Assert.Equal("NoMatch", Status(7));
        Assert.Equal("AlreadyLinked", Status(8));

        // Sorunlu satır varken: hiçbir şey yazılmaz
        var (blocked, blockedBody) = await admin.SendRawAsync(HttpMethod.Post, "/api/barcodes/import/commit", new { fileName = "test.csv", rows });
        Assert.Equal(HttpStatusCode.BadRequest, blocked);
        Assert.Equal("import_blocked", blockedBody.Str("code"));
        var (notYet, _) = await admin.SendRawAsync(HttpMethod.Get, $"/api/variants/barcode/{ean}");
        Assert.Equal(HttpStatusCode.NotFound, notYet);

        // Sorunlu satırlar çıkarılınca: 2 barkod eklenir, tekrar ve zaten bağlı olan atlanır
        var clean = new[] { rows[0], rows[1], rows[3], rows[6] };
        var committed = await admin.PostAsync("/api/barcodes/import/commit", new { fileName = "test.csv", rows = clean });
        Assert.Equal(2, committed.Int("added"));
        Assert.Equal(variantA, (await admin.GetAsync($"/api/variants/barcode/{ean}"))["variant"].Int("id"));
        Assert.Equal(variantB, (await admin.GetAsync($"/api/variants/barcode/{letters}"))["variant"].Int("id"));

        // Aynı dosya yeniden aktarılırsa: hepsi "zaten kayıtlı"
        var again = await admin.PostAsync("/api/barcodes/import/validate", new { rows = clean });
        Assert.All(again.Arr("rows"), r => Assert.Contains(r!.Str("status"), new[] { "AlreadyLinked", "Duplicate" }));
    }

    [Fact]
    public async Task Cashier_cannot_import_barcodes()
    {
        var cashier = await factory.CashierAsync();
        var (status, _) = await cashier.SendRawAsync(HttpMethod.Post, "/api/barcodes/import/validate",
            new { rows = new[] { new { rowNo = 2, barcode = "123456789", sku = "X" } } });
        Assert.Equal(HttpStatusCode.Forbidden, status);
    }

    [Fact]
    public async Task Label_settings_are_saved_and_validated()
    {
        var admin = await factory.AdminAsync();
        var config = await admin.GetAsync("/api/labels/config");
        Assert.NotEmpty(config.Arr("templates"));

        var template = config.Arr("templates")[0]!.DeepClone().AsObject();
        template["widthMm"] = 45;
        template["offsetXmm"] = 1.5;
        var saved = await admin.PutAsync("/api/labels/config", new
        {
            templates = new[] { template }, defaultTemplateId = template["id"]!.GetValue<string>(), printerName = "Xprinter XP-TEST", mode = "driver",
        });
        Assert.Equal(45m, saved.Arr("templates")[0]!.Dec("widthMm"));
        Assert.Equal("Xprinter XP-TEST", (await admin.GetAsync("/api/labels/config")).Str("printerName"));

        template["widthMm"] = 500;
        var (bad, _) = await admin.SendRawAsync(HttpMethod.Put, "/api/labels/config", new { templates = new[] { template }, mode = "driver" });
        Assert.Equal(HttpStatusCode.BadRequest, bad);
    }
}
