using ParfumErp.Domain.Enums;

namespace ParfumErp.Domain.Platform;

public class AuditLog
{
    public long Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public int? UserId { get; set; }
    public string? UserName { get; set; }
    public AuditAction Action { get; set; }
    public string? EntityType { get; set; }
    public string? EntityId { get; set; }
    /// <summary>Ä°nsan tarafÄ±ndan okunabilir aÃ§Ä±klama: "Admin, Ocean Blue 100 ml perakende fiyatÄ±nÄ± 799 TL'den 849 TL'ye deÄŸiÅŸtirdi."</summary>
    public string Description { get; set; } = "";
    public string? OldValues { get; set; }
    public string? NewValues { get; set; }
    public string? IpAddress { get; set; }
}

/// <summary>Anahtar-deÄŸer sistem ayarÄ±.</summary>
public class Setting
{
    public int Id { get; set; }
    public string Key { get; set; } = "";
    public string? Value { get; set; }
    public DateTime UpdatedAt { get; set; }
    public int? UpdatedById { get; set; }
}

/// <summary>Belge numarasÄ± sayacÄ± (Ã¶rn. anahtar "PRF-2026" â†’ son deÄŸer 17).</summary>
public class NumberSequence
{
    public int Id { get; set; }
    public string Key { get; set; } = "";
    public int LastValue { get; set; }
}

/// <summary>DÄ±ÅŸ sistem (e-fatura, e-posta, kargo, Ã¶deme) Ã§aÄŸrÄ±larÄ±nÄ±n kaydÄ±. Demo saÄŸlayÄ±cÄ±lar da buraya yazar.</summary>
public class IntegrationLog
{
    public long Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public string Provider { get; set; } = "";
    public string Operation { get; set; } = "";
    public string? Reference { get; set; }
    public bool IsSandbox { get; set; }
    public bool Success { get; set; }
    public string? Summary { get; set; }
}
