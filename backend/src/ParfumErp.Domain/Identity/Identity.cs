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

    /// <summary>Mobil uygulamadan (Android) giriş izni. Kapatılınca mobil oturumlar sonlandırılır; masaüstü/web girişi etkilenmez.</summary>
    public bool MobileAccessEnabled { get; set; } = true;

    public List<UserRole> UserRoles { get; set; } = [];
}

/// <summary>
/// Bir cihazdaki oturum (web tarayıcısı ya da Android uygulaması). Yenileme anahtarları döndükçe aynı oturuma bağlı kalır.
/// Yönetici oturumu iptal edebilir (kaybolan telefon); iptal edilen oturumun erişim anahtarı bir sonraki istekte reddedilir.
/// </summary>
public class UserSession
{
    public Guid Id { get; set; }
    public int UserId { get; set; }
    public User User { get; set; } = null!;

    /// <summary>"web" ya da "android".</summary>
    public string Client { get; set; } = SessionClients.Web;
    public string? DeviceName { get; set; }
    public string? AppVersion { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime LastSeenAt { get; set; }
    public string? CreatedByIp { get; set; }
    public string? LastIp { get; set; }

    /// <summary>Uygulamanın en son başarılı veri aktarımı (bekleyen işlem kalmadan).</summary>
    public DateTime? LastSyncAt { get; set; }
    /// <summary>Cihazın bildirdiği, sunucuya henüz ulaşmamış işlem sayısı.</summary>
    public int PendingOperations { get; set; }
    /// <summary>Cihazın bildirdiği, sunucunun reddettiği (kullanıcı müdahalesi bekleyen) işlem sayısı.</summary>
    public int FailedOperations { get; set; }
    /// <summary>"Oturumu güvenli tut" seçilmediyse yenileme anahtarı kısa ömürlüdür.</summary>
    public bool RememberMe { get; set; }

    public DateTime? RevokedAt { get; set; }
    public string? RevokedReason { get; set; }

    public bool IsActive => RevokedAt is null;
}

public static class SessionClients
{
    public const string Web = "web";
    public const string Android = "android";

    public static string Normalize(string? client) =>
        string.Equals(client?.Trim(), Android, StringComparison.OrdinalIgnoreCase) ? Android : Web;
}

/// <summary>Mobil cihazdan gelen veri aktarımlarının kaydı (yönetici "senkronizasyon geçmişi" ekranı).</summary>
public class MobileSyncEvent
{
    public long Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public int UserId { get; set; }
    public string UserName { get; set; } = "";
    public Guid? SessionId { get; set; }
    public string Client { get; set; } = SessionClients.Web;
    /// <summary>sale, sale-cancel, collection, customer ...</summary>
    public string Kind { get; set; } = "";
    public string? ClientRequestId { get; set; }
    public MobileSyncStatus Status { get; set; }
    public string? Message { get; set; }
    public string? DocumentNo { get; set; }
}

public enum MobileSyncStatus
{
    Success = 1,
    /// <summary>Aynı işlem kimliğiyle tekrar gönderildi; ikinci kez kaydedilmedi.</summary>
    Duplicate = 2,
    /// <summary>Sunucu reddetti (ör. yetersiz stok); kullanıcı düzeltmeli.</summary>
    Rejected = 3,
}

/// <summary>Giriş ekranındaki "Şifremi unuttum" talebi. E-posta gönderimi yoktur; yönetici şifreyi sıfırlar.</summary>
public class PasswordResetRequest
{
    public int Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public string Email { get; set; } = "";
    public int? UserId { get; set; }
    public string? IpAddress { get; set; }
    public DateTime? HandledAt { get; set; }
    public string? HandledBy { get; set; }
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
    public Guid? SessionId { get; set; }

    public bool IsActive(DateTime nowUtc) => RevokedAt is null && ExpiresAt > nowUtc;
}
