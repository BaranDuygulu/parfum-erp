using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Pricing;

namespace ParfumErp.Domain.Parties;

public class Customer : SoftDeletableEntity, IAuditable
{
    public string Code { get; set; } = "";
    public CustomerType Type { get; set; }
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? CompanyName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }
    public string? District { get; set; }
    public string? TaxNumber { get; set; }
    public string? TaxOffice { get; set; }
    /// <summary>Atanmış fiyat listesi (boşsa varsayılan liste).</summary>
    public int? PriceListId { get; set; }
    public PriceList? PriceList { get; set; }
    /// <summary>Vade (gün). Toptan sevkiyatın vadesi = sevk tarihi + bu değer.</summary>
    public int PaymentTermDays { get; set; }
    /// <summary>Risk limiti. 0 = sınırsız.</summary>
    public decimal CreditLimit { get; set; }
    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;

    public Account? Account { get; set; }
    public List<CustomerPriceListItem> SpecialPrices { get; set; } = [];

    public string DisplayName =>
        !string.IsNullOrWhiteSpace(CompanyName) ? CompanyName! : $"{FirstName} {LastName}".Trim();
}

public class Supplier : SoftDeletableEntity, IAuditable
{
    public string Code { get; set; } = "";
    public string CompanyName { get; set; } = "";
    public string? ContactName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }
    public string? TaxNumber { get; set; }
    public string? TaxOffice { get; set; }
    public int PaymentTermDays { get; set; } = 30;
    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;

    public Account? Account { get; set; }
}

/// <summary>
/// Cari hesap. <see cref="Balance"/> her zaman "karşı tarafla aramızdaki açık tutar"dır:
/// müşteride pozitif = müşteri bize borçlu; tedarikçide pozitif = biz tedarikçiye borçluyuz.
/// </summary>
public class Account : BaseEntity
{
    public AccountType Type { get; set; }
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public int? SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public decimal Balance { get; set; }
    public byte[] RowVersion { get; set; } = [];

    public List<AccountTransaction> Transactions { get; set; } = [];
}

/// <summary>
/// Cari hareket. Müşteri hesabında Borç (Debit) bakiyeyi artırır, Alacak (Credit) azaltır.
/// Tedarikçi hesabında tersi: Alacak (alış) bakiyeyi artırır, Borç (ödeme) azaltır.
/// </summary>
public class AccountTransaction : BaseEntity
{
    public int AccountId { get; set; }
    public Account Account { get; set; } = null!;
    public DateTime TransactionDate { get; set; }
    public AccountTransactionType Type { get; set; }
    public decimal Debit { get; set; }
    public decimal Credit { get; set; }
    public decimal BalanceAfter { get; set; }
    public string? DocumentNo { get; set; }
    public string? SourceType { get; set; }
    public int? SourceId { get; set; }
    public string Description { get; set; } = "";
    public DateOnly? DueDate { get; set; }
}
