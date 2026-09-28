using FluentValidation;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Parties;

public sealed record CustomerListItemDto(
    int Id,
    string Code,
    CustomerType Type,
    string DisplayName,
    string? CompanyName,
    string? FirstName,
    string? LastName,
    string? Phone,
    string? Email,
    string? City,
    string? PriceListName,
    int PaymentTermDays,
    decimal Balance,
    decimal OverdueAmount,
    decimal TotalRevenue,
    int OrderCount,
    DateTime? LastPurchaseAt,
    string Segment,
    bool IsActive);

public sealed record CustomerInput(
    CustomerType Type,
    string? FirstName,
    string? LastName,
    string? CompanyName,
    string? Phone,
    string? Email,
    string? Address,
    string? City,
    string? District,
    string? TaxNumber,
    string? TaxOffice,
    int? PriceListId,
    int? PaymentTermDays,
    decimal CreditLimit,
    string? Notes,
    bool IsActive = true);

public sealed record TopProductDto(int ProductVariantId, string DisplayName, decimal Quantity, decimal Revenue, int? ProductId = null);

public sealed record OpenInvoiceDto(
    int SaleId,
    string SaleNo,
    SaleChannel Channel,
    DateTime SaleDate,
    DateOnly? DueDate,
    decimal GrandTotal,
    decimal PaidAmount,
    decimal Remaining,
    int? DaysOverdue,
    string? OrderNo);

public sealed record RecentSaleDto(int Id, string SaleNo, SaleChannel Channel, DateTime SaleDate, decimal GrandTotal, decimal Remaining,
    SaleStatus Status);

public sealed record RecentPaymentDto(int Id, string PaymentNo, DateTime PaymentDate, decimal Amount, PaymentMethod Method, bool IsCreditNote,
    bool IsCancelled);

public sealed record CustomerAnalyticsDto(
    decimal TotalRevenue,
    decimal TotalPaid,
    decimal Balance,
    decimal OverdueAmount,
    decimal DueSoonAmount,
    int OrderCount,
    decimal AverageOrder,
    DateTime? FirstPurchaseAt,
    DateTime? LastPurchaseAt,
    int? DaysSinceLastPurchase,
    string? TopProductName,
    decimal? GrossProfit,
    string Segment,
    decimal CreditLimit,
    decimal? CreditAvailable);

public sealed record CustomerDetailDto(
    int Id,
    string Code,
    CustomerType Type,
    string DisplayName,
    string? FirstName,
    string? LastName,
    string? CompanyName,
    string? Phone,
    string? Email,
    string? Address,
    string? City,
    string? District,
    string? TaxNumber,
    string? TaxOffice,
    int? PriceListId,
    string? PriceListName,
    int PaymentTermDays,
    decimal CreditLimit,
    string? Notes,
    bool IsActive,
    DateTime CreatedAt,
    CustomerAnalyticsDto Analytics,
    IReadOnlyList<TopProductDto> TopProducts,
    IReadOnlyList<RecentSaleDto> RecentSales,
    IReadOnlyList<RecentPaymentDto> RecentPayments,
    IReadOnlyList<OpenInvoiceDto> OpenInvoices,
    IReadOnlyList<MonthlyAmountDto> MonthlyRevenue,
    int SpecialPriceCount);

public sealed record MonthlyAmountDto(string Month, decimal Amount);

public sealed record SupplierListItemDto(
    int Id,
    string Code,
    string CompanyName,
    string? ContactName,
    string? Phone,
    string? Email,
    string? City,
    int PaymentTermDays,
    decimal Balance,
    decimal TotalPurchases,
    DateTime? LastPurchaseAt,
    int MaterialCount,
    bool IsActive);

public sealed record SupplierInput(
    string CompanyName,
    string? ContactName,
    string? Phone,
    string? Email,
    string? Address,
    string? City,
    string? TaxNumber,
    string? TaxOffice,
    int PaymentTermDays,
    string? Notes,
    bool IsActive = true);

public sealed record SupplierMaterialDto(int MaterialId, string Code, string Name, decimal LastPrice, UnitOfMeasure Unit, DateTime LastPurchaseAt);

public sealed record SupplierReceiptDto(int Id, string ReceiptNo, DateTime ReceiptDate, string? SupplierInvoiceNo, decimal GrandTotal,
    DateOnly? DueDate);

public sealed record SupplierDetailDto(
    int Id,
    string Code,
    string CompanyName,
    string? ContactName,
    string? Phone,
    string? Email,
    string? Address,
    string? City,
    string? TaxNumber,
    string? TaxOffice,
    int PaymentTermDays,
    string? Notes,
    bool IsActive,
    decimal Balance,
    decimal TotalPurchases,
    decimal TotalPaid,
    int ReceiptCount,
    int OpenOrderCount,
    IReadOnlyList<SupplierMaterialDto> Materials,
    IReadOnlyList<SupplierReceiptDto> RecentReceipts,
    IReadOnlyList<RecentPaymentDto> RecentPayments);

public sealed record StatementLineDto(
    int Id,
    DateTime Date,
    AccountTransactionType Type,
    string? DocumentNo,
    string Description,
    decimal Debit,
    decimal Credit,
    decimal Balance,
    DateOnly? DueDate,
    string? SourceType,
    int? SourceId);

public sealed record StatementDto(
    string PartyName,
    AccountType AccountType,
    DateOnly From,
    DateOnly To,
    decimal OpeningBalance,
    decimal TotalDebit,
    decimal TotalCredit,
    decimal ClosingBalance,
    IReadOnlyList<StatementLineDto> Lines);

public sealed record AccountSummaryDto(
    int AccountId,
    AccountType Type,
    int PartyId,
    string PartyCode,
    string PartyName,
    CustomerType? CustomerType,
    string? Phone,
    decimal Balance,
    decimal OverdueAmount,
    decimal DueSoonAmount,
    DateOnly? OldestDueDate,
    DateTime? LastTransactionAt);

public sealed record AgingBucketDto(string Label, decimal Amount, int Count);

public sealed record AccountTransactionRowDto(
    int Id,
    DateTime Date,
    AccountType AccountType,
    int PartyId,
    string PartyName,
    AccountTransactionType Type,
    string? DocumentNo,
    string Description,
    decimal Debit,
    decimal Credit,
    decimal BalanceAfter,
    DateOnly? DueDate,
    string? SourceType = null,
    int? SourceId = null);

public sealed class CustomerQuery : PageQuery
{
    public CustomerType? Type { get; set; }
    public bool? IsActive { get; set; }
    public bool WithBalanceOnly { get; set; }
    public bool OverdueOnly { get; set; }
}

public sealed class SupplierQuery : PageQuery
{
    public bool? IsActive { get; set; }
}

public sealed class AccountQuery : PageQuery
{
    public AccountType? Type { get; set; }
    public bool NonZeroOnly { get; set; } = true;
    public bool OverdueOnly { get; set; }
}

public sealed class AccountTransactionQuery : PageQuery
{
    public AccountType? AccountType { get; set; }
    public int? CustomerId { get; set; }
    public int? SupplierId { get; set; }
    public AccountTransactionType? Type { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class CustomerInputValidator : AbstractValidator<CustomerInput>
{
    public CustomerInputValidator()
    {
        RuleFor(x => x).Must(x => !string.IsNullOrWhiteSpace(x.CompanyName) ||
                                  (!string.IsNullOrWhiteSpace(x.FirstName) && !string.IsNullOrWhiteSpace(x.LastName)))
            .WithMessage("Firma adı veya ad-soyad girilmeli.").WithName("companyName");
        RuleFor(x => x.CompanyName).NotEmpty().When(x => x.Type == CustomerType.Wholesale)
            .WithMessage("Toptan müşteri için firma adı zorunludur.");
        RuleFor(x => x.Email).EmailAddress().When(x => !string.IsNullOrWhiteSpace(x.Email)).WithMessage("Geçerli bir e-posta girin.");
        RuleFor(x => x.Phone).Matches(@"^[0-9 +()\-]{7,20}$").When(x => !string.IsNullOrWhiteSpace(x.Phone))
            .WithMessage("Telefon numarası geçersiz.");
        RuleFor(x => x.TaxNumber).Matches(@"^\d{10,11}$").When(x => !string.IsNullOrWhiteSpace(x.TaxNumber))
            .WithMessage("Vergi no 10, TC kimlik no 11 haneli olmalı.");
        RuleFor(x => x.PaymentTermDays).InclusiveBetween(0, 365).When(x => x.PaymentTermDays is not null)
            .WithMessage("Vade 0–365 gün arasında olmalı.");
        RuleFor(x => x.CreditLimit).GreaterThanOrEqualTo(0).WithMessage("Risk limiti negatif olamaz.");
        RuleFor(x => x.FirstName).MaximumLength(100).WithMessage("Ad en fazla 100 karakter olabilir.");
        RuleFor(x => x.LastName).MaximumLength(100).WithMessage("Soyad en fazla 100 karakter olabilir.");
        RuleFor(x => x.CompanyName).MaximumLength(200).WithMessage("Firma adı en fazla 200 karakter olabilir.");
        RuleFor(x => x.Email).MaximumLength(256);
        RuleFor(x => x.Address).MaximumLength(500).WithMessage("Adres en fazla 500 karakter olabilir.");
        RuleFor(x => x.City).MaximumLength(80);
        RuleFor(x => x.District).MaximumLength(80);
        RuleFor(x => x.TaxOffice).MaximumLength(100);
        RuleFor(x => x.Notes).MaximumLength(2000).WithMessage("Not en fazla 2000 karakter olabilir.");
    }
}

public sealed class SupplierInputValidator : AbstractValidator<SupplierInput>
{
    public SupplierInputValidator()
    {
        RuleFor(x => x.CompanyName).NotEmpty().WithMessage("Firma adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.Email).EmailAddress().When(x => !string.IsNullOrWhiteSpace(x.Email)).WithMessage("Geçerli bir e-posta girin.");
        RuleFor(x => x.TaxNumber).Matches(@"^\d{10,11}$").When(x => !string.IsNullOrWhiteSpace(x.TaxNumber))
            .WithMessage("Vergi no 10, TC kimlik no 11 haneli olmalı.");
        RuleFor(x => x.PaymentTermDays).InclusiveBetween(0, 365).WithMessage("Vade 0–365 gün arasında olmalı.");
        RuleFor(x => x.ContactName).MaximumLength(200);
        RuleFor(x => x.Phone).MaximumLength(40);
        RuleFor(x => x.Email).MaximumLength(256);
        RuleFor(x => x.Address).MaximumLength(500).WithMessage("Adres en fazla 500 karakter olabilir.");
        RuleFor(x => x.City).MaximumLength(80);
        RuleFor(x => x.TaxOffice).MaximumLength(100);
        RuleFor(x => x.Notes).MaximumLength(2000).WithMessage("Not en fazla 2000 karakter olabilir.");
    }
}

/// <summary>Basit müşteri segmentasyonu (RFM): son alışveriş, sıklık ve tutara göre.</summary>
public static class CustomerSegments
{
    public const string New = "Yeni";
    public const string Vip = "VIP";
    public const string Loyal = "Sadık";
    public const string Active = "Aktif";
    public const string AtRisk = "Riskli";
    public const string Lost = "Kayıp";
    public const string None = "Alışveriş yok";

    public static string Of(int orderCount, decimal revenue, int? daysSinceLast, decimal vipThreshold)
    {
        if (orderCount == 0 || daysSinceLast is null)
        {
            return None;
        }

        if (daysSinceLast > 120)
        {
            return Lost;
        }

        if (daysSinceLast > 60)
        {
            return AtRisk;
        }

        if (revenue >= vipThreshold && vipThreshold > 0)
        {
            return Vip;
        }

        if (orderCount >= 5)
        {
            return Loyal;
        }

        return orderCount <= 1 ? New : Active;
    }
}
