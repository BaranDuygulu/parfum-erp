namespace ParfumErp.Application.Abstractions;

/// <summary>İsteği yapan kullanıcı. Demo veri üretimi gibi arka plan işlerinde geçici olarak başka kullanıcı taklit edilebilir.</summary>
public interface ICurrentUser
{
    int? UserId { get; }
    string? UserName { get; }
    string? IpAddress { get; }
    bool IsAuthenticated { get; }
    IReadOnlySet<string> Permissions { get; }
    bool HasPermission(string permission);

    /// <summary>Oturum kimliği (erişim anahtarındaki sid); arka plan işlerinde ve eski anahtarlarda null.</summary>
    Guid? SessionId => null;

    /// <summary>İstemci türü: web ya da android.</summary>
    string Client => "web";
}

/// <summary>Belge numarası üretimi (PRF-2026-00001). Çağıran transaction'a katılır; geri alınırsa numara da geri alınır.</summary>
public interface IDocumentNumberService
{
    Task<string> NextAsync(string prefix, CancellationToken cancellationToken = default);

    /// <summary>Barkod gibi yıl bağımsız sayaçlar için ham sıra numarası.</summary>
    Task<int> NextRawAsync(string key, CancellationToken cancellationToken = default);
}

public interface IPasswordHasher
{
    string Hash(string password);
    bool Verify(string hash, string password);
}

public interface IFileStorage
{
    /// <summary>Dosyayı saklar ve istemcinin kullanacağı göreli URL'i döner (örn. /uploads/products/abc.webp).</summary>
    Task<string> SaveAsync(Stream content, string fileName, string folder, CancellationToken cancellationToken = default);
    Task DeleteAsync(string url, CancellationToken cancellationToken = default);
}

/// <summary>Belge numarası önekleri — tek yerde tanımlı.</summary>
public static class DocumentPrefixes
{
    public const string RetailSale = "PS";
    public const string WholesaleSale = "TS";
    public const string WholesaleOrder = "SIP";
    public const string ProductionOrder = "UE";
    public const string ProductionBatch = "PRF";
    public const string PurchaseOrder = "SA";
    public const string PurchaseReceipt = "MK";
    public const string Collection = "THS";
    public const string SupplierPayment = "ODM";
    public const string CreditNote = "IAL";
    public const string Return = "IAD";
    public const string StockDocument = "STK";
    public const string MaterialLot = "LOT";
    public const string CashVoucher = "KSA";
    public const string Customer = "MUS";
    public const string Supplier = "TED";
    public const string Material = "HM";
    public const string IntermediarySale = "ARS";
}
