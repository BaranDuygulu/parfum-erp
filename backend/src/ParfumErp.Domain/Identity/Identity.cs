using ParfumErp.Domain.Common;

namespace ParfumErp.Domain.Identity;

public class User : SoftDeletableEntity, IAuditable
{
    public string Email { get; set; } = "";
    public string FullName { get; set; } = "";
    public string? Phone { get; set; }
    public string PasswordHash { get; set; } = "";
    public bool IsActive { get; set; } = true;

    /// <summary>İlk girişte veya yönetici sıfırlamasından sonra şifre değişikliği zorunlu.</summary>
    public bool MustChangePassword { get; set; }

    /// <summary>Kurulumla gelen demo kullanıcı mı? Üretimde şifre değişikliği zorunlu kılınır.</summary>
    public bool IsSeedUser { get; set; }

    public DateTime? LastLoginAt { get; set; }
    public int FailedLoginCount { get; set; }
    public DateTime? LockoutEnd { get; set; }
    public DateTime? PasswordChangedAt { get; set; }

    public List<UserRole> UserRoles { get; set; } = [];
}

public class Role : BaseEntity, IAuditable
{
    /// <summary>Sistem adı (Admin, Cashier, ...). Değişmez.</summary>
    public string Name { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string? Description { get; set; }
    public bool IsSystem { get; set; }

    public List<UserRole> UserRoles { get; set; } = [];
    public List<RolePermission> Permissions { get; set; } = [];
}

public class UserRole
{
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
}

public class RolePermission
{
    public int Id { get; set; }
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public string Permission { get; set; } = "";
}

public class RefreshToken
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public string TokenHash { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? RevokedAt { get; set; }
    public string? ReplacedByHash { get; set; }
    public string? CreatedByIp { get; set; }

    public bool IsActive(DateTime nowUtc) => RevokedAt is null && ExpiresAt > nowUtc;
}
