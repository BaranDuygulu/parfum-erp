using FluentValidation;
using ParfumErp.Domain.Intermediaries;

namespace ParfumErp.Application.Features.Intermediaries;

// ---------------- Ana işletme (yönetim) ----------------

/// <summary>
/// Bir dönemin rakamları. Ana işletme cirosu ile aracı cirosu ayrı alanlardır; asla toplanmaz.
/// Ana işletmenin kârı bu kayıtta yoktur (aracı portalına hiç gitmez); yönetim ekranında ayrı alandır.
/// </summary>
public sealed record IntermediaryFigures(
    int SalesCount,
    decimal MainRevenue,        // ana işletmenin aracıya satış cirosu = aracının alış toplamı (KDV hariç, ana işletme belgelerinden)
    decimal EndTurnover,        // aracının son müşteriye satış toplamı (aracının cirosu)
    decimal IntermediaryMargin, // aracının brüt fiyat farkı
    decimal IntermediaryCollections);

public sealed record IntermediaryListItemDto(
    int Id,
    string Name,
    string? Phone,
    string? Email,
    bool IsActive,
    int CustomerId,
    string? LoginEmail,
    decimal Balance,
    IntermediaryFigures ThisMonth,
    decimal? ThisMonthMainProfit);

public sealed record IntermediarySaleLineDto(
    int ProductVariantId,
    string ProductName,
    string Sku,
    decimal Quantity,
    decimal ReferencePrice,
    decimal PurchaseUnitPrice,
    decimal EndUnitPrice,
    decimal PurchaseTotal,
    decimal EndTotal,
    decimal VatRate = 0,
    decimal EndVatAmount = 0,
    string? Barcode = null);

public sealed record IntermediarySaleDto(
    int Id,
    string SaleNo,
    DateTime SaleDate,
    IntermediarySaleStatus Status,
    int? CustomerId,
    string? CustomerName,
    int? MainSaleId,
    string? MainSaleNo,
    decimal EndTotal,
    decimal PurchaseTotal,
    decimal Margin,
    decimal? MainGrandTotal,
    string? Notes,
    IReadOnlyList<IntermediarySaleLineDto> Lines,
    bool PricesIncludeVat = false,
    decimal EndVatTotal = 0,
    decimal EndGrandTotal = 0,
    DateTime? CancelledAt = null,
    string? CancelReason = null);

public sealed record IntermediaryCollectionDto(
    int Id,
    DateTime CollectedAt,
    decimal Amount,
    string Method,
    string? CustomerName,
    string? SaleNo,
    string? Notes);

public sealed record IntermediaryDetailDto(
    int Id,
    string Name,
    string? Phone,
    string? Email,
    string? Notes,
    bool IsActive,
    int CustomerId,
    string CustomerCode,
    int? WarehouseId,
    int PaymentTermDays,
    decimal CreditLimit,
    string? LoginEmail,
    bool LoginMustChangePassword,
    decimal Balance,
    IntermediaryFigures ThisMonth,
    IntermediaryFigures AllTime,
    decimal? ThisMonthMainProfit,
    decimal? AllTimeMainProfit,
    IReadOnlyList<IntermediarySaleDto> RecentSales,
    IReadOnlyList<IntermediaryCollectionDto> RecentCollections,
    IReadOnlyList<IntermediaryHoldingDto> Holdings,
    IReadOnlyList<IntermediaryPurchaseSummaryDto> RecentPurchases);

public sealed record IntermediaryInput(
    string Name,
    string? Phone,
    string? Email,
    string? Notes,
    bool IsActive,
    int? WarehouseId,
    int PaymentTermDays,
    decimal CreditLimit,
    string? LoginEmail,
    string? LoginPassword);

public sealed class IntermediaryInputValidator : AbstractValidator<IntermediaryInput>
{
    public IntermediaryInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Aracı adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.PaymentTermDays).InclusiveBetween(0, 365);
        RuleFor(x => x.CreditLimit).GreaterThanOrEqualTo(0);
        RuleFor(x => x.Email).EmailAddress().When(x => !string.IsNullOrWhiteSpace(x.Email)).WithMessage("Geçerli bir e-posta girin.");
        RuleFor(x => x.LoginEmail).EmailAddress().When(x => !string.IsNullOrWhiteSpace(x.LoginEmail)).WithMessage("Giriş e-postası geçerli değil.");
        RuleFor(x => x.LoginPassword!).SetValidator(new Auth.PasswordPolicyValidator()).When(x => !string.IsNullOrEmpty(x.LoginPassword));
    }
}

/// <summary>Ana işletme raporu: dönem içinde doğrudan satışlar ve aracı üzerinden satışlar ayrı ayrı.</summary>
public sealed record ChannelSplitDto(
    DateOnly From,
    DateOnly To,
    decimal TotalRevenue,
    decimal DirectRevenue,
    decimal IntermediaryRevenue,
    decimal? TotalGrossProfit,
    decimal? DirectGrossProfit,
    decimal? IntermediaryGrossProfit,
    decimal IntermediaryEndTurnover,
    decimal IntermediaryMargin);

// ---------------- Aracı portalı ----------------

public sealed record PortalSummaryDto(
    int IntermediaryId,
    string Name,
    decimal DebtToMain,
    IntermediaryFigures Today,
    IntermediaryFigures ThisMonth);

public sealed record PortalProductDto(
    int ProductVariantId,
    string ProductName,
    string Sku,
    string? Barcode,
    string? ImageUrl,
    decimal ReferencePrice,
    decimal PurchasePrice,
    bool PurchasePriceIncludesVat,
    decimal Available,
    decimal VatRate = 0);

public sealed record PortalCustomerDto(int Id, string Name, string? Phone, string? Notes, DateTime CreatedAt);

public sealed record PortalCustomerInput(string Name, string? Phone, string? Notes);

public sealed class PortalCustomerInputValidator : AbstractValidator<PortalCustomerInput>
{
    public PortalCustomerInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Müşteri adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.Phone).MaximumLength(40);
    }
}

public sealed record PortalSaleLineInput(int ProductVariantId, decimal Quantity, decimal EndUnitPrice);

public sealed record PortalCollectionPart(decimal Amount, string Method);

public sealed record PortalSaleInput(
    string ClientRequestId,
    int? CustomerId,
    IReadOnlyList<PortalSaleLineInput> Lines,
    string? Notes,
    PortalCollectionPart? Collection,
    /// <summary>Girilen son müşteri fiyatları KDV dahil mi?</summary>
    bool PricesIncludeVat = false);

public sealed class PortalSaleInputValidator : AbstractValidator<PortalSaleInput>
{
    public PortalSaleInputValidator()
    {
        RuleFor(x => x.ClientRequestId).NotEmpty().MaximumLength(80);
        RuleFor(x => x.Lines).NotEmpty().WithMessage("En az bir ürün ekleyin.");
        RuleForEach(x => x.Lines).ChildRules(l =>
        {
            l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Miktar sıfırdan büyük olmalı.").LessThanOrEqualTo(10000);
            l.RuleFor(x => x.EndUnitPrice).GreaterThanOrEqualTo(0).WithMessage("Satış fiyatı negatif olamaz.");
        });
        RuleFor(x => x.Collection!.Amount).GreaterThanOrEqualTo(0).When(x => x.Collection is not null);
    }
}

public sealed record PortalCollectionInput(string ClientRequestId, int? CustomerId, int? SaleId, decimal Amount, string Method, string? Notes);

public sealed class PortalCollectionInputValidator : AbstractValidator<PortalCollectionInput>
{
    public PortalCollectionInputValidator()
    {
        RuleFor(x => x.ClientRequestId).NotEmpty().MaximumLength(80);
        RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Tutar sıfırdan büyük olmalı.");
        RuleFor(x => x.Method).Must(m => m is "Cash" or "Card" or "BankTransfer" or "Other").WithMessage("Ödeme türü geçersiz.");
    }
}

public sealed record PortalReportRow(string Period, IntermediaryFigures Figures);

public sealed record PortalReportDto(DateOnly From, DateOnly To, string GroupBy, IntermediaryFigures Total, decimal DebtToMain,
    IReadOnlyList<PortalReportRow> Rows);

// ---------------- Aracıya satış (Satıcı 1 → Satıcı 2) ----------------

/// <summary>Ana işletmenin aracıya satış satırı. Birim fiyat elle girilir (KDV kuralı <see cref="IntermediaryPurchaseInput.PricesIncludeVat"/>).</summary>
public sealed record IntermediaryPurchaseLineInput(int ProductVariantId, decimal Quantity, decimal UnitPrice);

public sealed record IntermediaryPurchaseInput(
    string ClientRequestId,
    IReadOnlyList<IntermediaryPurchaseLineInput> Lines,
    bool PricesIncludeVat = false,
    string? Notes = null);

public sealed class IntermediaryPurchaseInputValidator : AbstractValidator<IntermediaryPurchaseInput>
{
    public IntermediaryPurchaseInputValidator()
    {
        RuleFor(x => x.ClientRequestId).NotEmpty().MaximumLength(50);
        RuleFor(x => x.Lines).NotEmpty().WithMessage("En az bir ürün ekleyin.");
        RuleForEach(x => x.Lines).ChildRules(l =>
        {
            l.RuleFor(x => x.ProductVariantId).GreaterThan(0);
            l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Miktar sıfırdan büyük olmalı.")
                .Must(q => q == Math.Floor(q)).WithMessage("Miktar tam sayı olmalı.").LessThanOrEqualTo(100000);
            l.RuleFor(x => x.UnitPrice).GreaterThanOrEqualTo(0).WithMessage("Birim fiyat negatif olamaz.");
        });
        RuleFor(x => x.Notes).MaximumLength(500);
    }
}

/// <summary>Aracının elindeki stok: ana işletmeden aldığı (iadeler düşülmüş) − kendi müşterilerine sattığı.</summary>
public sealed record IntermediaryHoldingDto(
    int ProductVariantId,
    string ProductName,
    string Sku,
    string? Barcode,
    string? ImageUrl,
    decimal ReferencePrice,
    decimal Purchased,
    decimal Sold,
    decimal OnHand,
    decimal AveragePurchasePrice,
    decimal VatRate,
    /// <summary>Satışa uygun miktar (rezervasyon olmadığı için elindeki miktar; eksiye düşmez).</summary>
    decimal Available);

/// <summary>Ana işletmenin aracıya yaptığı satış belgesi (özet).</summary>
public sealed record IntermediaryPurchaseSummaryDto(
    int SaleId,
    string SaleNo,
    DateTime SaleDate,
    decimal Quantity,
    decimal NetTotal,
    decimal GrandTotal,
    bool PricesIncludeVat,
    string Status);

/// <summary>İptal gerekçesi.</summary>
public sealed record CancelEndSaleInput(string Reason);
