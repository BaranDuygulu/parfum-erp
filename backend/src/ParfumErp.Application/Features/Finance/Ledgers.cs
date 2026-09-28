using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Application.Features.Finance;

public sealed record LedgerPosting(
    AccountTransactionType Type,
    decimal Debit,
    decimal Credit,
    string Description,
    string? DocumentNo,
    string? SourceType,
    int? SourceId,
    DateOnly? DueDate = null,
    DateTime? Date = null);

/// <summary>
/// Cari hesap defteri. Müşteride Borç bakiyeyi artırır; tedarikçide Alacak bakiyeyi artırır.
/// Her kayıt sonrası bakiye hesabın üzerinde tutulur ve harekete "işlem sonrası bakiye" olarak yazılır.
/// </summary>
public sealed class AccountLedger(IAppDbContext db, BusinessClock clock)
{
    public async Task<Account> GetOrCreateCustomerAccountAsync(int customerId, CancellationToken ct)
    {
        var account = db.Accounts.Local.FirstOrDefault(a => a.CustomerId == customerId)
                      ?? await db.Accounts.FirstOrDefaultAsync(a => a.CustomerId == customerId, ct);
        if (account is null)
        {
            account = new Account { Type = AccountType.Customer, CustomerId = customerId };
            db.Accounts.Add(account);
        }

        return account;
    }

    public async Task<Account> GetOrCreateSupplierAccountAsync(int supplierId, CancellationToken ct)
    {
        var account = db.Accounts.Local.FirstOrDefault(a => a.SupplierId == supplierId)
                      ?? await db.Accounts.FirstOrDefaultAsync(a => a.SupplierId == supplierId, ct);
        if (account is null)
        {
            account = new Account { Type = AccountType.Supplier, SupplierId = supplierId };
            db.Accounts.Add(account);
        }

        return account;
    }

    public AccountTransaction Post(Account account, LedgerPosting posting)
    {
        if (posting.Debit < 0 || posting.Credit < 0)
        {
            throw new BusinessRuleException("Cari tutarı negatif olamaz.");
        }

        var debit = Money.Round(posting.Debit);
        var credit = Money.Round(posting.Credit);
        account.Balance += account.Type == AccountType.Customer ? debit - credit : credit - debit;

        var tx = new AccountTransaction
        {
            Account = account,
            TransactionDate = posting.Date ?? clock.UtcNow,
            Type = posting.Type,
            Debit = debit,
            Credit = credit,
            BalanceAfter = account.Balance,
            DocumentNo = posting.DocumentNo,
            SourceType = posting.SourceType,
            SourceId = posting.SourceId,
            Description = posting.Description,
            DueDate = posting.DueDate,
        };
        db.AccountTransactions.Add(tx);
        return tx;
    }
}

/// <summary>Kasa / banka defteri. Tutar işaretlidir (+ giriş, − çıkış).</summary>
public sealed class CashLedger(IAppDbContext db, BusinessClock clock)
{
    public async Task<CashTransaction> PostAsync(int cashAccountId, decimal signedAmount, CashTransactionCategory category,
        string description, string? documentNo, string? sourceType, int? sourceId, CancellationToken ct,
        string? expenseCategory = null, DateTime? date = null, bool preventNegativeCash = false)
    {
        var account = db.CashAccounts.Local.FirstOrDefault(a => a.Id == cashAccountId)
                      ?? await db.CashAccounts.FirstOrDefaultAsync(a => a.Id == cashAccountId, ct)
                      ?? throw NotFoundException.For("Kasa/banka hesabı", cashAccountId);

        if (!account.IsActive)
        {
            throw new BusinessRuleException($"{account.Name} hesabı pasif; işlem yapılamaz.");
        }

        var amount = Money.Round(signedAmount);
        if (preventNegativeCash && account.Type == CashAccountType.Cash && account.Balance + amount < 0)
        {
            throw new BusinessRuleException(
                $"{account.Name} bakiyesi yetersiz ({Labels.Money(account.Balance)}). Nakit kasa eksiye düşemez.", "insufficient_cash");
        }

        account.Balance += amount;
        var tx = new CashTransaction
        {
            CashAccount = account,
            TransactionDate = date ?? clock.UtcNow,
            Amount = amount,
            BalanceAfter = account.Balance,
            Category = category,
            ExpenseCategory = expenseCategory,
            DocumentNo = documentNo,
            SourceType = sourceType,
            SourceId = sourceId,
            Description = description,
        };
        db.CashTransactions.Add(tx);
        return tx;
    }

    /// <summary>Ödeme yöntemine göre varsayılan kasa/banka hesabı (ayarlardan).</summary>
    public async Task<int> ResolveDefaultAccountAsync(PaymentMethod method, SettingsReader settings, CancellationToken ct)
    {
        var key = method switch
        {
            PaymentMethod.Cash => SettingKeys.CashAccountForCash,
            PaymentMethod.Card => SettingKeys.CashAccountForCard,
            _ => SettingKeys.CashAccountForTransfer,
        };

        var id = await settings.GetIntAsync(key, ct);
        if (id is not null && await db.CashAccounts.AnyAsync(a => a.Id == id && a.IsActive, ct))
        {
            return id.Value;
        }

        var wanted = method switch
        {
            PaymentMethod.Cash => CashAccountType.Cash,
            PaymentMethod.Card => CashAccountType.PosTerminal,
            _ => CashAccountType.Bank,
        };

        return await db.CashAccounts.Where(a => a.IsActive && a.Type == wanted).OrderBy(a => a.Id).Select(a => (int?)a.Id)
                   .FirstOrDefaultAsync(ct)
               ?? await db.CashAccounts.Where(a => a.IsActive).OrderBy(a => a.Id).Select(a => (int?)a.Id).FirstOrDefaultAsync(ct)
               ?? throw new BusinessRuleException("Tanımlı bir kasa veya banka hesabı yok. Önce Finans > Kasa'dan hesap ekleyin.");
    }
}

/// <summary>
/// Alacak dağıtımı (vade takibi). Müşterinin dağıtılmamış tahsilat/iade alacakları, açık satış belgelerine
/// önce ilgili siparişin sevkiyatları, sonra vadesi en eski olan belge sırasıyla (FIFO) dağıtılır.
/// </summary>
public sealed class ReceivableAllocator(IAppDbContext db, BusinessClock clock)
{
    public async Task AllocateAsync(int customerId, CancellationToken ct, int? preferredSaleId = null)
    {
        var credits = await db.Payments
            .Where(p => p.CustomerId == customerId && p.Direction == PaymentDirection.Incoming && !p.IsCancelled &&
                        p.UnallocatedAmount > 0)
            .OrderBy(p => p.PaymentDate).ThenBy(p => p.Id)
            .ToListAsync(ct);
        if (credits.Count == 0)
        {
            return;
        }

        var openSales = await db.Sales
            .Where(s => s.CustomerId == customerId && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0)
            .OrderBy(s => s.DueDate == null).ThenBy(s => s.DueDate).ThenBy(s => s.SaleDate).ThenBy(s => s.Id)
            .ToListAsync(ct);
        if (openSales.Count == 0)
        {
            return;
        }

        foreach (var credit in credits)
        {
            var ordered = openSales
                .OrderByDescending(s => preferredSaleId is not null && s.Id == preferredSaleId)
                .ThenByDescending(s => credit.WholesaleOrderId is not null && s.WholesaleOrderId == credit.WholesaleOrderId)
                .ToList();

            foreach (var sale in ordered)
            {
                if (credit.UnallocatedAmount <= 0)
                {
                    break;
                }

                var open = sale.GrandTotal - sale.PaidAmount;
                if (open <= 0)
                {
                    continue;
                }

                var amount = Math.Min(open, credit.UnallocatedAmount);
                sale.PaidAmount += amount;
                credit.UnallocatedAmount -= amount;
                db.PaymentAllocations.Add(new PaymentAllocation
                {
                    Payment = credit,
                    Sale = sale,
                    Amount = amount,
                    CreatedAt = clock.UtcNow,
                });
            }
        }

        await db.SaveChangesAsync(ct);
    }
}
