using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Catalog;

public enum ImportRowStatus
{
    /// <summary>Eklenecek (gerekirse uyarıyla).</summary>
    Ready,
    /// <summary>Barkod zaten aynı ürüne bağlı; bir şey yapılmaz.</summary>
    AlreadyLinked,
    /// <summary>Barkod başka bir üründe kayıtlı; eklenmez.</summary>
    Conflict,
    /// <summary>Ürün bulunamadı; elle seçilmesi gerekir.</summary>
    NoMatch,
    /// <summary>Barkod biçimi geçersiz.</summary>
    Invalid,
    /// <summary>Aynı barkod dosyada daha önce geçti.</summary>
    Duplicate,
}

public sealed record ImportRowInput(int RowNo, string? Barcode, string? Sku, string? ProductName, int? ProductVariantId, int? Multiplier);

public sealed record ImportCandidate(int ProductVariantId, string DisplayName, string Sku, string? Barcode);

public sealed record ImportRowResult(
    int RowNo,
    string Barcode,
    ImportRowStatus Status,
    int? ProductVariantId,
    string? ProductName,
    string? MatchedBy,
    string? Message,
    string? Warning,
    int Multiplier,
    IReadOnlyList<ImportCandidate> Candidates);

public sealed record ImportValidateRequest(IReadOnlyList<ImportRowInput> Rows);

public sealed record ImportValidateResult(IReadOnlyList<ImportRowResult> Rows, int Ready, int AlreadyLinked, int Conflict, int NoMatch, int Invalid,
    int Duplicate);

public sealed record ImportCommitRequest(string? FileName, IReadOnlyList<ImportRowInput> Rows);

public sealed record ImportCommitResult(int Added, int SetAsPrimary, int Skipped, IReadOnlyList<ImportRowResult> Rows);

public sealed record ParsedFileDto(IReadOnlyList<string> Headers, IReadOnlyList<IReadOnlyList<string>> Rows, int TotalRows, string? Warning);

/// <summary>
/// Eski barkodları içe aktarma sihirbazı. Adımlar: dosya okuma → sütun eşleştirme (ekranda) → doğrulama ve ürün eşleştirme
/// (kuru çalıştırma, hiçbir şey yazılmaz) → onay ve toplu kayıt (tek işlem: ya hepsi ya hiçbiri) → rapor.
/// Eşleştirme sırası: barkod zaten kayıtlıysa o ürün → SKU (tam) → ürün adı (tam, "Ürün Varyant" ya da tek varyantlı ürünün adı).
/// Bir barkod iki farklı ürüne asla bağlanmaz.
/// </summary>
public sealed class BarcodeImportService(IAppDbContext db, ICurrentUser user, ITabularFileReader reader, IAuditTrail audit)
{
    public const int MaxRows = 10_000;

    public ParsedFileDto Parse(Stream content, string fileName)
    {
        user.Require(Permissions.ProductsManage);
        var data = reader.Read(content, fileName, MaxRows);
        return new ParsedFileDto(data.Headers, data.Rows, data.TotalRows, data.Warning);
    }

    public async Task<ImportValidateResult> ValidateAsync(ImportValidateRequest request, CancellationToken ct)
    {
        user.Require(Permissions.ProductsManage);
        var rows = await EvaluateAsync(request.Rows, ct);
        return new ImportValidateResult(rows, rows.Count(r => r.Status == ImportRowStatus.Ready), rows.Count(r => r.Status == ImportRowStatus.AlreadyLinked),
            rows.Count(r => r.Status == ImportRowStatus.Conflict), rows.Count(r => r.Status == ImportRowStatus.NoMatch),
            rows.Count(r => r.Status == ImportRowStatus.Invalid), rows.Count(r => r.Status == ImportRowStatus.Duplicate));
    }

    /// <summary>
    /// Toplu kayıt. Satırlar sunucuda yeniden doğrulanır; "Hazır" olmayan satır (çakışma, geçersiz, eşleşmeyen) varsa hiçbir şey yazılmaz.
    /// Ürünün birincil barkodu boşsa ilk barkod birincil yapılır, değilse ek barkod olarak eklenir.
    /// </summary>
    public async Task<ImportCommitResult> CommitAsync(ImportCommitRequest request, CancellationToken ct)
    {
        user.Require(Permissions.ProductsManage);
        return await db.ExecuteInTransactionAsync(async token =>
        {
            var rows = await EvaluateAsync(request.Rows, token);
            var blocking = rows.Where(r => r.Status is ImportRowStatus.Conflict or ImportRowStatus.Invalid or ImportRowStatus.NoMatch).ToList();
            if (blocking.Count > 0)
            {
                throw new BusinessRuleException(
                    $"{blocking.Count} satır kaydedilemez durumda (ilk: satır {blocking[0].RowNo} — {blocking[0].Message}). Hiçbir barkod kaydedilmedi; " +
                    "bu satırları düzeltin ya da listeden çıkarın.", "import_blocked");
            }

            var ready = rows.Where(r => r.Status == ImportRowStatus.Ready).ToList();
            var variantIds = ready.Select(r => r.ProductVariantId!.Value).Distinct().ToList();
            var variants = await db.ProductVariants.Where(v => variantIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id, token);
            var primary = 0;
            foreach (var row in ready)
            {
                var variant = variants[row.ProductVariantId!.Value];
                if (string.IsNullOrEmpty(variant.Barcode) && row.Multiplier == 1)
                {
                    variant.Barcode = row.Barcode;
                    primary++;
                }
                else
                {
                    db.Barcodes.Add(new Barcode
                    {
                        ProductVariantId = variant.Id, Code = row.Barcode, Multiplier = row.Multiplier, Description = "İçe aktarıldı",
                    });
                }
            }

            await db.SaveChangesAsync(token);
            var summary = new
            {
                Dosya = request.FileName, Eklenen = ready.Count, Birincil = primary,
                ZatenBagli = rows.Count(r => r.Status == ImportRowStatus.AlreadyLinked),
                Tekrar = rows.Count(r => r.Status == ImportRowStatus.Duplicate),
            };
            audit.Record($"Barkod içe aktarıldı: {ready.Count} barkod eklendi ({request.FileName ?? "dosya"}).", "BarcodeImport", null, null,
                JsonSerializer.Serialize(summary));
            await db.SaveChangesAsync(token);
            return new ImportCommitResult(ready.Count, primary, rows.Count - ready.Count, rows);
        }, ct);
    }

    private async Task<List<ImportRowResult>> EvaluateAsync(IReadOnlyList<ImportRowInput> input, CancellationToken ct)
    {
        if (input.Count == 0)
        {
            throw new BusinessRuleException("İçe aktarılacak satır yok.");
        }

        if (input.Count > MaxRows)
        {
            throw new BusinessRuleException($"Tek seferde en fazla {MaxRows} satır aktarılabilir.");
        }

        var checks = input.Select(r => (Row: r, Check: BarcodeRules.Check(r.Barcode))).ToList();
        var codes = checks.Where(c => c.Check.Valid).Select(c => c.Check.Code).Distinct().ToList();

        // Mevcut barkodlar (birincil + ek) — büyük/küçük harf duyarsız karşılaştırılır (SQL Server varsayılan harmanlaması).
        var existing = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var chunk in codes.Chunk(1000))
        {
            var primaries = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && v.Barcode != null && chunk.Contains(v.Barcode))
                .Select(v => new { Code = v.Barcode!, v.Id }).ToListAsync(ct);
            foreach (var p in primaries)
            {
                existing[p.Code] = p.Id;
            }

            var extras = await db.Barcodes.AsNoTracking().Where(b => chunk.Contains(b.Code)).Select(b => new { b.Code, b.ProductVariantId }).ToListAsync(ct);
            foreach (var e in extras)
            {
                existing.TryAdd(e.Code, e.ProductVariantId);
            }
        }

        var variants = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted)
            .Select(v => new { v.Id, v.Sku, v.Barcode, ProductName = v.Product.Name, VariantName = v.Name, v.ProductId })
            .ToListAsync(ct);
        var byId = variants.ToDictionary(v => v.Id);
        var bySku = variants.GroupBy(v => v.Sku.Trim(), StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        var byFullName = variants.GroupBy(v => Normalize($"{v.ProductName} {v.VariantName}")).Where(g => g.Count() == 1)
            .ToDictionary(g => g.Key, g => g.First());
        var singleVariantProducts = variants.GroupBy(v => v.ProductId).Where(g => g.Count() == 1).Select(g => g.First())
            .GroupBy(v => Normalize(v.ProductName)).Where(g => g.Count() == 1).ToDictionary(g => g.Key, g => g.First());

        string Display(int id) => byId.TryGetValue(id, out var v) ? $"{v.ProductName} {v.VariantName}" : $"#{id}";

        var seen = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var results = new List<ImportRowResult>();
        foreach (var (row, check) in checks)
        {
            var multiplier = Math.Clamp(row.Multiplier ?? 1, 1, 10_000);
            if (!check.Valid)
            {
                results.Add(new ImportRowResult(row.RowNo, check.Code, ImportRowStatus.Invalid, null, null, null, check.Error, null, multiplier, []));
                continue;
            }

            // 1) Ürün eşleştirme
            int? variantId = null;
            string? matchedBy = null;
            if (row.ProductVariantId is { } chosen && byId.ContainsKey(chosen))
            {
                variantId = chosen;
                matchedBy = "Elle seçildi";
            }
            else if (!string.IsNullOrWhiteSpace(row.Sku) && bySku.TryGetValue(row.Sku.Trim(), out var skuMatch))
            {
                variantId = skuMatch.Id;
                matchedBy = "Ürün kodu (SKU)";
            }
            else if (!string.IsNullOrWhiteSpace(row.ProductName))
            {
                var key = Normalize(row.ProductName);
                if (byFullName.TryGetValue(key, out var full))
                {
                    variantId = full.Id;
                    matchedBy = "Ürün adı";
                }
                else if (singleVariantProducts.TryGetValue(key, out var single))
                {
                    variantId = single.Id;
                    matchedBy = "Ürün adı";
                }
            }

            // 2) Barkod zaten kayıtlı mı?
            if (existing.TryGetValue(check.Code, out var ownerId))
            {
                if (variantId is null || variantId == ownerId)
                {
                    results.Add(new ImportRowResult(row.RowNo, check.Code, ImportRowStatus.AlreadyLinked, ownerId, Display(ownerId), "Mevcut barkod",
                        "Bu barkod zaten bu ürüne bağlı; değişiklik yapılmaz.", null, multiplier, []));
                }
                else
                {
                    results.Add(new ImportRowResult(row.RowNo, check.Code, ImportRowStatus.Conflict, variantId, Display(variantId.Value), matchedBy,
                        $"Bu barkod başka bir üründe kayıtlı: {Display(ownerId)}. Bir barkod iki ürüne bağlanamaz.", null, multiplier, []));
                }

                continue;
            }

            // 3) Dosya içinde tekrar
            if (seen.TryGetValue(check.Code, out var firstVariant))
            {
                var same = variantId is null || variantId == firstVariant;
                results.Add(new ImportRowResult(row.RowNo, check.Code, same ? ImportRowStatus.Duplicate : ImportRowStatus.Conflict, variantId,
                    variantId is { } d ? Display(d) : null, matchedBy,
                    same ? "Aynı barkod dosyada daha önce geçti; bir kez eklenir." : $"Aynı barkod dosyada başka bir ürüne de verilmiş ({Display(firstVariant)}).",
                    null, multiplier, []));
                continue;
            }

            if (variantId is null)
            {
                var term = (row.ProductName ?? row.Sku ?? "").Trim();
                var candidates = term.Length < 2
                    ? []
                    : variants.Where(v => $"{v.ProductName} {v.VariantName}".Contains(term, StringComparison.OrdinalIgnoreCase) ||
                                          v.Sku.Contains(term, StringComparison.OrdinalIgnoreCase))
                        .Take(5).Select(v => new ImportCandidate(v.Id, $"{v.ProductName} {v.VariantName}", v.Sku, v.Barcode)).ToList();
                results.Add(new ImportRowResult(row.RowNo, check.Code, ImportRowStatus.NoMatch, null, null, null,
                    "Ürün bulunamadı. Listeden ürünü seçin ya da satırı çıkarın.", check.Warning, multiplier, candidates));
                continue;
            }

            seen[check.Code] = variantId.Value;
            results.Add(new ImportRowResult(row.RowNo, check.Code, ImportRowStatus.Ready, variantId, Display(variantId.Value), matchedBy, null,
                check.Warning, multiplier, []));
        }

        return results;
    }

    private static string Normalize(string text) =>
        string.Join(' ', text.Trim().ToLower(System.Globalization.CultureInfo.GetCultureInfo("tr-TR"))
            .Split(' ', StringSplitOptions.RemoveEmptyEntries));
}

// ---------------- Etiket ayarları ----------------

/// <summary>Etiket şablonu: ölçü, boşluk, DPI, kalibrasyon kayması ve gösterilecek alanlar. Ayarlarda JSON olarak saklanır.</summary>
public sealed record LabelTemplate(
    string Id,
    string Name,
    decimal WidthMm,
    decimal HeightMm,
    decimal GapMm,
    int Dpi,
    decimal OffsetXmm,
    decimal OffsetYmm,
    bool ShowName,
    bool ShowSku,
    bool ShowPrice,
    bool ShowBarcodeText,
    decimal FontScale);

public sealed record LabelConfig(IReadOnlyList<LabelTemplate> Templates, string? DefaultTemplateId, string? PrinterName, string Mode);

public sealed record LabelPrintLog(string TemplateName, string? PrinterName, string Mode, int Requested, int Sent, string Result, string? Detail);

public sealed class LabelService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader settings, IAuditTrail audit)
{
    public const string SettingKey = "labels.config";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static LabelConfig Default { get; } = new(
    [
        new LabelTemplate("40x30", "40 × 30 mm", 40, 30, 2, 203, 0, 0, true, true, true, true, 1),
        new LabelTemplate("50x30", "50 × 30 mm", 50, 30, 2, 203, 0, 0, true, true, true, true, 1),
        new LabelTemplate("58x40", "58 × 40 mm", 58, 40, 2, 203, 0, 0, true, true, true, true, 1.1m),
    ], "40x30", null, "driver");

    public async Task<LabelConfig> GetAsync(CancellationToken ct)
    {
        user.Require(Permissions.ProductsView);
        var raw = await settings.GetAsync(SettingKey, ct);
        if (string.IsNullOrWhiteSpace(raw))
        {
            return Default;
        }

        try
        {
            return JsonSerializer.Deserialize<LabelConfig>(raw, Json) ?? Default;
        }
        catch (JsonException)
        {
            return Default;
        }
    }

    public async Task<LabelConfig> SaveAsync(LabelConfig input, CancellationToken ct)
    {
        user.Require(Permissions.ProductsManage);
        if (input.Templates.Count is 0 or > 20)
        {
            throw new BusinessRuleException("En az 1, en fazla 20 etiket şablonu olabilir.");
        }

        foreach (var t in input.Templates)
        {
            if (t.WidthMm is < 15 or > 120 || t.HeightMm is < 10 or > 120)
            {
                throw new BusinessRuleException($"{t.Name}: etiket ölçüsü 15–120 mm genişlik, 10–120 mm yükseklik arasında olmalı.");
            }

            if (t.Dpi is not (203 or 300 or 600) || t.GapMm is < 0 or > 10 || Math.Abs(t.OffsetXmm) > 10 || Math.Abs(t.OffsetYmm) > 10 ||
                t.FontScale is < 0.6m or > 2m)
            {
                throw new BusinessRuleException($"{t.Name}: DPI 203/300/600, boşluk 0–10 mm, kayma ±10 mm, yazı ölçeği 0,6–2 olmalı.");
            }
        }

        if (input.Mode is not ("driver" or "tspl"))
        {
            throw new BusinessRuleException("Yazdırma yöntemi geçersiz.");
        }

        var json = JsonSerializer.Serialize(input, Json);
        var setting = await db.Settings.FirstOrDefaultAsync(s => s.Key == SettingKey, ct);
        if (setting is null)
        {
            db.Settings.Add(new Domain.Platform.Setting { Key = SettingKey, Value = json, UpdatedAt = clock.UtcNow, UpdatedById = user.UserId });
        }
        else
        {
            setting.Value = json;
            setting.UpdatedAt = clock.UtcNow;
            setting.UpdatedById = user.UserId;
        }

        await db.SaveChangesAsync(ct);
        return input;
    }

    /// <summary>Etiket baskısının sonucu denetim kaydına yazılır (kaç etiket istendi, kaçı yazıcıya gönderildi, sonuç).</summary>
    public async Task LogAsync(LabelPrintLog log, CancellationToken ct)
    {
        user.Require(Permissions.ProductsView);
        audit.Record($"Etiket yazdırma: {log.Sent}/{log.Requested} etiket, {log.TemplateName}, {log.PrinterName ?? "tarayıcı"} ({log.Mode}) — {log.Result}" +
                     (string.IsNullOrWhiteSpace(log.Detail) ? "" : $" ({log.Detail})"), "LabelPrint");
        await db.SaveChangesAsync(ct);
    }
}
