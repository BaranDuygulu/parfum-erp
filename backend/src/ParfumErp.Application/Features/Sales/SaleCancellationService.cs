using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

public sealed record CancelSaleInput(string Reason);

public sealed class CancelSaleInputValidator : AbstractValidator<CancelSaleInput>
{
    public CancelSaleInputValidator() =>
        RuleFor(x => x.Reason).NotEmpty().WithMessage("İptal gerekçesi yazın.").MinimumLength(3).WithMessage("İptal gerekçesi en az 3 karakter olmalı.")
            .MaximumLength(300);
}

/// <summary>
/// Tamamlanmış perakende satışın iptali. Satış silinmez; durumu "İptal" olur ve her etkisi ters kayıtla geri alınır:
/// stok satıldığı lota döner, kasa/POS/banka hareketleri eksi kayıtla geri çekilir, müşteri carisi kapatılır.
/// İade alınmış ya da sonradan tahsilat dağıtılmış satış iptal edilemez (iade ekranı kullanılır).
/// Kartla ödenen kısmın kart iadesini POS cihazından ayrıca yapmak gerekir; program bunu yapamaz ve ekranda uyarır.
/// </summary>
public sealed class SaleCancellationService(
    IAppDbContext db,
    ICurrentUser user,
    InventoryEngine inventory,
    AccountLedger accounts,
    CashLedger cash,
    IAuditTrail audit,
    SalesService sales,
    CardPaymentService cards,
    Intermediaries.IntermediaryStockService intermediaryStock)
{
    public const string SourceType = "SaleCancellation";

    public async Task<SaleDetailDto> CancelAsync(int saleId, CancelSaleInput input, CancellationToken ct)
    {
        user.Require(Permissions.SalesCancel);
        var reason = input.Reason.Trim();

        await db.ExecuteInTransactionAsync(async token =>
        {
            var sale = await db.Sales
                           .Include(s => s.Items).ThenInclude(i => i.Lots).ThenInclude(l => l.StockLot)
                           .Include(s => s.Payments)
                           .FirstOrDefaultAsync(s => s.Id == saleId, token)
                       ?? throw NotFoundException.For("Satış", saleId);

            if (sale.Status == SaleStatus.Cancelled)
            {
                throw new BusinessRuleException("Bu satış zaten iptal edilmiş.", "already_cancelled");
            }

            // Perakende satışlar ve aracıya yapılan satışlar (siparişsiz) iptal edilebilir; toptan sipariş sevkiyatı için iade alınır.
            var intermediaryId = await intermediaryStock.IntermediaryIdForCustomerAsync(sale.CustomerId, token);
            if (sale.Channel != SaleChannel.Retail && !(intermediaryId is not null && sale.WholesaleOrderId is null))
            {
                throw new BusinessRuleException("Yalnız perakende (POS) satışları ve aracıya satışlar iptal edilebilir. Toptan sevkiyat için iade alın.", "cancel_not_allowed");
            }

            // Aracıya satışta: ürünler hâlâ aracının elinde olmalı (aracının kendi müşterisine sattığı ürün geri alınamaz).
            await intermediaryStock.EnsureCanTakeBackAsync(sale.CustomerId, sale.Items.Select(i => (i.ProductVariantId, i.Quantity)), token);

            if (sale.Status != SaleStatus.Completed || sale.ReturnedAmount > 0)
            {
                throw new BusinessRuleException("İade alınmış satış iptal edilemez. Kalan ürünler için iade ekranını kullanın.", "cancel_not_allowed");
            }

            if (await db.PaymentAllocations.AnyAsync(a => a.SaleId == sale.Id, token))
            {
                throw new BusinessRuleException(
                    "Bu satışa sonradan tahsilat dağıtılmış. İptal yerine iade alın; tahsilat cari üzerinden düzeltilir.", "cancel_not_allowed");
            }

            // 1) Stok: satıldığı lotlara, aynı maliyetle geri döner.
            foreach (var item in sale.Items)
            {
                foreach (var lot in item.Lots)
                {
                    await inventory.ReceiveAsync(new StockEntry(StockItemRef.Variant(item.ProductVariantId), lot.StockLot.WarehouseId,
                        lot.Quantity, lot.UnitCost, StockMovementType.SaleReturn, SourceType, sale.Id, sale.SaleNo,
                        Note: $"{sale.SaleNo} satış iptali — {reason}", ExistingLotId: lot.StockLotId), token);
                }
            }

            // 2) Para: kasa / POS / banka hareketleri eksi kayıtla geri alınır.
            foreach (var payment in sale.Payments.Where(p => p.CashAccountId is not null && p.Amount > 0))
            {
                await cash.PostAsync(payment.CashAccountId!.Value, -payment.Amount, CashTransactionCategory.Refund,
                    $"Satış iptali {sale.SaleNo} ({Labels.PaymentMethod(payment.Method)})", sale.SaleNo, SourceType, sale.Id, token);
            }

            // 3) Cari: satış borcu kapatılır; anında alınan ödeme müşteriye geri verilmiş sayılır.
            if (sale.CustomerId is { } customerId)
            {
                var account = await accounts.GetOrCreateCustomerAccountAsync(customerId, token);
                accounts.Post(account, new LedgerPosting(AccountTransactionType.SaleReturn, 0, sale.GrandTotal,
                    $"Satış iptali {sale.SaleNo}", sale.SaleNo, SourceType, sale.Id));
                if (sale.PaidAmount > 0)
                {
                    accounts.Post(account, new LedgerPosting(AccountTransactionType.Refund, sale.PaidAmount, 0,
                        $"Satış iptali ödeme iadesi {sale.SaleNo}", sale.SaleNo, SourceType, sale.Id));
                }
            }

            // 4) Kart: bağlı kart işlemleri "iade bekliyor" olur (iade banka POS cihazından yapılıp Kart İşlemleri ekranında işaretlenir).
            await cards.OnSaleCancelledAsync(sale.Id, token);

            sale.Status = SaleStatus.Cancelled;
            sale.Notes = string.IsNullOrWhiteSpace(sale.Notes) ? $"İptal: {reason}" : $"{sale.Notes}\nİptal: {reason}";
            audit.Record($"{sale.SaleNo} satışı iptal edildi ({Labels.Money(sale.GrandTotal)}). Gerekçe: {reason}", nameof(Sale), sale.Id.ToString());
            await db.SaveChangesAsync(token);
            return sale.Id;
        }, ct);

        return await sales.GetAsync(saleId, ct);
    }
}
