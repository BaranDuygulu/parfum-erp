namespace ParfumErp.Domain.Enums;

public enum Gender
{
    Unisex,
    Female,
    Male,
}

public enum FragranceFamily
{
    Woody,       // Odunsu
    Floral,      // Çiçeksi
    Oriental,    // Oryantal / Amber
    Citrus,      // Narenciye / Taze
    Aromatic,    // Aromatik / Fougère
    Gourmand,    // Gurme
    Leather,     // Deri
    Musk,        // Misk
    Aquatic,     // Aquatik / Marine
    Chypre,      // Şipre
    Fruity,      // Meyveli
}

public enum UnitOfMeasure
{
    Piece,       // adet
    Milliliter,  // ml
    Liter,       // L
    Gram,        // g
    Kilogram,    // kg
}

public enum MaterialKind
{
    Raw,         // Hammadde
    Packaging,   // Ambalaj
}

public enum MaterialType
{
    Essence,     // Esans
    Alcohol,     // Alkol
    Fixative,    // Sabitleyici
    Solvent,     // Çözücü / DPG / saf su
    Bottle,      // Şişe
    Cap,         // Kapak
    Pump,        // Pompa / sprey başlığı
    Box,         // Kutu
    Label,       // Etiket
    Other,       // Diğer
}

public enum PriceListType
{
    Retail,
    Wholesale,
}

public enum WarehouseType
{
    Main,
    Store,
    Production,
}

/// <summary>Stok hareketinin iş anlamı.</summary>
public enum StockMovementType
{
    Opening,              // Açılış
    Purchase,             // Satın alma girişi
    ProductionOutput,     // Üretimden mamül girişi
    ProductionConsumption,// Üretimde hammadde tüketimi
    RetailSale,           // Perakende satış
    WholesaleSale,        // Toptan satış / sevk
    SaleReturn,           // Satış iadesi (stoğa dönen)
    Waste,                // Fire
    Sample,               // Numune çıkışı
    Gift,                 // Hediye / promosyon çıkışı
    AdjustmentIn,         // Sayım fazlası / düzeltme +
    AdjustmentOut,        // Sayım eksiği / düzeltme -
    TransferIn,           // Depolar arası giriş
    TransferOut,          // Depolar arası çıkış
}

public enum StockDocumentType
{
    Waste,        // Fire
    Sample,       // Numune
    Gift,         // Hediye / ücretsiz ürün
    Adjustment,   // Sayım / düzeltme (+/-)
    Transfer,     // Eski depolar arası transfer: yalnız 2.0 öncesi kayıtlar (salt okunur arşiv); yeni belge oluşturulamaz
    Opening,      // Açılış stoğu
}

public enum ProductionOrderStatus
{
    Planned,
    InProgress,
    Completed,
    Cancelled,
}

public enum SaleChannel
{
    Retail,
    Wholesale,
}

public enum SaleStatus
{
    Completed,
    PartiallyReturned,
    Returned,
    Cancelled,
}

public enum PaymentMethod
{
    Cash,          // Nakit
    Card,          // Kredi / banka kartı
    BankTransfer,  // Havale / EFT
    Check,         // Çek / senet
    Other,         // Diğer
    OnAccount,     // Açık hesap (cariye yaz)
}

public enum WholesaleOrderStatus
{
    Draft,       // Taslak
    Confirmed,   // Onaylandı
    Preparing,   // Hazırlanıyor
    Ready,       // Hazır
    Shipped,     // Kargolandı
    Delivered,   // Teslim edildi
    Cancelled,   // İptal
}

public enum CustomerType
{
    Retail,
    Wholesale,
}

public enum AccountType
{
    Customer,
    Supplier,
}

public enum AccountTransactionType
{
    OpeningBalance,  // Açılış bakiyesi
    Sale,            // Satış (borçlandırma)
    Collection,      // Tahsilat
    SaleReturn,      // İade (alacaklandırma)
    Refund,          // Müşteriye para iadesi
    Purchase,        // Alış (tedarikçiye borç)
    SupplierPayment, // Tedarikçiye ödeme
    Adjustment,      // Düzeltme
}

public enum PaymentDirection
{
    Incoming,  // Tahsilat
    Outgoing,  // Ödeme
}

public enum CashAccountType
{
    Cash,         // Kasa
    Bank,         // Banka hesabı
    PosTerminal,  // POS / kart tahsilat hesabı
}

public enum CashTransactionCategory
{
    Opening,
    RetailSale,
    Collection,
    SupplierPayment,
    Refund,
    Expense,
    OtherIncome,
    Transfer,
}

public enum PurchaseOrderStatus
{
    Draft,
    Ordered,
    PartiallyReceived,
    Received,
    Cancelled,
}

public enum ReturnCondition
{
    Resellable,  // Sağlam — stoğa geri alınır
    Damaged,     // Hasarlı — stoğa girmez
}

public enum AuditAction
{
    Create,
    Update,
    Delete,
    Login,
    LoginFailed,
    Logout,
    PasswordChange,
    Business,
}

public enum CostChangeReason
{
    Purchase,
    Production,
    Manual,
    Opening,
}
