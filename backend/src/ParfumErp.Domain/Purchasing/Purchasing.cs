using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Inventory;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Domain.Purchasing;

public class PurchaseOrder : BaseEntity, IAuditable
{
    public string OrderNo { get; set; } = "";
    public int SupplierId { get; set; }
    public Supplier Supplier { get; set; } = null!;
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public PurchaseOrderStatus Status { get; set; } = PurchaseOrderStatus.Draft;
    public DateTime OrderDate { get; set; }
    public DateOnly? ExpectedDate { get; set; }
    public decimal NetTotal { get; set; }
    public decimal VatTotal { get; set; }
    public decimal GrandTotal { get; set; }
    public string? Notes { get; set; }

    public List<PurchaseOrderItem> Items { get; set; } = [];
    public List<PurchaseReceipt> Receipts { get; set; } = [];
}

public class PurchaseOrderItem
{
    public int Id { get; set; }
    public int PurchaseOrderId { get; set; }
    public PurchaseOrder PurchaseOrder { get; set; } = null!;
    public int MaterialId { get; set; }
    public Material Material { get; set; } = null!;
    /// <summary>Malzemenin stok biriminde miktar.</summary>
    public decimal Quantity { get; set; }
    /// <summary>Stok birimi başına KDV hariç fiyat.</summary>
    public decimal UnitPrice { get; set; }
    public decimal VatRate { get; set; }
    public decimal NetAmount { get; set; }
    public decimal VatAmount { get; set; }
    public decimal LineTotal { get; set; }
    public decimal ReceivedQuantity { get; set; }
}

/// <summary>Mal kabul (alış faturası). Stok girişi, lot oluşturma, maliyet güncelleme ve tedarikçi carisi buradan doğar.</summary>
public class PurchaseReceipt : BaseEntity
{
    public string ReceiptNo { get; set; } = "";
    public int? PurchaseOrderId { get; set; }
    public PurchaseOrder? PurchaseOrder { get; set; }
    public int SupplierId { get; set; }
    public Supplier Supplier { get; set; } = null!;
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public DateTime ReceiptDate { get; set; }
    public string? SupplierInvoiceNo { get; set; }
    public DateOnly? DueDate { get; set; }
    public decimal NetTotal { get; set; }
    public decimal VatTotal { get; set; }
    public decimal GrandTotal { get; set; }
    public string? Notes { get; set; }

    public List<PurchaseReceiptItem> Items { get; set; } = [];
}

public class PurchaseReceiptItem
{
    public int Id { get; set; }
    public int PurchaseReceiptId { get; set; }
    public PurchaseReceipt PurchaseReceipt { get; set; } = null!;
    public int? PurchaseOrderItemId { get; set; }
    public int MaterialId { get; set; }
    public Material Material { get; set; } = null!;
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal VatRate { get; set; }
    public decimal NetAmount { get; set; }
    public decimal VatAmount { get; set; }
    public decimal LineTotal { get; set; }
    public string LotNo { get; set; } = "";
    public DateOnly? ExpiryDate { get; set; }
    public int? StockLotId { get; set; }
    public StockLot? StockLot { get; set; }
}
