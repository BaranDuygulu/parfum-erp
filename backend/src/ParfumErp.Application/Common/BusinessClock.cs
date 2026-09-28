namespace ParfumErp.Application.Common;

/// <summary>
/// İşletmenin yerel saati (Europe/Istanbul). Veritabanında tüm zamanlar UTC tutulur; "bugün", "bu ay" gibi
/// iş günü sınırları bu sınıfla yerel saate göre hesaplanır.
/// </summary>
public sealed class BusinessClock
{
    private readonly TimeProvider _time;

    public BusinessClock(TimeProvider time, string timeZoneId = "Europe/Istanbul")
    {
        _time = time;
        TimeZone = ResolveTimeZone(timeZoneId);
    }

    public TimeZoneInfo TimeZone { get; }

    public DateTime UtcNow => _time.GetUtcNow().UtcDateTime;

    public DateTime LocalNow => ToLocal(UtcNow);

    public DateOnly Today => DateOnly.FromDateTime(LocalNow);

    /// <summary>SQL tarafında güne gruplama için UTC'ye eklenecek saat farkı (Türkiye için sabit +3).</summary>
    public int OffsetHours => (int)TimeZone.GetUtcOffset(UtcNow).TotalHours;

    public DateTime ToLocal(DateTime utc) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), TimeZone);

    public DateOnly LocalDate(DateTime utc) => DateOnly.FromDateTime(ToLocal(utc));

    public DateTime StartOfDayUtc(DateOnly date) =>
        TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified), TimeZone);

    /// <summary>Yerel tarih aralığını [başlangıç, bitiş) UTC aralığına çevirir. Bitiş günü dahildir.</summary>
    public (DateTime FromUtc, DateTime ToUtcExclusive) RangeUtc(DateOnly from, DateOnly toInclusive) =>
        (StartOfDayUtc(from), StartOfDayUtc(toInclusive.AddDays(1)));

    /// <summary>Yerel tarihe belirli bir saat ekleyip UTC döndürür (demo veri üretiminde kullanılır).</summary>
    public DateTime LocalToUtc(DateOnly date, TimeOnly time) =>
        TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(time, DateTimeKind.Unspecified), TimeZone);

    private static TimeZoneInfo ResolveTimeZone(string id)
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(id);
        }
        catch (TimeZoneNotFoundException)
        {
            // Windows kimliği yedeği
            return TimeZoneInfo.FindSystemTimeZoneById("Turkey Standard Time");
        }
    }
}

public enum DatePreset
{
    Today,
    Yesterday,
    ThisWeek,
    LastWeek,
    ThisMonth,
    LastMonth,
    Last30Days,
    ThisYear,
    Custom,
}

public sealed record DateRange(DateOnly From, DateOnly To)
{
    public int Days => To.DayNumber - From.DayNumber + 1;

    /// <summary>Aynı uzunlukta bir önceki dönem (trend karşılaştırması için).</summary>
    public DateRange Previous() => new(From.AddDays(-Days), From.AddDays(-1));

    public static DateRange Resolve(DatePreset preset, DateOnly today, DateOnly? from = null, DateOnly? to = null)
    {
        var monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        return preset switch
        {
            DatePreset.Today => new(today, today),
            DatePreset.Yesterday => new(today.AddDays(-1), today.AddDays(-1)),
            DatePreset.ThisWeek => new(monday, today),
            DatePreset.LastWeek => new(monday.AddDays(-7), monday.AddDays(-1)),
            DatePreset.ThisMonth => new(monthStart, today),
            DatePreset.LastMonth => new(monthStart.AddMonths(-1), monthStart.AddDays(-1)),
            DatePreset.Last30Days => new(today.AddDays(-29), today),
            DatePreset.ThisYear => new(new DateOnly(today.Year, 1, 1), today),
            DatePreset.Custom when from is not null && to is not null && from <= to => new(from.Value, to.Value),
            DatePreset.Custom => new(from ?? today.AddDays(-29), to ?? today),
            _ => new(today, today),
        };
    }
}

/// <summary>Demo veri üretimi gibi işlemlerde "şimdi"yi geçmiş bir ana sabitlemeye izin veren saat.</summary>
public sealed class AppTimeProvider : TimeProvider
{
    private static readonly AsyncLocal<DateTimeOffset?> Override = new();

    public override DateTimeOffset GetUtcNow() => Override.Value ?? base.GetUtcNow();

    public IDisposable Freeze(DateTime utc)
    {
        var previous = Override.Value;
        Override.Value = new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc));
        return new Restore(() => Override.Value = previous);
    }

    private sealed class Restore(Action action) : IDisposable
    {
        public void Dispose() => action();
    }
}
