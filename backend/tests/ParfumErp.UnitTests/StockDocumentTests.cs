using ParfumErp.Application.Features.Inventory;

namespace ParfumErp.UnitTests;

public class StockDocumentTests
{
    [Fact]
    public void Lot_summary_fits_the_60_character_column()
    {
        var lots = Enumerable.Range(1, 12).Select(i => $"PRF-2026-{i:D5}").ToList();

        var summary = StockService.LotSummary(lots);

        Assert.NotNull(summary);
        Assert.True(summary.Length <= 60, summary);
        Assert.StartsWith("PRF-2026-00001, PRF-2026-00002", summary);
        Assert.EndsWith(" lot", summary);
    }

    [Fact]
    public void Lot_summary_lists_all_lots_when_they_fit()
    {
        Assert.Equal("A1, B2", StockService.LotSummary(["A1", "B2", "A1"]));
        Assert.Null(StockService.LotSummary([]));
    }
}
