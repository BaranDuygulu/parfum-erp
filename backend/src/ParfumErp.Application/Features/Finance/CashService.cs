using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Finance;

public sealed record CashAccountDto(int Id, string Name, CashAccountType Type, string? Iban, string Currency, decimal Balance, bool IsActive,
    decimal TodayIn, decimal TodayOut, DateTime? LastTransactionAt);

public sealed record CashAccountInput(string Name, CashAccountType Type, string? Iban, bool IsActive, decimal? OpeningBalance);

public sealed record CashTransactionDto(int Id, DateTime Date, int CashAccountId, string CashAccountName, decimal Amount, decimal BalanceAfter,
    CashTransactionCategory Category, string? ExpenseCategory, string? DocumentNo, string Description, string? SourceType, int? SourceId,
    string? CreatedBy, bool CanReverse);

public sealed record CashEntryInput(int CashAccountId, bool IsIncome, decimal Amount, string? ExpenseCategory, string Description, DateOnly? Date);

public sealed record CashTransferInput(int FromAccountId, int ToAccountId, decimal Amount, string? Description);

public sealed record CashDaySummaryDto(string Date, decimal In, decimal Out);

public sealed record ExpenseBreakdownDto(string Category, decimal Amount);

public sealed record CashOverviewDto(IReadOnlyList<CashAccountDto> Accounts, decimal TotalBalance, IReadOnlyList<CashDaySummaryDto> Last14Days,
    IReadOnlyList<ExpenseBreakdownDto> ExpensesThisMonth, IReadOnlyList<string> ExpenseCategories);

public sealed class CashTransactionQuery : PageQuery
{
    public int? CashAccountId { get; set; }
    public CashTransactionCategory? Category { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class CashEntryInputValidator : AbstractValidator<CashEntryInput>
{
    public CashEntryInputValidator()
    {
        RuleFor(x => x.CashAccountId).GreaterThan(0).WithMessage("Hesap seçilmeli.");
        RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Tutar sıfırdan büyük olmalı.");
        RuleFor(x => x.Description).NotEmpty().WithMessage("Açıklama zorunludur.").MaximumLength(500);
        RuleFor(x => x.ExpenseCategory).NotEmpty().When(x => !x.IsIncome).WithMessage("Gider türü seçilmeli.");
    }
}

public sealed class CashTransferInputValidator : AbstractValidator<CashTransferInput>
{
    public CashTransferInputValidator()
    {
        RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Tutar sıfırdan büyük olmalı.");
        RuleFor(x => x.ToAccountId).NotEqual(x => x.FromAccountId).WithMessage("Kaynak ve hedef hesap aynı olamaz.");
    }
}

public sealed class CashAccountInputValidator : AbstractValidator<CashAccountInput>
{
    public CashAccountInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Hesap adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.Iban).MaximumLength(40);
    }
}

/// <summary>Kasa / banka / POS hesapları, elle gelir-gider fişi ve hesaplar arası virman.</summary>
public sealed class CashService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    CashLedger ledger,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    public static readonly IReadOnlyList<string> ExpenseCategories =
    [
        "Kira", "Elektrik / Su / Doğalgaz", "Personel", "Kargo / Lojistik", "Reklam / Pazarlama", "Vergi / Harç",
        "Bakım / Onarım", "Ofis / Sarf", "Banka / POS komisyonu", "Diğer",
    ];

    public async Task<CashOverviewDto> OverviewAsync(CancellationToken ct)
    {
        var accounts = await ListAccountsAsync(ct);
        var today = clock.Today;
        var start = today.AddDays(-13);
        var (fromUtc, _) = clock.RangeUtc(start, today);
        var offset = clock.OffsetHours;
        var daily = await db.CashTransactions.AsNoTracking()
            .Where(t => t.TransactionDate >= fromUtc && t.Category != CashTransactionCategory.Transfer)
            .GroupBy(t => t.TransactionDate.AddHours(offset).Date)
            .Select(g => new { Day = g.Key, In = g.Where(t => t.Amount > 0).Sum(t => t.Amount), Out = g.Where(t => t.Amount < 0).Sum(t => -t.Amount) })
            .ToListAsync(ct);
        var days = Enumerable.Range(0, 14).Select(i =>
        {
            var d = start.AddDays(i);
            var row = daily.FirstOrDefault(x => DateOnly.FromDateTime(x.Day) == d);
            return new CashDaySummaryDto(d.ToString("yyyy-MM-dd"), row?.In ?? 0, row?.Out ?? 0);
        }).ToList();

        var monthStart = clock.StartOfDayUtc(new DateOnly(today.Year, today.Month, 1));
        var expenses = await db.CashTransactions.AsNoTracking()
            .Where(t => t.Category == CashTransactionCategory.Expense && t.TransactionDate >= monthStart)
            .GroupBy(t => t.ExpenseCategory ?? "Diğer")
            .Select(g => new ExpenseBreakdownDto(g.Key, -g.Sum(t => t.Amount)))
            .ToListAsync(ct);

        return new CashOverviewDto(accounts, accounts.Where(a => a.IsActive).Sum(a => a.Balance), days,
            expenses.Where(e => e.Amount > 0).OrderByDescending(e => e.Amount).ToList(), ExpenseCategories);
    }

    public async Task<IReadOnlyList<CashAccountDto>> ListAccountsAsync(CancellationToken ct)
    {
        var (fromUtc, toUtc) = clock.RangeUtc(clock.Today, clock.Today);
        return await db.CashAccounts.AsNoTracking().Where(a => !a.IsDeleted).OrderBy(a => a.Type).ThenBy(a => a.Name)
            .Select(a => new CashAccountDto(a.Id, a.Name, a.Type, a.Iban, a.Currency, a.Balance, a.IsActive,
                db.CashTransactions.Where(t => t.CashAccountId == a.Id && t.Amount > 0 && t.TransactionDate >= fromUtc && t.TransactionDate < toUtc)
                    .Sum(t => (decimal?)t.Amount) ?? 0,
                -(db.CashTransactions.Where(t => t.CashAccountId == a.Id && t.Amount < 0 && t.TransactionDate >= fromUtc && t.TransactionDate < toUtc)
                    .Sum(t => (decimal?)t.Amount) ?? 0),
                db.CashTransactions.Where(t => t.CashAccountId == a.Id).Max(t => (DateTime?)t.TransactionDate)))
            .ToListAsync(ct);
    }

    public async Task<CashAccountDto> SaveAccountAsync(int? id, CashAccountInput input, CancellationToken ct)
    {
        user.Require(Permissions.CashManage);
        var savedId = await db.ExecuteInTransactionAsync(async token =>
        {
            var account = id is null
                ? new CashAccount()
                : await db.CashAccounts.FirstOrDefaultAsync(a => a.Id == id && !a.IsDeleted, token) ?? throw NotFoundException.For("Hesap", id);
            account.Name = input.Name.Trim();
            account.Type = input.Type;
            account.Iban = input.Iban?.Trim();
            account.IsActive = input.IsActive;
            if (id is null)
            {
                db.CashAccounts.Add(account);
                await db.SaveChangesAsync(token);
                if (input.OpeningBalance is > 0 or < 0)
                {
                    await ledger.PostAsync(account.Id, input.OpeningBalance.Value, CashTransactionCategory.Opening, "Açılış bakiyesi", null,
                        nameof(CashAccount), account.Id, token);
                }
            }

            await db.SaveChangesAsync(token);
            return account.Id;
        }, ct);
        return (await ListAccountsAsync(ct)).First(a => a.Id == savedId);
    }

    public async Task<CashTransactionDto> AddEntryAsync(CashEntryInput input, CancellationToken ct)
    {
        user.Require(Permissions.CashManage);
        var txId = await db.ExecuteInTransactionAsync(async token =>
        {
            var docNo = await numbers.NextAsync(DocumentPrefixes.CashVoucher, token);
            var date = input.Date is { } d && d != clock.Today
                ? d > clock.Today ? throw new BusinessRuleException("İleri tarihli fiş girilemez.") : clock.LocalToUtc(d, new TimeOnly(12, 0))
                : clock.UtcNow;
            var amount = Money.Round(input.Amount);
            var tx = await ledger.PostAsync(input.CashAccountId, input.IsIncome ? amount : -amount,
                input.IsIncome ? CashTransactionCategory.OtherIncome : CashTransactionCategory.Expense, input.Description.Trim(), docNo,
                "CashVoucher", null, token, input.IsIncome ? null : input.ExpenseCategory, date, preventNegativeCash: !input.IsIncome);
            await db.SaveChangesAsync(token);
            return tx.Id;
        }, ct);
        return await GetTransactionAsync(txId, ct);
    }

    public async Task<IReadOnlyList<CashTransactionDto>> TransferAsync(CashTransferInput input, CancellationToken ct)
    {
        user.Require(Permissions.CashManage);
        var ids = await db.ExecuteInTransactionAsync(async token =>
        {
            var names = await db.CashAccounts.Where(a => a.Id == input.FromAccountId || a.Id == input.ToAccountId)
                .ToDictionaryAsync(a => a.Id, a => a.Name, token);
            if (names.Count != 2)
            {
                throw new BusinessRuleException("Hesaplar bulunamadı.");
            }

            var docNo = await numbers.NextAsync(DocumentPrefixes.CashVoucher, token);
            var amount = Money.Round(input.Amount);
            var description = string.IsNullOrWhiteSpace(input.Description) ? "Virman" : input.Description.Trim();
            var outTx = await ledger.PostAsync(input.FromAccountId, -amount, CashTransactionCategory.Transfer,
                $"{description} → {names[input.ToAccountId]}", docNo, "CashTransfer", null, token, preventNegativeCash: true);
            var inTx = await ledger.PostAsync(input.ToAccountId, amount, CashTransactionCategory.Transfer,
                $"{description} ← {names[input.FromAccountId]}", docNo, "CashTransfer", null, token);
            await db.SaveChangesAsync(token);
            return new[] { outTx.Id, inTx.Id };
        }, ct);

        var result = new List<CashTransactionDto>();
        foreach (var id in ids)
        {
            result.Add(await GetTransactionAsync(id, ct));
        }

        return result;
    }

    /// <summary>Elle girilmiş gelir/gider fişini ters kayıtla geri alır (geri al / undo).</summary>
    public async Task<CashTransactionDto> ReverseAsync(int transactionId, CancellationToken ct)
    {
        user.Require(Permissions.CashManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var tx = await db.CashTransactions.FirstOrDefaultAsync(t => t.Id == transactionId, token)
                     ?? throw NotFoundException.For("Kasa hareketi", transactionId);
            if (tx.SourceType != "CashVoucher")
            {
                throw new BusinessRuleException("Yalnızca elle girilen gelir/gider fişleri geri alınabilir. Diğer hareketler kaynak belgeden düzeltilir.");
            }

            if (await db.CashTransactions.AnyAsync(t => t.SourceType == "CashVoucherReversal" && t.SourceId == tx.Id, token))
            {
                throw new BusinessRuleException("Bu fiş zaten geri alınmış.");
            }

            var reversal = await ledger.PostAsync(tx.CashAccountId, -tx.Amount, tx.Category, $"İptal: {tx.Description}", tx.DocumentNo,
                "CashVoucherReversal", tx.Id, token, tx.ExpenseCategory);
            audit.Record($"Kasa fişi {tx.DocumentNo} geri alındı ({Labels.Money(Math.Abs(tx.Amount))}).", nameof(CashTransaction), tx.Id.ToString());
            await db.SaveChangesAsync(token);
            return reversal.Id;
        }, ct);
        return await GetTransactionAsync(id, ct);
    }

    public async Task<PagedResult<CashTransactionDto>> TransactionsAsync(CashTransactionQuery query, CancellationToken ct)
    {
        var q = db.CashTransactions.AsNoTracking();
        if (query.CashAccountId is { } accountId)
        {
            q = q.Where(t => t.CashAccountId == accountId);
        }

        if (query.Category is { } category)
        {
            q = q.Where(t => t.Category == category);
        }

        if (query.From is { } from)
        {
            var f = clock.StartOfDayUtc(from);
            q = q.Where(t => t.TransactionDate >= f);
        }

        if (query.To is { } to)
        {
            var t2 = clock.StartOfDayUtc(to.AddDays(1));
            q = q.Where(t => t.TransactionDate < t2);
        }

        if (query.Term is { } term)
        {
            q = q.Where(t => t.Description.Contains(term) || (t.DocumentNo != null && t.DocumentNo.Contains(term)));
        }

        return await q.OrderByDescending(t => t.TransactionDate).ThenByDescending(t => t.Id).Select(Projection()).ToPagedAsync(query, ct);
    }

    private async Task<CashTransactionDto> GetTransactionAsync(int id, CancellationToken ct) =>
        await db.CashTransactions.AsNoTracking().Where(t => t.Id == id).Select(Projection()).FirstAsync(ct);

    private System.Linq.Expressions.Expression<Func<CashTransaction, CashTransactionDto>> Projection() => t =>
        new CashTransactionDto(t.Id, t.TransactionDate, t.CashAccountId, t.CashAccount.Name, t.Amount, t.BalanceAfter, t.Category,
            t.ExpenseCategory, t.DocumentNo, t.Description, t.SourceType, t.SourceId,
            db.Users.Where(u => u.Id == t.CreatedById).Select(u => u.FullName).FirstOrDefault(),
            t.SourceType == "CashVoucher" && !db.CashTransactions.Any(r => r.SourceType == "CashVoucherReversal" && r.SourceId == t.Id));
}
