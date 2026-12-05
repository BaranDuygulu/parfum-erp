using System.Security.Cryptography;
using System.Text;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Platform;

namespace ParfumErp.Application.Features.Auth;

/// <summary>
/// Giriş. <paramref name="Client"/> "android" ise yenileme anahtarı yanıt gövdesinde döner (uygulama güvenli depoda saklar);
/// web'de httpOnly çerezdedir. <paramref name="RememberMe"/> false ise oturum kısa ömürlüdür (12 saat).
/// </summary>
public sealed record LoginRequest(string Email, string Password, string? Client = null, string? DeviceName = null, string? AppVersion = null,
    bool? RememberMe = null);

/// <summary>Mobil uygulamanın yenileme isteği (web çerez kullanır).</summary>
public sealed record RefreshRequest(string? RefreshToken);

public sealed record ForgotPasswordRequest(string Email);

public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);

public sealed record AuthUserDto(
    int Id,
    string FullName,
    string Email,
    IReadOnlyList<string> Roles,
    IReadOnlyList<string> RoleNames,
    IReadOnlyList<string> Permissions,
    bool MustChangePassword);

public sealed record AuthResult(string AccessToken, DateTime ExpiresAt, AuthUserDto User, string? RefreshToken = null,
    DateTime? RefreshExpiresAt = null, Guid? SessionId = null);

/// <summary>Oturum yenileme sonucu: yeni erişim anahtarı + tarayıcı çerezine yazılacak yeni yenileme anahtarı.</summary>
public sealed record AuthSession(AuthResult Result, string RefreshToken, DateTime RefreshExpiresAt, string Client = SessionClients.Web,
    bool Persistent = true);

public sealed record TokenUser(int Id, string FullName, string Email, IReadOnlyList<string> Roles,
    IReadOnlyList<string> Permissions, bool MustChangePassword, Guid? SessionId = null, string Client = SessionClients.Web);

public interface ITokenService
{
    (string Token, DateTime ExpiresAt) CreateAccessToken(TokenUser user);
    int RefreshTokenDays { get; }
}

public sealed class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    public LoginRequestValidator()
    {
        RuleFor(x => x.Email).NotEmpty().WithMessage("E-posta zorunludur.")
            .EmailAddress().WithMessage("Geçerli bir e-posta girin.");
        RuleFor(x => x.Password).NotEmpty().WithMessage("Şifre zorunludur.");
        RuleFor(x => x.DeviceName).MaximumLength(120);
        RuleFor(x => x.AppVersion).MaximumLength(40);
    }
}

public sealed class ForgotPasswordRequestValidator : AbstractValidator<ForgotPasswordRequest>
{
    public ForgotPasswordRequestValidator()
    {
        RuleFor(x => x.Email).NotEmpty().WithMessage("E-posta zorunludur.").EmailAddress().WithMessage("Geçerli bir e-posta girin.")
            .MaximumLength(200);
    }
}

public sealed class ChangePasswordRequestValidator : AbstractValidator<ChangePasswordRequest>
{
    public ChangePasswordRequestValidator()
    {
        RuleFor(x => x.CurrentPassword).NotEmpty().WithMessage("Mevcut şifre zorunludur.");
        RuleFor(x => x.NewPassword).SetValidator(new PasswordPolicyValidator());
        RuleFor(x => x.NewPassword).NotEqual(x => x.CurrentPassword)
            .WithMessage("Yeni şifre mevcut şifreyle aynı olamaz.");
    }
}

/// <summary>
/// Temiz kurulumun ilk açılışı: kullanıcı yönetici hesabını (ad, kullanıcı adı = e-posta, şifre) sihirbazda kendisi oluşturur.
/// <paramref name="Token"/>, kurulum programının ürettiği ve yalnız kurulumun açtığı pencereye verdiği tek kullanımlık kurulum anahtarıdır.
/// </summary>
public sealed record FirstAdminRequest(string Token, string FullName, string Email, string Password);

public sealed class FirstAdminRequestValidator : AbstractValidator<FirstAdminRequest>
{
    public FirstAdminRequestValidator()
    {
        RuleFor(x => x.Token).NotEmpty().WithMessage("Kurulum anahtarı bulunamadı. Programı masaüstü kısayolundan açın.");
        RuleFor(x => x.FullName).NotEmpty().WithMessage("Ad soyad zorunludur.").MaximumLength(150);
        RuleFor(x => x.Email).NotEmpty().WithMessage("Kullanıcı adı (e-posta) zorunludur.")
            .EmailAddress().WithMessage("Kullanıcı adı geçerli bir e-posta adresi olmalı.").MaximumLength(200);
        RuleFor(x => x.Password).SetValidator(new PasswordPolicyValidator());
    }
}

/// <summary>Şifre politikası: en az 8 karakter, en az bir harf ve bir rakam.</summary>
public sealed class PasswordPolicyValidator : AbstractValidator<string>
{
    public PasswordPolicyValidator()
    {
        RuleFor(x => x).NotEmpty().WithMessage("Şifre zorunludur.")
            .MinimumLength(8).WithMessage("Şifre en az 8 karakter olmalı.")
            .Must(p => p.Any(char.IsLetter) && p.Any(char.IsDigit))
            .WithMessage("Şifre en az bir harf ve bir rakam içermeli.");
    }
}

public sealed class AuthService(
    IAppDbContext db,
    IPasswordHasher hasher,
    ITokenService tokens,
    BusinessClock clock,
    ICurrentUser currentUser)
{
    private const int MaxFailedAttempts = 5;
    private static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(5);

    public async Task<AuthSession> LoginAsync(LoginRequest request, string? ip, CancellationToken ct)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role).ThenInclude(r => r.Permissions)
            .FirstOrDefaultAsync(u => u.Email == email && !u.IsDeleted, ct);

        var now = clock.UtcNow;
        const string invalid = "E-posta veya şifre hatalı.";

        if (user is null)
        {
            // Kullanıcı yok bilgisini sızdırmamak için aynı mesaj.
            throw new BusinessRuleException(invalid, "invalid_credentials");
        }

        if (user.LockoutEnd is { } lockedUntil && lockedUntil > now)
        {
            var minutes = Math.Max(1, (int)Math.Ceiling((lockedUntil - now).TotalMinutes));
            throw new BusinessRuleException(
                $"Çok sayıda hatalı deneme nedeniyle hesap geçici olarak kilitlendi. {minutes} dakika sonra tekrar deneyin.",
                "locked_out");
        }

        if (!hasher.Verify(user.PasswordHash, request.Password))
        {
            user.FailedLoginCount++;
            if (user.FailedLoginCount >= MaxFailedAttempts)
            {
                user.LockoutEnd = now.Add(LockoutDuration);
                user.FailedLoginCount = 0;
            }

            LogAuth(user, AuditAction.LoginFailed, $"{user.FullName} için hatalı giriş denemesi.", ip);
            await db.SaveChangesAsync(ct);
            throw new BusinessRuleException(invalid, "invalid_credentials");
        }

        if (!user.IsActive)
        {
            throw new BusinessRuleException("Kullanıcı hesabı pasif. Yöneticinize başvurun.", "inactive");
        }

        var client = SessionClients.Normalize(request.Client);
        if (client == SessionClients.Android && !user.MobileAccessEnabled)
        {
            throw new BusinessRuleException("Mobil uygulamadan giriş izniniz kapalı. Yöneticinize başvurun.", "mobile_disabled");
        }

        user.FailedLoginCount = 0;
        user.LockoutEnd = null;
        user.LastLoginAt = now;
        LogAuth(user, AuditAction.Login, client == SessionClients.Android
            ? $"{user.FullName} mobil uygulamadan giriş yaptı ({Trim(request.DeviceName, 120) ?? "cihaz"})."
            : $"{user.FullName} giriş yaptı.", ip);

        var userSession = new UserSession
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            Client = client,
            DeviceName = Trim(request.DeviceName, 120),
            AppVersion = Trim(request.AppVersion, 40),
            CreatedAt = now,
            LastSeenAt = now,
            CreatedByIp = ip,
            LastIp = ip,
            RememberMe = request.RememberMe ?? true,
        };
        db.UserSessions.Add(userSession);
        var session = await IssueSessionAsync(user, ip, userSession, ct);
        await db.SaveChangesAsync(ct);
        return session;
    }

    public async Task<AuthSession> RefreshAsync(string refreshToken, string? ip, CancellationToken ct)
    {
        var hash = HashToken(refreshToken);
        var now = clock.UtcNow;
        var stored = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        // Aynı anahtarla birkaç saniye içinde gelen ikinci istek (iki sekme aynı anda yeniledi) saldırı sayılmaz.
        var concurrentRefresh = stored is { RevokedAt: { } revokedAt, ReplacedByHash: not null } &&
                                now - revokedAt < RotationGracePeriod && stored.ExpiresAt > now;
        if (stored is null || (!stored.IsActive(now) && !concurrentRefresh))
        {
            // Döndürülmüş (eski) bir anahtar tekrar kullanıldıysa çalınmış olabilir: kullanıcının tüm oturumlarını kapat.
            if (stored is { RevokedAt: not null, ReplacedByHash: not null })
            {
                await SessionRevocation.RevokeAllAsync(db, stored.UserId, now, "Yenileme anahtarı tekrar kullanıldı (olası kopyalama)", null, ct);
            }

            throw new BusinessRuleException("Oturumun süresi doldu. Lütfen tekrar giriş yapın.", "session_expired");
        }

        var user = await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role).ThenInclude(r => r.Permissions)
            .FirstOrDefaultAsync(u => u.Id == stored.UserId && !u.IsDeleted, ct);
        if (user is null || !user.IsActive)
        {
            throw new BusinessRuleException("Oturumun süresi doldu. Lütfen tekrar giriş yapın.", "session_expired");
        }

        var userSession = stored.SessionId is { } sid ? await db.UserSessions.FirstOrDefaultAsync(s => s.Id == sid, ct) : null;
        if (userSession is { RevokedAt: not null })
        {
            throw new BusinessRuleException("Oturum sonlandırıldı. Lütfen tekrar giriş yapın.", "session_revoked");
        }

        if (userSession is { Client: SessionClients.Android } && !user.MobileAccessEnabled)
        {
            userSession.RevokedAt = now;
            userSession.RevokedReason = "Mobil erişim kapatıldı";
            await db.SaveChangesAsync(ct);
            throw new BusinessRuleException("Mobil uygulamadan giriş izniniz kapalı. Yöneticinize başvurun.", "mobile_disabled");
        }

        if (userSession is null)
        {
            // Bu sürümden önce açılmış oturum: oturum kaydı oluşturulur (web).
            userSession = new UserSession { Id = Guid.NewGuid(), UserId = user.Id, Client = SessionClients.Web, CreatedAt = now, CreatedByIp = ip, RememberMe = true };
            db.UserSessions.Add(userSession);
        }

        userSession.LastSeenAt = now;
        userSession.LastIp = ip;
        var session = await IssueSessionAsync(user, ip, userSession, ct);
        if (!concurrentRefresh)
        {
            stored.RevokedAt = now;
            stored.ReplacedByHash = HashToken(session.RefreshToken);
        }

        await db.SaveChangesAsync(ct);
        return session;
    }

    /// <summary>Döndürülmüş yenileme anahtarının eşzamanlı istekler için kabul edildiği kısa süre.</summary>
    private static readonly TimeSpan RotationGracePeriod = TimeSpan.FromSeconds(30);

    public async Task LogoutAsync(string? refreshToken, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(refreshToken))
        {
            return;
        }

        var hash = HashToken(refreshToken);
        var stored = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (stored is { RevokedAt: null })
        {
            stored.RevokedAt = clock.UtcNow;
        }

        if (stored?.SessionId is { } sid && await db.UserSessions.FirstOrDefaultAsync(s => s.Id == sid && s.RevokedAt == null, ct) is { } userSession)
        {
            userSession.RevokedAt = clock.UtcNow;
            userSession.RevokedReason = "Çıkış yapıldı";
        }

        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// "Şifremi unuttum": e-posta gönderimi yoktur; talep kaydedilir ve yönetici Mobil Bağlantı ekranında görüp şifreyi sıfırlar.
    /// Hesabın var olup olmadığı yanıttan anlaşılmaz.
    /// </summary>
    public async Task RequestPasswordResetAsync(ForgotPasswordRequest request, string? ip, CancellationToken ct)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var now = clock.UtcNow;
        var userId = await db.Users.Where(u => u.Email == email && !u.IsDeleted).Select(u => (int?)u.Id).FirstOrDefaultAsync(ct);
        // Aynı e-posta için açık talep varsa yenisi eklenmez (tablo şişmesin).
        if (!await db.PasswordResetRequests.AnyAsync(r => r.Email == email && r.HandledAt == null && r.CreatedAt > now.AddDays(-1), ct))
        {
            db.PasswordResetRequests.Add(new PasswordResetRequest { CreatedAt = now, Email = email, UserId = userId, IpAddress = ip });
            await db.SaveChangesAsync(ct);
        }
    }

    public async Task<AuthUserDto> MeAsync(CancellationToken ct)
    {
        var id = currentUser.UserId ?? throw new ForbiddenException("Oturum bulunamadı.");
        var user = await db.Users
                       .Include(u => u.UserRoles).ThenInclude(ur => ur.Role).ThenInclude(r => r.Permissions)
                       .FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted, ct)
                   ?? throw new ForbiddenException("Oturum bulunamadı.");
        return ToDto(user);
    }

    public async Task<AuthSession> ChangePasswordAsync(ChangePasswordRequest request, string? ip, CancellationToken ct)
    {
        var id = currentUser.UserId ?? throw new ForbiddenException("Oturum bulunamadı.");
        var user = await db.Users
                       .Include(u => u.UserRoles).ThenInclude(ur => ur.Role).ThenInclude(r => r.Permissions)
                       .FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted, ct)
                   ?? throw new ForbiddenException("Oturum bulunamadı.");

        if (!hasher.Verify(user.PasswordHash, request.CurrentPassword))
        {
            throw new BusinessRuleException("Mevcut şifre hatalı.", "invalid_password");
        }

        user.PasswordHash = hasher.Hash(request.NewPassword);
        user.MustChangePassword = false;
        user.PasswordChangedAt = clock.UtcNow;

        // Diğer cihazlardaki oturumları kapat (bu oturum devam eder).
        var current = currentUser.SessionId is { } sid ? await db.UserSessions.FirstOrDefaultAsync(s => s.Id == sid && s.RevokedAt == null, ct) : null;
        await SessionRevocation.RevokeAllAsync(db, user.Id, clock.UtcNow, "Şifre değiştirildi", current?.Id, ct);
        await db.RefreshTokens.Where(t => t.UserId == user.Id && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, clock.UtcNow), ct);

        LogAuth(user, AuditAction.PasswordChange, $"{user.FullName} şifresini değiştirdi.", ip);
        if (current is null)
        {
            current = new UserSession { Id = Guid.NewGuid(), UserId = user.Id, Client = SessionClients.Normalize(currentUser.Client), CreatedAt = clock.UtcNow, LastSeenAt = clock.UtcNow, CreatedByIp = ip, LastIp = ip, RememberMe = true };
            db.UserSessions.Add(current);
        }

        var session = await IssueSessionAsync(user, ip, current, ct);
        await db.SaveChangesAsync(ct);
        return session;
    }

    /// <summary>
    /// İlk yönetici kullanılabilir mi: kurulum tamamlanmamış, kurulum anahtarı yapılandırılmış ve kurulumun oluşturduğu yer tutucu
    /// yönetici hesabı henüz sahiplenilmemiş (başka gerçek kullanıcı yok).
    /// </summary>
    public async Task<bool> FirstAdminAvailableAsync(string? configuredToken, CancellationToken ct) =>
        configuredToken is { Length: >= 32 } && await PlaceholderAdminAsync(ct) is not null;

    /// <summary>Yer tutucu yönetici hesabını kullanıcının girdiği ad, kullanıcı adı ve şifreyle sahiplenir ve oturum açar. Tek seferliktir.</summary>
    public async Task<AuthSession> ClaimFirstAdminAsync(FirstAdminRequest request, string? configuredToken, string? ip, CancellationToken ct)
    {
        if (configuredToken is not { Length: >= 32 } ||
            !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(request.Token), Encoding.UTF8.GetBytes(configuredToken)))
        {
            throw new ForbiddenException("Kurulum anahtarı geçersiz. Programı masaüstü kısayolundan açın.");
        }

        var admin = await PlaceholderAdminAsync(ct)
                    ?? throw new BusinessRuleException("Yönetici hesabı zaten oluşturulmuş. Giriş ekranından giriş yapın.", "first_admin_done");

        var email = request.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Id != admin.Id && u.Email == email, ct))
        {
            throw new BusinessRuleException("Bu kullanıcı adı başka bir hesapta kullanılıyor.", "email_taken");
        }

        admin.Email = email;
        admin.FullName = request.FullName.Trim();
        admin.PasswordHash = hasher.Hash(request.Password);
        admin.MustChangePassword = false;
        admin.IsSeedUser = false;
        admin.PasswordChangedAt = clock.UtcNow;
        admin.LastLoginAt = clock.UtcNow;
        await SessionRevocation.RevokeAllAsync(db, admin.Id, clock.UtcNow, "İlk kurulum", null, ct);
        LogAuth(admin, AuditAction.PasswordChange, $"İlk kurulum: yönetici hesabı oluşturuldu ({admin.FullName}, {admin.Email}).", ip);

        var firstSession = new UserSession { Id = Guid.NewGuid(), UserId = admin.Id, Client = SessionClients.Web, CreatedAt = clock.UtcNow, LastSeenAt = clock.UtcNow, CreatedByIp = ip, LastIp = ip, RememberMe = true };
        db.UserSessions.Add(firstSession);
        var session = await IssueSessionAsync(admin, ip, firstSession, ct);
        await db.SaveChangesAsync(ct);
        return session;
    }

    private async Task<User?> PlaceholderAdminAsync(CancellationToken ct)
    {
        var completed = await db.Settings.AsNoTracking().Where(s => s.Key == Settings.SettingKeys.SetupCompleted).Select(s => s.Value).FirstOrDefaultAsync(ct);
        if (string.Equals(completed, "true", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        // Yalnız kurulumun oluşturduğu tek hesap varken: sahiplenilmemiş (seed + şifre değişikliği zorunlu) yönetici.
        if (await db.Users.CountAsync(u => !u.IsDeleted, ct) != 1)
        {
            return null;
        }

        return await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role).ThenInclude(r => r.Permissions)
            .FirstOrDefaultAsync(u => !u.IsDeleted && u.IsSeedUser && u.MustChangePassword &&
                                      u.UserRoles.Any(ur => ur.Role.Name == SystemRoles.Admin), ct);
    }

    /// <summary>"Oturumu güvenli tut" seçilmediyse yenileme anahtarının ömrü.</summary>
    private static readonly TimeSpan ShortSession = TimeSpan.FromHours(12);

    private async Task<AuthSession> IssueSessionAsync(User user, string? ip, UserSession userSession, CancellationToken ct)
    {
        var dto = ToDto(user);
        var (access, expires) = tokens.CreateAccessToken(new TokenUser(user.Id, user.FullName, user.Email, dto.Roles,
            dto.Permissions, dto.MustChangePassword, userSession.Id, userSession.Client));

        var refresh = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
        var refreshExpires = userSession.RememberMe ? clock.UtcNow.AddDays(tokens.RefreshTokenDays) : clock.UtcNow.Add(ShortSession);
        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = HashToken(refresh),
            CreatedAt = clock.UtcNow,
            ExpiresAt = refreshExpires,
            CreatedByIp = ip,
            SessionId = userSession.Id,
        });

        // Süresi geçmiş anahtarları temizle (tablo büyümesin).
        var cutoff = clock.UtcNow.AddDays(-1);
        await db.RefreshTokens.Where(t => t.UserId == user.Id && t.ExpiresAt < cutoff).ExecuteDeleteAsync(ct);

        var mobile = userSession.Client == SessionClients.Android;
        return new AuthSession(
            new AuthResult(access, expires, dto, mobile ? refresh : null, mobile ? refreshExpires : null, userSession.Id),
            refresh, refreshExpires, userSession.Client, userSession.RememberMe);
    }

    public static AuthUserDto ToDto(User user)
    {
        var roles = user.UserRoles.Select(ur => ur.Role).ToList();
        var permissions = roles.SelectMany(r => r.Permissions.Select(p => p.Permission)).Distinct().Order().ToList();
        return new AuthUserDto(user.Id, user.FullName, user.Email, roles.Select(r => r.Name).ToList(),
            roles.Select(r => r.DisplayName).ToList(), permissions, user.MustChangePassword);
    }

    private void LogAuth(User user, AuditAction action, string description, string? ip) =>
        db.AuditLogs.Add(new AuditLog
        {
            CreatedAt = clock.UtcNow,
            UserId = user.Id,
            UserName = user.FullName,
            Action = action,
            EntityType = nameof(User),
            EntityId = user.Id.ToString(),
            Description = description,
            IpAddress = ip,
        });

    private static string? Trim(string? value, int max) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim().Length > max ? value.Trim()[..max] : value.Trim();

    private static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
