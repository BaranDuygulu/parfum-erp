using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Domain.Finance;

/// <summary>Kasa, banka veya POS hesabı. Para hareketleri burada izlenir.</summary>
public class CashAccount : SoftDeletableEntity, IAuditable
{
    public string Name { get; set; } = "";
    public CashAccountType Type { get; set; }
    public string? Iban { get; set; }
    public string Currency { get; set; } = "TRY";
    public decimal Balance { get; set; }
    public bool IsActive { get; set; } = true;
    public byte[] RowVersion { get; set; } = [];
}

public class CashTransaction : BaseEntity
{
    public int CashAccountId { get; set; }
    public CashAccount CashAccount { get; set; } = null!;
    public DateTime TransactionDate { get; set; }
    /// <summary>İşaretli tutar: + giriş, − çıkış.</summary>
    public decimal Amount { get; set; }
    public decimal BalanceAfter { get; set; }
    public CashTransactionCategory Category { get; set; }
    /// <summary>Gider fişlerinde gider türü (Kira, Elektrik, Kargo...).</summary>
    public string? ExpenseCategory { get; set; }
    public string? DocumentNo { get; set; }
    public string? SourceType { get; set; }
    public int? SourceId { get; set; }
    public string Description { get; set; } = "";
}

/// <summary>Tahsilat (müşteriden) veya ödeme (tedarikçiye).</summary>
public class Payment : BaseEntity, IAuditable
{
    public string PaymentNo { get; set; } = "";
    public PaymentDirection Direction { get; set; }
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public int? SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public decimal Amount { get; set; }
    public PaymentMethod Method { get; set; }
    /// <summary>Paranın girdiği/çıktığı kasa-banka hesabı. İade alacak dekontunda boştur (para hareketi yoktur).</summary>
    public int? CashAccountId { get; set; }
    public CashAccount? CashAccount { get; set; }
    public DateTime PaymentDate { get; set; }
    public string? Description { get; set; }
    /// <summary>Bilgi amaçlı: hangi sipariş için alındığı (peşinat vb.). Dağıtımda önce bu siparişin sevkiyatları kapatılır.</summary>
    public int? WholesaleOrderId { get; set; }
    public WholesaleOrder? WholesaleOrder { get; set; }
    /// <summary>Henüz bir satışa dağıtılmamış tutar (müşteri avansı / alacağı).</summary>
    public decimal UnallocatedAmount { get; set; }
    /// <summary>
    /// İade alacak dekontu: cariye alacak yazılan iade, açık satışları kapatmak için ödeme gibi dağıtılır
    /// ama kasaya para girmez ve cariye ikinci kez yazılmaz.
    /// </summary>
    public bool IsCreditNote { get; set; }
    public bool IsCancelled { get; set; }
    public DateTime? CancelledAt { get; set; }

    public List<PaymentAllocation> Allocations { get; set; } = [];
}

/// <summary>Tahsilatın hangi satış belgesini kapattığı (vade takibi için).</summary>
public class PaymentAllocation
{
    public int Id { get; set; }
    public int PaymentId { get; set; }
    public Payment Payment { get; set; } = null!;
    public int SaleId { get; set; }
    public Sale Sale { get; set; } = null!;
    public decimal Amount { get; set; }
    public DateTime CreatedAt { get; set; }
}
