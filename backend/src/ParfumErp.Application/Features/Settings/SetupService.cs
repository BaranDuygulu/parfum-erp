using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Platform;

namespace ParfumErp.Application.Features.Settings;

/// <summary>İlk kurulum sihirbazının firma adımı. Boş bırakılan alanlar boş kalır (program örnek / uydurma bilgi doldurmaz).</summary>
public sealed record SetupCompanyInput(
    string CompanyName,
    string? CompanyLegalName,
    string? CompanyTaxNumber,
    string? CompanyTaxOffice,
    string? CompanyAddress,
    string? CompanyPhone,
    string? CompanyEmail,
    string? PosReceiptFooter);

public sealed class SetupCompanyInputValidator : AbstractValidator<SetupCompanyInput>
{
    public SetupCompanyInputValidator()
    {
        RuleFor(x => x.CompanyName).NotEmpty().WithMessage("İşletme adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.CompanyLegalName).MaximumLength(300);
        RuleFor(x => x.CompanyTaxNumber).Matches(@"^\d{10,11}$").WithMessage("Vergi numarası 10, TC kimlik numarası 11 haneli olmalı.")
            .When(x => !string.IsNullOrWhiteSpace(x.CompanyTaxNumber));
        RuleFor(x => x.CompanyTaxOffice).MaximumLength(100);
        RuleFor(x => x.CompanyAddress).MaximumLength(500);
        RuleFor(x => x.CompanyPhone).MaximumLength(40);
        RuleFor(x => x.CompanyEmail).EmailAddress().WithMessage("Geçerli bir e-posta adresi girin.").When(x => !string.IsNullOrWhiteSpace(x.CompanyEmail));
        RuleFor(x => x.PosReceiptFooter).MaximumLength(300);
    }
}

/// <summary>Merkez depo başlangıç ayarı (tek depo: yalnız ad ve adres; depo seçimi/transfer yoktur).</summary>
public sealed record SetupWarehouseInput(string Name, string? Address);

public sealed class SetupWarehouseInputValidator : AbstractValidator<SetupWarehouseInput>
{
    public SetupWarehouseInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Depo adı zorunludur.").MaximumLength(100);
        RuleFor(x => x.Address).MaximumLength(500);
    }
}

public sealed record SetupWarehouseDto(int Id, string Code, string Name, string? Address);

public sealed record SetupStatusDto(bool Completed, SetupCompanyInput Company, bool AdminMustChangePassword, SetupWarehouseDto? Warehouse,
    string AdminName, string AdminEmail);

/// <summary>
/// İlk kurulum sihirbazı: firma bilgileri → (yönetici şifresi ilk girişte zorunlu değişir) → yedek kopya klasörü → etiket yazıcısı → bitir.
/// Yedek ve yazıcı adımları mevcut ekranların API'lerini kullanır; burada yalnız firma bilgileri ve "tamamlandı" işareti yazılır.
/// </summary>
public sealed class SetupService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader reader, IAuditTrail audit)
{
    public async Task<SetupStatusDto> StatusAsync(CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        var completed = await reader.GetBoolAsync(SettingKeys.SetupCompleted, true, ct);
        var me = await db.Users.AsNoTracking().Where(u => u.Id == user.UserId)
            .Select(u => new { u.MustChangePassword, u.FullName, u.Email }).FirstOrDefaultAsync(ct);
        return new SetupStatusDto(completed, await CompanyAsync(ct), me?.MustChangePassword ?? false, await CentralWarehouseAsync(ct),
            me?.FullName ?? "", me?.Email ?? "");
    }

    /// <summary>Merkez depo adını / adresini kaydeder (tek depo).</summary>
    public async Task<SetupStatusDto> SaveWarehouseAsync(SetupWarehouseInput input, CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        var central = await CentralQuery().FirstOrDefaultAsync(ct)
                      ?? throw new BusinessRuleException("Merkez depo bulunamadı.", "no_warehouse");
        central.Name = input.Name.Trim();
        central.Address = Clean(input.Address);
        audit.Record($"İlk kurulum: merkez depo ayarlandı ({central.Name}).", nameof(Domain.Inventory.Warehouse));
        await db.SaveChangesAsync(ct);
        return await StatusAsync(ct);
    }

    private IQueryable<Domain.Inventory.Warehouse> CentralQuery() =>
        db.Warehouses.Where(w => !w.IsDeleted && w.IsActive).OrderBy(w => w.Type == Domain.Enums.WarehouseType.Main ? 0 : 1).ThenBy(w => w.Id);

    private async Task<SetupWarehouseDto?> CentralWarehouseAsync(CancellationToken ct) =>
        await CentralQuery().AsNoTracking().Select(w => new SetupWarehouseDto(w.Id, w.Code, w.Name, w.Address)).FirstOrDefaultAsync(ct);

    public async Task<SetupStatusDto> SaveCompanyAsync(SetupCompanyInput input, CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        await WriteAsync(new Dictionary<string, string?>
        {
            [SettingKeys.CompanyName] = input.CompanyName.Trim(),
            [SettingKeys.CompanyLegalName] = Clean(input.CompanyLegalName),
            [SettingKeys.CompanyTaxNumber] = Clean(input.CompanyTaxNumber),
            [SettingKeys.CompanyTaxOffice] = Clean(input.CompanyTaxOffice),
            [SettingKeys.CompanyAddress] = Clean(input.CompanyAddress),
            [SettingKeys.CompanyPhone] = Clean(input.CompanyPhone),
            [SettingKeys.CompanyEmail] = Clean(input.CompanyEmail),
            [SettingKeys.PosReceiptFooter] = Clean(input.PosReceiptFooter),
        }, ct);
        audit.Record("İlk kurulum: firma bilgileri kaydedildi.", nameof(Setting));
        await db.SaveChangesAsync(ct);
        return await StatusAsync(ct);
    }

    public async Task<SetupStatusDto> CompleteAsync(CancellationToken ct)
    {
        user.Require(Permissions.SettingsManage);
        await WriteAsync(new Dictionary<string, string?> { [SettingKeys.SetupCompleted] = "true" }, ct);
        audit.Record("İlk kurulum sihirbazı tamamlandı.", nameof(Setting));
        await db.SaveChangesAsync(ct);
        return await StatusAsync(ct);
    }

    private async Task<SetupCompanyInput> CompanyAsync(CancellationToken ct) => new(
        await reader.GetAsync(SettingKeys.CompanyName, ct) ?? "",
        await reader.GetAsync(SettingKeys.CompanyLegalName, ct),
        await reader.GetAsync(SettingKeys.CompanyTaxNumber, ct),
        await reader.GetAsync(SettingKeys.CompanyTaxOffice, ct),
        await reader.GetAsync(SettingKeys.CompanyAddress, ct),
        await reader.GetAsync(SettingKeys.CompanyPhone, ct),
        await reader.GetAsync(SettingKeys.CompanyEmail, ct),
        await reader.GetAsync(SettingKeys.PosReceiptFooter, ct));

    private async Task WriteAsync(Dictionary<string, string?> values, CancellationToken ct)
    {
        var keys = values.Keys.ToList();
        var existing = await db.Settings.Where(s => keys.Contains(s.Key)).ToDictionaryAsync(s => s.Key, ct);
        foreach (var (key, value) in values)
        {
            if (existing.TryGetValue(key, out var setting))
            {
                setting.Value = value;
                setting.UpdatedAt = clock.UtcNow;
                setting.UpdatedById = user.UserId;
            }
            else
            {
                db.Settings.Add(new Setting { Key = key, Value = value, UpdatedAt = clock.UtcNow, UpdatedById = user.UserId });
            }
        }

        reader.Invalidate();
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
