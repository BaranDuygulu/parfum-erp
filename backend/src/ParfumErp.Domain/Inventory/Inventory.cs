using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Domain.Inventory;

public class Warehouse : SoftDeletableEntity, IAuditable
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public WarehouseType Type { get; set; }
    public string? Address { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Kalem + depo bazında güncel stok (hızlı okuma için). Doğruluk kaynağı <see cref="StockLot"/> ve
/// <see cref="StockMovement"/>'tır; bu satır aynı işlemde güncellenir ve RowVersion ile eşzamanlılık korunur.
/// Bir satır ya mamül (ProductVariantId) ya malzeme (MaterialId) içindir.
/// </summary>
public class StockBalance
{
    public int Id { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public int? ProductVariantId { get; set; }
    public ProductVariant? ProductVariant { get; set; }
    public int? MaterialId { get; set; }
    public Material? Material { get; set; }
    public decimal Quantity { get; set; }
    public DateTime UpdatedAt { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

/// <summary>
/// Lot / parti. Her stok girişi bir lot oluşturur (satın alma lotu veya üretim partisi PRF-2026-00001).
/// Çıkışlar FEFO (son kullanma tarihi en yakın önce, sonra en eski giriş) ile lotlardan düşülür.
/// </summary>
public class StockLot
{
    public int Id { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public int? ProductVariantId { get; set; }
    public ProductVariant? ProductVariant { get; set; }
    public int? MaterialId { get; set; }
    public Material? Material { get; set; }
    public string LotNo { get; set; } = "";
    public int? ProductionBatchId { get; set; }
    public int? SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public DateOnly? ExpiryDate { get; set; }
    public DateTime ReceivedAt { get; set; }
    public decimal UnitCost { get; set; }
    public decimal InitialQuantity { get; set; }
    public decimal RemainingQuantity { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

/// <summary>Değiştirilemez stok hareketi defteri. Miktar işaretlidir (+ giriş, − çıkış).</summary>
public class StockMovement
{
    public long Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public int? CreatedById { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public int? ProductVariantId { get; set; }
    public ProductVariant? ProductVariant { get; set; }
    public int? MaterialId { get; set; }
    public Material? Material { get; set; }
    public int? StockLotId { get; set; }
    public StockLot? StockLot { get; set; }
    public StockMovementType Type { get; set; }
    public decimal Quantity { get; set; }
    public decimal QuantityBefore { get; set; }
    public decimal QuantityAfter { get; set; }
    public decimal UnitCost { get; set; }
    public decimal TotalCost { get; set; }
    /// <summary>Kaynak belge türü (Sale, ProductionOrder, PurchaseReceipt, StockDocument, Return...).</summary>
    public string SourceType { get; set; } = "";
    public int? SourceId { get; set; }
    public string? DocumentNo { get; set; }
    public string? Note { get; set; }
}

/// <summary>Elle yapılan stok belgeleri: fire, numune, hediye, sayım düzeltmesi, transfer, açılış.</summary>
public class StockDocument : BaseEntity
{
    public string DocumentNo { get; set; } = "";
    public StockDocumentType Type { get; set; }
    public DateTime DocumentDate { get; set; }
    public int WarehouseId { get; set; }
    public Warehouse Warehouse { get; set; } = null!;
    public int? TargetWarehouseId { get; set; }
    public Warehouse? TargetWarehouse { get; set; }
    /// <summary>Numune / hediye verilen müşteri (opsiyonel).</summary>
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public string? Reason { get; set; }
    public string? Note { get; set; }
    public decimal TotalCost { get; set; }

    public List<StockDocumentLine> Lines { get; set; } = [];
}

public class StockDocumentLine
{
    public int Id { get; set; }
    public int StockDocumentId { get; set; }
    public StockDocument StockDocument { get; set; } = null!;
    public int? ProductVariantId { get; set; }
    public ProductVariant? ProductVariant { get; set; }
    public int? MaterialId { get; set; }
    public Material? Material { get; set; }
    /// <summary>İşaretli miktar: sayım düzeltmesinde + fazla, − eksik; diğer türlerde pozitif girilir.</summary>
    public decimal Quantity { get; set; }
    public decimal UnitCost { get; set; }
    public decimal TotalCost { get; set; }
    public string? LotNo { get; set; }
}
