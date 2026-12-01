using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

/// <summary>
/// Perakende POS satışı. Tek işlemde: fiyatlandırma → stok düşümü (FEFO) → satış belgesi → ödemeler (kasa/POS/banka)
/// → varsa müşteri carisi. Bölünmüş ödeme ve nakitte para üstü desteklenir; "Açık hesap" kısmı müşteri carisine borç yazılır.
/// </summary>
public sealed class PosService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    WarehouseResolver warehouses,
    PricingService pricing,
    SaleComposer composer,
    AccountLedger accounts,
    CashLedger cash,
    ReceivableAllocator allocator,
    SettingsReader settings,
    IDocumentNumberService numbers,
    SalesService sales,
    CardPaymentService cards,
    IAuditTrail audit)
{
    /// <summary>Sepetteki ürünlerin, seçili müşteriye göre uygulanacak perakende fiyatları (satışta aynı kural kullanılır).</summary>
    public async Task<IReadOnlyList<PosPriceDto>> PricesAsync(PosPriceRequest request, CancellationToken ct)
    {
        user.Require(Permissions.PosUse);
        var ids = request.VariantIds.Distinct().Take(500).ToList();
        if (ids.Count == 0)
        {
            return [];
        }

        var prices = await pricing.RetailPricesAsync(request.CustomerId, ids, ct);
        return prices.Select(p => new PosPriceDto(p.Key, p.Value.Price, p.Value.Source)).ToList();
    }

    public async Task<PosSaleResult> CreateSaleAsync(PosSaleInput input, CancellationToken ct)
    {
        user.Require(Permissions.PosUse);

        if (!string.IsNullOrWhiteSpace(input.ClientRequestId))
        {
            var existing = await db.Sales.Where(s => s.ClientRequestId == input.ClientRequestId).Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
            if (existing is { } existingId)
            {
                return new PosSaleResult(await sales.GetAsync(existingId, ct), 0);
            }
        }

        var (saleId, change) = await db.ExecuteInTransactionAsync(async token =>
        {
            var warehouseId = await warehouses.ResolveAsync(input.WarehouseId, WarehouseRole.Pos, token);
            var customer = input.CustomerId is { } cid
                ? await db.Customers.Include(c => c.Account).FirstOrDefaultAsync(c => c.Id == cid && !c.IsDeleted, token)
                  ?? throw NotFoundException.For("Müşteri", cid)
                : null;

            var variantIds = input.Lines.Select(l => l.ProductVariantId).Distinct().ToList();
            var variants = await db.ProductVariants.Include(v => v.Product)
                .Where(v => variantIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id, token);
            var prices = await pricing.RetailPricesAsync(customer?.Id, variantIds, token);
            var canOverride = user.HasPermission(Permissions.PriceOverride);
            var overrides = new List<string>();

            var lines = input.Lines.Select(l =>
            {
                if (!variants.TryGetValue(l.ProductVariantId, out var v) || v.IsDeleted)
                {
                    throw NotFoundException.For("Ürün", l.ProductVariantId);
                }

                if (!v.IsActive || !v.Product.IsActive)
                {
                    throw new BusinessRuleException($"{v.Product.Name} {v.Name} satışa kapalı (pasif).");
                }

                var (listPrice, source) = prices[v.Id];
                var price = listPrice;
                if (l.UnitPrice is { } requested && requested != listPrice)
                {
                    if (!canOverride)
                    {
                        throw new BusinessRuleException("Fiyatı değiştirme yetkiniz yok. İndirim alanını kullanın.", "price_override");
                    }

                    if (requested < 0)
                    {
                        throw new BusinessRuleException("Satış fiyatı negatif olamaz.");
                    }

                    price = requested;
                    source = "Elle girilen fiyat";
                    overrides.Add($"{v.Product.Name} {v.Name}: {Labels.Money(listPrice)} → {Labels.Money(requested)}");
                }

                return new ComposedLine(v.Id, l.Quantity, price, l.DiscountPercent, v.VatRate, l.IsGift, source, ReferencePrice: listPrice);
            }).ToList();

            var sale = new Sale
            {
                SaleNo = await numbers.NextAsync(DocumentPrefixes.RetailSale, token),
                Channel = SaleChannel.Retail,
                Status = SaleStatus.Completed,
                SaleDate = clock.UtcNow,
                CustomerId = customer?.Id,
                Customer = customer,
                WarehouseId = warehouseId,
                PricesIncludeVat = true,
                Notes = input.Notes?.Trim(),
                ClientRequestId = string.IsNullOrWhiteSpace(input.ClientRequestId) ? null : input.ClientRequestId,
            };
            db.Sales.Add(sale);
            await db.SaveChangesAsync(token);

            await composer.ComposeAsync(sale, lines, input.CartDiscountAmount, input.CartDiscountPercent, token);

            // Elle değiştirilen fiyatlar: kim (kayıttaki kullanıcı), ne zaman (kayıt saati), referans → gerçek fiyat.
            if (overrides.Count > 0)
            {
                audit.Record($"{sale.SaleNo} satışında fiyat değiştirildi: {string.Join("; ", overrides)}", nameof(Sale), sale.Id.ToString());
            }

            // ---- Ödemeler ----
            var total = sale.GrandTotal;
            var onAccount = Money.Round(input.Payments.Where(p => p.Method == PaymentMethod.OnAccount).Sum(p => p.Amount));
            var cashTendered = Money.Round(input.Payments.Where(p => p.Method == PaymentMethod.Cash).Sum(p => p.Amount));
            var otherPaid = Money.Round(input.Payments.Where(p => p.Method is not (PaymentMethod.Cash or PaymentMethod.OnAccount)).Sum(p => p.Amount));
            var paid = onAccount + cashTendered + otherPaid;

            if (paid < total)
            {
                throw new BusinessRuleException($"Ödeme eksik: {Labels.Money(total - paid)} daha alınmalı.", "payment_short");
            }

            var changeAmount = paid - total;
            if (changeAmount > cashTendered)
            {
                throw new BusinessRuleException("Kart, havale ve açık hesap toplamı satış tutarını aşamaz. Para üstü yalnızca nakitten verilir.",
                    "payment_over");
            }

            if (onAccount > 0)
            {
                if (customer is null)
                {
                    throw new BusinessRuleException("Açık hesap (veresiye) satış için müşteri seçilmelidir.", "customer_required");
                }

                var balance = customer.Account?.Balance ?? 0;
                if (customer.CreditLimit > 0 && balance + onAccount > customer.CreditLimit)
                {
                    throw new BusinessRuleException(
                        $"Müşterinin risk limiti aşılıyor. Limit: {Labels.Money(customer.CreditLimit)}, mevcut borç: {Labels.Money(balance)}.",
                        "credit_limit");
                }

                sale.DueDate = clock.Today.AddDays(customer.PaymentTermDays);
            }

            // Kart: onaylı terminal işlemi ya da kasiyerin "cihazda onaylandı" işareti olmadan satış tamamlanmaz.
            await cards.AttachToSaleAsync(sale, input.Payments, token);

            var cashNet = cashTendered - changeAmount;
            foreach (var (method, amount, reference) in input.Payments
                         .GroupBy(p => p.Method)
                         .Select(g => (g.Key, g.Key == PaymentMethod.Cash ? cashNet : Money.Round(g.Sum(p => p.Amount)),
                             g.Select(p => p.Reference).FirstOrDefault(r => !string.IsNullOrWhiteSpace(r))))
                         .Where(p => p.Item2 > 0))
            {
                int? cashAccountId = null;
                if (method != PaymentMethod.OnAccount)
                {
                    cashAccountId = await cash.ResolveDefaultAccountAsync(method, settings, token);
                    await cash.PostAsync(cashAccountId.Value, amount, CashTransactionCategory.RetailSale,
                        $"Perakende satış {sale.SaleNo} ({Labels.PaymentMethod(method)})", sale.SaleNo, nameof(Sale), sale.Id, token);
                }

                sale.Payments.Add(new SalePayment { Method = method, Amount = amount, CashAccountId = cashAccountId, Reference = reference });
            }

            sale.PaidAmount = total - onAccount;

            // ---- Müşteri carisi (müşteri seçildiyse tam ekstre: satış borcu + anında ödeme alacağı) ----
            if (customer is not null)
            {
                var account = await accounts.GetOrCreateCustomerAccountAsync(customer.Id, token);
                accounts.Post(account, new LedgerPosting(AccountTransactionType.Sale, total, 0,
                    $"Perakende satış {sale.SaleNo}", sale.SaleNo, nameof(Sale), sale.Id, sale.DueDate));
                if (sale.PaidAmount > 0)
                {
                    accounts.Post(account, new LedgerPosting(AccountTransactionType.Collection, 0, sale.PaidAmount,
                        $"POS ödemesi {sale.SaleNo}", sale.SaleNo, nameof(Sale), sale.Id));
                }
            }

            await db.SaveChangesAsync(token);

            // Müşterinin önceden verdiği avans/iade alacağı varsa açık kalan kısma otomatik mahsup edilir.
            if (customer is not null && onAccount > 0)
            {
                await allocator.AllocateAsync(customer.Id, token, sale.Id);
            }

            return (sale.Id, changeAmount);
        }, ct);

        return new PosSaleResult(await sales.GetAsync(saleId, ct), change);
    }
}
