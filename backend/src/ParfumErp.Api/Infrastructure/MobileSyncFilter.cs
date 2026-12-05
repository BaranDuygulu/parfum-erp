using System.Reflection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using ParfumErp.Api.Security;
using ParfumErp.Application.Features.Mobile;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Api.Infrastructure;

/// <summary>
/// Telefon/portal kaynaklı veri yazan uç noktaları (aracı satışı, tahsilat, POS satışı) senkronizasyon geçmişine yazar: başarılı,
/// tekrar gönderim (aynı işlem kimliği; ikinci kez kaydedilmez — iş kuralı servis katmanındadır) ya da reddedildi (ör. stok yetersiz).
/// POS satışları yalnız Android uygulamasından geldiğinde kaydedilir. Kayıt ayrı bir kapsamda yazılır: başarısız işlemin yarım kalan
/// değişiklikleri asla kaydedilmez.
/// </summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class MobileSyncAttribute(string kind, bool androidOnly = false) : Attribute, IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var user = context.HttpContext.User;
        if (!int.TryParse(user.FindFirst(ClaimNames.UserId)?.Value, out var userId))
        {
            await next();
            return;
        }

        var client = SessionClients.Normalize(user.FindFirst(ClaimNames.Client)?.Value);
        if (androidOnly && client != SessionClients.Android)
        {
            await next();
            return;
        }

        Guid? sid = Guid.TryParse(user.FindFirst(ClaimNames.SessionId)?.Value, out var s) ? s : null;
        var requestId = context.ActionArguments.Values.Select(RequestIdOf).FirstOrDefault(v => v is not null);
        var scopeFactory = context.HttpContext.RequestServices.GetRequiredService<IServiceScopeFactory>();
        var ct = context.HttpContext.RequestAborted;

        var duplicate = false;
        if (requestId is not null)
        {
            using var check = scopeFactory.CreateScope();
            duplicate = await check.ServiceProvider.GetRequiredService<MobileService>().WasSyncedAsync(userId, requestId, kind, ct);
        }

        var executed = await next();
        MobileSyncStatus status;
        string? message = null;
        string? documentNo = null;
        if (executed.Exception is { } ex && !executed.ExceptionHandled)
        {
            if (ex is not (BusinessRuleException or NotFoundException or ForbiddenException or FluentValidation.ValidationException))
            {
                return; // beklenmeyen hata: genel hata işleyicisi yanıtlar; cihaz yeniden dener
            }

            status = MobileSyncStatus.Rejected;
            message = ex.Message;
        }
        else if (executed.Result is ObjectResult { StatusCode: >= 400 } failed)
        {
            status = MobileSyncStatus.Rejected;
            message = (failed.Value as ProblemDetails)?.Title;
        }
        else
        {
            status = duplicate ? MobileSyncStatus.Duplicate : MobileSyncStatus.Success;
            documentNo = DocumentNoOf((executed.Result as ObjectResult)?.Value);
        }

        try
        {
            using var scope = scopeFactory.CreateScope();
            await scope.ServiceProvider.GetRequiredService<MobileService>().RecordAsync(new SyncEventRecord(userId,
                user.FindFirst(ClaimNames.FullName)?.Value ?? "", sid, client, kind, requestId, status, message, documentNo), CancellationToken.None);
        }
        catch (Exception logError)
        {
            context.HttpContext.RequestServices.GetRequiredService<ILogger<MobileSyncAttribute>>()
                .LogWarning(logError, "Senkronizasyon kaydı yazılamadı");
        }
    }

    private static string? RequestIdOf(object? argument) =>
        argument?.GetType().GetProperty("ClientRequestId", BindingFlags.Public | BindingFlags.Instance)?.GetValue(argument) as string;

    private static string? DocumentNoOf(object? value)
    {
        if (value is null)
        {
            return null;
        }

        foreach (var name in new[] { "DocumentNo", "No", "SaleNo", "Number" })
        {
            if (value.GetType().GetProperty(name)?.GetValue(value) is string text && text.Length > 0)
            {
                return text;
            }
        }

        // POS sonucu satış detayını içerir.
        return value.GetType().GetProperty("Sale")?.GetValue(value) is { } inner && inner != value ? DocumentNoOf(inner) : null;
    }
}
