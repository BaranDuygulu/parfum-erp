using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;

namespace ParfumErp.Application.Features.Auth;

/// <summary>Kullanıcının oturumlarını (ve yenileme anahtarlarını) sonlandırır. Erişim anahtarları bir sonraki istekte reddedilir.</summary>
public static class SessionRevocation
{
    private static long _generation;

    /// <summary>Her iptal/pasife almada artar; oturum doğrulama önbelleği bu değer değişince yeniden denetler (bekleme olmaz).</summary>
    public static long Generation => Interlocked.Read(ref _generation);

    public static void Changed() => Interlocked.Increment(ref _generation);

    public static async Task RevokeAllAsync(IAppDbContext db, int userId, DateTime nowUtc, string reason, Guid? exceptSession, CancellationToken ct,
        string? onlyClient = null)
    {
        var sessions = db.UserSessions.Where(s => s.UserId == userId && s.RevokedAt == null);
        if (exceptSession is { } keep)
        {
            sessions = sessions.Where(s => s.Id != keep);
        }

        if (onlyClient is not null)
        {
            sessions = sessions.Where(s => s.Client == onlyClient);
        }

        var ids = await sessions.Select(s => s.Id).ToListAsync(ct);
        if (ids.Count == 0 && onlyClient is not null)
        {
            return;
        }

        await db.UserSessions.Where(s => ids.Contains(s.Id))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, nowUtc).SetProperty(x => x.RevokedReason, reason), ct);

        var tokens = db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null);
        tokens = onlyClient is null && exceptSession is null
            ? tokens
            : tokens.Where(t => t.SessionId != null && ids.Contains(t.SessionId.Value));
        await tokens.ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, nowUtc), ct);
        Changed();
    }
}
