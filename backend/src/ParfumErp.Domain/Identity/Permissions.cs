namespace ParfumErp.Domain.Identity;

/// <summary>
/// Yetki kodları. Roller bu kodların kümesidir; kontrolcüler ve ekranlar yalnızca bu kodlara bakar.
/// Yeni yetki eklenirse <see cref="All"/> listesine ve gerekirse <see cref="SystemRoles"/> varsayılanlarına eklenmelidir.
/// </summary>
public static class Permissions
{
    public const string DashboardView = "dashboard.view";

    public const string ProductsView = "products.view";
    public const string ProductsManage = "products.manage";
    public const string MaterialsView = "materials.view";
    public const string MaterialsManage = "materials.manage";

    public const string RecipesView = "recipes.view";
    public const string RecipesManage = "recipes.manage";
    public const string ProductionView = "production.view";
    public const string ProductionManage = "production.manage";

    public const string StockView = "stock.view";
    public const string StockManage = "stock.manage";

    public const string PosUse = "pos.use";
    public const string SalesView = "sales.view";
    public const string SalesCancel = "sales.cancel";
    public const string ReturnsManage = "returns.manage";
    public const string WholesaleView = "wholesale.view";
    public const string WholesaleManage = "wholesale.manage";
    public const string WholesaleFulfill = "wholesale.fulfill";

    public const string CustomersView = "customers.view";
    public const string CustomersManage = "customers.manage";
    public const string IntermediariesManage = "intermediaries.manage";
    /// <summary>Aracı satıcı portalı (mobil): yalnız kendi satışları, müşterileri ve raporları.</summary>
    public const string IntermediaryPortal = "intermediary.portal";
    public const string AccountsView = "accounts.view";
    public const string PaymentsManage = "payments.manage";
    public const string CashView = "cash.view";
    public const string CashManage = "cash.manage";
    /// <summary>e-Fatura / e-Arşiv taslağı hazırlama, gönderme ve iptal.</summary>
    public const string EDocumentsManage = "edocuments.manage";

    public const string SuppliersView = "suppliers.view";
    public const string SuppliersManage = "suppliers.manage";
    public const string PurchasingView = "purchasing.view";
    public const string PurchasingManage = "purchasing.manage";

    public const string PricingManage = "pricing.manage";
    public const string PriceOverride = "prices.override";
    public const string CostsView = "costs.view";

    public const string ReportsView = "reports.view";
    public const string ReportsFinancial = "reports.financial";

    public const string SettingsManage = "settings.manage";
    public const string UsersManage = "users.manage";
    public const string AuditView = "audit.view";
    public const string BackupsManage = "backups.manage";
    public const string AssistantUse = "assistant.use";

    public static readonly IReadOnlyList<PermissionInfo> All =
    [
        new(DashboardView, "Genel", "Dashboard'u görüntüleme"),
        new(ProductsView, "Ürünler", "Ürünleri görüntüleme"),
        new(ProductsManage, "Ürünler", "Ürün ekleme / düzenleme"),
        new(MaterialsView, "Ürünler", "Hammadde ve ambalajları görüntüleme"),
        new(MaterialsManage, "Ürünler", "Hammadde ve ambalaj ekleme / düzenleme"),
        new(RecipesView, "Üretim", "Reçeteleri görüntüleme"),
        new(RecipesManage, "Üretim", "Reçete oluşturma / yeni versiyon"),
        new(ProductionView, "Üretim", "Üretim emirlerini görüntüleme"),
        new(ProductionManage, "Üretim", "Üretim emri oluşturma / tamamlama"),
        new(StockView, "Stok", "Stok durumunu görüntüleme"),
        new(StockManage, "Stok", "Fire, numune, sayım ve transfer işlemleri"),
        new(PosUse, "Satış", "POS ile perakende satış"),
        new(SalesView, "Satış", "Satış kayıtlarını görüntüleme"),
        new(SalesCancel, "Satış", "Tamamlanmış perakende satışı iptal etme (ters kayıtla)"),
        new(ReturnsManage, "Satış", "İade alma"),
        new(WholesaleView, "Satış", "Toptan siparişleri görüntüleme"),
        new(WholesaleManage, "Satış", "Toptan sipariş oluşturma / düzenleme"),
        new(WholesaleFulfill, "Satış", "Sipariş hazırlama ve sevkiyat"),
        new(CustomersView, "Müşteriler", "Müşterileri görüntüleme"),
        new(CustomersManage, "Müşteriler", "Müşteri ekleme / düzenleme"),
        new(IntermediariesManage, "Aracı satıcılar", "Aracı satıcıları ve satışlarını yönetme / görme"),
        new(IntermediaryPortal, "Aracı satıcılar", "Aracı satıcı portalı (yalnız aracı hesapları için)"),
        new(AccountsView, "Finans", "Cari hesapları görüntüleme"),
        new(PaymentsManage, "Finans", "Tahsilat ve ödeme kaydetme"),
        new(CashView, "Finans", "Kasa ve banka hesaplarını görüntüleme"),
        new(CashManage, "Finans", "Kasa gelir / gider fişi"),
        new(EDocumentsManage, "Finans", "e-Fatura / e-Arşiv hazırlama ve gönderme"),
        new(SuppliersView, "Tedarik", "Tedarikçileri görüntüleme"),
        new(SuppliersManage, "Tedarik", "Tedarikçi ekleme / düzenleme"),
        new(PurchasingView, "Tedarik", "Satın almaları görüntüleme"),
        new(PurchasingManage, "Tedarik", "Satın alma ve mal kabul"),
        new(PricingManage, "Fiyat", "Fiyat listeleri ve özel fiyatlar"),
        new(PriceOverride, "Fiyat", "Satışta fiyatı elle değiştirme"),
        new(CostsView, "Fiyat", "Maliyet ve kâr bilgilerini görme"),
        new(ReportsView, "Raporlar", "Satış ve stok raporları"),
        new(ReportsFinancial, "Raporlar", "Kâr, cari ve finans raporları"),
        new(SettingsManage, "Sistem", "Sistem ayarları"),
        new(UsersManage, "Sistem", "Kullanıcı ve rol yönetimi"),
        new(AuditView, "Sistem", "Denetim kayıtlarını görüntüleme"),
        new(BackupsManage, "Sistem", "Veritabanı yedekleme ve yedekten geri yükleme"),
        new(AssistantUse, "Genel", "AI asistanını kullanma"),
    ];
}

public sealed record PermissionInfo(string Code, string Group, string Description);

/// <summary>Kurulumda oluşturulan sistem rolleri ve varsayılan yetkileri.</summary>
public static class SystemRoles
{
    public const string Admin = "Admin";
    public const string Cashier = "Cashier";
    public const string Warehouse = "Warehouse";
    public const string Production = "Production";
    public const string Accounting = "Accounting";
    public const string Intermediary = "Intermediary";

    public static readonly IReadOnlyList<SystemRoleDefinition> Definitions =
    [
        new(Admin, "Yönetici", "Tüm modüllere tam erişim.",
            Permissions.All.Select(p => p.Code).ToArray()),

        // Kasiyer satışta fiyatı değiştirebilir (referans fiyat kilitli değildir); her değişiklik denetim kaydına yazılır.
        new(Cashier, "Kasiyer", "POS satışı ve iade yapar, satışta fiyat değiştirebilir; maliyet ve kâr göremez.",
        [
            Permissions.DashboardView, Permissions.PosUse, Permissions.SalesView, Permissions.ReturnsManage,
            Permissions.CustomersView, Permissions.CustomersManage, Permissions.ProductsView, Permissions.StockView,
            Permissions.PriceOverride, Permissions.AssistantUse,
        ]),

        new(Warehouse, "Depo", "Stok, mal kabul, transfer ve sevkiyat.",
        [
            Permissions.DashboardView, Permissions.ProductsView, Permissions.MaterialsView, Permissions.StockView,
            Permissions.StockManage, Permissions.PurchasingView, Permissions.PurchasingManage, Permissions.SuppliersView,
            Permissions.WholesaleView, Permissions.WholesaleFulfill, Permissions.ProductionView, Permissions.ReportsView,
            Permissions.AssistantUse,
        ]),

        new(Production, "Üretim", "Reçete, üretim emri, hammadde ve parti takibi.",
        [
            Permissions.DashboardView, Permissions.ProductsView, Permissions.MaterialsView, Permissions.MaterialsManage,
            Permissions.RecipesView, Permissions.RecipesManage, Permissions.ProductionView, Permissions.ProductionManage,
            Permissions.StockView, Permissions.CostsView, Permissions.ReportsView, Permissions.AssistantUse,
        ]),

        new(Accounting, "Muhasebe", "Cari, tahsilat, ödeme, kasa, fiyat ve finansal raporlar.",
        [
            Permissions.DashboardView, Permissions.ProductsView, Permissions.MaterialsView, Permissions.StockView,
            Permissions.SalesView, Permissions.SalesCancel, Permissions.WholesaleView, Permissions.WholesaleManage, Permissions.ReturnsManage,
            Permissions.CustomersView, Permissions.CustomersManage, Permissions.AccountsView, Permissions.PaymentsManage,
            Permissions.CashView, Permissions.CashManage, Permissions.EDocumentsManage, Permissions.SuppliersView, Permissions.SuppliersManage,
            Permissions.PurchasingView, Permissions.PricingManage, Permissions.PriceOverride, Permissions.CostsView,
            Permissions.ReportsView, Permissions.ReportsFinancial, Permissions.AuditView, Permissions.AssistantUse, Permissions.IntermediariesManage,
        ]),

        new(Intermediary, "Aracı Satıcı", "Yalnız aracı portalı: kendi satış, müşteri, tahsilat ve raporları. Maliyet ve ana işletme verisi göremez.",
        [Permissions.IntermediaryPortal]),
    ];
}

public sealed record SystemRoleDefinition(string Name, string DisplayName, string Description, string[] Permissions);
