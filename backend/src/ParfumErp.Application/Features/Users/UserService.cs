using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Auth;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Users;

public sealed record UserDto(int Id, string Email, string FullName, string? Phone, bool IsActive, bool MustChangePassword, bool IsSeedUser,
    DateTime? LastLoginAt, DateTime CreatedAt, IReadOnlyList<int> RoleIds, IReadOnlyList<string> RoleNames, bool IsLocked);

public sealed record UserInput(string Email, string FullName, string? Phone, bool IsActive, IReadOnlyList<int> RoleIds, string? Password);

public sealed record ResetPasswordInput(string NewPassword);

public sealed record RoleDto(int Id, string Name, string DisplayName, string? Description, bool IsSystem, int UserCount, IReadOnlyList<string> Permissions);

public sealed record RoleInput(string DisplayName, string? Description, IReadOnlyList<string> Permissions);

public sealed record PermissionGroupDto(string Group, IReadOnlyList<PermissionInfo> Permissions);

public sealed record AuditLogDto(long Id, DateTime CreatedAt, int? UserId, string? UserName, AuditAction Action, string? EntityType, string? EntityId,
    string Description, string? OldValues, string? NewValues, string? IpAddress);

public sealed class AuditQuery : PageQuery
{
    public int? UserId { get; set; }
    public AuditAction? Action { get; set; }
    public string? EntityType { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class UserInputValidator : AbstractValidator<UserInput>
{
    public UserInputValidator()
    {
        RuleFor(x => x.Email).NotEmpty().WithMessage("E-posta zorunludur.").EmailAddress().WithMessage("Geçerli bir e-posta girin.");
        RuleFor(x => x.FullName).NotEmpty().WithMessage("Ad soyad zorunludur.").MaximumLength(200);
        RuleFor(x => x.RoleIds).NotEmpty().WithMessage("En az bir rol seçilmeli.");
        RuleFor(x => x.Password!).SetValidator(new PasswordPolicyValidator()).When(x => !string.IsNullOrEmpty(x.Password));
    }
}

public sealed class ResetPasswordInputValidator : AbstractValidator<ResetPasswordInput>
{
    public ResetPasswordInputValidator() => RuleFor(x => x.NewPassword).SetValidator(new PasswordPolicyValidator());
}

public sealed class RoleInputValidator : AbstractValidator<RoleInput>
{
    public RoleInputValidator()
    {
        RuleFor(x => x.DisplayName).NotEmpty().WithMessage("Rol adı zorunludur.").MaximumLength(100);
        RuleForEach(x => x.Permissions).Must(p => Permissions.All.Any(a => a.Code == p)).WithMessage("Bilinmeyen yetki.");
    }
}

/// <summary>Kullanıcı, rol ve denetim kaydı yönetimi.</summary>
public sealed class UserService(IAppDbContext db, ICurrentUser user, BusinessClock clock, IPasswordHasher hasher, IAuditTrail audit)
{
    public async Task<IReadOnlyList<UserDto>> ListAsync(CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        var now = clock.UtcNow;
        var users = await db.Users.AsNoTracking().Where(u => !u.IsDeleted).Include(u => u.UserRoles).ThenInclude(r => r.Role)
            .OrderBy(u => u.FullName).ToListAsync(ct);
        return users.Select(u => ToDto(u, now)).ToList();
    }

    private static UserDto ToDto(Domain.Identity.User u, DateTime now) =>
        new(u.Id, u.Email, u.FullName, u.Phone, u.IsActive, u.MustChangePassword, u.IsSeedUser, u.LastLoginAt, u.CreatedAt,
            u.UserRoles.Select(r => r.RoleId).ToList(), u.UserRoles.Select(r => r.Role.DisplayName).ToList(), u.LockoutEnd > now);

    public async Task<UserDto> SaveAsync(int? id, UserInput input, CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        var email = input.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email && !u.IsDeleted && u.Id != (id ?? 0), ct))
        {
            throw new BusinessRuleException("Bu e-posta ile kayıtlı bir kullanıcı zaten var.");
        }

        var roles = await db.Roles.Where(r => input.RoleIds.Contains(r.Id)).ToListAsync(ct);
        if (roles.Count != input.RoleIds.Distinct().Count())
        {
            throw new BusinessRuleException("Seçilen rollerden biri bulunamadı.");
        }

        var entity = id is null
            ? new Domain.Identity.User()
            : await db.Users.Include(u => u.UserRoles).FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted, ct) ?? throw NotFoundException.For("Kullanıcı", id);

        if (id is null && string.IsNullOrEmpty(input.Password))
        {
            throw new BusinessRuleException("Yeni kullanıcı için geçici şifre girilmeli.");
        }

        if (id is not null && id == user.UserId)
        {
            var wasAdmin = await db.UserRoles.AnyAsync(r => r.UserId == id && r.Role.Name == SystemRoles.Admin, ct);
            if (!input.IsActive || (wasAdmin && roles.All(r => r.Name != SystemRoles.Admin)))
            {
                throw new BusinessRuleException("Kendi hesabınızı pasife alamaz veya yönetici rolünüzü kaldıramazsınız.");
            }
        }

        await EnsureAdminRemainsAsync(entity.Id, input.IsActive && roles.Any(r => r.Name == SystemRoles.Admin), ct);

        entity.Email = email;
        entity.FullName = input.FullName.Trim();
        entity.Phone = input.Phone?.Trim();
        entity.IsActive = input.IsActive;
        if (!string.IsNullOrEmpty(input.Password))
        {
            entity.PasswordHash = hasher.Hash(input.Password);
            entity.MustChangePassword = true;
            entity.PasswordChangedAt = clock.UtcNow;
        }

        entity.UserRoles.RemoveAll(r => roles.All(x => x.Id != r.RoleId));
        foreach (var role in roles.Where(r => entity.UserRoles.All(x => x.RoleId != r.Id)))
        {
            entity.UserRoles.Add(new UserRole { RoleId = role.Id });
        }

        if (id is null)
        {
            db.Users.Add(entity);
        }

        await db.SaveChangesAsync(ct);
        if (id is not null && !input.IsActive)
        {
            // Pasife alınan kullanıcının tüm cihazlardaki (mobil dahil) oturumları hemen kapanır.
            await Auth.SessionRevocation.RevokeAllAsync(db, entity.Id, clock.UtcNow, "Kullanıcı pasife alındı", null, ct);
        }
        var saved = await db.Users.AsNoTracking().Include(u => u.UserRoles).ThenInclude(r => r.Role).FirstAsync(u => u.Id == entity.Id, ct);
        return ToDto(saved, clock.UtcNow);
    }

    public async Task ResetPasswordAsync(int id, ResetPasswordInput input, CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        var entity = await db.Users.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted, ct) ?? throw NotFoundException.For("Kullanıcı", id);
        entity.PasswordHash = hasher.Hash(input.NewPassword);
        entity.MustChangePassword = true;
        entity.LockoutEnd = null;
        entity.FailedLoginCount = 0;
        entity.PasswordChangedAt = clock.UtcNow;
        await Auth.SessionRevocation.RevokeAllAsync(db, id, clock.UtcNow, "Yönetici: şifre sıfırlandı / kullanıcı silindi", null, ct);
        audit.Record($"{entity.FullName} kullanıcısının şifresi yönetici tarafından sıfırlandı (ilk girişte değiştirmesi gerekecek).",
            nameof(Domain.Identity.User), id.ToString());
        await db.SaveChangesAsync(ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        if (id == user.UserId)
        {
            throw new BusinessRuleException("Kendi hesabınızı silemezsiniz.");
        }

        var entity = await db.Users.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted, ct) ?? throw NotFoundException.For("Kullanıcı", id);
        await EnsureAdminRemainsAsync(id, false, ct);
        db.Users.Remove(entity);
        await Auth.SessionRevocation.RevokeAllAsync(db, id, clock.UtcNow, "Yönetici: şifre sıfırlandı / kullanıcı silindi", null, ct);
        await db.SaveChangesAsync(ct);
    }

    private async Task EnsureAdminRemainsAsync(int userId, bool willBeAdmin, CancellationToken ct)
    {
        if (willBeAdmin)
        {
            return;
        }

        var otherAdmins = await db.Users.CountAsync(u => u.Id != userId && !u.IsDeleted && u.IsActive &&
                                                        u.UserRoles.Any(r => r.Role.Name == SystemRoles.Admin), ct);
        if (otherAdmins == 0 && userId != 0)
        {
            var isAdmin = await db.UserRoles.AnyAsync(r => r.UserId == userId && r.Role.Name == SystemRoles.Admin, ct);
            if (isAdmin)
            {
                throw new BusinessRuleException("Sistemde en az bir aktif yönetici kalmalı.");
            }
        }
    }

    // ---------------- Roller ----------------

    public async Task<IReadOnlyList<RoleDto>> ListRolesAsync(CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        return await db.Roles.AsNoTracking().OrderByDescending(r => r.IsSystem).ThenBy(r => r.Id)
            .Select(r => new RoleDto(r.Id, r.Name, r.DisplayName, r.Description, r.IsSystem,
                r.UserRoles.Count(ur => !ur.User.IsDeleted), r.Permissions.Select(p => p.Permission).ToList()))
            .ToListAsync(ct);
    }

    public IReadOnlyList<PermissionGroupDto> PermissionCatalog() =>
        Permissions.All.GroupBy(p => p.Group).Select(g => new PermissionGroupDto(g.Key, g.ToList())).ToList();

    public async Task<RoleDto> SaveRoleAsync(int? id, RoleInput input, CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        var role = id is null
            ? new Role { Name = "Custom_" + Guid.NewGuid().ToString("N")[..8], IsSystem = false }
            : await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Id == id, ct) ?? throw NotFoundException.For("Rol", id);

        if (role.Name == SystemRoles.Admin && input.Permissions.Count < Permissions.All.Count)
        {
            throw new BusinessRuleException("Yönetici rolünün yetkileri azaltılamaz.");
        }

        role.DisplayName = input.DisplayName.Trim();
        role.Description = input.Description?.Trim();
        var wanted = input.Permissions.Distinct().ToHashSet();
        role.Permissions.RemoveAll(p => !wanted.Contains(p.Permission));
        foreach (var p in wanted.Where(p => role.Permissions.All(x => x.Permission != p)))
        {
            role.Permissions.Add(new RolePermission { Permission = p });
        }

        if (id is null)
        {
            db.Roles.Add(role);
        }

        audit.Record($"{role.DisplayName} rolünün yetkileri güncellendi ({wanted.Count} yetki). Değişiklik kullanıcıların bir sonraki oturum yenilemesinde geçerli olur.",
            nameof(Role), role.Id.ToString());
        await db.SaveChangesAsync(ct);
        return (await ListRolesAsync(ct)).First(r => r.Id == role.Id);
    }

    public async Task DeleteRoleAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.UsersManage);
        var role = await db.Roles.Include(r => r.UserRoles).FirstOrDefaultAsync(r => r.Id == id, ct) ?? throw NotFoundException.For("Rol", id);
        if (role.IsSystem)
        {
            throw new BusinessRuleException("Sistem rolleri silinemez.");
        }

        if (role.UserRoles.Count > 0)
        {
            throw new BusinessRuleException("Bu role atanmış kullanıcılar var.");
        }

        db.Roles.Remove(role);
        await db.SaveChangesAsync(ct);
    }

    // ---------------- Denetim kaydı ----------------

    public async Task<PagedResult<AuditLogDto>> AuditAsync(AuditQuery query, CancellationToken ct)
    {
        user.Require(Permissions.AuditView);
        var q = db.AuditLogs.AsNoTracking();
        if (query.UserId is { } userId)
        {
            q = q.Where(a => a.UserId == userId);
        }

        if (query.Action is { } action)
        {
            q = q.Where(a => a.Action == action);
        }

        if (!string.IsNullOrWhiteSpace(query.EntityType))
        {
            q = q.Where(a => a.EntityType == query.EntityType);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(a => a.CreatedAt >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(a => a.CreatedAt < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(a => a.Description.Contains(term) || (a.UserName != null && a.UserName.Contains(term)));
        }

        return await q.OrderByDescending(a => a.CreatedAt).ThenByDescending(a => a.Id)
            .Select(a => new AuditLogDto(a.Id, a.CreatedAt, a.UserId, a.UserName, a.Action, a.EntityType, a.EntityId, a.Description, a.OldValues,
                a.NewValues, a.IpAddress))
            .ToPagedAsync(query, ct);
    }
}
