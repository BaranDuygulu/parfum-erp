using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Inventory;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Pricing;

namespace ParfumErp.Domain.Sales;

/// <summary>
/// Gerçekleşmiş satış belgesi (fiş / fatura). Perakende POS satışı veya toptan siparişin sevkiyatı.
/// Ciro, kâr ve stok raporları yalnızca bu tabloya dayanır.
/// </summary>
public class Sale : BaseEntity
{
    public string SaleNo { get; set; } = "";
    public SaleChannel Channel { get; set; }
    public SaleStatus Status { get; set; } = SaleStatus.Completed;
    public DateTime SaleDate { get; set; }
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public int? WholesaleOrderId { get; set; }
    public WholesaleOrder? WholesaleOrder { get; set; }
    public bool PricesIncludeVat { get; set; }

    /// <summary>İskonto öncesi KDV hariç tutar.</summary>
    public decimal GrossAmount { get; set; }
    public decimal DiscountTotal { get; set; }
    /// <summary>KDV hariç net tutar (ciro).</summary>
    public decimal NetTotal { get; set; }
    public decimal VatTotal { get; set; }
    /// <summary>Genel toplam (KDV dahil, tahsil edilecek tutar).</summary>
    public decimal GrandTotal { get; set; }
    /// <summary>Satılan malın maliyeti (lotların gerçek maliyetinden).</summary>
    public decimal CostTotal { get; set; }
    /// <summary>Brüt kâr = NetTotal − CostTotal.</summary>
    public decimal GrossProfit { get; set; }

    /// <summary>
    /// Kapatılan tutar: POS'ta anında alınan ödemeler + bu belgeye dağıtılan tahsilatlar ve iade alacakları.
    /// Açık (vadesi izlenen) tutar = GrandTotal − PaidAmount.
    /// </summary>
    public decimal PaidAmount { get; set; }
    /// <summary>İade edilen malın tutarı (KDV dahil, bilgi amaçlı; ödeme durumu PaidAmount ile izlenir).</summary>
    public decimal ReturnedAmount { get; set; }
    /// <summary>İadelerin KDV hariç tutarı (net ciro = NetTotal − ReturnedNetAmount).</summary>
    public decimal ReturnedNetAmount { get; set; }
    /// <summary>İadede stoğa geri dönen malın maliyeti (net kâr = GrossProfit − ReturnedNetAmount + ReturnedCost).</summary>
    public decimal ReturnedCost { get; set; }
    public DateOnly? DueDate { get; set; }
    public string? InvoiceNo { get; set; }
    public string? Notes { get; set; }
    /// <summary>İstemci tarafı tekrar-gönderim anahtarı (POS çift tıklama / ağ tekrarı koruması).</summary>
    public string? ClientRequestId { get; set; }

    public List<SaleItem> Items { get; set; } = [];
    public List<SalePayment> Payments { get; set; } = [];

    public decimal RemainingAmount => Math.Max(0, GrandTotal - PaidAmount);
}

public class SaleItem
{
    public int Id { get; set; }
    public int SaleId { get; set; }
    public Sale Sale { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public int? WholesaleOrderItemId { get; set; }
    public decimal Quantity { get; set; }
    /// <summary>Birim fiyat (belgenin KDV kuralına göre dahil/hariç).</summary>
    public decimal UnitPrice { get; set; }
    public decimal DiscountPercent { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal VatRate { get; set; }
    public decimal NetAmount { get; set; }
    public decimal VatAmount { get; set; }
    public decimal LineTotal { get; set; }
    public decimal UnitCost { get; set; }
    public decimal CostTotal { get; set; }
    public decimal GrossProfit { get; set; }
    public bool IsGift { get; set; }
    public string? PriceSource { get; set; }
    /// <summary>
    /// Satış anındaki referans (liste / müşteriye özel) fiyat. Satıcı fiyatı elle değiştirdiyse <see cref="UnitPrice"/> farklıdır;
    /// değişiklik ayrıca denetim kaydına (kim, ne zaman, eski → yeni) yazılır. 2.0 öncesi satışlarda boştur.
    /// </summary>
    public decimal? ReferencePrice { get; set; }
    public decimal ReturnedQuantity { get; set; }

    public List<SaleItemLot> Lots { get; set; } = [];
}

/// <summary>Satış kaleminin hangi lottan (parti) karşılandığı — geri çağırma izlenebilirliği ve gerçek maliyet.</summary>
public class SaleItemLot
{
    public int Id { get; set; }
    public int SaleItemId { get; set; }
    public SaleItem SaleItem { get; set; } = null!;
    public int StockLotId { get; set; }
    public StockLot StockLot { get; set; } = null!;
    public decimal Quantity { get; set; }
    public decimal UnitCost { get; set; }
    public decimal ReturnedQuantity { get; set; }
}

/// <summary>POS'ta alınan ödeme kırılımı (nakit + kart gibi bölünmüş ödeme desteklenir).</summary>
public class SalePayment
{
    public int Id { get; set; }
    public int SaleId { get; set; }
    public Sale Sale { get; set; } = null!;
    public PaymentMethod Method { get; set; }
    public decimal Amount { get; set; }
    public int? CashAccountId { get; set; }
    public CashAccount? CashAccount { get; set; }
    public string? Reference { get; set; }
}

public class WholesaleOrder : BaseEntity, IAuditable
{
    public string OrderNo { get; set; } = "";
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public WholesaleOrderStatus Status { get; set; } = WholesaleOrderStatus.Draft;
    public DateTime OrderDate { get; set; }
    public DateOnly? RequestedDeliveryDate { get; set; }
    public int? PriceListId { get; set; }
    public PriceList? PriceList { get; set; }
    public bool PricesIncludeVat { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public int PaymentTermDays { get; set; }

    public decimal GrossAmount { get; set; }
    public decimal DiscountTotal { get; set; }
    public decimal NetTotal { get; set; }
    public decimal VatTotal { get; set; }
    public decimal GrandTotal { get; set; }

    public string? ShippingCompany { get; set; }
    public string? TrackingNumber { get; set; }
    public string? ShippingAddress { get; set; }
    public DateTime? ConfirmedAt { get; set; }
    public DateTime? ShippedAt { get; set; }
    public DateTime? DeliveredAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public string? CancelReason { get; set; }
    public string? Notes { get; set; }

    public List<WholesaleOrderItem> Items { get; set; } = [];
    public List<Sale> Shipments { get; set; } = [];
}

public class WholesaleOrderItem
{
    public int Id { get; set; }
    public int WholesaleOrderId { get; set; }
    public WholesaleOrder WholesaleOrder { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public decimal Quantity { get; set; }
    /// <summary>Sipariş anındaki koli içi adet (sonradan ürün kartı değişse de belge değişmez).</summary>
    public int CaseSize { get; set; }
    public decimal UnitPrice { get; set; }
    public string? PriceSource { get; set; }
    public decimal DiscountPercent { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal VatRate { get; set; }
    public decimal NetAmount { get; set; }
    public decimal VatAmount { get; set; }
    public decimal LineTotal { get; set; }
    public decimal ShippedQuantity { get; set; }
    public bool IsGift { get; set; }
}

public class Return : BaseEntity
{
    public string ReturnNo { get; set; } = "";
    public int SaleId { get; set; }
    public Sale Sale { get; set; } = null!;
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public DateTime ReturnDate { get; set; }
    public string Reason { get; set; } = "";
    /// <summary>Para iadesi yöntemi. OnAccount = cari alacak (para ödenmez, borçtan düşer).</summary>
    public PaymentMethod RefundMethod { get; set; }
    public int? CashAccountId { get; set; }
    public CashAccount? CashAccount { get; set; }
    public decimal NetTotal { get; set; }
    public decimal VatTotal { get; set; }
    public decimal GrandTotal { get; set; }
    /// <summary>Stoğa geri dönen malın maliyeti (kârdan geri alınır).</summary>
    public decimal RestockedCost { get; set; }
    /// <summary>Hasarlı iadelerin maliyeti (zarar).</summary>
    public decimal DamagedCost { get; set; }
    public string? Notes { get; set; }

    public List<ReturnItem> Items { get; set; } = [];
}

public class ReturnItem
{
    public int Id { get; set; }
    public int ReturnId { get; set; }
    public Return Return { get; set; } = null!;
    public int SaleItemId { get; set; }
    public SaleItem SaleItem { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public decimal Quantity { get; set; }
    public ReturnCondition Condition { get; set; }
    public decimal NetAmount { get; set; }
    public decimal VatAmount { get; set; }
    public decimal LineTotal { get; set; }
    public decimal UnitCost { get; set; }
}
