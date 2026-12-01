namespace ParfumErp.Application.Abstractions;

/// <summary>Excel (.xlsx) ya da CSV dosyasını başlık + satırlar olarak okur (barkod içe aktarma sihirbazı).</summary>
public interface ITabularFileReader
{
    /// <summary>İlk dolu satır başlık kabul edilir. Hücreler metin olarak okunur (barkodun baştaki sıfırları korunur).</summary>
    TabularData Read(Stream content, string fileName, int maxRows);
}

public sealed record TabularData(IReadOnlyList<string> Headers, IReadOnlyList<IReadOnlyList<string>> Rows, int TotalRows, string? Warning);
