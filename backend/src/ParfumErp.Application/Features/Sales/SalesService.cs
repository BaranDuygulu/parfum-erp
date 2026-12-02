using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

/// <summary>Satış belgelerinin listelenmesi ve detayı (perakende + toptan sevkiyat).</summary>
public sealed class SalesService(IAppDbContext db, ICurrentUser user, BusinessClock clock)
{
    public async Task<SaleListResult> ListAsync(SaleQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var q = Filter(db.Sales.AsNoTracking(), query, today);

        var summary = await q.GroupBy(_ => 1).OrderBy(g => g.Key).Select(g => new
        {
            Count = g.Count(),
            Grand = g.Sum(s => s.GrandTotal - s.ReturnedAmount),
            Net = g.Sum(s => s.NetTotal - s.ReturnedNetAmount),
            Profit = g.Sum(s => s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost),
            Remaining = g.Sum(s => s.GrandTotal - s.PaidAmount),
        }).FirstOrDefaultAsync(ct);
        // Adet toplamı ayrı ve birleştirmeli tek sorgu: satış başına alt sorgu 10.000+ satışta listeyi belirgin yavaşlatıyordu.
        var qty = summary is null || summary.Count == 0
            ? 0
            : await db.SaleItems.AsNoTracking().Where(i => q.Select(s => s.Id).Contains(i.SaleId))
                .SumAsync(i => (decimal?)(i.Quantity - i.ReturnedQuantity), ct) ?? 0;

        var ordered = query.SortBy switch
        {
            "grandTotal" => query.Desc ? q.OrderByDescending(s => s.GrandTotal) : q.OrderBy(s => s.GrandTotal),
            "remaining" => query.Desc ? q.OrderByDescending(s => s.GrandTotal - s.PaidAmount) : q.OrderBy(s => s.GrandTotal - s.PaidAmount),
            "dueDate" => query.Desc ? q.OrderByDescending(s => s.DueDate) : q.OrderBy(s => s.DueDate),
            "saleDate" when !query.Desc => q.OrderBy(s => s.SaleDate),
            _ => q.OrderByDescending(s => s.SaleDate).ThenByDescending(s => s.Id),
        };

        var page = await ordered.Select(s => new
        {
            s.Id, s.SaleNo, s.Channel, s.Status, s.SaleDate, s.CustomerId,
            Customer = s.Customer != null ? s.Customer.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName : null,
            ItemCount = s.Items.Count, Quantity = s.Items.Sum(i => i.Quantity), s.NetTotal, s.GrandTotal, s.GrossProfit, s.PaidAmount,
            s.DueDate, Methods = s.Payments.Select(p => p.Method).ToList(),
            OrderNo = s.WholesaleOrder != null ? s.WholesaleOrder.OrderNo : null,
            CreatedBy = db.Users.Where(u => u.Id == s.CreatedById).Select(u => u.FullName).FirstOrDefault(),
        }).ToPagedAsync(query, ct);

        var items = page.Items.Select(s =>
        {
            var remaining = Math.Max(0, s.GrandTotal - s.PaidAmount);
            return new SaleListItemDto(s.Id, s.SaleNo, s.Channel, s.Status, s.SaleDate, s.CustomerId, s.Customer ?? "Genel Müşteri",
                s.ItemCount, s.Quantity, s.NetTotal, s.GrandTotal, user.Cost(s.GrossProfit), s.PaidAmount, remaining, s.DueDate,
                remaining > 0 && s.DueDate < today,
                s.Methods.Count == 0 ? (remaining > 0 ? "Vadeli" : null) : string.Join(" + ", s.Methods.Distinct().Select(Labels.PaymentMethod)),
                s.OrderNo, s.CreatedBy);
        }).ToList();

        return new SaleListResult(new PagedResult<SaleListItemDto>(items, page.TotalCount, page.Page, page.PageSize),
            new SalesSummaryDto(summary?.Count ?? 0, summary?.Grand ?? 0, summary?.Net ?? 0, user.Cost(summary?.Profit ?? 0),
                summary?.Remaining ?? 0, qty));
    }

    private IQueryable<Sale> Filter(IQueryable<Sale> q, SaleQuery query, DateOnly today)
    {
        if (query.Channel is { } channel)
        {
            q = q.Where(s => s.Channel == channel);
        }

        if (query.CustomerId is { } customerId)
        {
            q = q.Where(s => s.CustomerId == customerId);
        }

        if (query.Status is { } status)
        {
            q = q.Where(s => s.Status == status);
        }

        if (query.ProductVariantId is { } variantId)
        {
            q = q.Where(s => s.Items.Any(i => i.ProductVariantId == variantId));
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(s => s.SaleDate >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(s => s.SaleDate < t);
        }

        q = query.PaymentStatus switch
        {
            "paid" => q.Where(s => s.GrandTotal - s.PaidAmount <= 0),
            "open" => q.Where(s => s.GrandTotal - s.PaidAmount > 0),
            "overdue" => q.Where(s => s.GrandTotal - s.PaidAmount > 0 && s.DueDate < today),
            _ => q,
        };

        if (query.Term is { } term)
        {
            q = q.Where(s => s.SaleNo.Contains(term) || (s.InvoiceNo != null && s.InvoiceNo.Contains(term)) ||
                             (s.Customer != null && ((s.Customer.CompanyName != null && s.Customer.CompanyName.Contains(term)) ||
                                                     (s.Customer.FirstName != null && s.Customer.FirstName.Contains(term)) ||
                                                     (s.Customer.LastName != null && s.Customer.LastName.Contains(term)))) ||
                             (s.WholesaleOrder != null && s.WholesaleOrder.OrderNo.Contains(term)));
        }

        return q;
    }

    public async Task<SaleDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var s = await db.Sales.AsNoTracking()
                    .Include(x => x.Customer).Include(x => x.Warehouse).Include(x => x.WholesaleOrder)
                    .Include(x => x.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
                    .Include(x => x.Items).ThenInclude(i => i.Lots).ThenInclude(l => l.StockLot)
                    .Include(x => x.Payments).ThenInclude(p => p.CashAccount)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Satış", id);

        var allocations = await db.PaymentAllocations.AsNoTracking().Where(a => a.SaleId == id)
            .OrderBy(a => a.CreatedAt)
            .Select(a => new SaleAllocationDto(a.PaymentId, a.Payment.PaymentNo, a.Payment.PaymentDate, a.Amount, a.Payment.IsCreditNote))
            .ToListAsync(ct);
        var returns = await db.Returns.AsNoTracking().Where(r => r.SaleId == id).OrderBy(r => r.ReturnDate)
            .Select(r => new SaleReturnSummaryDto(r.Id, r.ReturnNo, r.ReturnDate, r.GrandTotal, r.RefundMethod))
            .ToListAsync(ct);
        var createdBy = await db.Users.Where(u => u.Id == s.CreatedById).Select(u => u.FullName).FirstOrDefaultAsync(ct);

        var showCost = user.CanSeeCosts();
        var items = s.Items.OrderBy(i => i.Id).Select(i => new SaleItemDto(i.Id, i.ProductVariantId,
            $"{i.ProductVariant.Product.Name} {i.ProductVariant.Name}", i.ProductVariant.Sku, i.Quantity, i.ProductVariant.CaseSize,
            i.UnitPrice, i.DiscountPercent, i.DiscountAmount, i.VatRate, i.NetAmount, i.VatAmount, i.LineTotal,
            showCost ? i.UnitCost : null, showCost ? i.CostTotal : null, showCost ? i.GrossProfit : null, i.IsGift, i.PriceSource,
            i.ReturnedQuantity, i.Lots.Select(l => new SaleLotDto(l.StockLotId, l.StockLot.LotNo, l.Quantity)).ToList(), i.ReferencePrice)).ToList();

        return new SaleDetailDto(s.Id, s.SaleNo, s.Channel, s.Status, s.SaleDate, s.CustomerId, s.Customer?.DisplayName ?? "Genel Müşteri",
            s.Customer?.Phone, s.WarehouseId, s.Warehouse.Name, s.WholesaleOrderId, s.WholesaleOrder?.OrderNo, s.PricesIncludeVat,
            s.GrossAmount, s.DiscountTotal, s.NetTotal, s.VatTotal, s.GrandTotal, showCost ? s.CostTotal : null,
            showCost ? s.GrossProfit : null, showCost ? MarginMath.MarginPercent(s.NetTotal, s.CostTotal) : null, s.PaidAmount,
            s.RemainingAmount, s.ReturnedAmount, s.DueDate, s.InvoiceNo, s.Notes, createdBy, items,
            s.Payments.Select(p => new SalePaymentDto(p.Method, p.Amount, p.CashAccount?.Name, p.Reference)).ToList(), allocations, returns);
    }
}
