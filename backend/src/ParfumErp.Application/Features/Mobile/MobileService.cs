using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Auth;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Mobile;

/// <summary>Cihazın durum bildirimi: bekleyen ve reddedilen işlem sayısı. Bekleyen 0 ise son senkronizasyon zamanı güncellenir.</summary>
public sealed record HeartbeatRequest(int Pending, int Failed, string? AppVersion, string? DeviceName);

public sealed record HeartbeatResult(DateTime ServerTime, bool MobileAccessEnabled);

public sealed record MobileSessionDto(Guid Id, int UserId, string UserName, string Email, IReadOnlyList<string> Roles, string Client,
    string? DeviceName, string? AppVersion, DateTime CreatedAt, DateTime LastSeenAt, DateTime? LastSyncAt, int PendingOperations,
    int FailedOperations, string? LastIp, bool Active, DateTime? RevokedAt, string? RevokedReason, bool MobileAccessEnabled);

public sealed record MobileSyncEventDto(long Id, DateTime CreatedAt, string UserName, string Client, string Kind, string? ClientRequestId,
    MobileSyncStatus Status, string? Message, string? DocumentNo);

public sealed record PasswordResetRequestDto(int Id, DateTime CreatedAt, string Email, int? UserId, string? UserName, string? IpAddress);

public sealed record MobileUserAccessDto(int Id, string FullName, string Email, IReadOnlyList<string> Roles, bool IsActive, bool MobileAccessEnabled,
    DateTime? LastMobileSeenAt, int ActiveMobileSessions);

public sealed record MobileOverviewDto(
    int ActiveMobileSessions,
    int OnlineLast5Minutes,
    int PendingOperations,
    int FailedOperations,
    int SuccessLast7Days,
    int DuplicateLast7Days,
    int RejectedLast7Days,
    int MobileSalesToday,
    IReadOnlyList<MobileSessionDto> Sessions,
    IReadOnlyList<MobileSyncEventDto> RecentEvents,
    IReadOnlyList<PasswordResetRequestDto> ResetRequests,
    IReadOnlyList<MobileUserAccessDto> Users);

public sealed record SyncEventRecord(int UserId, string UserName, Guid? SessionId, string Client, string Kind, string? ClientRequestId,
    MobileSyncStatus Status, string? Message, string? DocumentNo);

public sealed class MobileService(IAppDbContext db, ICurrentUser currentUser, BusinessClock clock, IAuditTrail audit)
{
    public async Task<HeartbeatResult> HeartbeatAsync(HeartbeatRequest request, CancellationToken ct)
    {
        var userId = currentUser.UserId ?? throw new ForbiddenException("Oturum bulunamadı.");
        var now = clock.UtcNow;
        if (currentUser.SessionId is { } sid && await db.UserSessions.FirstOrDefaultAsync(s => s.Id == sid && s.UserId == userId, ct) is { } session)
        {
            session.LastSeenAt = now;
            session.PendingOperations = Math.Clamp(request.Pending, 0, 100_000);
            session.FailedOperations = Math.Clamp(request.Failed, 0, 100_000);
            if (request.Pending == 0)
            {
                session.LastSyncAt = now;
            }

            if (!string.IsNullOrWhiteSpace(request.AppVersion))
            {
                session.AppVersion = request.AppVersion.Trim()[..Math.Min(40, request.AppVersion.Trim().Length)];
            }

            if (!string.IsNullOrWhiteSpace(request.DeviceName))
            {
                session.DeviceName = request.DeviceName.Trim()[..Math.Min(120, request.DeviceName.Trim().Length)];
            }

            session.LastIp = currentUser.IpAddress;
            await db.SaveChangesAsync(ct);
        }

        var enabled = await db.Users.Where(u => u.Id == userId).Select(u => u.MobileAccessEnabled).FirstOrDefaultAsync(ct);
        return new HeartbeatResult(now, enabled);
    }

    /// <summary>Daha önce aynı işlem kimliğiyle başarılı aktarım var mı (tekrar gönderim)?</summary>
    public Task<bool> WasSyncedAsync(int userId, string clientRequestId, string kind, CancellationToken ct) =>
        db.MobileSyncEvents.AnyAsync(e => e.UserId == userId && e.ClientRequestId == clientRequestId && e.Kind == kind &&
                                          (e.Status == MobileSyncStatus.Success || e.Status == MobileSyncStatus.Duplicate), ct);

    public async Task RecordAsync(SyncEventRecord record, CancellationToken ct)
    {
        var now = clock.UtcNow;
        db.MobileSyncEvents.Add(new MobileSyncEvent
        {
            CreatedAt = now,
            UserId = record.UserId,
            UserName = Cut(record.UserName, 150) ?? "",
            SessionId = record.SessionId,
            Client = record.Client,
            Kind = record.Kind,
            ClientRequestId = Cut(record.ClientRequestId, 80),
            Status = record.Status,
            Message = Cut(record.Message, 500),
            DocumentNo = Cut(record.DocumentNo, 40),
        });

        if (record.Status != MobileSyncStatus.Rejected && record.SessionId is { } sid)
        {
            await db.UserSessions.Where(s => s.Id == sid).ExecuteUpdateAsync(s => s.SetProperty(x => x.LastSyncAt, now), ct);
        }

        await db.SaveChangesAsync(ct);
    }

    public async Task<MobileOverviewDto> OverviewAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        var since = now.AddDays(-30);
        var recentlyRevoked = now.AddDays(-7);
        var sessions = await Project(db.UserSessions
                .Where(s => (s.RevokedAt == null && s.LastSeenAt > since) || (s.RevokedAt != null && s.RevokedAt > recentlyRevoked))
                .OrderByDescending(s => s.LastSeenAt).Take(200))
            .ToListAsync(ct);
        var mobile = sessions.Where(s => s.Client == SessionClients.Android && s.Active).ToList();

        var weekAgo = now.AddDays(-7);
        var counts = await db.MobileSyncEvents.Where(e => e.CreatedAt > weekAgo)
            .GroupBy(e => e.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
        var dayStart = clock.StartOfDayUtc(clock.Today);
        var mobileSalesToday = await db.MobileSyncEvents.CountAsync(e => e.CreatedAt >= dayStart && e.Kind == "sale" &&
                                                                       e.Status == MobileSyncStatus.Success && e.Client == SessionClients.Android, ct);

        return new MobileOverviewDto(
            mobile.Count,
            mobile.Count(s => s.LastSeenAt > now.AddMinutes(-5)),
            mobile.Sum(s => s.PendingOperations),
            mobile.Sum(s => s.FailedOperations),
            counts.FirstOrDefault(c => c.Key == MobileSyncStatus.Success)?.Count ?? 0,
            counts.FirstOrDefault(c => c.Key == MobileSyncStatus.Duplicate)?.Count ?? 0,
            counts.FirstOrDefault(c => c.Key == MobileSyncStatus.Rejected)?.Count ?? 0,
            mobileSalesToday,
            sessions,
            await EventsAsync(null, 50, ct),
            await ResetRequestsAsync(ct),
            await UsersAsync(ct));
    }

    public async Task<IReadOnlyList<MobileSyncEventDto>> EventsAsync(MobileSyncStatus? status, int take, CancellationToken ct)
    {
        var query = db.MobileSyncEvents.AsNoTracking();
        if (status is { } s)
        {
            query = query.Where(e => e.Status == s);
        }

        return await query.OrderByDescending(e => e.Id).Take(Math.Clamp(take, 1, 500))
            .Select(e => new MobileSyncEventDto(e.Id, e.CreatedAt, e.UserName, e.Client, e.Kind, e.ClientRequestId, e.Status, e.Message, e.DocumentNo))
            .ToListAsync(ct);
    }

    public async Task RevokeSessionAsync(Guid id, CancellationToken ct)
    {
        var session = await db.UserSessions.Include(s => s.User).FirstOrDefaultAsync(s => s.Id == id, ct)
                      ?? throw new NotFoundException("Oturum bulunamadı.");
        if (session.RevokedAt is not null)
        {
            return;
        }

        if (session.Id == currentUser.SessionId)
        {
            throw new BusinessRuleException("Kullandığınız oturumu buradan sonlandıramazsınız; çıkış yapın.");
        }

        var now = clock.UtcNow;
        session.RevokedAt = now;
        session.RevokedReason = $"Yönetici sonlandırdı ({currentUser.UserName})";
        await db.RefreshTokens.Where(t => t.SessionId == id && t.RevokedAt == null).ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
        audit.Record($"{session.User.FullName} kullanıcısının {(session.Client == SessionClients.Android ? "mobil" : "web")} oturumu sonlandırıldı" +
                     (session.DeviceName is { } d ? $" ({d})" : "") + ".", nameof(User), session.UserId.ToString());
        await db.SaveChangesAsync(ct);
        SessionRevocation.Changed();
    }

    public async Task SetMobileAccessAsync(int userId, bool enabled, CancellationToken ct)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId && !u.IsDeleted, ct) ?? throw NotFoundException.For("Kullanıcı", userId);
        if (user.MobileAccessEnabled == enabled)
        {
            return;
        }

        user.MobileAccessEnabled = enabled;
        if (!enabled)
        {
            await SessionRevocation.RevokeAllAsync(db, userId, clock.UtcNow, "Mobil erişim kapatıldı", null, ct, SessionClients.Android);
        }

        audit.Record($"{user.FullName} için mobil uygulama erişimi {(enabled ? "açıldı" : "kapatıldı")}.", nameof(User), userId.ToString());
        await db.SaveChangesAsync(ct);
    }

    public async Task HandleResetRequestAsync(int id, CancellationToken ct)
    {
        var request = await db.PasswordResetRequests.FirstOrDefaultAsync(r => r.Id == id, ct) ?? throw new NotFoundException("Talep bulunamadı.");
        request.HandledAt = clock.UtcNow;
        request.HandledBy = currentUser.UserName;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Hangi kullanıcı ne zaman hangi cihazdan bağlandı (Mobil Bağlantı ekranı ve test için).</summary>
    private static IQueryable<MobileSessionDto> Project(IQueryable<UserSession> sessions) =>
        sessions.AsNoTracking().Select(s => new MobileSessionDto(
            s.Id, s.UserId, s.User.FullName, s.User.Email, s.User.UserRoles.Select(r => r.Role.DisplayName).ToList(), s.Client, s.DeviceName,
            s.AppVersion, s.CreatedAt, s.LastSeenAt, s.LastSyncAt, s.PendingOperations, s.FailedOperations, s.LastIp, s.RevokedAt == null,
            s.RevokedAt, s.RevokedReason, s.User.MobileAccessEnabled));

    private async Task<IReadOnlyList<PasswordResetRequestDto>> ResetRequestsAsync(CancellationToken ct) =>
        await db.PasswordResetRequests.AsNoTracking().Where(r => r.HandledAt == null).OrderByDescending(r => r.Id).Take(50)
            .Select(r => new PasswordResetRequestDto(r.Id, r.CreatedAt, r.Email, r.UserId,
                db.Users.Where(u => u.Id == r.UserId).Select(u => u.FullName).FirstOrDefault(), r.IpAddress))
            .ToListAsync(ct);

    private async Task<IReadOnlyList<MobileUserAccessDto>> UsersAsync(CancellationToken ct) =>
        await db.Users.AsNoTracking().Where(u => !u.IsDeleted).OrderBy(u => u.FullName)
            .Select(u => new MobileUserAccessDto(u.Id, u.FullName, u.Email, u.UserRoles.Select(r => r.Role.DisplayName).ToList(), u.IsActive,
                u.MobileAccessEnabled,
                db.UserSessions.Where(s => s.UserId == u.Id && s.Client == SessionClients.Android).Max(s => (DateTime?)s.LastSeenAt),
                db.UserSessions.Count(s => s.UserId == u.Id && s.Client == SessionClients.Android && s.RevokedAt == null)))
            .ToListAsync(ct);

    private static string? Cut(string? value, int max) => value is null ? null : value.Length > max ? value[..max] : value;
}
