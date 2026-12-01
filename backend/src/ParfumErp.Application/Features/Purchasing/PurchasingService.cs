using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Pricing;
using ParfumErp.Domain.Purchasing;

namespace ParfumErp.Application.Features.Purchasing;

public sealed record PurchaseLineInput(int MaterialId, decimal Quantity, decimal UnitPrice, decimal VatRate);

public sealed record PurchaseOrderInput(int SupplierId, int? WarehouseId, DateOnly? ExpectedDate, string? Notes, bool PlaceOrder,
    IReadOnlyList<PurchaseLineInput> Lines);

public sealed record ReceiveLineInput(int? OrderItemId, int? MaterialId, decimal Quantity, decimal? UnitPrice, decimal? VatRate, string? LotNo,
    DateOnly? ExpiryDate);

public sealed record ReceiveInput(string? SupplierInvoiceNo, DateOnly? DueDate, string? Notes, IReadOnlyList<ReceiveLineInput> Lines);

/// <summary>Siparişsiz hızlı alış: doğrudan mal kabul + tedarikçi carisi.</summary>
public sealed record QuickPurchaseInput(int SupplierId, int? WarehouseId, string? SupplierInvoiceNo, DateOnly? DueDate, string? Notes,
    IReadOnlyList<ReceiveLineInput> Lines);

public sealed record PurchaseOrderItemDto(int Id, int MaterialId, string MaterialCode, string MaterialName, UnitOfMeasure Unit, decimal Quantity,
    decimal UnitPrice, decimal VatRate, decimal NetAmount, decimal VatAmount, decimal LineTotal, decimal ReceivedQuantity, decimal RemainingQuantity,
    int? ShelfLifeDays);

public sealed record ReceiptSummaryDto(int Id, string ReceiptNo, DateTime ReceiptDate, string? SupplierInvoiceNo, decimal GrandTotal);

public sealed record PurchaseOrderDetailDto(int Id, string OrderNo, int SupplierId, string SupplierName, int WarehouseId, string WarehouseName,
    PurchaseOrderStatus Status, DateTime OrderDate, DateOnly? ExpectedDate, decimal NetTotal, decimal VatTotal, decimal GrandTotal, string? Notes,
    string? CreatedBy, bool CanEdit, bool CanReceive, IReadOnlyList<PurchaseOrderItemDto> Items, IReadOnlyList<ReceiptSummaryDto> Receipts);

public sealed record PurchaseOrderListItemDto(int Id, string OrderNo, int SupplierId, string SupplierName, PurchaseOrderStatus Status,
    DateTime OrderDate, DateOnly? ExpectedDate, int ItemCount, decimal GrandTotal, decimal ReceivedPercent, bool IsLate);

public sealed record ReceiptItemDto(int Id, int MaterialId, string MaterialCode, string MaterialName, UnitOfMeasure Unit, decimal Quantity,
    decimal UnitPrice, decimal VatRate, decimal LineTotal, string LotNo, DateOnly? ExpiryDate);

public sealed record ReceiptDetailDto(int Id, string ReceiptNo, int? PurchaseOrderId, string? OrderNo, int SupplierId, string SupplierName,
    string WarehouseName, DateTime ReceiptDate, string? SupplierInvoiceNo, DateOnly? DueDate, decimal NetTotal, decimal VatTotal, decimal GrandTotal,
    string? Notes, string? CreatedBy, IReadOnlyList<ReceiptItemDto> Items);

public sealed record ReceiptListItemDto(int Id, string ReceiptNo, DateTime ReceiptDate, int SupplierId, string SupplierName, string? OrderNo,
    string? SupplierInvoiceNo, int ItemCount, decimal GrandTotal, DateOnly? DueDate, string Materials, int? PurchaseOrderId = null);

/// <summary>Satın alma önerisi: minimum stoğun altında veya tahmini stok süresi kısa olan malzemeler.</summary>
public sealed record PurchaseSuggestionDto(int MaterialId, string Code, string Name, MaterialType Type, UnitOfMeasure Unit, decimal Stock,
    decimal MinStock, decimal? AverageDailyUsage, decimal? DaysOfCover, decimal SuggestedQuantity, int? SupplierId, string? SupplierName,
    decimal? LastPrice, string Reason);

public sealed class PurchaseOrderQuery : PageQuery
{
    public PurchaseOrderStatus? Status { get; set; }
    public int? SupplierId { get; set; }
    public bool OpenOnly { get; set; }
}

public sealed class ReceiptQuery : PageQuery
{
    public int? SupplierId { get; set; }
    public int? MaterialId { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class PurchaseOrderInputValidator : AbstractValidator<PurchaseOrderInput>
{
    public PurchaseOrderInputValidator()
    {
        RuleFor(x => x.SupplierId).GreaterThan(0).WithMessage("Tedarikçi seçilmeli.");
        RuleFor(x => x.Lines).NotEmpty().WithMessage("En az bir malzeme eklenmeli.");
        RuleForEach(x => x.Lines).ChildRules(l =>
        {
            l.RuleFor(x => x.MaterialId).GreaterThan(0).WithMessage("Malzeme seçilmeli.");
            l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Miktar sıfırdan büyük olmalı.");
            l.RuleFor(x => x.UnitPrice).GreaterThanOrEqualTo(0).WithMessage("Birim fiyat negatif olamaz.");
            l.RuleFor(x => x.VatRate).InclusiveBetween(0, 100);
        });
    }
}

public sealed class ReceiveInputValidator : AbstractValidator<ReceiveInput>
{
    public ReceiveInputValidator()
    {
        RuleFor(x => x.Lines).NotEmpty().WithMessage("Teslim alınan satır yok.");
        RuleForEach(x => x.Lines).ChildRules(l => l.RuleFor(x => x.Quantity).GreaterThanOrEqualTo(0));
    }
}

public sealed class QuickPurchaseInputValidator : AbstractValidator<QuickPurchaseInput>
{
    public QuickPurchaseInputValidator()
    {
        RuleFor(x => x.SupplierId).GreaterThan(0).WithMessage("Tedarikçi seçilmeli.");
        RuleFor(x => x.Lines).NotEmpty().WithMessage("En az bir malzeme eklenmeli.");
        RuleForEach(x => x.Lines).ChildRules(l =>
        {
            l.RuleFor(x => x.MaterialId).NotNull().GreaterThan(0).WithMessage("Malzeme seçilmeli.");
            l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Miktar sıfırdan büyük olmalı.");
            l.RuleFor(x => x.UnitPrice).NotNull().GreaterThanOrEqualTo(0).WithMessage("Birim fiyat girilmeli.");
        });
    }
}

public sealed class PurchasingService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    InventoryEngine inventory,
    WarehouseResolver warehouses,
    AccountLedger accounts,
    SettingsReader settings,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    public const string SourceType = "PurchaseReceipt";

    public async Task<PurchaseOrderDetailDto> CreateOrderAsync(PurchaseOrderInput input, CancellationToken ct)
    {
        user.Require(Permissions.PurchasingManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var order = new PurchaseOrder
            {
                OrderNo = await numbers.NextAsync(DocumentPrefixes.PurchaseOrder, token),
                OrderDate = clock.UtcNow,
            };
            await ApplyOrderAsync(order, input, token);
            db.PurchaseOrders.Add(order);
            await db.SaveChangesAsync(token);
            return order.Id;
        }, ct);
        return await GetOrderAsync(id, ct);
    }

    public async Task<PurchaseOrderDetailDto> UpdateOrderAsync(int id, PurchaseOrderInput input, CancellationToken ct)
    {
        user.Require(Permissions.PurchasingManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            var order = await db.PurchaseOrders.Include(o => o.Items).Include(o => o.Receipts).FirstOrDefaultAsync(o => o.Id == id, token)
                        ?? throw NotFoundException.For("Satın alma siparişi", id);
            if (order.Status is not (PurchaseOrderStatus.Draft or PurchaseOrderStatus.Ordered) || order.Receipts.Count > 0)
            {
                throw new BusinessRuleException("Teslimat alınmış veya kapanmış satın alma siparişi düzenlenemez.");
            }

            db.PurchaseOrderItems.RemoveRange(order.Items);
            order.Items.Clear();
            await ApplyOrderAsync(order, input, token);
            await db.SaveChangesAsync(token);
            return true;
        }, ct);
        return await GetOrderAsync(id, ct);
    }

    private async Task ApplyOrderAsync(PurchaseOrder order, PurchaseOrderInput input, CancellationToken ct)
    {
        if (!await db.Suppliers.AnyAsync(s => s.Id == input.SupplierId && !s.IsDeleted, ct))
        {
            throw NotFoundException.For("Tedarikçi", input.SupplierId);
        }

        var materialIds = input.Lines.Select(l => l.MaterialId).Distinct().ToList();
        if (await db.Materials.CountAsync(m => materialIds.Contains(m.Id) && !m.IsDeleted, ct) != materialIds.Count)
        {
            throw new BusinessRuleException("Siparişteki malzemelerden biri bulunamadı.");
        }

        order.SupplierId = input.SupplierId;
        order.WarehouseId = await warehouses.ResolveAsync(input.WarehouseId, WarehouseRole.Purchasing, ct);
        order.ExpectedDate = input.ExpectedDate;
        order.Notes = input.Notes?.Trim();
        order.Status = input.PlaceOrder ? PurchaseOrderStatus.Ordered : PurchaseOrderStatus.Draft;

        foreach (var line in input.Lines)
        {
            var calc = DocumentCalculator.CalculateLine(new LineInput(line.Quantity, line.UnitPrice, 0, line.VatRate), false);
            order.Items.Add(new PurchaseOrderItem
            {
                MaterialId = line.MaterialId,
                Quantity = Money.RoundQuantity(line.Quantity),
                UnitPrice = Money.RoundCost(line.UnitPrice),
                VatRate = line.VatRate,
                NetAmount = calc.NetAmount,
                VatAmount = calc.VatAmount,
                LineTotal = calc.LineTotal,
            });
        }

        order.NetTotal = order.Items.Sum(i => i.NetAmount);
        order.VatTotal = order.Items.Sum(i => i.VatAmount);
        order.GrandTotal = order.Items.Sum(i => i.LineTotal);
    }

    public async Task<PurchaseOrderDetailDto> PlaceOrderAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.PurchasingManage);
        var order = await db.PurchaseOrders.FirstOrDefaultAsync(o => o.Id == id, ct) ?? throw NotFoundException.For("Satın alma siparişi", id);
        if (order.Status != PurchaseOrderStatus.Draft)
        {
            throw new BusinessRuleException("Yalnızca taslak sipariş tedarikçiye gönderilebilir.");
        }

        order.Status = PurchaseOrderStatus.Ordered;
        await db.SaveChangesAsync(ct);
        return await GetOrderAsync(id, ct);
    }

    public async Task<PurchaseOrderDetailDto> CancelOrderAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.PurchasingManage);
        var order = await db.PurchaseOrders.Include(o => o.Receipts).FirstOrDefaultAsync(o => o.Id == id, ct)
                    ?? throw NotFoundException.For("Satın alma siparişi", id);
        if (order.Receipts.Count > 0 || order.Status is PurchaseOrderStatus.Received or PurchaseOrderStatus.Cancelled)
        {
            throw new BusinessRuleException("Teslimat alınmış veya kapanmış sipariş iptal edilemez.");
        }

        order.Status = PurchaseOrderStatus.Cancelled;
        await db.SaveChangesAsync(ct);
        return await GetOrderAsync(id, ct);
    }

    /// <summary>Siparişe bağlı mal kabul (kısmi olabilir).</summary>
    public async Task<ReceiptDetailDto> ReceiveAsync(int orderId, ReceiveInput input, CancellationToken ct)
    {
        user.Require(Permissions.PurchasingManage);
        var receiptId = await db.ExecuteInTransactionAsync(async token =>
        {
            var order = await db.PurchaseOrders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == orderId, token)
                        ?? throw NotFoundException.For("Satın alma siparişi", orderId);
            if (order.Status is PurchaseOrderStatus.Cancelled or PurchaseOrderStatus.Received)
            {
                throw new BusinessRuleException("Bu sipariş kapanmış; mal kabul yapılamaz.");
            }

            var lines = new List<(int? OrderItemId, int MaterialId, decimal Qty, decimal Price, decimal Vat, string? LotNo, DateOnly? Expiry)>();
            foreach (var l in input.Lines.Where(l => l.Quantity > 0))
            {
                var item = order.Items.FirstOrDefault(i => i.Id == l.OrderItemId) ?? throw new BusinessRuleException("Satır bu siparişe ait değil.");
                var remaining = item.Quantity - item.ReceivedQuantity;
                if (l.Quantity > remaining * 1.1m)
                {
                    throw new BusinessRuleException($"Sipariş miktarının %10'undan fazlası teslim alınamaz (kalan: {remaining:0.###}).");
                }

                item.ReceivedQuantity += l.Quantity;
                lines.Add((item.Id, item.MaterialId, l.Quantity, l.UnitPrice ?? item.UnitPrice, l.VatRate ?? item.VatRate, l.LotNo, l.ExpiryDate));
            }

            if (lines.Count == 0)
            {
                throw new BusinessRuleException("Teslim alınan miktar girilmedi.");
            }

            // Tek depo: mal kabul her zaman merkez depoya.
            order.WarehouseId = await warehouses.CentralAsync(token);
            var receipt = await CreateReceiptAsync(order.SupplierId, order.WarehouseId, order.Id, input.SupplierInvoiceNo, input.DueDate,
                input.Notes, lines, token);
            order.Status = order.Items.All(i => i.ReceivedQuantity >= i.Quantity)
                ? PurchaseOrderStatus.Received
                : PurchaseOrderStatus.PartiallyReceived;
            await db.SaveChangesAsync(token);
            return receipt;
        }, ct);
        return await GetReceiptAsync(receiptId, ct);
    }

    public async Task<ReceiptDetailDto> QuickPurchaseAsync(QuickPurchaseInput input, CancellationToken ct)
    {
        user.Require(Permissions.PurchasingManage);
        var receiptId = await db.ExecuteInTransactionAsync(async token =>
        {
            if (!await db.Suppliers.AnyAsync(s => s.Id == input.SupplierId && !s.IsDeleted, token))
            {
                throw NotFoundException.For("Tedarikçi", input.SupplierId);
            }

            var warehouseId = await warehouses.ResolveAsync(input.WarehouseId, WarehouseRole.Purchasing, token);
            var defaultVat = await settings.GetDecimalAsync(SettingKeys.DefaultVatRate, 20, token);
            var lines = input.Lines.Select(l => ((int?)null, l.MaterialId!.Value, l.Quantity, l.UnitPrice!.Value, l.VatRate ?? defaultVat, l.LotNo,
                l.ExpiryDate)).ToList();
            return await CreateReceiptAsync(input.SupplierId, warehouseId, null, input.SupplierInvoiceNo, input.DueDate, input.Notes, lines, token);
        }, ct);
        return await GetReceiptAsync(receiptId, ct);
    }

    /// <summary>
    /// Mal kabul çekirdeği: her satır için lot açar (lot no/SKT), stoğa girer, malzemenin ağırlıklı ortalama maliyetini ve
    /// son alış fiyatını günceller (maliyet geçmişine yazar), tedarikçi carisine vadeli alacak kaydeder.
    /// </summary>
    private async Task<int> CreateReceiptAsync(int supplierId, int warehouseId, int? orderId, string? invoiceNo, DateOnly? dueDate, string? notes,
        IReadOnlyList<(int? OrderItemId, int MaterialId, decimal Qty, decimal Price, decimal Vat, string? LotNo, DateOnly? Expiry)> lines,
        CancellationToken ct)
    {
        var supplier = await db.Suppliers.FirstAsync(s => s.Id == supplierId, ct);
        var receipt = new PurchaseReceipt
        {
            ReceiptNo = await numbers.NextAsync(DocumentPrefixes.PurchaseReceipt, ct),
            PurchaseOrderId = orderId,
            SupplierId = supplierId,
            WarehouseId = warehouseId,
            ReceiptDate = clock.UtcNow,
            SupplierInvoiceNo = invoiceNo?.Trim(),
            DueDate = dueDate ?? clock.Today.AddDays(supplier.PaymentTermDays),
            Notes = notes?.Trim(),
        };
        db.PurchaseReceipts.Add(receipt);
        await db.SaveChangesAsync(ct);

        var materialIds = lines.Select(l => l.MaterialId).Distinct().ToList();
        var materials = await db.Materials.Where(m => materialIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);

        foreach (var line in lines)
        {
            var material = materials.GetValueOrDefault(line.MaterialId) ?? throw NotFoundException.For("Malzeme", line.MaterialId);
            var calc = DocumentCalculator.CalculateLine(new LineInput(line.Qty, line.Price, 0, line.Vat), false);
            var expiry = line.Expiry ?? (material.ShelfLifeDays is { } days ? clock.Today.AddDays(days) : null);

            // Ağırlıklı ortalama maliyet (tüm depolardaki mevcut stok üzerinden)
            var onHand = await inventory.GetTotalOnHandAsync(StockItemRef.Material(material.Id), ct);
            var newCost = InventoryEngine.WeightedAverage(onHand, material.UnitCost, line.Qty, line.Price);
            if (newCost != material.UnitCost)
            {
                db.CostHistories.Add(new CostHistory
                {
                    MaterialId = material.Id,
                    OldCost = material.UnitCost,
                    NewCost = newCost,
                    ChangePercent = Money.PercentChange(material.UnitCost, newCost),
                    Reason = CostChangeReason.Purchase,
                    DocumentNo = receipt.ReceiptNo,
                });
                material.UnitCost = newCost;
            }

            material.LastPurchasePrice = Money.RoundCost(line.Price);

            var lot = await inventory.ReceiveAsync(new StockEntry(StockItemRef.Material(material.Id), warehouseId, line.Qty, line.Price,
                StockMovementType.Purchase, SourceType, receipt.Id, receipt.ReceiptNo, line.LotNo, expiry, supplierId,
                Note: supplier.CompanyName), ct);

            receipt.Items.Add(new PurchaseReceiptItem
            {
                PurchaseOrderItemId = line.OrderItemId,
                MaterialId = material.Id,
                Quantity = line.Qty,
                UnitPrice = Money.RoundCost(line.Price),
                VatRate = line.Vat,
                NetAmount = calc.NetAmount,
                VatAmount = calc.VatAmount,
                LineTotal = calc.LineTotal,
                LotNo = lot.LotNo,
                ExpiryDate = lot.ExpiryDate,
                StockLotId = lot.Id,
            });
        }

        receipt.NetTotal = receipt.Items.Sum(i => i.NetAmount);
        receipt.VatTotal = receipt.Items.Sum(i => i.VatAmount);
        receipt.GrandTotal = receipt.Items.Sum(i => i.LineTotal);

        var account = await accounts.GetOrCreateSupplierAccountAsync(supplierId, ct);
        accounts.Post(account, new LedgerPosting(AccountTransactionType.Purchase, 0, receipt.GrandTotal,
            $"Alış {receipt.ReceiptNo}{(string.IsNullOrWhiteSpace(receipt.SupplierInvoiceNo) ? "" : $" (Fatura {receipt.SupplierInvoiceNo})")}",
            receipt.ReceiptNo, nameof(PurchaseReceipt), receipt.Id, receipt.DueDate));

        audit.Record($"{receipt.ReceiptNo} mal kabul: {supplier.CompanyName}, {receipt.Items.Count} kalem, {Labels.Money(receipt.GrandTotal)}.",
            nameof(PurchaseReceipt), receipt.Id.ToString());
        await db.SaveChangesAsync(ct);
        return receipt.Id;
    }

    public async Task<PagedResult<PurchaseOrderListItemDto>> ListOrdersAsync(PurchaseOrderQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var q = db.PurchaseOrders.AsNoTracking();
        if (query.Status is { } status)
        {
            q = q.Where(o => o.Status == status);
        }
        else if (query.OpenOnly)
        {
            q = q.Where(o => o.Status == PurchaseOrderStatus.Draft || o.Status == PurchaseOrderStatus.Ordered ||
                             o.Status == PurchaseOrderStatus.PartiallyReceived);
        }

        if (query.SupplierId is { } supplierId)
        {
            q = q.Where(o => o.SupplierId == supplierId);
        }

        if (query.Term is { } term)
        {
            q = q.Where(o => o.OrderNo.Contains(term) || o.Supplier.CompanyName.Contains(term));
        }

        return await q.OrderByDescending(o => o.OrderDate)
            .Select(o => new PurchaseOrderListItemDto(o.Id, o.OrderNo, o.SupplierId, o.Supplier.CompanyName, o.Status, o.OrderDate, o.ExpectedDate,
                o.Items.Count, o.GrandTotal,
                o.Items.Sum(i => i.Quantity) == 0 ? 0 : Math.Round(o.Items.Sum(i => i.ReceivedQuantity) / o.Items.Sum(i => i.Quantity) * 100, 0),
                o.ExpectedDate < today && (o.Status == PurchaseOrderStatus.Ordered || o.Status == PurchaseOrderStatus.PartiallyReceived)))
            .ToPagedAsync(query, ct);
    }

    public async Task<PurchaseOrderDetailDto> GetOrderAsync(int id, CancellationToken ct)
    {
        var o = await db.PurchaseOrders.AsNoTracking()
                    .Include(x => x.Supplier).Include(x => x.Warehouse)
                    .Include(x => x.Items).ThenInclude(i => i.Material)
                    .Include(x => x.Receipts)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Satın alma siparişi", id);
        var createdBy = await db.Users.Where(u => u.Id == o.CreatedById).Select(u => u.FullName).FirstOrDefaultAsync(ct);
        return new PurchaseOrderDetailDto(o.Id, o.OrderNo, o.SupplierId, o.Supplier.CompanyName, o.WarehouseId, o.Warehouse.Name, o.Status,
            o.OrderDate, o.ExpectedDate, o.NetTotal, o.VatTotal, o.GrandTotal, o.Notes, createdBy,
            o.Status is PurchaseOrderStatus.Draft or PurchaseOrderStatus.Ordered && o.Receipts.Count == 0,
            o.Status is PurchaseOrderStatus.Ordered or PurchaseOrderStatus.PartiallyReceived or PurchaseOrderStatus.Draft,
            o.Items.Select(i => new PurchaseOrderItemDto(i.Id, i.MaterialId, i.Material.Code, i.Material.Name, i.Material.Unit, i.Quantity,
                i.UnitPrice, i.VatRate, i.NetAmount, i.VatAmount, i.LineTotal, i.ReceivedQuantity,
                Math.Max(0, i.Quantity - i.ReceivedQuantity), i.Material.ShelfLifeDays)).ToList(),
            o.Receipts.OrderBy(r => r.ReceiptDate).Select(r => new ReceiptSummaryDto(r.Id, r.ReceiptNo, r.ReceiptDate, r.SupplierInvoiceNo,
                r.GrandTotal)).ToList());
    }

    public async Task<PagedResult<ReceiptListItemDto>> ListReceiptsAsync(ReceiptQuery query, CancellationToken ct)
    {
        var q = db.PurchaseReceipts.AsNoTracking();
        if (query.SupplierId is { } supplierId)
        {
            q = q.Where(r => r.SupplierId == supplierId);
        }

        if (query.MaterialId is { } materialId)
        {
            q = q.Where(r => r.Items.Any(i => i.MaterialId == materialId));
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(r => r.ReceiptDate >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(r => r.ReceiptDate < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(r => r.ReceiptNo.Contains(term) || r.Supplier.CompanyName.Contains(term) ||
                             (r.SupplierInvoiceNo != null && r.SupplierInvoiceNo.Contains(term)) ||
                             r.Items.Any(i => i.Material.Name.Contains(term) || i.LotNo.Contains(term)));
        }

        var page = await q.OrderByDescending(r => r.ReceiptDate)
            .Select(r => new
            {
                r.Id, r.ReceiptNo, r.ReceiptDate, r.SupplierId, Supplier = r.Supplier.CompanyName,
                OrderNo = r.PurchaseOrder != null ? r.PurchaseOrder.OrderNo : null, r.PurchaseOrderId, r.SupplierInvoiceNo, Count = r.Items.Count,
                r.GrandTotal, r.DueDate, Materials = r.Items.OrderBy(i => i.Id).Select(i => i.Material.Name).Take(3).ToList(),
            })
            .ToPagedAsync(query, ct);
        return new PagedResult<ReceiptListItemDto>(page.Items.Select(r => new ReceiptListItemDto(r.Id, r.ReceiptNo, r.ReceiptDate, r.SupplierId,
                r.Supplier, r.OrderNo, r.SupplierInvoiceNo, r.Count, r.GrandTotal, r.DueDate,
                string.Join(", ", r.Materials) + (r.Count > 3 ? $" +{r.Count - 3}" : ""), r.PurchaseOrderId)).ToList(),
            page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<ReceiptDetailDto> GetReceiptAsync(int id, CancellationToken ct)
    {
        var r = await db.PurchaseReceipts.AsNoTracking()
                    .Include(x => x.Supplier).Include(x => x.Warehouse).Include(x => x.PurchaseOrder)
                    .Include(x => x.Items).ThenInclude(i => i.Material)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Mal kabul", id);
        var createdBy = await db.Users.Where(u => u.Id == r.CreatedById).Select(u => u.FullName).FirstOrDefaultAsync(ct);
        return new ReceiptDetailDto(r.Id, r.ReceiptNo, r.PurchaseOrderId, r.PurchaseOrder?.OrderNo, r.SupplierId, r.Supplier.CompanyName,
            r.Warehouse.Name, r.ReceiptDate, r.SupplierInvoiceNo, r.DueDate, r.NetTotal, r.VatTotal, r.GrandTotal, r.Notes, createdBy,
            r.Items.Select(i => new ReceiptItemDto(i.Id, i.MaterialId, i.Material.Code, i.Material.Name, i.Material.Unit, i.Quantity,
                i.UnitPrice, i.VatRate, i.LineTotal, i.LotNo, i.ExpiryDate)).ToList());
    }

    public async Task<IReadOnlyList<PurchaseSuggestionDto>> SuggestionsAsync(CancellationToken ct)
    {
        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var criticalDays = await settings.GetIntAsync(SettingKeys.CriticalDaysThreshold, 14, ct);
        var since = clock.UtcNow.AddDays(-window);

        var materials = await db.Materials.AsNoTracking().Where(m => !m.IsDeleted && m.IsActive)
            .Select(m => new
            {
                m.Id, m.Code, m.Name, m.Type, m.Unit, m.MinStock, m.DefaultSupplierId,
                Supplier = m.DefaultSupplier != null ? m.DefaultSupplier.CompanyName : null, m.LastPurchasePrice,
                Stock = db.StockBalances.Where(b => b.MaterialId == m.Id).Sum(b => (decimal?)b.Quantity) ?? 0,
                Used = -(db.StockMovements.Where(x => x.MaterialId == m.Id && x.Type == StockMovementType.ProductionConsumption && x.CreatedAt >= since)
                    .Sum(x => (decimal?)x.Quantity) ?? 0),
                OnOrder = db.PurchaseOrderItems.Where(i => i.MaterialId == m.Id &&
                                                          (i.PurchaseOrder.Status == PurchaseOrderStatus.Ordered ||
                                                           i.PurchaseOrder.Status == PurchaseOrderStatus.PartiallyReceived))
                    .Sum(i => (decimal?)(i.Quantity - i.ReceivedQuantity)) ?? 0,
            })
            .ToListAsync(ct);

        var result = new List<PurchaseSuggestionDto>();
        foreach (var m in materials)
        {
            var avg = StockForecast.AverageDaily(m.Used, window);
            var cover = StockForecast.DaysOfCover(m.Stock + m.OnOrder, avg);
            var belowMin = m.Stock + m.OnOrder < m.MinStock;
            var shortCover = cover is { } c && c < criticalDays;
            if (!belowMin && !shortCover)
            {
                continue;
            }

            // Öneri: 30 günlük tüketim + minimum stok − (mevcut + yoldaki)
            var target = avg * 30 + m.MinStock;
            var suggested = Math.Max(0, target - m.Stock - m.OnOrder);
            if (suggested <= 0)
            {
                suggested = Math.Max(0, m.MinStock * 2 - m.Stock - m.OnOrder);
            }

            suggested = m.Unit == UnitOfMeasure.Piece ? Math.Ceiling(suggested / 50) * 50 : Math.Ceiling(suggested);
            var reason = belowMin
                ? $"Minimum stoğun altında ({m.Stock:0.##}/{m.MinStock:0.##})"
                : $"Tahmini {cover:0} günlük stok kaldı (geçmiş tüketim hızına göre)";
            result.Add(new PurchaseSuggestionDto(m.Id, m.Code, m.Name, m.Type, m.Unit, m.Stock, m.MinStock, avg > 0 ? avg : null, cover,
                suggested, m.DefaultSupplierId, m.Supplier, m.LastPurchasePrice, reason));
        }

        return result.OrderBy(r => r.DaysOfCover ?? 0).ThenBy(r => r.Name).ToList();
    }
}
