using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

/// <summary>
/// Satış iadesi. Sağlam ürün satıldığı lota geri alınır (stok + maliyet geri döner); hasarlı ürün stoğa girmez
/// (maliyeti zarar olarak kalır). Para iadesi nakit/kart/havale ile veya cariye alacak olarak yapılır.
/// </summary>
public sealed class ReturnService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    InventoryEngine inventory,
    WarehouseResolver warehouses,
    Intermediaries.IntermediaryStockService intermediaryStock,
    AccountLedger accounts,
    CashLedger cash,
    ReceivableAllocator allocator,
    SettingsReader settings,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    public const string SourceType = "Return";

    public async Task<ReturnDetailDto> CreateAsync(ReturnInput input, CancellationToken ct)
    {
        user.Require(Permissions.ReturnsManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var sale = await db.Sales
                           .Include(s => s.Customer)
                           .Include(s => s.Items).ThenInclude(i => i.Lots).ThenInclude(l => l.StockLot)
                           .Include(s => s.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
                           .FirstOrDefaultAsync(s => s.Id == input.SaleId, token)
                       ?? throw NotFoundException.For("Satış", input.SaleId);

            if (sale.Status is SaleStatus.Cancelled or SaleStatus.Returned)
            {
                throw new BusinessRuleException("Bu satış iptal edilmiş veya tamamen iade alınmış.");
            }

            if (input.RefundMethod == PaymentMethod.OnAccount && sale.CustomerId is null)
            {
                throw new BusinessRuleException("Cari alacak iadesi için satışta müşteri olmalı. Nakit veya kart iadesi seçin.");
            }

            if (input.RefundMethod != PaymentMethod.OnAccount && sale.RemainingAmount > 0)
            {
                throw new BusinessRuleException(
                    $"Satışın {Labels.Money(sale.RemainingAmount)} ödenmemiş bakiyesi var. İadeyi 'cari alacak' olarak yapın; borçtan düşülür.");
            }

            // Aracıya yapılmış satıştan iade: iade edilen miktar aracının elinde olmalı.
            await intermediaryStock.EnsureCanTakeBackAsync(sale.CustomerId,
                input.Lines.Select(l => (sale.Items.FirstOrDefault(i => i.Id == l.SaleItemId)?.ProductVariantId ?? 0, l.Quantity)), token);

            var ret = new Return
            {
                ReturnNo = await numbers.NextAsync(DocumentPrefixes.Return, token),
                SaleId = sale.Id,
                CustomerId = sale.CustomerId,
                WarehouseId = await warehouses.CentralAsync(token),
                ReturnDate = clock.UtcNow,
                Reason = input.Reason.Trim(),
                RefundMethod = input.RefundMethod,
                Notes = input.Notes?.Trim(),
            };
            db.Returns.Add(ret);
            await db.SaveChangesAsync(token);

            foreach (var line in input.Lines.GroupBy(l => (l.SaleItemId, l.Condition))
                         .Select(g => new ReturnLineInput(g.Key.SaleItemId, g.Sum(x => x.Quantity), g.Key.Condition)))
            {
                var item = sale.Items.FirstOrDefault(i => i.Id == line.SaleItemId)
                           ?? throw new BusinessRuleException("İade satırı bu satışa ait değil.");
                var returnable = item.Quantity - item.ReturnedQuantity;
                if (line.Quantity > returnable)
                {
                    throw new BusinessRuleException(
                        $"{item.ProductVariant.Product.Name} {item.ProductVariant.Name}: en fazla {returnable:0.##} adet iade alınabilir.");
                }

                var ratio = line.Quantity / item.Quantity;
                var total = Money.Round(item.LineTotal * ratio);
                var net = Money.Round(item.NetAmount * ratio);
                var vat = total - net;

                // Lotlara geri dağıt (son düşülen lottan başlayarak).
                var remaining = line.Quantity;
                decimal cost = 0;
                foreach (var lot in item.Lots.OrderByDescending(l => l.Id))
                {
                    if (remaining <= 0)
                    {
                        break;
                    }

                    var take = Math.Min(remaining, lot.Quantity - lot.ReturnedQuantity);
                    if (take <= 0)
                    {
                        continue;
                    }

                    lot.ReturnedQuantity += take;
                    remaining -= take;
                    cost += Money.Round(take * lot.UnitCost);

                    if (line.Condition == ReturnCondition.Resellable)
                    {
                        await inventory.ReceiveAsync(new StockEntry(StockItemRef.Variant(item.ProductVariantId), lot.StockLot.WarehouseId,
                            take, lot.UnitCost, StockMovementType.SaleReturn, SourceType, ret.Id, ret.ReturnNo,
                            Note: $"{sale.SaleNo} iadesi — {ret.Reason}", ExistingLotId: lot.StockLotId), token);
                    }
                }

                item.ReturnedQuantity += line.Quantity;
                if (line.Condition == ReturnCondition.Resellable)
                {
                    ret.RestockedCost += cost;
                }
                else
                {
                    ret.DamagedCost += cost;
                }

                ret.Items.Add(new ReturnItem
                {
                    SaleItemId = item.Id,
                    ProductVariantId = item.ProductVariantId,
                    Quantity = line.Quantity,
                    Condition = line.Condition,
                    NetAmount = net,
                    VatAmount = vat,
                    LineTotal = total,
                    UnitCost = line.Quantity == 0 ? 0 : Money.RoundCost(cost / line.Quantity),
                });
            }

            ret.NetTotal = ret.Items.Sum(i => i.NetAmount);
            ret.VatTotal = ret.Items.Sum(i => i.VatAmount);
            ret.GrandTotal = ret.Items.Sum(i => i.LineTotal);

            sale.ReturnedAmount += ret.GrandTotal;
            sale.ReturnedNetAmount += ret.NetTotal;
            sale.ReturnedCost += ret.RestockedCost;
            sale.Status = sale.Items.All(i => i.ReturnedQuantity >= i.Quantity) ? SaleStatus.Returned : SaleStatus.PartiallyReturned;

            // ---- Para iadesi ----
            if (sale.CustomerId is { } customerId)
            {
                var account = await accounts.GetOrCreateCustomerAccountAsync(customerId, token);
                accounts.Post(account, new LedgerPosting(AccountTransactionType.SaleReturn, 0, ret.GrandTotal,
                    $"İade {ret.ReturnNo} ({sale.SaleNo})", ret.ReturnNo, nameof(Return), ret.Id));

                if (input.RefundMethod != PaymentMethod.OnAccount)
                {
                    accounts.Post(account, new LedgerPosting(AccountTransactionType.Refund, ret.GrandTotal, 0,
                        $"İade ödemesi {ret.ReturnNo} ({Labels.PaymentMethod(input.RefundMethod)})", ret.ReturnNo, nameof(Return), ret.Id));
                }
            }

            if (input.RefundMethod == PaymentMethod.OnAccount)
            {
                // İade alacak dekontu: açık satışları (önce bu satışı) kapatmak için dağıtılır.
                db.Payments.Add(new Payment
                {
                    PaymentNo = await numbers.NextAsync(DocumentPrefixes.CreditNote, token),
                    Direction = PaymentDirection.Incoming,
                    CustomerId = sale.CustomerId,
                    Amount = ret.GrandTotal,
                    UnallocatedAmount = ret.GrandTotal,
                    Method = PaymentMethod.OnAccount,
                    PaymentDate = clock.UtcNow,
                    Description = $"İade alacağı {ret.ReturnNo} ({sale.SaleNo})",
                    IsCreditNote = true,
                    WholesaleOrderId = sale.WholesaleOrderId,
                });
                await db.SaveChangesAsync(token);
                await allocator.AllocateAsync(sale.CustomerId!.Value, token, sale.Id);
            }
            else
            {
                var cashAccountId = await cash.ResolveDefaultAccountAsync(input.RefundMethod, settings, token);
                ret.CashAccountId = cashAccountId;
                await cash.PostAsync(cashAccountId, -ret.GrandTotal, CashTransactionCategory.Refund,
                    $"İade {ret.ReturnNo} ({sale.SaleNo})", ret.ReturnNo, nameof(Return), ret.Id, token);

                // Karta iade: program kartı geri ödeyemez; banka POS cihazından yapılacak iade "iade bekliyor" olarak izlenir.
                if (input.RefundMethod == PaymentMethod.Card && ret.GrandTotal > 0)
                {
                    db.CardPaymentTransactions.Add(new CardPaymentTransaction
                    {
                        Mode = CardPaymentMode.Manual,
                        Status = CardPaymentStatus.RefundPending,
                        Amount = ret.GrandTotal,
                        Provider = "Banka POS cihazı",
                        SaleId = sale.Id,
                        Message = $"İade {ret.ReturnNo}: kart iadesi banka POS cihazından yapılmalı.",
                    });
                }
            }

            audit.Record($"{ret.ReturnNo} iadesi alındı: {sale.SaleNo}, {Labels.Money(ret.GrandTotal)} ({Labels.PaymentMethod(input.RefundMethod)}).",
                nameof(Return), ret.Id.ToString());
            await db.SaveChangesAsync(token);
            return ret.Id;
        }, ct);

        return await GetAsync(id, ct);
    }

    public async Task<ReturnDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var r = await db.Returns.AsNoTracking()
                    .Include(x => x.Sale).Include(x => x.Customer).Include(x => x.Warehouse).Include(x => x.CashAccount)
                    .Include(x => x.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
                    .FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("İade", id);
        var createdBy = await db.Users.Where(u => u.Id == r.CreatedById).Select(u => u.FullName).FirstOrDefaultAsync(ct);
        return new ReturnDetailDto(r.Id, r.ReturnNo, r.SaleId, r.Sale.SaleNo, r.Sale.Channel, r.CustomerId,
            r.Customer?.DisplayName ?? "Genel Müşteri", r.Warehouse.Name, r.ReturnDate, r.Reason, r.RefundMethod, r.CashAccount?.Name,
            r.NetTotal, r.VatTotal, r.GrandTotal, user.Cost(r.RestockedCost), user.Cost(r.DamagedCost), r.Notes, createdBy,
            r.Items.Select(i => new ReturnItemDto(i.Id, i.SaleItemId, i.ProductVariantId,
                $"{i.ProductVariant.Product.Name} {i.ProductVariant.Name}", i.Quantity, i.Condition, i.NetAmount, i.VatAmount, i.LineTotal,
                user.Cost(i.UnitCost))).ToList());
    }

    public async Task<PagedResult<ReturnListItemDto>> ListAsync(ReturnQuery query, CancellationToken ct)
    {
        var q = db.Returns.AsNoTracking();
        if (query.Channel is { } channel)
        {
            q = q.Where(r => r.Sale.Channel == channel);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(r => r.ReturnDate >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(r => r.ReturnDate < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(r => r.ReturnNo.Contains(term) || r.Sale.SaleNo.Contains(term) || r.Reason.Contains(term) ||
                             (r.Customer != null && r.Customer.CompanyName != null && r.Customer.CompanyName.Contains(term)));
        }

        return await q.OrderByDescending(r => r.ReturnDate)
            .Select(r => new ReturnListItemDto(r.Id, r.ReturnNo, r.ReturnDate, r.SaleId, r.Sale.SaleNo, r.Sale.Channel,
                r.Customer != null ? r.Customer.CompanyName ?? r.Customer.FirstName + " " + r.Customer.LastName : "Genel Müşteri",
                r.Items.Sum(i => i.Quantity), r.GrandTotal, r.RefundMethod, r.Reason,
                db.Users.Where(u => u.Id == r.CreatedById).Select(u => u.FullName).FirstOrDefault()))
            .ToPagedAsync(query, ct);
    }
}
