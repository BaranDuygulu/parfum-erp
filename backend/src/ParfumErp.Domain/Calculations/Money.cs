namespace ParfumErp.Domain.Calculations;

public static class Money
{
    /// <summary>Tutarları kuruşa yuvarlar (0,005 yukarı).</summary>
    public static decimal Round(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    /// <summary>Birim maliyetleri 4 haneye yuvarlar (ml başına esans maliyeti gibi küçük değerler için).</summary>
    public static decimal RoundCost(decimal value) => Math.Round(value, 4, MidpointRounding.AwayFromZero);

    public static decimal RoundQuantity(decimal value) => Math.Round(value, 3, MidpointRounding.AwayFromZero);

    /// <summary>Yüzde değişim (eski → yeni). Eski değer 0 ise null.</summary>
    public static decimal? PercentChange(decimal oldValue, decimal newValue) =>
        oldValue == 0 ? null : Math.Round((newValue - oldValue) / oldValue * 100m, 2, MidpointRounding.AwayFromZero);
}
