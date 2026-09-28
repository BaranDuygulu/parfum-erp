using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Domain.Pricing;

/// <summary>
/// Fiyat listesi. Kademeli fiyat: aynı varyant için farklı <see cref="PriceListItem.MinQuantity"/> satırları.
/// Miktar q için geçerli fiyat = MinQuantity ≤ q olan en büyük kademe.
/// </summary>
public class PriceList : SoftDeletableEntity, IAuditable
{
    public string Name { get; set; } = "";
    public PriceListType Type { get; set; }
    /// <summary>Fiyatlar KDV dahil mi? Perakende listeler genelde dahil, toptan listeler hariçtir.</summary>
    public bool PricesIncludeVat { get; set; }
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;
    public string? Description { get; set; }

    public List<PriceListItem> Items { get; set; } = [];
}

public class PriceListItem : BaseEntity, IAuditable
{
    public int PriceListId { get; set; }
    public PriceList PriceList { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public int MinQuantity { get; set; } = 1;
    public decimal UnitPrice { get; set; }
}

/// <summary>Müşteriye özel fiyat anlaşması. Satışta kademe fiyatından önce gelir.</summary>
public class CustomerPriceListItem : BaseEntity, IAuditable
{
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    /// <summary>Özel birim fiyat (müşterinin fiyat listesinin KDV kuralıyla aynı).</summary>
    public decimal UnitPrice { get; set; }
    public DateOnly? ValidUntil { get; set; }
    public string? Note { get; set; }
}

/// <summary>Satış fiyatı değişikliklerinin geçmişi.</summary>
public class PriceHistory : BaseEntity
{
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public PriceListType PriceType { get; set; }
    public decimal OldPrice { get; set; }
    public decimal NewPrice { get; set; }
}

/// <summary>Maliyet değişikliklerinin geçmişi (mamül veya malzeme).</summary>
public class CostHistory : BaseEntity
{
    public int? ProductVariantId { get; set; }
    public ProductVariant? ProductVariant { get; set; }
    public int? MaterialId { get; set; }
    public Material? Material { get; set; }
    public decimal OldCost { get; set; }
    public decimal NewCost { get; set; }
    /// <summary>Yüzde değişim; eski maliyet 0 ise null.</summary>
    public decimal? ChangePercent { get; set; }
    public CostChangeReason Reason { get; set; }
    public string? DocumentNo { get; set; }
}
