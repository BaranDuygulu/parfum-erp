using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Inventory;

namespace ParfumErp.Domain.Production;

/// <summary>Bir varyantın üretim reçetesi. İçerik versiyonlanır; üretim her zaman belirli bir versiyonu kullanır.</summary>
public class Recipe : SoftDeletableEntity, IAuditable
{
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public string Name { get; set; } = "";
    public string? Notes { get; set; }
    public int? ActiveVersionId { get; set; }
    public RecipeVersion? ActiveVersion { get; set; }

    public List<RecipeVersion> Versions { get; set; } = [];
}

/// <summary>
/// Reçete versiyonu (v1, v2...). Miktarlar 1 adet mamül içindir. Üretimde kullanılmış bir versiyon
/// değiştirilmez; değişiklik yeni versiyon olarak kaydedilir ve izlenebilirlik korunur.
/// </summary>
public class RecipeVersion : BaseEntity
{
    public int RecipeId { get; set; }
    public Recipe Recipe { get; set; } = null!;
    public int VersionNo { get; set; }
    public string? Notes { get; set; }
    /// <summary>Dinlendirme (maserasyon) süresi, gün. Bilgi amaçlıdır.</summary>
    public int? MacerationDays { get; set; }

    public List<RecipeItem> Items { get; set; } = [];
}

public class RecipeItem
{
    public int Id { get; set; }
    public int RecipeVersionId { get; set; }
    public RecipeVersion RecipeVersion { get; set; } = null!;
    public int MaterialId { get; set; }
    public Material Material { get; set; } = null!;
    /// <summary>1 adet mamül için miktar, <see cref="Unit"/> biriminde.</summary>
    public decimal Quantity { get; set; }
    public UnitOfMeasure Unit { get; set; }
    public int SortOrder { get; set; }
    public string? Note { get; set; }
}

public class ProductionOrder : BaseEntity, IAuditable
{
    public string OrderNo { get; set; } = "";
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public int RecipeVersionId { get; set; }
    public RecipeVersion RecipeVersion { get; set; } = null!;
    public decimal PlannedQuantity { get; set; }
    /// <summary>Tamamlamada kaydedilen sağlam adet.</summary>
    public decimal? ProducedQuantity { get; set; }
    /// <summary>Tamamlamada kaydedilen üretim firesi (adet).</summary>
    public decimal? WasteQuantity { get; set; }
    public ProductionOrderStatus Status { get; set; } = ProductionOrderStatus.Planned;
    public int SourceWarehouseId { get; set; }
    public Warehouse SourceWarehouse { get; set; } = null!;
    public int TargetWarehouseId { get; set; }
    public Warehouse TargetWarehouse { get; set; } = null!;
    public DateOnly PlannedDate { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public int? CompletedById { get; set; }
    public DateTime? CancelledAt { get; set; }
    public string? Notes { get; set; }
    /// <summary>Oluşturma anındaki reçete maliyeti (1 adet).</summary>
    public decimal EstimatedUnitCost { get; set; }
    public decimal? ActualTotalCost { get; set; }
    public decimal? ActualUnitCost { get; set; }

    public List<ProductionOrderItem> Items { get; set; } = [];
    public ProductionBatch? Batch { get; set; }
}

/// <summary>Üretim emrinin malzeme ihtiyacı (malzemenin stok biriminde).</summary>
public class ProductionOrderItem
{
    public int Id { get; set; }
    public int ProductionOrderId { get; set; }
    public ProductionOrder ProductionOrder { get; set; } = null!;
    public int MaterialId { get; set; }
    public Material Material { get; set; } = null!;
    public decimal RequiredQuantity { get; set; }
    public UnitOfMeasure Unit { get; set; }
    public decimal EstimatedUnitCost { get; set; }
    public decimal ConsumedQuantity { get; set; }
    public decimal ActualCost { get; set; }
}

/// <summary>Üretim partisi (batch). Numara formatı: PRF-2026-00001.</summary>
public class ProductionBatch : BaseEntity
{
    public string BatchNo { get; set; } = "";
    public int ProductionOrderId { get; set; }
    public ProductionOrder ProductionOrder { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public int RecipeVersionId { get; set; }
    public RecipeVersion RecipeVersion { get; set; } = null!;
    public decimal Quantity { get; set; }
    public decimal WasteQuantity { get; set; }
    public DateTime ProductionDate { get; set; }
    public DateOnly? ExpiryDate { get; set; }
    public decimal TotalCost { get; set; }
    public decimal UnitCost { get; set; }
    public int? ProducedById { get; set; }
    public string? Notes { get; set; }

    public List<ProductionConsumption> Consumptions { get; set; } = [];
}

/// <summary>Partide hangi hammadde lotundan ne kadar kullanıldığı (izlenebilirlik).</summary>
public class ProductionConsumption
{
    public int Id { get; set; }
    public int ProductionBatchId { get; set; }
    public ProductionBatch ProductionBatch { get; set; } = null!;
    public int MaterialId { get; set; }
    public Material Material { get; set; } = null!;
    public int? StockLotId { get; set; }
    public StockLot? StockLot { get; set; }
    public string? LotNo { get; set; }
    public decimal Quantity { get; set; }
    public UnitOfMeasure Unit { get; set; }
    public decimal UnitCost { get; set; }
    public decimal TotalCost { get; set; }
}
