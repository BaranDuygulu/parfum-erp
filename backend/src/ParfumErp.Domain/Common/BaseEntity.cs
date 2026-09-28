namespace ParfumErp.Domain.Common;

/// <summary>Tüm tabloların ortak alanları. Zaman damgaları UTC tutulur.</summary>
public abstract class BaseEntity
{
    public int Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? CreatedById { get; set; }
    public int? UpdatedById { get; set; }
}

/// <summary>Silindiğinde fiziksel olarak kaldırılmayan (soft delete) kayıtlar.</summary>
public interface ISoftDelete
{
    bool IsDeleted { get; set; }
    DateTime? DeletedAt { get; set; }
    int? DeletedById { get; set; }
}

/// <summary>Ana veri (master data): ürün, müşteri, tedarikçi vb. Silme = pasife alma + gizleme.</summary>
public abstract class SoftDeletableEntity : BaseEntity, ISoftDelete
{
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    public int? DeletedById { get; set; }
}

/// <summary>Değişiklikleri denetim kaydına (audit log) alan varlıkları işaretler.</summary>
public interface IAuditable
{
}
