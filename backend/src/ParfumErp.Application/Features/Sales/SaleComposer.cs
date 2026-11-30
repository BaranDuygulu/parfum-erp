using ParfumErp.Application.Features.Inventory;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

public sealed record ComposedLine(
    int ProductVariantId,
    decimal Quantity,
    decimal UnitPrice,
    decimal DiscountPercent,
    decimal VatRate,
    bool IsGift,
    string? PriceSource,
    int? WholesaleOrderItemId = null,
    decimal? ReferencePrice = null);

/// <summary>
/// Satış belgesini oluşturur: satır/belge toplamlarını hesaplar, stoğu FEFO ile düşer ve her satırın gerçek
/// maliyetini düşülen lotların maliyetinden alır (brüt kâr = KDV hariç net − maliyet).
/// POS satışı ve toptan sevkiyat aynı yolu kullanır.
/// </summary>
public sealed class SaleComposer(InventoryEngine inventory)
{
    public const string SourceType = "Sale";

    /// <param name="sale">Önceden kaydedilmiş (Id'si olan) satış başlığı.</param>
    public async Task ComposeAsync(Sale sale, IReadOnlyList<ComposedLine> lines, decimal documentDiscountAmount,
        decimal documentDiscountPercent, CancellationToken ct)
    {
        var inputs = lines.Select(l => new LineInput(l.Quantity, l.UnitPrice, l.IsGift ? 100m : l.DiscountPercent, l.VatRate)).ToList();
        var doc = DocumentCalculator.Calculate(inputs, sale.PricesIncludeVat, documentDiscountAmount, documentDiscountPercent);
        var movementType = sale.Channel == SaleChannel.Retail ? StockMovementType.RetailSale : StockMovementType.WholesaleSale;

        for (var i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            var calc = doc.Lines[i];
            var exit = await inventory.IssueAsync(new StockExit(StockItemRef.Variant(line.ProductVariantId), sale.WarehouseId,
                line.Quantity, movementType, SourceType, sale.Id, sale.SaleNo, sale.Customer?.DisplayName), ct);

            var item = new SaleItem
            {
                ProductVariantId = line.ProductVariantId,
                WholesaleOrderItemId = line.WholesaleOrderItemId,
                Quantity = line.Quantity,
                UnitPrice = line.UnitPrice,
                DiscountPercent = calc.DiscountPercent,
                DiscountAmount = calc.DiscountAmount,
                VatRate = line.VatRate,
                NetAmount = calc.NetAmount,
                VatAmount = calc.VatAmount,
                LineTotal = calc.LineTotal,
                UnitCost = exit.AverageUnitCost,
                CostTotal = exit.TotalCost,
                GrossProfit = calc.NetAmount - exit.TotalCost,
                IsGift = line.IsGift,
                PriceSource = line.IsGift ? "Hediye" : line.PriceSource,
                ReferencePrice = line.ReferencePrice,
            };
            item.Lots.AddRange(exit.Allocations.Select(a => new SaleItemLot
            {
                StockLotId = a.LotId, Quantity = a.Quantity, UnitCost = a.UnitCost,
            }));
            sale.Items.Add(item);
        }

        sale.GrossAmount = doc.GrossAmount;
        sale.DiscountTotal = doc.DiscountTotal;
        sale.NetTotal = doc.NetTotal;
        sale.VatTotal = doc.VatTotal;
        sale.GrandTotal = doc.GrandTotal;
        sale.CostTotal = sale.Items.Sum(i => i.CostTotal);
        sale.GrossProfit = sale.NetTotal - sale.CostTotal;
    }
}
