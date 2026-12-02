using ParfumErp.Domain.Enums;

namespace ParfumErp.Domain.Common;

/// <summary>Enum değerlerinin Türkçe karşılıkları (mesaj, rapor ve dışa aktarımlar için).</summary>
public static class Labels
{
    public static string Unit(UnitOfMeasure unit) => unit switch
    {
        UnitOfMeasure.Piece => "adet",
        UnitOfMeasure.Milliliter => "ml",
        UnitOfMeasure.Liter => "L",
        UnitOfMeasure.Gram => "g",
        UnitOfMeasure.Kilogram => "kg",
        _ => unit.ToString(),
    };

    public static string PaymentMethod(PaymentMethod method) => method switch
    {
        Enums.PaymentMethod.Cash => "Nakit",
        Enums.PaymentMethod.Card => "Kart",
        Enums.PaymentMethod.BankTransfer => "Havale/EFT",
        Enums.PaymentMethod.Check => "Çek/Senet",
        Enums.PaymentMethod.Other => "Diğer",
        Enums.PaymentMethod.OnAccount => "Açık hesap",
        _ => method.ToString(),
    };

    public static string OrderStatus(WholesaleOrderStatus status) => status switch
    {
        WholesaleOrderStatus.Draft => "Taslak",
        WholesaleOrderStatus.Confirmed => "Onaylandı",
        WholesaleOrderStatus.Preparing => "Hazırlanıyor",
        WholesaleOrderStatus.Ready => "Hazır",
        WholesaleOrderStatus.Shipped => "Kargolandı",
        WholesaleOrderStatus.Delivered => "Teslim edildi",
        WholesaleOrderStatus.Cancelled => "İptal",
        _ => status.ToString(),
    };

    public static string ProductionStatus(ProductionOrderStatus status) => status switch
    {
        ProductionOrderStatus.Planned => "Planlandı",
        ProductionOrderStatus.InProgress => "Üretimde",
        ProductionOrderStatus.Completed => "Tamamlandı",
        ProductionOrderStatus.Cancelled => "İptal",
        _ => status.ToString(),
    };

    public static string PurchaseStatus(PurchaseOrderStatus status) => status switch
    {
        PurchaseOrderStatus.Draft => "Taslak",
        PurchaseOrderStatus.Ordered => "Sipariş verildi",
        PurchaseOrderStatus.PartiallyReceived => "Kısmi teslim",
        PurchaseOrderStatus.Received => "Teslim alındı",
        PurchaseOrderStatus.Cancelled => "İptal",
        _ => status.ToString(),
    };

    public static string MovementType(StockMovementType type) => type switch
    {
        StockMovementType.Opening => "Açılış",
        StockMovementType.Purchase => "Satın alma",
        StockMovementType.ProductionOutput => "Üretim girişi",
        StockMovementType.ProductionConsumption => "Üretim tüketimi",
        StockMovementType.RetailSale => "Perakende satış",
        StockMovementType.WholesaleSale => "Toptan satış",
        StockMovementType.SaleReturn => "Satış iadesi",
        StockMovementType.Waste => "Fire",
        StockMovementType.Sample => "Numune",
        StockMovementType.Gift => "Hediye",
        StockMovementType.AdjustmentIn => "Sayım fazlası",
        StockMovementType.AdjustmentOut => "Sayım eksiği",
        // Tek merkez depo: yalnız 2.0 öncesi geçmiş ve tek depoya geçişteki birleştirme hareketleri (salt okunur arşiv).
        StockMovementType.TransferIn => "Eski transfer girişi (arşiv)",
        StockMovementType.TransferOut => "Eski transfer çıkışı (arşiv)",
        _ => type.ToString(),
    };

    public static string MaterialType(MaterialType type) => type switch
    {
        Enums.MaterialType.Essence => "Esans",
        Enums.MaterialType.Alcohol => "Alkol",
        Enums.MaterialType.Fixative => "Sabitleyici",
        Enums.MaterialType.Solvent => "Çözücü",
        Enums.MaterialType.Bottle => "Şişe",
        Enums.MaterialType.Cap => "Kapak",
        Enums.MaterialType.Pump => "Pompa",
        Enums.MaterialType.Box => "Kutu",
        Enums.MaterialType.Label => "Etiket",
        _ => "Diğer",
    };

    public static string Channel(SaleChannel channel) =>
        channel == SaleChannel.Retail ? "Perakende" : "Toptan";

    public static string AccountTransactionType(AccountTransactionType type) => type switch
    {
        Enums.AccountTransactionType.OpeningBalance => "Açılış bakiyesi",
        Enums.AccountTransactionType.Sale => "Satış",
        Enums.AccountTransactionType.Collection => "Tahsilat",
        Enums.AccountTransactionType.SaleReturn => "İade",
        Enums.AccountTransactionType.Refund => "Para iadesi",
        Enums.AccountTransactionType.Purchase => "Alış",
        Enums.AccountTransactionType.SupplierPayment => "Ödeme",
        Enums.AccountTransactionType.Adjustment => "Düzeltme",
        _ => type.ToString(),
    };

    public static string Money(decimal amount) =>
        amount.ToString("#,##0.00", Tr) + " TL";

    public static readonly global::System.Globalization.CultureInfo Tr = new("tr-TR");
}
