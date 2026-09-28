namespace ParfumErp.Application.Abstractions;

/// <summary>
/// İş olayı denetim kaydı ("UE-2026-00012 üretimi tamamlandı: 100 adet"). Alan bazlı değişiklikler
/// (fiyat 799 → 849 gibi) veritabanı katmanında otomatik yakalanır; bu arayüz ek iş olayları içindir.
/// Kayıt, çağıran işlemin SaveChanges'i ile birlikte yazılır.
/// </summary>
public interface IAuditTrail
{
    void Record(string description, string? entityType = null, string? entityId = null, object? oldValues = null,
        object? newValues = null);
}

/// <summary>Toplu veri üretiminde alan bazlı denetim kaydını geçici olarak kapatmak için.</summary>
public static class AuditScope
{
    private static readonly AsyncLocal<bool> Suppressed = new();

    public static bool IsSuppressed => Suppressed.Value;

    public static IDisposable Suppress() => Set(true);

    /// <summary>Bastırılmış bir kapsam içinde belirli bir işlemi yine de denetim kaydına almak için.</summary>
    public static IDisposable Allow() => Set(false);

    private static IDisposable Set(bool suppressed)
    {
        var previous = Suppressed.Value;
        Suppressed.Value = suppressed;
        return new Restore(() => Suppressed.Value = previous);
    }

    private sealed class Restore(Action action) : IDisposable
    {
        public void Dispose() => action();
    }
}
