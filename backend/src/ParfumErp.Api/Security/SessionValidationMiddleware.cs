using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using ParfumErp.Application.Features.Auth;
using ParfumErp.Infrastructure.Persistence;

namespace ParfumErp.Api.Security;

/// <summary>
/// Her kimlikli istekte: kullanıcı hâlâ etkin mi ve oturum (sid) iptal edilmemiş mi? Yönetici bir telefonun oturumunu sonlandırdığında
/// ya da kullanıcıyı pasife aldığında erişim anahtarı (en fazla 15 sn önbellek gecikmesiyle) hemen reddedilir. Oturumun son görülme
/// zamanı da burada (dakikada en fazla bir kez) güncellenir.
/// </summary>
public sealed class SessionValidationMiddleware(RequestDelegate next, IMemoryCache cache)
{
    private static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(15);

    public async Task InvokeAsync(HttpContext context, AppDbContext db)
    {
        if (context.User.Identity?.IsAuthenticated == true && context.Request.Path.StartsWithSegments("/api") &&
            int.TryParse(context.User.FindFirst(ClaimNames.UserId)?.Value, out var userId))
        {
            Guid? sid = Guid.TryParse(context.User.FindFirst(ClaimNames.SessionId)?.Value, out var parsed) ? parsed : null;
            var key = sid is { } s ? $"session:{s}" : $"user:{userId}";
            var generation = SessionRevocation.Generation;
            bool active;
            if (cache.TryGetValue(key, out (bool Active, long Generation) cached) && cached.Generation == generation)
            {
                active = cached.Active;
            }
            else
            {
                active = await CheckAsync(db, userId, sid, context.Connection.RemoteIpAddress?.ToString(), context.RequestAborted);
                cache.Set(key, (active, generation), CacheFor);
            }

            if (!active)
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await context.Response.WriteAsJsonAsync(new
                {
                    title = "Oturumunuz sonlandırıldı. Lütfen tekrar giriş yapın.",
                    status = 401,
                    code = "session_revoked",
                });
                return;
            }
        }

        await next(context);
    }

    /// <summary>Yönetici bir oturumu iptal ettiğinde önbellek beklenmeden reddedilsin.</summary>
    public static void Forget(IMemoryCache cache, Guid sessionId) => cache.Remove($"session:{sessionId}");

    private static async Task<bool> CheckAsync(AppDbContext db, int userId, Guid? sid, string? ip, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().Where(u => u.Id == userId)
            .Select(u => new { u.IsActive, u.IsDeleted }).FirstOrDefaultAsync(ct);
        if (user is null || !user.IsActive || user.IsDeleted)
        {
            return false;
        }

        if (sid is not { } id)
        {
            return true; // bu sürümden önce verilmiş anahtar (en fazla 30 dk geçerli)
        }

        var session = await db.UserSessions.AsNoTracking().Where(x => x.Id == id)
            .Select(x => new { x.RevokedAt, x.LastSeenAt, x.UserId }).FirstOrDefaultAsync(ct);
        if (session is null || session.RevokedAt is not null || session.UserId != userId)
        {
            return false;
        }

        var now = DateTime.UtcNow;
        if (now - session.LastSeenAt > TimeSpan.FromMinutes(1))
        {
            await db.UserSessions.Where(x => x.Id == id)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.LastSeenAt, now).SetProperty(p => p.LastIp, ip), ct);
        }

        return true;
    }
}
