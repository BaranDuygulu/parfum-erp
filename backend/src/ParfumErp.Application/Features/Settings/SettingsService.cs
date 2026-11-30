using System.Globalization;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Platform;

namespace ParfumErp.Application.Features.Settings;

/// <summary>Tüm kullanıcıların görebildiği ayarlar (firma kimliği, para birimi, KDV oranları, POS).</summary>
public sealed record PublicSettingsDto(
    string CompanyName,
    string? CompanyLogoUrl,
    string Currency,
    IReadOnlyList<decimal> VatRates,
    decimal DefaultVatRate,
    int? PosWarehouseId,
    string? PosReceiptFooter,
    string PosDefaultPaymentMethod,
    bool PosPrintReceipt,
    int DefaultCaseSize,
    string Theme,
    string? CompanyPhone,
    string? CompanyAddress,
    string? CompanyTaxOffice,
    string? CompanyTaxNumber,
    string? CompanyLegalName,
    int ExpiryWarningDays = 60,
    int ProductShelfLifeMonths = 36,
    int DueSoonDays = 7,
    bool ShowAdvancedModules = false,
    bool SetupCompleted = true);

public sealed record SystemSettingsDto(
    string CompanyName,
    string? CompanyLegalName,
    string? CompanyLogoUrl,
    string? CompanyPhone,
    string? CompanyEmail,
    string? CompanyAddress,
    string? CompanyTaxOffice,
    string? CompanyTaxNumber,
    string? CompanyWebsite,
    string Currency,
    string VatRates,
    decimal DefaultVatRate,
    int? DefaultRetailPriceListId,
    int? DefaultWholesalePriceListId,
    int CriticalDaysThreshold,
    int ForecastWindowDays,
    int ExpiryWarningDays,
    int ProductShelfLifeMonths,
    int DueSoonDays,
    int? CashAccountForCash,
    int? CashAccountForCard,
    int? CashAccountForTransfer,
    int? PosWarehouseId,
    string? PosReceiptFooter,
    string PosDefaultPaymentMethod,
    bool PosPrintReceipt,
    int? WholesaleWarehouseId,
    int WholesalePaymentTermDays,
    int DefaultCaseSize,
    int? ProductionSourceWarehouseId,
    int? ProductionTargetWarehouseId,
    int? PurchasingWarehouseId,
    string BarcodePrefix,
    decimal MonthlySalesTarget,
    string Theme,
    bool ShowAdvancedModules = false);

public sealed class SystemSettingsValidator : AbstractValidator<SystemSettingsDto>
{
    public SystemSettingsValidator()
    {
        RuleFor(x => x.CompanyName).NotEmpty().WithMessage("Firma adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.VatRates).Matches(@"^\s*\d+(\.\d+)?(\s*,\s*\d+(\.\d+)?)*\s*$").WithMessage("KDV oranlarını virgülle ayırarak girin (örn. 0,1,10,20).");
        RuleFor(x => x.DefaultVatRate).InclusiveBetween(0, 100);
        RuleFor(x => x.CriticalDaysThreshold).InclusiveBetween(1, 365);
        RuleFor(x => x.ForecastWindowDays).InclusiveBetween(7, 365);
        RuleFor(x => x.ExpiryWarningDays).InclusiveBetween(1, 730);
        RuleFor(x => x.ProductShelfLifeMonths).InclusiveBetween(1, 120);
        RuleFor(x => x.DueSoonDays).InclusiveBetween(1, 90);
        RuleFor(x => x.WholesalePaymentTermDays).InclusiveBetween(0, 365);
        RuleFor(x => x.DefaultCaseSize).InclusiveBetween(1, 1000);
        RuleFor(x => x.BarcodePrefix).Matches(@"^\d{2,11}$").WithMessage("Barkod öneki 2–11 haneli rakam olmalı.");
        RuleFor(x => x.MonthlySalesTarget).GreaterThanOrEqualTo(0);
        RuleFor(x => x.Theme).Must(t => t is "system" or "light" or "dark");
        RuleFor(x => x.PosDefaultPaymentMethod).Must(m => m is "Cash" or "Card" or "BankTransfer");
    }
}

public sealed record IntegrationLogDto(long Id, DateTime CreatedAt, string Provider, string Operation, string? Reference, bool IsSandbox,
    bool Success, string? Summary);

public sealed class SettingsService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader reader, IAuditTrail audit,
    IFileStorage storage)
{
    public async Task<PublicSettingsDto> GetPublicAsync(CancellationToken ct)
    {
        var s = await GetAsync(ct, requirePermission: false);
        return new PublicSettingsDto(s.CompanyName, s.CompanyLogoUrl, s.Currency, ParseRates(s.VatRates), s.DefaultVatRate, s.PosWarehouseId,
            s.PosReceiptFooter, s.PosDefaultPaymentMethod, s.PosPrintReceipt, s.DefaultCaseSize, s.Theme, s.CompanyPhone, s.CompanyAddress,
            s.CompanyTaxOffice, s.CompanyTaxNumber, s.CompanyLegalName, s.ExpiryWarningDays, s.ProductShelfLifeMonths, s.DueSoonDays,
            s.ShowAdvancedModules,
            // Ayar kaydı olmayan (eski) kurulumlar sihirbazı görmez; yeni kurulumda "false" olarak oluşur.
            await reader.GetBoolAsync(SettingKeys.SetupCompleted, true, ct));
    }

    public Task<SystemSettingsDto> GetAsync(CancellationToken ct) => GetAsync(ct, requirePermission: true);

    private async Task<SystemSettingsDto> GetAsync(CancellationToken ct, bool requirePermission)
    {
        if (requirePermission)
        {
            user.Require(Permissions.SettingsManage);
        }

        async Task<string?> S(string key) => await reader.GetAsync(key, ct);
        async Task<int?> I(string key) => await reader.GetIntAsync(key, ct);

        return new SystemSettingsDto(
            await S(SettingKeys.CompanyName) ?? "", await S(SettingKeys.CompanyLegalName), await S(SettingKeys.CompanyLogoUrl),
            await S(SettingKeys.CompanyPhone), await S(SettingKeys.CompanyEmail), await S(SettingKeys.CompanyAddress),
            await S(SettingKeys.CompanyTaxOffice), await S(SettingKeys.CompanyTaxNumber), await S(SettingKeys.CompanyWebsite),
            await S(SettingKeys.Currency) ?? "TRY", await S(SettingKeys.VatRates) ?? "0,1,10,20",
            await reader.GetDecimalAsync(SettingKeys.DefaultVatRate, 20, ct),
            await I(SettingKeys.DefaultRetailPriceListId), await I(SettingKeys.DefaultWholesalePriceListId),
            await reader.GetIntAsync(SettingKeys.CriticalDaysThreshold, 14, ct), await reader.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct),
            await reader.GetIntAsync(SettingKeys.ExpiryWarningDays, 60, ct), await reader.GetIntAsync(SettingKeys.ProductShelfLifeMonths, 36, ct),
            await reader.GetIntAsync(SettingKeys.DueSoonDays, 7, ct),
            await I(SettingKeys.CashAccountForCash), await I(SettingKeys.CashAccountForCard), await I(SettingKeys.CashAccountForTransfer),
            await I(SettingKeys.PosWarehouseId), await S(SettingKeys.PosReceiptFooter), await S(SettingKeys.PosDefaultPaymentMethod) ?? "Card",
            await reader.GetBoolAsync(SettingKeys.PosPrintReceipt, false, ct),
            await I(SettingKeys.WholesaleWarehouseId), await reader.GetIntAsync(SettingKeys.WholesalePaymentTermDays, 30, ct),
            await reader.GetIntAsync(SettingKeys.DefaultCaseSize, 24, ct),
            await I(SettingKeys.ProductionSourceWarehouseId), await I(SettingKeys.ProductionTargetWarehouseId), await I(SettingKeys.PurchasingWarehouseId),
            await S(SettingKeys.BarcodePrefix) ?? "200", await reader.GetDecimalAsync(SettingKeys.MonthlySalesTarget, 0, ct),
            await S(SettingKeys.Theme) ?? "system",
            await reader.GetBoolAsync(SettingKeys.ShowAdvancedModules, false, ct));
    }

    public async Task<SystemSettingsDto> UpdateAsync(SystemSettingsDto input, CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        string Inv(decimal d) => d.ToString(CultureInfo.InvariantCulture);
        string? Id(int? v) => v?.ToString(CultureInfo.InvariantCulture);

        var values = new Dictionary<string, string?>
        {
            [SettingKeys.CompanyName] = input.CompanyName.Trim(),
            [SettingKeys.CompanyLegalName] = input.CompanyLegalName?.Trim(),
            [SettingKeys.CompanyLogoUrl] = input.CompanyLogoUrl,
            [SettingKeys.CompanyPhone] = input.CompanyPhone?.Trim(),
            [SettingKeys.CompanyEmail] = input.CompanyEmail?.Trim(),
            [SettingKeys.CompanyAddress] = input.CompanyAddress?.Trim(),
            [SettingKeys.CompanyTaxOffice] = input.CompanyTaxOffice?.Trim(),
            [SettingKeys.CompanyTaxNumber] = input.CompanyTaxNumber?.Trim(),
            [SettingKeys.CompanyWebsite] = input.CompanyWebsite?.Trim(),
            [SettingKeys.Currency] = input.Currency.Trim().ToUpperInvariant(),
            [SettingKeys.VatRates] = string.Join(",", ParseRates(input.VatRates).Select(Inv)),
            [SettingKeys.DefaultVatRate] = Inv(input.DefaultVatRate),
            [SettingKeys.DefaultRetailPriceListId] = Id(input.DefaultRetailPriceListId),
            [SettingKeys.DefaultWholesalePriceListId] = Id(input.DefaultWholesalePriceListId),
            [SettingKeys.CriticalDaysThreshold] = input.CriticalDaysThreshold.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.ForecastWindowDays] = input.ForecastWindowDays.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.ExpiryWarningDays] = input.ExpiryWarningDays.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.ProductShelfLifeMonths] = input.ProductShelfLifeMonths.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.DueSoonDays] = input.DueSoonDays.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.CashAccountForCash] = Id(input.CashAccountForCash),
            [SettingKeys.CashAccountForCard] = Id(input.CashAccountForCard),
            [SettingKeys.CashAccountForTransfer] = Id(input.CashAccountForTransfer),
            [SettingKeys.PosWarehouseId] = Id(input.PosWarehouseId),
            [SettingKeys.PosReceiptFooter] = input.PosReceiptFooter?.Trim(),
            [SettingKeys.PosDefaultPaymentMethod] = input.PosDefaultPaymentMethod,
            [SettingKeys.PosPrintReceipt] = input.PosPrintReceipt ? "true" : "false",
            [SettingKeys.WholesaleWarehouseId] = Id(input.WholesaleWarehouseId),
            [SettingKeys.WholesalePaymentTermDays] = input.WholesalePaymentTermDays.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.DefaultCaseSize] = input.DefaultCaseSize.ToString(CultureInfo.InvariantCulture),
            [SettingKeys.ProductionSourceWarehouseId] = Id(input.ProductionSourceWarehouseId),
            [SettingKeys.ProductionTargetWarehouseId] = Id(input.ProductionTargetWarehouseId),
            [SettingKeys.PurchasingWarehouseId] = Id(input.PurchasingWarehouseId),
            [SettingKeys.BarcodePrefix] = input.BarcodePrefix.Trim(),
            [SettingKeys.MonthlySalesTarget] = Inv(input.MonthlySalesTarget),
            [SettingKeys.Theme] = input.Theme,
            [SettingKeys.ShowAdvancedModules] = input.ShowAdvancedModules ? "true" : "false",
        };

        var existing = await db.Settings.ToDictionaryAsync(s => s.Key, ct);
        var changed = new List<string>();
        foreach (var (key, value) in values)
        {
            if (existing.TryGetValue(key, out var setting))
            {
                if (setting.Value != value)
                {
                    changed.Add(key);
                    setting.Value = value;
                    setting.UpdatedAt = clock.UtcNow;
                    setting.UpdatedById = user.UserId;
                }
            }
            else
            {
                changed.Add(key);
                db.Settings.Add(new Setting { Key = key, Value = value, UpdatedAt = clock.UtcNow, UpdatedById = user.UserId });
            }
        }

        if (changed.Count > 0)
        {
            audit.Record($"Sistem ayarları güncellendi ({changed.Count} alan: {string.Join(", ", changed.Take(8))}).", nameof(Setting));
        }

        await db.SaveChangesAsync(ct);
        reader.Invalidate();
        return await GetAsync(ct);
    }

    public async Task<string> UploadLogoAsync(Stream content, string fileName, CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        var url = await storage.SaveAsync(content, fileName, "branding", ct);
        var setting = await db.Settings.FirstOrDefaultAsync(s => s.Key == SettingKeys.CompanyLogoUrl, ct);
        if (setting is null)
        {
            db.Settings.Add(new Setting { Key = SettingKeys.CompanyLogoUrl, Value = url, UpdatedAt = clock.UtcNow, UpdatedById = user.UserId });
        }
        else
        {
            setting.Value = url;
            setting.UpdatedAt = clock.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        return url;
    }

    public async Task<IReadOnlyList<IntegrationLogDto>> IntegrationLogsAsync(int take, CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        return await db.IntegrationLogs.AsNoTracking().OrderByDescending(l => l.CreatedAt).Take(Math.Clamp(take, 1, 500))
            .Select(l => new IntegrationLogDto(l.Id, l.CreatedAt, l.Provider, l.Operation, l.Reference, l.IsSandbox, l.Success, l.Summary))
            .ToListAsync(ct);
    }

    private static IReadOnlyList<decimal> ParseRates(string rates) =>
        rates.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(r => decimal.TryParse(r, NumberStyles.Number, CultureInfo.InvariantCulture, out var v) ? v : -1)
            .Where(v => v is >= 0 and <= 100).Distinct().Order().ToList();
}
