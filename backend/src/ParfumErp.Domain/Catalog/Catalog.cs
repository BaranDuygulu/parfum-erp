using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Domain.Catalog;

public class Brand : SoftDeletableEntity, IAuditable
{
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Category : SoftDeletableEntity, IAuditable
{
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public int? ParentId { get; set; }
    public Category? Parent { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>Parfümün ana kaydı (koku). Satılabilir birim her zaman bir <see cref="ProductVariant"/>'tır (30/50/100 ml).</summary>
public class Product : SoftDeletableEntity, IAuditable
{
    public string Name { get; set; } = "";
    public int? BrandId { get; set; }
    public Brand? Brand { get; set; }
    public int? CategoryId { get; set; }
    public Category? Category { get; set; }
    public Gender Gender { get; set; } = Gender.Unisex;
    public FragranceFamily FragranceFamily { get; set; } = FragranceFamily.Woody;
    public string? Description { get; set; }
    public string? TopNotes { get; set; }
    public string? HeartNotes { get; set; }
    public string? BaseNotes { get; set; }
    public string? ImageUrl { get; set; }
    public bool IsActive { get; set; } = true;

    public List<ProductVariant> Variants { get; set; } = [];
}

/// <summary>Stok tutulan, satılan ve üretilen birim (SKU). Örn. Ocean Blue 100 ml — OB-100.</summary>
public class ProductVariant : SoftDeletableEntity, IAuditable
{
    public int ProductId { get; set; }
    public Product Product { get; set; } = null!;

    /// <summary>Varyant adı, örn. "100 ml".</summary>
    public string Name { get; set; } = "";
    public string Sku { get; set; } = "";
    /// <summary>Birincil barkod (EAN-13). Ek barkodlar (koli barkodu vb.) <see cref="Barcodes"/> tablosundadır.</summary>
    public string? Barcode { get; set; }
    public decimal VolumeMl { get; set; }
    public UnitOfMeasure Unit { get; set; } = UnitOfMeasure.Piece;

    /// <summary>Perakende satış fiyatı (KDV dahil).</summary>
    public decimal RetailPrice { get; set; }
    /// <summary>Taban toptan fiyatı (KDV hariç). Kademeler fiyat listelerinde tanımlanır.</summary>
    public decimal WholesalePrice { get; set; }
    public int MinWholesaleQuantity { get; set; } = 1;

    /// <summary>Güncel birim maliyet (üretim partilerinin ağırlıklı ortalaması).</summary>
    public decimal UnitCost { get; set; }
    public decimal VatRate { get; set; } = 20m;
    public decimal MinStock { get; set; }
    /// <summary>Koli içi adet (toptan satışta koli hesabı için).</summary>
    public int CaseSize { get; set; } = 24;
    /// <summary>Numune / tester ürünü mü?</summary>
    public bool IsSample { get; set; }
    public bool IsActive { get; set; } = true;

    public List<Barcode> Barcodes { get; set; } = [];

    public string DisplayName => Product is null ? Name : $"{Product.Name} {Name}";
}

/// <summary>
/// Ek barkodlar. <see cref="Multiplier"/> ile koli barkodu desteklenir: koli barkodu okutulunca
/// <c>Multiplier</c> adet ürün sepete eklenir.
/// </summary>
public class Barcode : BaseEntity
{
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public string Code { get; set; } = "";
    public int Multiplier { get; set; } = 1;
    public string? Description { get; set; }
}

/// <summary>Hammadde veya ambalaj malzemesi (esans, alkol, şişe, kapak, kutu, etiket...).</summary>
public class Material : SoftDeletableEntity, IAuditable
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public MaterialKind Kind { get; set; }
    public MaterialType Type { get; set; }
    /// <summary>Stok birimi. Maliyet bu birim başınadır.</summary>
    public UnitOfMeasure Unit { get; set; }
    /// <summary>Ağırlıklı ortalama birim maliyet (stok birimi başına).</summary>
    public decimal UnitCost { get; set; }
    public decimal? LastPurchasePrice { get; set; }
    public decimal MinStock { get; set; }
    /// <summary>Yoğunluk (g/ml). Kütle ↔ hacim dönüşümü gerektiğinde kullanılır (örn. kg ile alınan esans).</summary>
    public decimal? Density { get; set; }
    /// <summary>Varsayılan raf ömrü (gün). Mal kabulde SKT önerisi için.</summary>
    public int? ShelfLifeDays { get; set; }
    public int? DefaultSupplierId { get; set; }
    public Supplier? DefaultSupplier { get; set; }
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;

    public static MaterialKind KindOf(MaterialType type) => type switch
    {
        MaterialType.Bottle or MaterialType.Cap or MaterialType.Pump or MaterialType.Box or MaterialType.Label
            => MaterialKind.Packaging,
        _ => MaterialKind.Raw,
    };
}
