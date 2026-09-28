using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Finance;

public sealed record AllocationInput(int SaleId, decimal Amount);

public sealed record CollectionInput(
    int CustomerId,
    decimal Amount,
    PaymentMethod Method,
    int? CashAccountId,
    DateOnly? PaymentDate,
    string? Description,
    int? WholesaleOrderId,
    IReadOnlyList<AllocationInput>? Allocations);

public sealed record SupplierPaymentInput(
    int SupplierId,
    decimal Amount,
    PaymentMethod Method,
    int? CashAccountId,
    DateOnly? PaymentDate,
    string? Description);

public sealed record PaymentListItemDto(
    int Id,
    string PaymentNo,
    PaymentDirection Direction,
    int PartyId,
    string PartyName,
    decimal Amount,
    PaymentMethod Method,
    string? CashAccountName,
    DateTime PaymentDate,
    string? Description,
    string? OrderNo,
    decimal Allocated,
    decimal Unallocated,
    bool IsCreditNote,
    bool IsCancelled,
    string? CreatedBy);

public sealed record PaymentAllocationDto(int SaleId, string SaleNo, DateTime SaleDate, DateOnly? DueDate, decimal Amount);

public sealed record PaymentDetailDto(PaymentListItemDto Payment, decimal PartyBalance, IReadOnlyList<PaymentAllocationDto> Allocations);

public sealed class PaymentQuery : PageQuery
{
    public PaymentDirection? Direction { get; set; }
    public int? CustomerId { get; set; }
    public int? SupplierId { get; set; }
    public PaymentMethod? Method { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
    public bool IncludeCreditNotes { get; set; }
    public bool IncludeCancelled { get; set; } = true;
}

public sealed class CollectionInputValidator : AbstractValidator<CollectionInput>
{
    public CollectionInputValidator()
    {
        RuleFor(x => x.CustomerId).GreaterThan(0).WithMessage("Müşteri seçilmeli.");
        RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Tutar sıfırdan büyük olmalı.").LessThan(100_000_000);
        RuleFor(x => x.Method).NotEqual(PaymentMethod.OnAccount).WithMessage("Tahsilat yöntemi seçilmeli.");
        RuleFor(x => x.Description).MaximumLength(500);
        RuleForEach(x => x.Allocations).ChildRules(a =>
            a.RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Dağıtım tutarı sıfırdan büyük olmalı."));
    }
}

public sealed class SupplierPaymentInputValidator : AbstractValidator<SupplierPaymentInput>
{
    public SupplierPaymentInputValidator()
    {
        RuleFor(x => x.SupplierId).GreaterThan(0).WithMessage("Tedarikçi seçilmeli.");
        RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Tutar sıfırdan büyük olmalı.").LessThan(100_000_000);
        RuleFor(x => x.Method).NotEqual(PaymentMethod.OnAccount).WithMessage("Ödeme yöntemi seçilmeli.");
        RuleFor(x => x.Description).MaximumLength(500);
    }
}

/// <summary>
/// Tahsilat (müşteriden) ve ödeme (tedarikçiye). Tahsilat: kasaya/bankaya girer, cariden düşer ve açık satış
/// belgelerine dağıtılır (seçilen belgeler, yoksa sipariş, yoksa vadesi en eski). Hatalı kayıt iptal edilebilir (geri alma).
/// </summary>
public sealed class PaymentService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    AccountLedger accounts,
    CashLedger cash,
    ReceivableAllocator allocator,
    SettingsReader settings,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    public async Task<PaymentDetailDto> CollectAsync(CollectionInput input, CancellationToken ct)
    {
        user.Require(Permissions.PaymentsManage);
        var id = await db.ExecuteInTransactionAsync(token => CollectInternalAsync(input, token), ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Başka bir işlemin (hızlı toptan satış) transaction'ı içinde tahsilat.</summary>
    public async Task<int> CollectInternalAsync(CollectionInput input, CancellationToken ct)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.Id == input.CustomerId && !c.IsDeleted, ct)
                       ?? throw NotFoundException.For("Müşteri", input.CustomerId);
        var amount = Money.Round(input.Amount);
        var cashAccountId = input.CashAccountId ?? await cash.ResolveDefaultAccountAsync(input.Method, settings, ct);
        var date = ResolveDate(input.PaymentDate);

        var payment = new Payment
        {
            PaymentNo = await numbers.NextAsync(DocumentPrefixes.Collection, ct),
            Direction = PaymentDirection.Incoming,
            CustomerId = customer.Id,
            Amount = amount,
            UnallocatedAmount = amount,
            Method = input.Method,
            CashAccountId = cashAccountId,
            PaymentDate = date,
            Description = input.Description?.Trim(),
            WholesaleOrderId = input.WholesaleOrderId,
        };
        db.Payments.Add(payment);
        await db.SaveChangesAsync(ct);

        await cash.PostAsync(cashAccountId, amount, CashTransactionCategory.Collection,
            $"Tahsilat {payment.PaymentNo} — {customer.DisplayName}", payment.PaymentNo, nameof(Payment), payment.Id, ct, date: date);
        var account = await accounts.GetOrCreateCustomerAccountAsync(customer.Id, ct);
        accounts.Post(account, new LedgerPosting(AccountTransactionType.Collection, 0, amount,
            $"Tahsilat ({Labels.PaymentMethod(input.Method)}){(string.IsNullOrWhiteSpace(input.Description) ? "" : " — " + input.Description.Trim())}",
            payment.PaymentNo, nameof(Payment), payment.Id, Date: date));

        // Kullanıcının seçtiği belgelere dağıtım
        if (input.Allocations is { Count: > 0 })
        {
            var saleIds = input.Allocations.Select(a => a.SaleId).ToList();
            var sales = await db.Sales.Where(s => saleIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);
            foreach (var a in input.Allocations)
            {
                if (!sales.TryGetValue(a.SaleId, out var sale) || sale.CustomerId != customer.Id)
                {
                    throw new BusinessRuleException("Seçilen belge bu müşteriye ait değil.");
                }

                var allocate = Math.Min(Money.Round(a.Amount), Math.Min(sale.GrandTotal - sale.PaidAmount, payment.UnallocatedAmount));
                if (allocate <= 0)
                {
                    continue;
                }

                sale.PaidAmount += allocate;
                payment.UnallocatedAmount -= allocate;
                payment.Allocations.Add(new PaymentAllocation { SaleId = sale.Id, Amount = allocate, CreatedAt = clock.UtcNow });
            }
        }

        await db.SaveChangesAsync(ct);
        await allocator.AllocateAsync(customer.Id, ct);
        return payment.Id;
    }

    public async Task<PaymentDetailDto> PaySupplierAsync(SupplierPaymentInput input, CancellationToken ct)
    {
        user.Require(Permissions.PaymentsManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var supplier = await db.Suppliers.FirstOrDefaultAsync(s => s.Id == input.SupplierId && !s.IsDeleted, token)
                           ?? throw NotFoundException.For("Tedarikçi", input.SupplierId);
            var amount = Money.Round(input.Amount);
            var cashAccountId = input.CashAccountId ?? await cash.ResolveDefaultAccountAsync(input.Method, settings, token);
            var date = ResolveDate(input.PaymentDate);

            var payment = new Payment
            {
                PaymentNo = await numbers.NextAsync(DocumentPrefixes.SupplierPayment, token),
                Direction = PaymentDirection.Outgoing,
                SupplierId = supplier.Id,
                Amount = amount,
                Method = input.Method,
                CashAccountId = cashAccountId,
                PaymentDate = date,
                Description = input.Description?.Trim(),
            };
            db.Payments.Add(payment);
            await db.SaveChangesAsync(token);

            await cash.PostAsync(cashAccountId, -amount, CashTransactionCategory.SupplierPayment,
                $"Ödeme {payment.PaymentNo} — {supplier.CompanyName}", payment.PaymentNo, nameof(Payment), payment.Id, token,
                date: date, preventNegativeCash: true);
            var account = await accounts.GetOrCreateSupplierAccountAsync(supplier.Id, token);
            accounts.Post(account, new LedgerPosting(AccountTransactionType.SupplierPayment, amount, 0,
                $"Ödeme ({Labels.PaymentMethod(input.Method)}){(string.IsNullOrWhiteSpace(input.Description) ? "" : " — " + input.Description.Trim())}",
                payment.PaymentNo, nameof(Payment), payment.Id, Date: date));

            await db.SaveChangesAsync(token);
            return payment.Id;
        }, ct);

        return await GetAsync(id, ct);
    }

    /// <summary>Hatalı tahsilat/ödemeyi geri alır: dağıtımlar çözülür, kasa ve cari ters kayıtla düzeltilir.</summary>
    public async Task<PaymentDetailDto> CancelAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.PaymentsManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            var payment = await db.Payments.Include(p => p.Allocations).ThenInclude(a => a.Sale)
                              .Include(p => p.Customer).Include(p => p.Supplier)
                              .FirstOrDefaultAsync(p => p.Id == id, token)
                          ?? throw NotFoundException.For("Ödeme", id);
            if (payment.IsCancelled)
            {
                throw new BusinessRuleException("Bu kayıt zaten iptal edilmiş.");
            }

            if (payment.IsCreditNote)
            {
                throw new BusinessRuleException("İade alacak dekontu iptal edilemez; iade belgesine bağlıdır.");
            }

            foreach (var allocation in payment.Allocations.ToList())
            {
                allocation.Sale.PaidAmount -= allocation.Amount;
                db.PaymentAllocations.Remove(allocation);
            }

            payment.IsCancelled = true;
            payment.CancelledAt = clock.UtcNow;
            payment.UnallocatedAmount = 0;

            if (payment.Direction == PaymentDirection.Incoming)
            {
                await cash.PostAsync(payment.CashAccountId!.Value, -payment.Amount, CashTransactionCategory.Collection,
                    $"Tahsilat iptali {payment.PaymentNo}", payment.PaymentNo, nameof(Payment), payment.Id, token);
                var account = await accounts.GetOrCreateCustomerAccountAsync(payment.CustomerId!.Value, token);
                accounts.Post(account, new LedgerPosting(AccountTransactionType.Adjustment, payment.Amount, 0,
                    $"Tahsilat iptali {payment.PaymentNo}", payment.PaymentNo, nameof(Payment), payment.Id));
            }
            else
            {
                await cash.PostAsync(payment.CashAccountId!.Value, payment.Amount, CashTransactionCategory.SupplierPayment,
                    $"Ödeme iptali {payment.PaymentNo}", payment.PaymentNo, nameof(Payment), payment.Id, token);
                var account = await accounts.GetOrCreateSupplierAccountAsync(payment.SupplierId!.Value, token);
                accounts.Post(account, new LedgerPosting(AccountTransactionType.Adjustment, 0, payment.Amount,
                    $"Ödeme iptali {payment.PaymentNo}", payment.PaymentNo, nameof(Payment), payment.Id));
            }

            audit.Record($"{payment.PaymentNo} iptal edildi ({Labels.Money(payment.Amount)}, " +
                         $"{payment.Customer?.DisplayName ?? payment.Supplier?.CompanyName}).", nameof(Payment), payment.Id.ToString());
            await db.SaveChangesAsync(token);

            if (payment.CustomerId is { } customerId)
            {
                await allocator.AllocateAsync(customerId, token);
            }

            return true;
        }, ct);

        return await GetAsync(id, ct);
    }

    public async Task<PagedResult<PaymentListItemDto>> ListAsync(PaymentQuery query, CancellationToken ct)
    {
        var q = db.Payments.AsNoTracking();
        if (query.Direction is { } direction)
        {
            q = q.Where(p => p.Direction == direction);
        }

        if (!query.IncludeCreditNotes)
        {
            q = q.Where(p => !p.IsCreditNote);
        }

        if (!query.IncludeCancelled)
        {
            q = q.Where(p => !p.IsCancelled);
        }

        if (query.CustomerId is { } customerId)
        {
            q = q.Where(p => p.CustomerId == customerId);
        }

        if (query.SupplierId is { } supplierId)
        {
            q = q.Where(p => p.SupplierId == supplierId);
        }

        if (query.Method is { } method)
        {
            q = q.Where(p => p.Method == method);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(p => p.PaymentDate >= f);
        }

        if (query.To is { } to)
        {
            var t = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(p => p.PaymentDate < t);
        }

        if (query.Term is { } term)
        {
            q = q.Where(p => p.PaymentNo.Contains(term) || (p.Description != null && p.Description.Contains(term)) ||
                             (p.Customer != null && p.Customer.CompanyName != null && p.Customer.CompanyName.Contains(term)) ||
                             (p.Customer != null && p.Customer.LastName != null && p.Customer.LastName.Contains(term)) ||
                             (p.Supplier != null && p.Supplier.CompanyName.Contains(term)));
        }

        return await q.OrderByDescending(p => p.PaymentDate).ThenByDescending(p => p.Id).Select(Projection()).ToPagedAsync(query, ct);
    }

    public async Task<PaymentDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var payment = await db.Payments.AsNoTracking().Where(p => p.Id == id).Select(Projection()).FirstOrDefaultAsync(ct)
                      ?? throw NotFoundException.For("Ödeme", id);
        var allocations = await db.PaymentAllocations.AsNoTracking().Where(a => a.PaymentId == id)
            .Select(a => new PaymentAllocationDto(a.SaleId, a.Sale.SaleNo, a.Sale.SaleDate, a.Sale.DueDate, a.Amount))
            .ToListAsync(ct);
        var balance = payment.Direction == PaymentDirection.Incoming
            ? await db.Accounts.Where(a => a.CustomerId == payment.PartyId).Select(a => a.Balance).FirstOrDefaultAsync(ct)
            : await db.Accounts.Where(a => a.SupplierId == payment.PartyId).Select(a => a.Balance).FirstOrDefaultAsync(ct);
        return new PaymentDetailDto(payment, balance, allocations);
    }

    private System.Linq.Expressions.Expression<Func<Payment, PaymentListItemDto>> Projection() => p =>
        new PaymentListItemDto(p.Id, p.PaymentNo, p.Direction, p.CustomerId ?? p.SupplierId ?? 0,
            p.Customer != null ? p.Customer.CompanyName ?? p.Customer.FirstName + " " + p.Customer.LastName
            : p.Supplier != null ? p.Supplier.CompanyName : "",
            p.Amount, p.Method, p.CashAccount != null ? p.CashAccount.Name : null, p.PaymentDate, p.Description,
            p.WholesaleOrder != null ? p.WholesaleOrder.OrderNo : null,
            p.Allocations.Sum(a => (decimal?)a.Amount) ?? 0, p.UnallocatedAmount, p.IsCreditNote, p.IsCancelled,
            db.Users.Where(u => u.Id == p.CreatedById).Select(u => u.FullName).FirstOrDefault());

    private DateTime ResolveDate(DateOnly? date)
    {
        if (date is null || date == clock.Today)
        {
            return clock.UtcNow;
        }

        if (date > clock.Today)
        {
            throw new BusinessRuleException("İleri tarihli tahsilat/ödeme kaydedilemez.");
        }

        return clock.LocalToUtc(date.Value, new TimeOnly(12, 0));
    }
}
