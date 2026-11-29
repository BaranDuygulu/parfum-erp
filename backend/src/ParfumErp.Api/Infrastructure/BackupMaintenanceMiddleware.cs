using Microsoft.AspNetCore.Mvc;
using ParfumErp.Application.Features.Backups;

namespace ParfumErp.Api.Infrastructure;

/// <summary>
/// Yedekten geri yükleme sürerken yeni API isteklerini veritabanına ulaşmadan "bakımda" (503) yanıtıyla geri çevirir.
/// Böylece geri yükleme sırasında yarım kalmış ya da eski veriye yazılan işlem oluşmaz.
/// </summary>
public sealed class BackupMaintenanceMiddleware(RequestDelegate next, IDatabaseBackupService backups)
{
    public async Task InvokeAsync(HttpContext context)
    {
        if (backups.IsRestoring && context.Request.Path.StartsWithSegments("/api"))
        {
            context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            context.Response.Headers.RetryAfter = "30";
            await context.Response.WriteAsJsonAsync(new ProblemDetails
            {
                Status = StatusCodes.Status503ServiceUnavailable,
                Title = "Sistem yedekten geri yükleniyor. Lütfen birkaç dakika sonra tekrar deneyin.",
                Extensions = { ["code"] = "maintenance" },
            });
            return;
        }

        await next(context);
    }
}
