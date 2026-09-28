using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Sales;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Wholesale;

/// <summary>
/// Toptan sipariş yaşam döngüsü: Taslak → Onaylandı → Hazırlanıyor → Hazır → Kargolandı → Teslim edildi (veya İptal).
/// Sevkiyat (tam veya kısmi) bir toptan satış belgesi (TS-2026-00001) oluşturur: stok düşer, müşteri carisine
/// vadeli borç yazılır, demo e-fatura ve demo kargo kaydı açılır.
/// </summary>
public sealed class WholesaleOrderService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    WarehouseResolver warehouses,
    PricingService pricing,
    SaleComposer composer,
    AccountLedger accounts,
    ReceivableAllocator allocator,
    PaymentService payments,
    IDocumentNumberService numbers,
    IInvoiceProvider invoices,
    IShippingProvider shipping,
    IAuditTrail audit)
{
    private static readonly WholesaleOrderStatus[] OpenStatuses =
    [
        WholesaleOrderStatus.Draft, WholesaleOrderStatus.Confirmed, WholesaleOrderStatus.Preparing, WholesaleOrderStatus.Ready,
    ];

    private static readonly Dictionary<WholesaleOrderStatus, WholesaleOrderStatus[]> Transitions = new()
    {
        [WholesaleOrderStatus.Draft] = [WholesaleOrderStatus.Confirmed, WholesaleOrderStatus.Cancelled],
        [WholesaleOrderStatus.Confirmed] = [WholesaleOrderStatus.Preparing, WholesaleOrderStatus.Ready, WholesaleOrderStatus.Cancelled],
        [WholesaleOrderStatus.Preparing] = [WholesaleOrderStatus.Ready, WholesaleOrderStatus.Cancelled],
        [WholesaleOrderStatus.Ready] = [WholesaleOrderStatus.Preparing, WholesaleOrderStatus.Cancelled],
        [WholesaleOrderStatus.Shipped] = [WholesaleOrderStatus.Delivered],
        [WholesaleOrderStatus.Delivered] = [],
        [WholesaleOrderStatus.Cancelled] = [],
    };

    public async Task<WholesaleOrderDetailDto> CreateAsync(WholesaleOrderInput input, CancellationToken ct)
    {
        user.Require(Permissions.WholesaleManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var customer = await db.Customers.Include(c => c.Account)
                               .FirstOrDefaultAsync(c => c.Id == input.CustomerId && !c.IsDeleted, token)
                           ?? throw NotFoundException.For("Müşteri", input.CustomerId);
            if (!customer.IsActive)
            {
                throw new BusinessRuleException($"{customer.DisplayName} pasif müşteri; sipariş açılamaz.");
            }

            var order = new WholesaleOrder
            {
                OrderNo = await numbers.NextAsync(DocumentPrefixes.WholesaleOrder, token),
                CustomerId = customer.Id,
                OrderDate = clock.UtcNow,
                Status = WholesaleOrderStatus.Draft,
            };
            await ApplyAsync(order, customer, input, token);
            db.WholesaleOrders.Add(order);
            await db.SaveChangesAsync(token);

            if (input.Confirm || input.ShipNow)
            {
                Confirm(order, customer.Account?.Balance ?? 0, customer.CreditLimit);
            }

            await db.SaveChangesAsync(token);

            if (input.ShipNow)
            {
                await ShipInternalAsync(order.Id, new ShipInput(null, input.ShippingCompany, null, !string.IsNullOrWhiteSpace(input.ShippingCompany)), token);
            }

            if (input.Payment is { } payment)
            {
                await payments.CollectInternalAsync(new CollectionInput(customer.Id, payment.Amount, payment.Method, payment.CashAccountId, null,
                    $"{order.OrderNo} tahsilatı", order.Id, null), token);
            }

            return order.Id;
        }, ct);

        return await GetAsync(id, ct);
    }

    public async Task<WholesaleOrderDetailDto> UpdateAsync(int id, WholesaleOrderInput input, CancellationToken ct)
    {
        user.Require(Permissions.WholesaleManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            var order = await db.WholesaleOrders.Include(o => o.Items).Include(o => o.Shipments)
                            .FirstOrDefaultAsync(o => o.Id == id, token)
                        ?? throw NotFoundException.For("Sipariş", id);
            if (order.Status is not (WholesaleOrderStatus.Draft or WholesaleOrderStatus.Confirmed) || order.Shipments.Count > 0)
            {
                throw new BusinessRuleException("Yalnızca taslak veya onaylı ve hiç sevk edilmemiş siparişler düzenlenebilir.");
            }

            var customer = await db.Customers.Include(c => c.Account)
                               .FirstOrDefaultAsync(c => c.Id == input.CustomerId && !c.IsDeleted, token)
                           ?? throw NotFoundException.For("Müşteri", input.CustomerId);
            order.CustomerId = customer.Id;
            db.WholesaleOrderItems.RemoveRange(order.Items);
            order.Items.Clear();
            await ApplyAsync(order, customer, input, token);

            if (order.Status == WholesaleOrderStatus.Draft && input.Confirm)
            {
                Confirm(order, customer.Account?.Balance ?? 0, customer.CreditLimit);
            }
            else if (order.Status == WholesaleOrderStatus.Confirmed)
            {
                // Onaylı sipariş düzenlenince (tutar artmış olabilir) risk limiti yeniden kontrol edilir.
                EnsureCreditLimit(order, customer.Account?.Balance ?? 0, customer.CreditLimit);
            }

            await db.SaveChangesAsync(token);
            return true;
        }, ct);

        return await GetAsync(id, ct);
    }

    /// <summary>Satırları fiyatlandırıp belge toplamlarını hesaplar.</summary>
    private async Task ApplyAsync(WholesaleOrder order, Domain.Parties.Customer customer, WholesaleOrderInput input, CancellationToken ct)
    {
        order.WarehouseId = await warehouses.ResolveAsync(input.WarehouseId, WarehouseRole.Wholesale, ct);
        order.RequestedDeliveryDate = input.RequestedDeliveryDate;
        order.PaymentTermDays = input.PaymentTermDays ?? customer.PaymentTermDays;
        order.ShippingAddress = string.IsNullOrWhiteSpace(input.ShippingAddress)
            ? string.Join(", ", new[] { customer.Address, customer.District, customer.City }.Where(s => !string.IsNullOrWhiteSpace(s)))
            : input.ShippingAddress.Trim();
        order.ShippingCompany = input.ShippingCompany?.Trim();
        order.Notes = input.Notes?.Trim();

        var variantIds = input.Lines.Select(l => l.ProductVariantId).Distinct().ToList();
        var variants = await db.ProductVariants.Include(v => v.Product).Where(v => variantIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id, ct);

        var resolved = input.Lines.Select(l =>
        {
            if (!variants.TryGetValue(l.ProductVariantId, out var v) || v.IsDeleted)
            {
                throw NotFoundException.For("Ürün", l.ProductVariantId);
            }

            if (!v.IsActive || !v.Product.IsActive)
            {
                throw new BusinessRuleException($"{v.Product.Name} {v.Name} satışa kapalı (pasif).");
            }

            var qty = l.Quantity is > 0 ? l.Quantity.Value : CaseMath.ToUnits(l.Cases ?? 0, v.CaseSize, l.LooseUnits ?? 0);
            if (!l.IsGift && qty < v.MinWholesaleQuantity)
            {
                throw new BusinessRuleException(
                    $"{v.Product.Name} {v.Name} için minimum toptan satış miktarı {v.MinWholesaleQuantity} adet.");
            }

            return (Line: l, Variant: v, Quantity: qty);
        }).ToList();

        var quote = await pricing.QuoteAsync(new QuoteRequest(customer.Id, input.PriceListId,
            resolved.Select(r => new QuoteLineInput(r.Variant.Id, r.Quantity)).ToList()), ct);
        order.PriceListId = quote.PriceListId;
        order.PricesIncludeVat = quote.PricesIncludeVat;

        var canOverride = user.HasPermission(Permissions.PriceOverride);
        var calcInputs = new List<LineInput>();
        for (var i = 0; i < resolved.Count; i++)
        {
            var (line, variant, qty) = resolved[i];
            var q = quote.Lines[i];
            var price = q.UnitPrice;
            var source = q.Source;
            if (line.UnitPrice is { } requested && requested != q.UnitPrice)
            {
                if (!canOverride)
                {
                    throw new BusinessRuleException("Fiyatı elle değiştirme yetkiniz yok. İskonto alanını kullanın.", "price_override");
                }

                price = requested;
                source = "Elle girilen fiyat";
            }

            var discount = line.IsGift ? 100 : line.DiscountPercent;
            calcInputs.Add(new LineInput(qty, price, discount, variant.VatRate));
            order.Items.Add(new WholesaleOrderItem
            {
                ProductVariantId = variant.Id,
                Quantity = qty,
                CaseSize = variant.CaseSize,
                UnitPrice = price,
                PriceSource = line.IsGift ? "Hediye" : source,
                DiscountPercent = discount,
                VatRate = variant.VatRate,
                IsGift = line.IsGift,
            });
        }

        var doc = DocumentCalculator.Calculate(calcInputs, order.PricesIncludeVat);
        var items = order.Items.ToList();
        for (var i = 0; i < items.Count; i++)
        {
            items[i].DiscountAmount = doc.Lines[i].DiscountAmount;
            items[i].NetAmount = doc.Lines[i].NetAmount;
            items[i].VatAmount = doc.Lines[i].VatAmount;
            items[i].LineTotal = doc.Lines[i].LineTotal;
        }

        order.GrossAmount = doc.GrossAmount;
        order.DiscountTotal = doc.DiscountTotal;
        order.NetTotal = doc.NetTotal;
        order.VatTotal = doc.VatTotal;
        order.GrandTotal = doc.GrandTotal;
    }

    private void Confirm(WholesaleOrder order, decimal currentBalance, decimal creditLimit)
    {
        EnsureCreditLimit(order, currentBalance, creditLimit);
        order.Status = WholesaleOrderStatus.Confirmed;
        order.ConfirmedAt = clock.UtcNow;
    }

    private static void EnsureCreditLimit(WholesaleOrder order, decimal currentBalance, decimal creditLimit)
    {
        if (creditLimit > 0 && currentBalance + order.GrandTotal > creditLimit)
        {
            throw new BusinessRuleException(
                $"Müşterinin risk limiti ({Labels.Money(creditLimit)}) aşılıyor. Mevcut borç: {Labels.Money(currentBalance)}, sipariş: {Labels.Money(order.GrandTotal)}.",
                "credit_limit");
        }
    }

    public async Task<WholesaleOrderDetailDto> ChangeStatusAsync(int id, OrderStatusInput input, CancellationToken ct)
    {
        user.Require(input.Status == WholesaleOrderStatus.Confirmed ? Permissions.WholesaleManage : Permissions.WholesaleFulfill,
            Permissions.WholesaleManage);
        var order = await db.WholesaleOrders.Include(o => o.Customer).ThenInclude(c => c.Account)
                        .FirstOrDefaultAsync(o => o.Id == id, ct)
                    ?? throw NotFoundException.For("Sipariş", id);

        if (!Transitions[order.Status].Contains(input.Status))
        {
            throw new BusinessRuleException(
                $"Sipariş \"{Labels.OrderStatus(order.Status)}\" durumundan \"{Labels.OrderStatus(input.Status)}\" durumuna geçemez.");
        }

        switch (input.Status)
        {
            case WholesaleOrderStatus.Confirmed:
                Confirm(order, order.Customer.Account?.Balance ?? 0, order.Customer.CreditLimit);
                break;
            case WholesaleOrderStatus.Cancelled:
                return await CancelAsync(id, new CancelOrderInput(null), ct);
            case WholesaleOrderStatus.Delivered:
                order.Status = WholesaleOrderStatus.Delivered;
                order.DeliveredAt = clock.UtcNow;
                break;
            default:
                order.Status = input.Status;
                break;
        }

        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<WholesaleOrderDetailDto> CancelAsync(int id, CancelOrderInput input, CancellationToken ct)
    {
        user.Require(Permissions.WholesaleManage);
        var order = await db.WholesaleOrders.Include(o => o.Shipments).FirstOrDefaultAsync(o => o.Id == id, ct)
                    ?? throw NotFoundException.For("Sipariş", id);
        if (!OpenStatuses.Contains(order.Status))
        {
            throw new BusinessRuleException("Sevk edilmiş, teslim edilmiş veya iptal edilmiş sipariş iptal edilemez.");
        }

        if (order.Shipments.Count > 0)
        {
            throw new BusinessRuleException("Siparişin sevk edilmiş kısmı var; iptal yerine kalan ürünleri sevk etmeyin ve iade kullanın.");
        }

        order.Status = WholesaleOrderStatus.Cancelled;
        order.CancelledAt = clock.UtcNow;
        order.CancelReason = input.Reason?.Trim();
        audit.Record($"{order.OrderNo} siparişi iptal edildi{(string.IsNullOrWhiteSpace(input.Reason) ? "" : ": " + input.Reason.Trim())}.",
            nameof(WholesaleOrder), order.Id.ToString());
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<WholesaleOrderDetailDto> ShipAsync(int id, ShipInput input, CancellationToken ct)
    {
        user.Require(Permissions.WholesaleFulfill, Permissions.WholesaleManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            await ShipInternalAsync(id, input, token);
            return true;
        }, ct);
        return await GetAsync(id, ct);
    }

    private async Task<int> ShipInternalAsync(int id, ShipInput input, CancellationToken ct)
    {
        var order = await db.WholesaleOrders
                        .Include(o => o.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
                        .Include(o => o.Customer)
                        .FirstOrDefaultAsync(o => o.Id == id, ct)
                    ?? throw NotFoundException.For("Sipariş", id);

        if (order.Status is not (WholesaleOrderStatus.Confirmed or WholesaleOrderStatus.Preparing or WholesaleOrderStatus.Ready))
        {
            throw new BusinessRuleException($"\"{Labels.OrderStatus(order.Status)}\" durumundaki sipariş sevk edilemez. Önce onaylayın.");
        }

        var requested = input.Lines is { Count: > 0 }
            ? input.Lines.Where(l => l.Quantity > 0).ToList()
            : order.Items.Where(i => i.Quantity - i.ShippedQuantity > 0).Select(i => new ShipLineInput(i.Id, i.Quantity - i.ShippedQuantity)).ToList();
        if (requested.Count == 0)
        {
            throw new BusinessRuleException("Sevk edilecek ürün kalmadı.");
        }

        var lines = new List<ComposedLine>();
        foreach (var r in requested)
        {
            var item = order.Items.FirstOrDefault(i => i.Id == r.OrderItemId) ?? throw new BusinessRuleException("Sevk satırı bu siparişe ait değil.");
            var remaining = item.Quantity - item.ShippedQuantity;
            if (r.Quantity > remaining)
            {
                throw new BusinessRuleException(
                    $"{item.ProductVariant.Product.Name} {item.ProductVariant.Name}: en fazla {remaining:0.##} adet sevk edilebilir.");
            }

            lines.Add(new ComposedLine(item.ProductVariantId, r.Quantity, item.UnitPrice, item.DiscountPercent, item.VatRate, item.IsGift,
                item.PriceSource, item.Id));
            item.ShippedQuantity += r.Quantity;
        }

        var sale = new Sale
        {
            SaleNo = await numbers.NextAsync(DocumentPrefixes.WholesaleSale, ct),
            Channel = SaleChannel.Wholesale,
            Status = SaleStatus.Completed,
            SaleDate = clock.UtcNow,
            CustomerId = order.CustomerId,
            Customer = order.Customer,
            WarehouseId = order.WarehouseId,
            WholesaleOrderId = order.Id,
            PricesIncludeVat = order.PricesIncludeVat,
            DueDate = clock.Today.AddDays(order.PaymentTermDays),
            Notes = $"{order.OrderNo} sevkiyatı",
        };
        db.Sales.Add(sale);
        await db.SaveChangesAsync(ct);

        await composer.ComposeAsync(sale, lines, 0, 0, ct);

        // Müşteri carisine vadeli borç
        var account = await accounts.GetOrCreateCustomerAccountAsync(order.CustomerId, ct);
        accounts.Post(account, new LedgerPosting(AccountTransactionType.Sale, sale.GrandTotal, 0,
            $"Toptan satış {sale.SaleNo} ({order.OrderNo})", sale.SaleNo, nameof(Sale), sale.Id, sale.DueDate));

        // Demo e-fatura
        var invoice = await invoices.IssueAsync(new InvoiceRequest(sale.SaleNo, order.Customer.DisplayName, order.Customer.TaxNumber,
            order.Customer.TaxOffice, sale.SaleDate, sale.NetTotal, sale.VatTotal, sale.GrandTotal,
            sale.Items.Select(i => new InvoiceLine($"{order.Items.First(o => o.Id == i.WholesaleOrderItemId).ProductVariant.Product.Name}",
                i.Quantity, i.UnitPrice, i.VatRate, i.LineTotal)).ToList()), ct);
        if (invoice.Success)
        {
            sale.InvoiceNo = invoice.InvoiceNo;
        }

        // Demo kargo
        order.ShippingCompany = string.IsNullOrWhiteSpace(input.ShippingCompany) ? order.ShippingCompany : input.ShippingCompany.Trim();
        if (!string.IsNullOrWhiteSpace(input.TrackingNumber))
        {
            order.TrackingNumber = input.TrackingNumber.Trim();
        }
        else if (input.CreateShipment && !string.IsNullOrWhiteSpace(order.ShippingCompany))
        {
            var packages = (int)Math.Max(1, Math.Ceiling(lines.Sum(l =>
                l.Quantity / Math.Max(1, order.Items.First(i => i.Id == l.WholesaleOrderItemId).CaseSize))));
            var shipment = await shipping.CreateShipmentAsync(new ShipmentRequest(order.OrderNo, order.ShippingCompany,
                order.Customer.DisplayName, order.ShippingAddress, order.Customer.Phone, packages), ct);
            if (shipment.Success)
            {
                order.TrackingNumber = shipment.TrackingNumber;
            }
        }

        var fullyShipped = order.Items.All(i => i.ShippedQuantity >= i.Quantity);
        if (fullyShipped)
        {
            order.Status = WholesaleOrderStatus.Shipped;
            order.ShippedAt = clock.UtcNow;
        }
        else if (order.Status == WholesaleOrderStatus.Confirmed)
        {
            order.Status = WholesaleOrderStatus.Preparing;
        }

        audit.Record($"{order.OrderNo} {(fullyShipped ? "tamamen" : "kısmen")} sevk edildi: {sale.SaleNo}, {Labels.Money(sale.GrandTotal)}.",
            nameof(WholesaleOrder), order.Id.ToString());
        await db.SaveChangesAsync(ct);

        // Önceden alınmış peşinat / avans varsa bu sevkiyata mahsup edilir.
        await allocator.AllocateAsync(order.CustomerId, ct, sale.Id);
        return sale.Id;
    }

    public async Task<WholesaleOrderListResult> ListAsync(WholesaleOrderQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var q = db.WholesaleOrders.AsNoTracking();
        if (query.CustomerId is { } customerId)
        {
            q = q.Where(o => o.CustomerId == customerId);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(o => o.OrderDate >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(o => o.OrderDate < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(o => o.OrderNo.Contains(term) || (o.Customer.CompanyName != null && o.Customer.CompanyName.Contains(term)) ||
                             (o.TrackingNumber != null && o.TrackingNumber.Contains(term)));
        }

        var counts = await q.GroupBy(o => o.Status).Select(g => new OrderStatusCountDto(g.Key, g.Count(), g.Sum(o => o.GrandTotal)))
            .ToListAsync(ct);

        if (query.Status is { } status)
        {
            q = q.Where(o => o.Status == status);
        }
        else if (query.OpenOnly)
        {
            q = q.Where(o => OpenStatuses.Contains(o.Status));
        }

        var page = await q.OrderByDescending(o => o.OrderDate).ThenByDescending(o => o.Id)
            .Select(o => new
            {
                o.Id, o.OrderNo, o.CustomerId,
                Customer = o.Customer.CompanyName ?? o.Customer.FirstName + " " + o.Customer.LastName,
                o.Status, o.OrderDate, o.RequestedDeliveryDate, ItemCount = o.Items.Count, Qty = o.Items.Sum(i => i.Quantity),
                o.GrandTotal, Shipped = o.Items.Sum(i => i.ShippedQuantity),
                Paid = (o.Shipments.Sum(s => (decimal?)s.PaidAmount) ?? 0) +
                       (db.Payments.Where(p => p.WholesaleOrderId == o.Id && !p.IsCancelled).Sum(p => (decimal?)p.UnallocatedAmount) ?? 0),
                ShipmentTotal = o.Shipments.Sum(s => (decimal?)s.GrandTotal) ?? 0,
                DueDate = o.Shipments.Min(s => s.DueDate),
                OpenShipment = o.Shipments.Any(s => s.GrandTotal - s.PaidAmount > 0 && s.DueDate < today),
                o.TrackingNumber,
            })
            .ToPagedAsync(query, ct);

        var items = page.Items.Select(o => new WholesaleOrderListItemDto(o.Id, o.OrderNo, o.CustomerId, o.Customer, o.Status, o.OrderDate,
            o.RequestedDeliveryDate, o.ItemCount, o.Qty, o.GrandTotal, o.Shipped, o.Paid,
            Math.Max(0, (o.Status == WholesaleOrderStatus.Cancelled ? o.ShipmentTotal : Math.Max(o.GrandTotal, o.ShipmentTotal)) - o.Paid),
            o.DueDate, o.OpenShipment, o.Shipped > 0 && o.Shipped < o.Qty, o.TrackingNumber)).ToList();

        return new WholesaleOrderListResult(new PagedResult<WholesaleOrderListItemDto>(items, page.TotalCount, page.Page, page.PageSize), counts);
    }

    public async Task<WholesaleOrderDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var o = await db.WholesaleOrders.AsNoTracking()
                    .Include(x => x.Customer).ThenInclude(c => c.Account)
                    .Include(x => x.PriceList).Include(x => x.Warehouse)
                    .Include(x => x.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Sipariş", id);

        var shipments = await db.Sales.AsNoTracking().Where(s => s.WholesaleOrderId == id).OrderBy(s => s.SaleDate)
            .Select(s => new OrderShipmentDto(s.Id, s.SaleNo, s.SaleDate, s.Items.Sum(i => i.Quantity), s.GrandTotal, s.PaidAmount,
                s.GrandTotal - s.PaidAmount, s.DueDate, s.InvoiceNo))
            .ToListAsync(ct);
        var shipmentIds = shipments.Select(s => s.SaleId).ToList();
        var paymentRows = await db.Payments.AsNoTracking()
            .Where(p => !p.IsCancelled && (p.WholesaleOrderId == id || p.Allocations.Any(a => shipmentIds.Contains(a.SaleId))))
            .OrderBy(p => p.PaymentDate)
            .Select(p => new OrderPaymentDto(p.Id, p.PaymentNo, p.PaymentDate,
                (p.Allocations.Where(a => shipmentIds.Contains(a.SaleId)).Sum(a => (decimal?)a.Amount) ?? 0) +
                (p.WholesaleOrderId == id ? p.UnallocatedAmount : 0), p.Method, p.IsCreditNote))
            .ToListAsync(ct);
        var advance = await db.Payments.Where(p => p.WholesaleOrderId == id && !p.IsCancelled)
            .SumAsync(p => (decimal?)p.UnallocatedAmount, ct) ?? 0;
        var paid = shipments.Sum(s => s.PaidAmount) + advance;

        var variantIds = o.Items.Select(i => i.ProductVariantId).ToList();
        var stock = await db.StockBalances.AsNoTracking()
            .Where(b => b.WarehouseId == o.WarehouseId && b.ProductVariantId != null && variantIds.Contains(b.ProductVariantId.Value))
            .ToDictionaryAsync(b => b.ProductVariantId!.Value, b => b.Quantity, ct);

        var showCost = user.CanSeeCosts();
        var items = o.Items.OrderBy(i => i.Id).Select(i =>
        {
            var (cases, loose) = CaseMath.Split(i.Quantity, i.CaseSize);
            var unitCost = i.ProductVariant.UnitCost;
            return new WholesaleOrderItemDto(i.Id, i.ProductVariantId, $"{i.ProductVariant.Product.Name} {i.ProductVariant.Name}",
                i.ProductVariant.Sku, i.Quantity, i.CaseSize, cases, loose, CaseMath.Describe(i.Quantity, i.CaseSize), i.UnitPrice, i.PriceSource,
                i.DiscountPercent, i.DiscountAmount, i.VatRate, i.NetAmount, i.VatAmount, i.LineTotal, i.ShippedQuantity,
                i.Quantity - i.ShippedQuantity, stock.GetValueOrDefault(i.ProductVariantId), i.IsGift,
                showCost ? unitCost : null, showCost ? i.NetAmount - Money.Round(unitCost * i.Quantity) : null);
        }).ToList();

        var shippedTotal = shipments.Sum(s => s.GrandTotal);
        var totalDue = o.Status == WholesaleOrderStatus.Cancelled ? shippedTotal : Math.Max(o.GrandTotal, shippedTotal);
        var estimatedCost = items.Sum(i => (i.UnitCost ?? 0) * i.Quantity);
        var createdBy = await db.Users.Where(u => u.Id == o.CreatedById).Select(u => u.FullName).FirstOrDefaultAsync(ct);
        var shippedQty = o.Items.Sum(i => i.ShippedQuantity);
        var totalQty = o.Items.Sum(i => i.Quantity);
        var open = OpenStatuses.Contains(o.Status);

        return new WholesaleOrderDetailDto(o.Id, o.OrderNo, o.CustomerId, o.Customer.DisplayName, o.Customer.Phone,
            o.Customer.Account?.Balance ?? 0, o.Customer.CreditLimit, o.Status, o.OrderDate, o.RequestedDeliveryDate, o.PriceListId,
            o.PriceList?.Name, o.PricesIncludeVat, o.WarehouseId, o.Warehouse.Name, o.PaymentTermDays, o.GrossAmount, o.DiscountTotal,
            o.NetTotal, o.VatTotal, o.GrandTotal, shippedTotal, paid, Math.Max(0, totalDue - paid), shipments.Min(s => s.DueDate),
            showCost ? Money.Round(estimatedCost) : null, showCost ? o.NetTotal - Money.Round(estimatedCost) : null, o.ShippingCompany,
            o.TrackingNumber, o.ShippingAddress, o.ConfirmedAt, o.ShippedAt, o.DeliveredAt, o.CancelledAt, o.CancelReason, o.Notes,
            createdBy, totalQty, items.Sum(i => i.Cases),
            o.Status is WholesaleOrderStatus.Draft or WholesaleOrderStatus.Confirmed && shipments.Count == 0,
            o.Status is WholesaleOrderStatus.Confirmed or WholesaleOrderStatus.Preparing or WholesaleOrderStatus.Ready && shippedQty < totalQty,
            shippedQty > 0 && shippedQty < totalQty,
            Transitions[o.Status].Where(s => s != WholesaleOrderStatus.Cancelled || shipments.Count == 0).ToList(),
            items, shipments, paymentRows);
    }
}
