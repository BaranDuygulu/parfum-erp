using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Domain.Common;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>
/// Veritabanı yedekleme ve geri yükleme (yalnız <c>backups.manage</c> yetkisi; varsayılan olarak yalnız Yönetici).
/// Her işlem denetim kaydına yazılır.
/// </summary>
[ApiController]
[Route("api/backups")]
[HasPermission(P.BackupsManage)]
public sealed class BackupsController(
    IDatabaseBackupService backups,
    ICurrentUser user,
    IAuditTrail audit,
    IAppDbContext db,
    ILogger<BackupsController> logger) : ControllerBase
{
    private static readonly CultureInfo Turkish = CultureInfo.GetCultureInfo("tr-TR");

    [HttpGet]
    public Task<BackupOverview> Overview(CancellationToken ct) => backups.GetOverviewAsync(ct);

    /// <summary>Elle yedek: yedek alınır, doğrulanır, kopya klasörlerine kopyalanır.</summary>
    [HttpPost]
    public async Task<BackupInfo> Create(CreateBackupInput input, CancellationToken ct)
    {
        var backup = await backups.CreateAsync(BackupKind.Manual, input.Note, user.UserName, ct);
        // Yedek kimliği denetim kaydının kısa EntityId alanına sığmaz; açıklamada tam adıyla yer alır.
        audit.Record($"Veritabanı yedeği alındı: {backup.FileName}", "Backup");
        await db.SaveChangesAsync(ct);
        return backup;
    }

    /// <summary>Yedeğin sağlamlığını kontrol eder ve geçici veritabanına geri yükleme testi yapar (asıl veriye dokunmaz).</summary>
    [HttpPost("{id}/verify")]
    public async Task<BackupInfo> Verify(string id, CancellationToken ct)
    {
        var backup = await backups.VerifyAsync(id, ct);
        var result = backup.RestoreTest is { Success: true } ? "başarılı" : "sorun bulundu";
        audit.Record($"Yedek geri yükleme testi yapıldı ({result}): {backup.FileName}", "Backup");
        await db.SaveChangesAsync(ct);
        return backup;
    }

    /// <summary>
    /// Yedeği asıl veritabanına geri yükler. Onay metni zorunludur. Öncesinde yedek test edilir ve mevcut durumun yedeği alınır.
    /// </summary>
    [HttpPost("{id}/restore")]
    public async Task<RestoreResult> Restore(string id, RestoreBackupInput input, CancellationToken ct)
    {
        var typed = (input.Confirmation ?? "").Trim().ToUpper(Turkish);
        if (typed != RestoreBackupInput.RequiredConfirmation)
        {
            throw new BusinessRuleException($"Geri yüklemeyi onaylamak için kutuya {RestoreBackupInput.RequiredConfirmation} yazın.",
                "confirmation_required");
        }

        var result = await backups.RestoreAsync(id, user.UserName, ct);

        // Kayıt geri yüklenen veritabanına yazılır: kim, hangi yedeği, önceki durum hangi yedekte.
        // Geri yükleme tamamlandıktan sonra bu kayıt yazılamasa bile sonuç başarılıdır (ayrıntı sunucu günlüğündedir).
        try
        {
            audit.Record($"Veritabanı yedekten geri yüklendi: {result.RestoredBackupId}. Önceki durumun yedeği: {result.SafetyBackupId}",
                "Backup");
            await db.SaveChangesAsync(ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Geri yükleme denetim kaydına yazılamadı ({Backup}).", result.RestoredBackupId);
        }

        return result;
    }

    [HttpPut("settings")]
    public async Task<BackupSettings> UpdateSettings(BackupSettings input, CancellationToken ct)
    {
        var saved = await backups.UpdateSettingsAsync(input, ct);
        audit.Record($"Yedekleme ayarları güncellendi: {saved.CopyFolders.Count} kopya klasörü, {saved.KeepAutomatic} otomatik yedek saklanır.",
            "BackupSettings", null, null, saved);
        await db.SaveChangesAsync(ct);
        return saved;
    }

    /// <summary>Kopya klasörüne yazılabildiğini dener (deneme dosyası yazar, okur, siler).</summary>
    [HttpPost("settings/test-folder")]
    public Task<CopyFolderTestResult> TestFolder(CopyFolderTestInput input, CancellationToken ct) =>
        backups.TestCopyFolderAsync(input.Folder ?? "", ct);
}
