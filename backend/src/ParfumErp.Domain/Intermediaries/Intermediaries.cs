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

    /// <summary>Stoğun düşeceği ana işletme deposu (boşsa toptan sevkiyat deposu).</summary>
    public int? WarehouseId { get; set; }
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
/// Aracının son müşteriye satışı. Kaydedildiği anda ana işletmede aracıya karşı toptan satış belgesi (<see cref="SaleId"/>) oluşur;
/// stok yalnız o belgeyle, bir kez düşer. Aynı istek (<see cref="ClientRequestId"/>) tekrar gelirse yeni kayıt oluşmaz.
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

    /// <summary>Ana işletmenin aracıya kestiği satış belgesi.</summary>
    public int SaleId { get; set; }
    public Sale Sale { get; set; } = null!;

    /// <summary>Aracının son müşteriye satış toplamı (aracının cirosu).</summary>
    public decimal EndTotal { get; set; }
    /// <summary>Aynı ürünlerin aracıya satış toplamı (ana işletme belgesindeki satır tutarlarının KDV hariç toplamı).</summary>
    public decimal PurchaseTotal { get; set; }
    /// <summary>Aracının brüt fiyat farkı = EndTotal − PurchaseTotal.</summary>
    public decimal Margin { get; set; }

    public string? Notes { get; set; }
    public string? ClientRequestId { get; set; }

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
    /// <summary>Ana işletmenin aracıya birim satış fiyatı (toptan fiyat kuralıyla).</summary>
    public decimal PurchaseUnitPrice { get; set; }
    /// <summary>Aracının son müşteriye birim satış fiyatı.</summary>
    public decimal EndUnitPrice { get; set; }
    public decimal PurchaseTotal { get; set; }
    public decimal EndTotal { get; set; }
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
