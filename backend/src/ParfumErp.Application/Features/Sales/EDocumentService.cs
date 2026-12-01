using System.Text.RegularExpressions;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

public sealed record EDocumentProviderStatusDto(string Name, bool IsConfigured, string Description);

public sealed record EDocumentDto(
    int Id,
    int SaleId,
    string SaleNo,
    string DocumentType,
    string Status,
    string StatusLabel,
    Guid Ettn,
    string Provider,
    string? ProviderDocumentId,
    string? DocumentNo,
    string ReceiverName,
    string? ReceiverTaxNumber,
    decimal GrandTotal,
    int Attempts,
    DateTime CreatedAt,
    DateTime? LastAttemptAt,
    DateTime? SentAt,
    DateTime? AcceptedAt,
    string? LastError,
    string? CancelReason);

/// <summary>Satış detayındaki e-Belge bölümü: mevcut belge, entegratör durumu ve gönderim için eksik bilgiler.</summary>
public sealed record SaleEDocumentDto(
    EDocumentProviderStatusDto Provider,
    EDocumentDto? Document,
    string SuggestedType,
    IReadOnlyList<string> MissingInfo,
    bool CanPrepare);

public sealed record PrepareEDocumentInput(EDocumentType? DocumentType);

public sealed record CancelEDocumentInput(string Reason);

public sealed class CancelEDocumentInputValidator : AbstractValidator<CancelEDocumentInput>
{
    public CancelEDocumentInputValidator() =>
        RuleFor(x => x.Reason).NotEmpty().WithMessage("İptal gerekçesi yazın.").MaximumLength(300);
}

/// <summary>
/// e-Fatura / e-Arşiv belge hazırlama ve durum takibi. Entegratör seçilene kadar varsayılan sağlayıcı hiçbir belge göndermez:
/// program yalnız taslak hazırlar (ETTN bir kez atanır, tutarlar satış kaydından alınır) ve eksik firma/müşteri bilgilerini listeler.
/// Resmî fatura numarası yalnız entegratör kabul ettiğinde yazılır. KDV yeniden hesaplanmaz.
/// </summary>
public sealed class EDocumentService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    SettingsReader settings,
    IEDocumentProvider provider,
    IAuditTrail audit)
{
    /// <summary>GİB'in kimliği bilinmeyen nihai tüketici için kullanılan TCKN.</summary>
    public const string UnknownConsumerId = "11111111111";

    private static readonly Regex TaxNumberPattern = new(@"^\d{10,11}$", RegexOptions.Compiled);

    public EDocumentProviderStatusDto ProviderStatus() => provider.IsConfigured
        ? new EDocumentProviderStatusDto(provider.Name, true, "e-Fatura / e-Arşiv belgeleri entegratör üzerinden gönderilir.")
        : new EDocumentProviderStatusDto(provider.Name, false,
            "e-Fatura / e-Arşiv entegratörü yapılandırılmadı. Program yalnız taslak hazırlar; resmî fatura kesilmez ve GİB'e hiçbir şey gönderilmez.");

    public async Task<SaleEDocumentDto> ForSaleAsync(int saleId, CancellationToken ct)
    {
        user.Require(Permissions.SalesView);
        var sale = await LoadSaleAsync(saleId, ct);
        var document = await db.EDocuments.AsNoTracking()
            .Where(d => d.SaleId == saleId && d.Status != EDocumentStatus.Cancelled)
            .OrderByDescending(d => d.Id).FirstOrDefaultAsync(ct);
        var type = document?.DocumentType ?? SuggestType(sale);
        var missing = await MissingInfoAsync(sale, type, ct);
        return new SaleEDocumentDto(ProviderStatus(), document is null ? null : ToDto(document, sale.SaleNo), type.ToString(), missing,
            document is null && sale.Status != SaleStatus.Cancelled);
    }

    /// <summary>Taslak belge hazırlar (ETTN bir kez atanır). Aynı satış için iptal edilmemiş belge varsa onu döndürür.</summary>
    public async Task<EDocumentDto> PrepareAsync(int saleId, PrepareEDocumentInput input, CancellationToken ct)
    {
        user.Require(Permissions.EDocumentsManage);
        var sale = await LoadSaleAsync(saleId, ct);
        if (sale.Status == SaleStatus.Cancelled)
        {
            throw new BusinessRuleException("İptal edilmiş satış için e-belge hazırlanamaz.", "sale_cancelled");
        }

        var existing = await db.EDocuments.FirstOrDefaultAsync(d => d.SaleId == saleId && d.Status != EDocumentStatus.Cancelled, ct);
        if (existing is not null)
        {
            return ToDto(existing, sale.SaleNo);
        }

        var type = input.DocumentType ?? SuggestType(sale);
        if (type == EDocumentType.EInvoice && string.IsNullOrWhiteSpace(sale.Customer?.TaxNumber))
        {
            throw new BusinessRuleException("e-Fatura için müşterinin vergi / TC kimlik numarası gerekli. Müşteri kaydını tamamlayın ya da e-Arşiv seçin.",
                "receiver_tax_number_required");
        }

        var document = new EDocument
        {
            SaleId = sale.Id,
            DocumentType = type,
            Status = EDocumentStatus.Draft,
            Ettn = Guid.NewGuid(),
            Provider = provider.Name,
            ReceiverName = sale.Customer?.DisplayName ?? "Nihai tüketici",
            ReceiverTaxNumber = sale.Customer?.TaxNumber?.Trim() is { Length: > 0 } tax ? tax : null,
            GrandTotal = sale.GrandTotal,
        };
        db.EDocuments.Add(document);
        await db.SaveChangesAsync(ct);
        audit.Record($"{sale.SaleNo} için {TypeLabel(type)} taslağı hazırlandı (ETTN {document.Ettn}).", nameof(EDocument), document.Id.ToString());
        await db.SaveChangesAsync(ct);
        return ToDto(document, sale.SaleNo);
    }

    /// <summary>Taslağı entegratöre gönderir. Entegratör yapılandırılmadıysa ya da bilgi eksikse hiçbir şey gönderilmez.</summary>
    public async Task<EDocumentDto> SendAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.EDocumentsManage);
        var document = await db.EDocuments.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw NotFoundException.For("e-Belge", id);
        var sale = await LoadSaleAsync(document.SaleId, ct);

        if (!provider.IsConfigured)
        {
            throw new BusinessRuleException(
                "e-Fatura / e-Arşiv entegratörü yapılandırılmadı. Belge gönderilmedi; taslak saklandı. Entegratör bilgileri girildiğinde gönderilebilir.",
                "edocument_provider_not_configured");
        }

        if (document.Status is not (EDocumentStatus.Draft or EDocumentStatus.Failed))
        {
            throw new BusinessRuleException("Yalnız taslak ya da hatalı belge gönderilebilir.", "invalid_status");
        }

        if (sale.Status == SaleStatus.Cancelled)
        {
            throw new BusinessRuleException("Satış iptal edilmiş; belge gönderilemez. Belgeyi iptal edin.", "sale_cancelled");
        }

        var missing = await MissingInfoAsync(sale, document.DocumentType, ct);
        if (missing.Count > 0)
        {
            throw new BusinessRuleException("Belge gönderilemedi, eksik bilgi var: " + string.Join("; ", missing), "edocument_missing_info");
        }

        var payload = await BuildPayloadAsync(document, sale, ct);
        document.Attempts++;
        document.LastAttemptAt = clock.UtcNow;
        EDocumentResult result;
        try
        {
            result = await provider.SendAsync(payload, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            result = new EDocumentResult(EDocumentOutcome.Failed, null, null, "Entegratöre ulaşılamadı: " + ex.Message);
        }

        Apply(document, sale, result);
        audit.Record($"{sale.SaleNo} e-belge gönderimi: {StatusLabel(document.Status)}{(document.DocumentNo is null ? "" : $" ({document.DocumentNo})")}",
            nameof(EDocument), document.Id.ToString());
        await db.SaveChangesAsync(ct);
        return ToDto(document, sale.SaleNo);
    }

    /// <summary>Gönderilmiş belgenin son durumunu entegratörden sorgular.</summary>
    public async Task<EDocumentDto> RefreshAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.EDocumentsManage);
        var document = await db.EDocuments.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw NotFoundException.For("e-Belge", id);
        var sale = await LoadSaleAsync(document.SaleId, ct);
        if (document.Status != EDocumentStatus.Sent)
        {
            return ToDto(document, sale.SaleNo);
        }

        if (!provider.IsConfigured)
        {
            throw new BusinessRuleException("e-Fatura entegratörü yapılandırılmadı; durum sorgulanamaz.", "edocument_provider_not_configured");
        }

        var result = await provider.QueryStatusAsync(document.Ettn, document.ProviderDocumentId, ct);
        Apply(document, sale, result);
        await db.SaveChangesAsync(ct);
        return ToDto(document, sale.SaleNo);
    }

    /// <summary>Gönderilmemiş (taslak / hatalı / reddedilmiş) belgeyi iptal eder. Kesilmiş belge programdan iptal edilemez.</summary>
    public async Task<EDocumentDto> CancelAsync(int id, CancelEDocumentInput input, CancellationToken ct)
    {
        user.Require(Permissions.EDocumentsManage);
        var document = await db.EDocuments.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw NotFoundException.For("e-Belge", id);
        var saleNo = await db.Sales.Where(s => s.Id == document.SaleId).Select(s => s.SaleNo).FirstAsync(ct);
        if (document.Status is EDocumentStatus.Sent or EDocumentStatus.Accepted)
        {
            throw new BusinessRuleException(
                "Entegratöre gönderilmiş belge programdan iptal edilemez. İptal / iade faturasını entegratör portalından düzenleyin.", "invalid_status");
        }

        if (document.Status == EDocumentStatus.Cancelled)
        {
            return ToDto(document, saleNo);
        }

        document.Status = EDocumentStatus.Cancelled;
        document.CancelReason = input.Reason.Trim();
        audit.Record($"{saleNo} e-belge taslağı iptal edildi: {document.CancelReason}", nameof(EDocument), document.Id.ToString());
        await db.SaveChangesAsync(ct);
        return ToDto(document, saleNo);
    }

    public async Task<IReadOnlyList<EDocumentDto>> ListAsync(string? status, CancellationToken ct)
    {
        user.Require(Permissions.SalesView);
        var query = db.EDocuments.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<EDocumentStatus>(status, true, out var parsed))
        {
            query = query.Where(d => d.Status == parsed);
        }

        var rows = await query.OrderByDescending(d => d.Id).Take(500).Select(d => new { d, d.Sale.SaleNo }).ToListAsync(ct);
        return rows.Select(r => ToDto(r.d, r.SaleNo)).ToList();
    }

    /// <summary>Entegratöre gidecek içerik (önizleme ve gönderim için aynı). Tutarlar satıştan olduğu gibi alınır.</summary>
    public async Task<EDocumentPayload> PayloadAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.EDocumentsManage);
        var document = await db.EDocuments.AsNoTracking().FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw NotFoundException.For("e-Belge", id);
        var sale = await LoadSaleAsync(document.SaleId, ct);
        return await BuildPayloadAsync(document, sale, ct);
    }

    // ------------------------------------------------------------------

    private async Task<Sale> LoadSaleAsync(int saleId, CancellationToken ct) =>
        await db.Sales.Include(s => s.Customer)
            .Include(s => s.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
            .FirstOrDefaultAsync(s => s.Id == saleId, ct)
        ?? throw NotFoundException.For("Satış", saleId);

    /// <summary>Müşterinin 10 haneli vergi numarası varsa e-Fatura önerilir; mükellefiyet entegratörden doğrulanmadan kesinleşmez.</summary>
    private static EDocumentType SuggestType(Sale sale) =>
        sale.Customer?.TaxNumber?.Trim() is { Length: 10 } ? EDocumentType.EInvoice : EDocumentType.EArchive;

    private async Task<IReadOnlyList<string>> MissingInfoAsync(Sale sale, EDocumentType type, CancellationToken ct)
    {
        var missing = new List<string>();
        var legalName = await settings.GetAsync(SettingKeys.CompanyLegalName, ct);
        var taxNumber = await settings.GetAsync(SettingKeys.CompanyTaxNumber, ct);
        var taxOffice = await settings.GetAsync(SettingKeys.CompanyTaxOffice, ct);
        var address = await settings.GetAsync(SettingKeys.CompanyAddress, ct);
        if (string.IsNullOrWhiteSpace(legalName))
        {
            missing.Add("Firma ticari unvanı (Ayarlar › Firma)");
        }

        if (string.IsNullOrWhiteSpace(taxNumber) || !TaxNumberPattern.IsMatch(taxNumber.Trim()))
        {
            missing.Add("Firma vergi numarası (10 hane) / TC kimlik no (11 hane)");
        }

        if (string.IsNullOrWhiteSpace(taxOffice))
        {
            missing.Add("Firma vergi dairesi");
        }

        if (string.IsNullOrWhiteSpace(address))
        {
            missing.Add("Firma adresi");
        }

        var customer = sale.Customer;
        if (type == EDocumentType.EInvoice)
        {
            if (customer is null)
            {
                missing.Add("e-Fatura için müşteri seçilmeli");
            }
            else
            {
                if (string.IsNullOrWhiteSpace(customer.TaxNumber) || !TaxNumberPattern.IsMatch(customer.TaxNumber.Trim()))
                {
                    missing.Add("Müşteri vergi / TC kimlik numarası");
                }

                if (string.IsNullOrWhiteSpace(customer.TaxOffice) && customer.TaxNumber?.Trim().Length == 10)
                {
                    missing.Add("Müşteri vergi dairesi");
                }

                if (string.IsNullOrWhiteSpace(customer.Address))
                {
                    missing.Add("Müşteri adresi");
                }
            }
        }
        else if (customer?.TaxNumber is { Length: > 0 } tax && !TaxNumberPattern.IsMatch(tax.Trim()))
        {
            missing.Add("Müşteri vergi / TC kimlik numarası hatalı (10 ya da 11 hane olmalı)");
        }

        return missing;
    }

    private async Task<EDocumentPayload> BuildPayloadAsync(EDocument document, Sale sale, CancellationToken ct)
    {
        var seller = new EDocumentParty(
            await settings.GetAsync(SettingKeys.CompanyLegalName, ct) ?? await settings.GetAsync(SettingKeys.CompanyName, ct) ?? "",
            await settings.GetAsync(SettingKeys.CompanyTaxNumber, ct),
            await settings.GetAsync(SettingKeys.CompanyTaxOffice, ct),
            await settings.GetAsync(SettingKeys.CompanyAddress, ct),
            await settings.GetAsync(SettingKeys.CompanyPhone, ct),
            await settings.GetAsync(SettingKeys.CompanyEmail, ct));
        var customer = sale.Customer;
        var buyer = customer is null
            ? new EDocumentParty("Nihai tüketici", UnknownConsumerId, null, null, null, null)
            : new EDocumentParty(customer.DisplayName,
                string.IsNullOrWhiteSpace(customer.TaxNumber) ? UnknownConsumerId : customer.TaxNumber.Trim(),
                customer.TaxOffice, JoinAddress(customer.Address, customer.District, customer.City), customer.Phone, customer.Email);

        // Satış birim fiyatı belgenin KDV kuralına göre dahil/hariç olabilir; entegratöre KDV hariç birim fiyat ve satıştaki
        // net / KDV / toplam tutarlar olduğu gibi verilir (yeniden hesaplanmaz).
        var lines = sale.Items.Select(i =>
        {
            var name = $"{i.ProductVariant.Product.Name} {i.ProductVariant.Name}".Trim();
            var unitNet = sale.PricesIncludeVat && i.VatRate > 0 ? Math.Round(i.UnitPrice / (1 + i.VatRate / 100m), 4) : i.UnitPrice;
            return new EDocumentLine(i.IsGift ? name + " (hediye)" : name, i.Quantity, "Adet", unitNet, i.DiscountAmount, i.VatRate,
                i.NetAmount, i.VatAmount, i.LineTotal);
        }).ToList();

        return new EDocumentPayload(document.Ettn, document.DocumentType.ToString(), sale.SaleNo, sale.SaleDate,
            await settings.GetAsync(SettingKeys.Currency, ct) ?? "TRY", seller, buyer, lines,
            sale.NetTotal, sale.DiscountTotal, sale.VatTotal, sale.GrandTotal, sale.Notes);
    }

    private void Apply(EDocument document, Sale sale, EDocumentResult result)
    {
        document.ProviderDocumentId = result.ProviderDocumentId ?? document.ProviderDocumentId;
        switch (result.Outcome)
        {
            case EDocumentOutcome.Sent:
                document.Status = EDocumentStatus.Sent;
                document.SentAt ??= clock.UtcNow;
                document.LastError = null;
                break;
            case EDocumentOutcome.Accepted:
                document.Status = EDocumentStatus.Accepted;
                document.SentAt ??= clock.UtcNow;
                document.AcceptedAt = clock.UtcNow;
                document.DocumentNo = result.DocumentNo?.Trim();
                document.LastError = null;
                if (!string.IsNullOrWhiteSpace(document.DocumentNo))
                {
                    sale.InvoiceNo = document.DocumentNo;
                }

                break;
            case EDocumentOutcome.Rejected:
                document.Status = EDocumentStatus.Rejected;
                document.LastError = Trim(result.Message, 1000);
                break;
            default:
                document.Status = EDocumentStatus.Failed;
                document.LastError = Trim(result.Message, 1000);
                break;
        }
    }

    public static string StatusLabel(EDocumentStatus status) => status switch
    {
        EDocumentStatus.Draft => "Taslak (gönderilmedi)",
        EDocumentStatus.Sent => "Gönderildi, yanıt bekleniyor",
        EDocumentStatus.Accepted => "Kabul edildi",
        EDocumentStatus.Rejected => "Reddedildi",
        EDocumentStatus.Failed => "Gönderim hatası",
        EDocumentStatus.Cancelled => "İptal (gönderilmedi)",
        _ => status.ToString(),
    };

    private static string TypeLabel(EDocumentType type) => type == EDocumentType.EInvoice ? "e-Fatura" : "e-Arşiv fatura";

    private static string? JoinAddress(params string?[] parts)
    {
        var joined = string.Join(", ", parts.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!.Trim()));
        return joined.Length == 0 ? null : joined;
    }

    private static string? Trim(string? value, int max) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim().Length <= max ? value.Trim() : value.Trim()[..max];

    private static EDocumentDto ToDto(EDocument d, string saleNo) => new(
        d.Id, d.SaleId, saleNo, d.DocumentType.ToString(), d.Status.ToString(), StatusLabel(d.Status), d.Ettn, d.Provider,
        d.ProviderDocumentId, d.DocumentNo, d.ReceiverName, d.ReceiverTaxNumber, d.GrandTotal, d.Attempts, d.CreatedAt,
        d.LastAttemptAt, d.SentAt, d.AcceptedAt, d.LastError, d.CancelReason);
}
