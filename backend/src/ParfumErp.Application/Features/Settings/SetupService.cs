using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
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

public sealed record SetupStatusDto(bool Completed, SetupCompanyInput Company, bool AdminMustChangePassword);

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
        var mustChange = await db.Users.AsNoTracking().Where(u => u.Id == user.UserId).Select(u => u.MustChangePassword).FirstOrDefaultAsync(ct);
        return new SetupStatusDto(completed, await CompanyAsync(ct), mustChange);
    }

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
