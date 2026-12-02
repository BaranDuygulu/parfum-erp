using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Domain.Intermediaries;

/// <summary>
/// Aracı satıcı. Ana işletmenin gözünde bir toptan müşteridir: aracıya yapılan her satış ana işletmenin normal toptan satış
/// belgesi (<see cref="Sale"/>) olarak oluşur ve aracının borcu bu müşterinin carisinde izlenir (<see cref="CustomerId"/>).
/// Aracının son müşteriye yaptığı satış ise yalnız <see cref="IntermediarySale"/> tablolarında tutulur ve ana işletmenin
/// ciro / kâr hesaplarına hiçbir yoldan girmez.
/// </summary>
public class Intermediary : BaseEntity, IAuditable
{
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;

    /// <summary>Ana işletmedeki cari (toptan müşteri) kaydı.</summary>
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;

    /// <summary>Aracının giriş yaptığı kullanıcı hesabı ("Aracı Satıcı" rolü).</summary>
    public int? UserId { get; set; }

    // Tek merkez depo: eski "aracı deposu" alanı (WarehouseId) kaldırıldı; aracıya satış her zaman merkez depodan düşer,
    // aracının elindeki ürün depo değil emanet kaydıdır (IntermediaryStockService).
}

/// <summary>Aracının kendi son müşterisi. Ana işletmenin müşteri listesinden ayrıdır.</summary>
public class IntermediaryCustomer : BaseEntity
{
    public int IntermediaryId { get; set; }
    public Intermediary Intermediary { get; set; } = null!;
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public string? Notes { get; set; }
}

public enum IntermediarySaleStatus
{
    Completed,
    Cancelled,
}

/// <summary>
/// Aracının (Satıcı 2) kendi müşterisine (Satıcı 3) satışı. İki adımlı akış (v2.0):
/// <list type="number">
/// <item>Ana işletme ürünü aracıya satar ("Aracıya satış"): normal toptan satış belgesi, fiyat elle girilir, stok burada bir kez düşer,
/// aracının carisine borç yazılır. Ürün aracının elindeki stoğa geçer.</item>
/// <item>Aracı elindeki üründen kendi müşterisine satar (bu kayıt): fiyat elle girilir; ana işletmenin stoğuna, cirosuna ve carisine
/// dokunmaz (<see cref="SaleId"/> boştur).</item>
/// </list>
/// 2.0'ın ilk sürümünde iki adım birleşikti; o dönemin kayıtlarında <see cref="SaleId"/> o anda oluşan ana işletme belgesini gösterir.
/// Aynı istek (<see cref="ClientRequestId"/>) tekrar gelirse yeni kayıt oluşmaz.
/// </summary>
public class IntermediarySale : BaseEntity
{
    public string SaleNo { get; set; } = "";
    public int IntermediaryId { get; set; }
    public Intermediary Intermediary { get; set; } = null!;
    public int? IntermediaryCustomerId { get; set; }
    public IntermediaryCustomer? IntermediaryCustomer { get; set; }
    public DateTime SaleDate { get; set; }
    public IntermediarySaleStatus Status { get; set; } = IntermediarySaleStatus.Completed;

    /// <summary>Yalnız eski (birleşik akış) kayıtlarda: o anda oluşan ana işletme belgesi. Yeni kayıtlarda boştur.</summary>
    public int? SaleId { get; set; }
    public Sale? Sale { get; set; }

    /// <summary>Aracının girdiği birim fiyatlar KDV dahil mi? (Ana işletme belgelerindeki kuralla aynı mantık.)</summary>
    public bool PricesIncludeVat { get; set; }

    /// <summary>Aracının son müşteriye satış toplamı, KDV hariç (aracının cirosu).</summary>
    public decimal EndTotal { get; set; }
    /// <summary>Son müşteri satışının KDV'si.</summary>
    public decimal EndVatTotal { get; set; }
    /// <summary>Son müşterinin ödeyeceği genel toplam (KDV dahil).</summary>
    public decimal EndGrandTotal { get; set; }
    /// <summary>Satılan ürünlerin aracıya maliyeti: aracının ana işletmeden ortalama alış fiyatı (KDV hariç) × miktar.</summary>
    public decimal PurchaseTotal { get; set; }
    /// <summary>Aracının brüt fiyat farkı = EndTotal − PurchaseTotal.</summary>
    public decimal Margin { get; set; }

    public string? Notes { get; set; }
    public string? ClientRequestId { get; set; }

    /// <summary>İptal edilen satış silinmez; ürünler aracının elindeki stoğa geri döner.</summary>
    public DateTime? CancelledAt { get; set; }
    public string? CancelReason { get; set; }

    public List<IntermediarySaleItem> Items { get; set; } = [];
}

public class IntermediarySaleItem
{
    public int Id { get; set; }
    public int IntermediarySaleId { get; set; }
    public IntermediarySale IntermediarySale { get; set; } = null!;
    public int ProductVariantId { get; set; }
    public ProductVariant ProductVariant { get; set; } = null!;
    public decimal Quantity { get; set; }
    /// <summary>Ana işletmenin referans (perakende etiket) fiyatı.</summary>
    public decimal ReferencePrice { get; set; }
    /// <summary>Aracının bu ürünü ana işletmeden ortalama alış fiyatı (KDV hariç).</summary>
    public decimal PurchaseUnitPrice { get; set; }
    /// <summary>Aracının son müşteriye birim satış fiyatı (girildiği gibi; KDV kuralı satış başlığında).</summary>
    public decimal EndUnitPrice { get; set; }
    public decimal VatRate { get; set; }
    public decimal PurchaseTotal { get; set; }
    /// <summary>Satır tutarı, KDV hariç.</summary>
    public decimal EndTotal { get; set; }
    public decimal EndVatAmount { get; set; }
}

/// <summary>
/// Aracının son müşteriden tahsilatı. Aracının kendi kaydıdır; ana işletmenin kasasına girmez.
/// (Aracının ana işletmeye ödemesi, ana işletmede aracının carisine normal tahsilat olarak girilir.)
/// </summary>
public class IntermediaryCollection : BaseEntity
{
    public int IntermediaryId { get; set; }
    public Intermediary Intermediary { get; set; } = null!;
    public int? IntermediaryCustomerId { get; set; }
    public IntermediaryCustomer? IntermediaryCustomer { get; set; }
    public int? IntermediarySaleId { get; set; }
    public IntermediarySale? IntermediarySale { get; set; }
    public DateTime CollectedAt { get; set; }
    public decimal Amount { get; set; }
    /// <summary>Nakit, Kart, Havale vb. (yalnız bilgi).</summary>
    public string Method { get; set; } = "Cash";
    public string? Notes { get; set; }
    public string? ClientRequestId { get; set; }
}
