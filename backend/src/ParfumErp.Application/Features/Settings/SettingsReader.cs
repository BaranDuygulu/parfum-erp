using System.Globalization;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;

namespace ParfumErp.Application.Features.Settings;

public static class SettingKeys
{
    public const string CompanyName = "company.name";
    public const string CompanyLegalName = "company.legalName";
    public const string CompanyLogoUrl = "company.logoUrl";
    public const string CompanyPhone = "company.phone";
    public const string CompanyEmail = "company.email";
    public const string CompanyAddress = "company.address";
    public const string CompanyTaxOffice = "company.taxOffice";
    public const string CompanyTaxNumber = "company.taxNumber";
    public const string CompanyWebsite = "company.website";

    public const string Currency = "general.currency";
    public const string VatRates = "tax.vatRates";
    public const string DefaultVatRate = "tax.defaultVatRate";

    public const string DefaultRetailPriceListId = "pricing.defaultRetailPriceListId";
    public const string DefaultWholesalePriceListId = "pricing.defaultWholesalePriceListId";

    public const string CriticalDaysThreshold = "stock.criticalDaysThreshold";
    public const string ForecastWindowDays = "stock.forecastWindowDays";
    public const string ExpiryWarningDays = "stock.expiryWarningDays";
    public const string ProductShelfLifeMonths = "stock.productShelfLifeMonths";

    public const string DueSoonDays = "finance.dueSoonDays";
    public const string CashAccountForCash = "finance.cashAccountForCash";
    public const string CashAccountForCard = "finance.cashAccountForCard";
    public const string CashAccountForTransfer = "finance.cashAccountForTransfer";

    public const string PosWarehouseId = "pos.warehouseId";
    public const string PosReceiptFooter = "pos.receiptFooter";
    public const string PosDefaultPaymentMethod = "pos.defaultPaymentMethod";
    public const string PosPrintReceipt = "pos.printReceipt";

    public const string WholesaleWarehouseId = "wholesale.warehouseId";
    public const string WholesalePaymentTermDays = "wholesale.paymentTermDays";
    public const string DefaultCaseSize = "wholesale.defaultCaseSize";

    public const string ProductionSourceWarehouseId = "production.sourceWarehouseId";
    public const string ProductionTargetWarehouseId = "production.targetWarehouseId";
    public const string PurchasingWarehouseId = "purchasing.warehouseId";

    public const string BarcodePrefix = "barcode.prefix";
    public const string MonthlySalesTarget = "sales.monthlyTarget";
    public const string Theme = "ui.theme";
    /// <summary>Üretim, reçete, hammadde, AI asistan ve fiyat hesaplayıcı menüde görünsün mü (veriler her durumda korunur).</summary>
    public const string ShowAdvancedModules = "ui.advancedModules";
    /// <summary>İlk kurulum sihirbazı tamamlandı mı.</summary>
    public const string SetupCompleted = "setup.completed";

    /// <summary>
    /// İlk kurulum değerleri. Firma unvanı, vergi numarası, adres gibi bilgiler bilerek boştur: ilk kurulum sihirbazında işletme girer
    /// (fişe/faturaya örnek ya da uydurma bilgi basılmasın). Barkod öneki GS1'in işletme içi kullanıma ayırdığı "2" aralığındadır;
    /// işletmenin kendi GS1 firma öneki varsa Ayarlar'dan değiştirilir.
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string> Defaults = new Dictionary<string, string>
    {
        [CompanyName] = "Altaylı Parfüme",
        [Currency] = "TRY",
        [VatRates] = "0,1,10,20",
        [DefaultVatRate] = "20",
        [CriticalDaysThreshold] = "14",
        [ForecastWindowDays] = "30",
        [ExpiryWarningDays] = "60",
        [ProductShelfLifeMonths] = "36",
        [DueSoonDays] = "7",
        [PosReceiptFooter] = "Bizi tercih ettiğiniz için teşekkür ederiz.",
        [PosDefaultPaymentMethod] = "Card",
        [PosPrintReceipt] = "false",
        [WholesalePaymentTermDays] = "30",
        [DefaultCaseSize] = "24",
        [BarcodePrefix] = "200",
        [MonthlySalesTarget] = "0",
        [Theme] = "system",
        [ShowAdvancedModules] = "false",
        [SetupCompleted] = "false",
    };
}

/// <summary>Ayarları istek başına bir kez okuyup önbelleğe alan okuyucu.</summary>
public sealed class SettingsReader(IAppDbContext db)
{
    private Dictionary<string, string?>? _cache;

    public async Task<string?> GetAsync(string key, CancellationToken ct)
    {
        _cache ??= await db.Settings.AsNoTracking().ToDictionaryAsync(s => s.Key, s => s.Value, ct);
        if (_cache.TryGetValue(key, out var value) && value is not null)
        {
            return value;
        }

        return SettingKeys.Defaults.GetValueOrDefault(key);
    }

    public async Task<int?> GetIntAsync(string key, CancellationToken ct) =>
        int.TryParse(await GetAsync(key, ct), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : null;

    public async Task<int> GetIntAsync(string key, int fallback, CancellationToken ct) =>
        await GetIntAsync(key, ct) ?? fallback;

    public async Task<decimal> GetDecimalAsync(string key, decimal fallback, CancellationToken ct) =>
        decimal.TryParse(await GetAsync(key, ct), NumberStyles.Number, CultureInfo.InvariantCulture, out var v) ? v : fallback;

    public async Task<bool> GetBoolAsync(string key, bool fallback, CancellationToken ct) =>
        bool.TryParse(await GetAsync(key, ct), out var v) ? v : fallback;

    public void Invalidate() => _cache = null;
}
