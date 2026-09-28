using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Parties;

public static class AccountStatements
{
    /// <summary>Cari ekstre: dönem başı devir + dönem hareketleri + yürüyen bakiye.</summary>
    public static async Task<StatementDto> BuildAsync(IAppDbContext db, BusinessClock clock, int accountId, string partyName,
        AccountType type, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        var end = to ?? clock.Today;
        var start = from ?? end.AddMonths(-3);
        var (fromUtc, toUtc) = clock.RangeUtc(start, end);

        // Yürüyen bakiye tarih sırasına göre yeniden hesaplanır (geriye tarihli kayıtlar da doğru sıralanır).
        var sign = type == AccountType.Customer ? 1 : -1;
        var before = await db.AccountTransactions.AsNoTracking()
            .Where(t => t.AccountId == accountId && t.TransactionDate < fromUtc)
            .GroupBy(_ => 1).OrderBy(g => g.Key)
            .Select(g => new { Debit = g.Sum(t => t.Debit), Credit = g.Sum(t => t.Credit) })
            .FirstOrDefaultAsync(ct);
        var opening = before is null ? 0 : sign * (before.Debit - before.Credit);

        var rows = await db.AccountTransactions.AsNoTracking()
            .Where(t => t.AccountId == accountId && t.TransactionDate >= fromUtc && t.TransactionDate < toUtc)
            .OrderBy(t => t.TransactionDate).ThenBy(t => t.Id)
            .ToListAsync(ct);

        var running = opening;
        var lines = rows.Select(t =>
        {
            running += sign * (t.Debit - t.Credit);
            return new StatementLineDto(t.Id, t.TransactionDate, t.Type, t.DocumentNo, t.Description, t.Debit, t.Credit, running,
                t.DueDate, t.SourceType, t.SourceId);
        }).ToList();

        return new StatementDto(partyName, type, start, end, opening, lines.Sum(l => l.Debit), lines.Sum(l => l.Credit), running, lines);
    }
}

/// <summary>Cari hesaplar: bakiye listesi, vade yaşlandırma ve tüm cari hareketler.</summary>
public sealed class AccountService(IAppDbContext db, BusinessClock clock, SettingsReader settings)
{
    public async Task<PagedResult<AccountSummaryDto>> ListAsync(AccountQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var dueSoonDays = await settings.GetIntAsync(SettingKeys.DueSoonDays, 7, ct);
        var soon = today.AddDays(dueSoonDays);

        var q = db.Accounts.AsNoTracking().Where(a =>
            (a.Customer != null && !a.Customer.IsDeleted) || (a.Supplier != null && !a.Supplier.IsDeleted));
        if (query.Type is { } type)
        {
            q = q.Where(a => a.Type == type);
        }

        if (query.NonZeroOnly)
        {
            q = q.Where(a => a.Balance != 0);
        }

        if (query.Term is { } term)
        {
            q = q.Where(a => (a.Customer != null && ((a.Customer.CompanyName != null && a.Customer.CompanyName.Contains(term)) ||
                                                     (a.Customer.FirstName != null && a.Customer.FirstName.Contains(term)) ||
                                                     (a.Customer.LastName != null && a.Customer.LastName.Contains(term)) ||
                                                     a.Customer.Code.Contains(term))) ||
                             (a.Supplier != null && (a.Supplier.CompanyName.Contains(term) || a.Supplier.Code.Contains(term))));
        }

        if (query.OverdueOnly)
        {
            q = q.Where(a => a.CustomerId != null && db.Sales.Any(s => s.CustomerId == a.CustomerId && s.Status != SaleStatus.Cancelled &&
                                                                      s.GrandTotal - s.PaidAmount > 0 && s.DueDate < today));
        }

        // Sıralama: ad, bakiye (varsayılan: en yüksek bakiye önce), son hareket.
        IOrderedQueryable<Domain.Parties.Account> ordered = query.SortBy switch
        {
            "name" => query.Desc
                ? q.OrderByDescending(a => a.Customer != null ? a.Customer.CompanyName ?? a.Customer.FirstName + " " + a.Customer.LastName : a.Supplier!.CompanyName)
                : q.OrderBy(a => a.Customer != null ? a.Customer.CompanyName ?? a.Customer.FirstName + " " + a.Customer.LastName : a.Supplier!.CompanyName),
            "lastTransaction" => query.Desc
                ? q.OrderByDescending(a => a.Transactions.Max(t => (DateTime?)t.TransactionDate))
                : q.OrderBy(a => a.Transactions.Max(t => (DateTime?)t.TransactionDate)),
            "balance" when !query.Desc => q.OrderBy(a => a.Balance),
            _ => q.OrderByDescending(a => a.Balance),
        };

        var page = await ordered.ThenBy(a => a.Id)
            .Select(a => new
            {
                a.Id, a.Type,
                PartyId = a.CustomerId ?? a.SupplierId ?? 0,
                Code = a.Customer != null ? a.Customer.Code : a.Supplier!.Code,
                Name = a.Customer != null
                    ? a.Customer.CompanyName ?? a.Customer.FirstName + " " + a.Customer.LastName
                    : a.Supplier!.CompanyName,
                CustomerType = a.Customer != null ? (CustomerType?)a.Customer.Type : null,
                Phone = a.Customer != null ? a.Customer.Phone : a.Supplier!.Phone,
                a.Balance,
                Overdue = a.CustomerId == null ? 0 : db.Sales
                    .Where(s => s.CustomerId == a.CustomerId && s.Status != SaleStatus.Cancelled && s.DueDate < today)
                    .Sum(s => (decimal?)(s.GrandTotal - s.PaidAmount)) ?? 0,
                DueSoon = a.CustomerId == null ? 0 : db.Sales
                    .Where(s => s.CustomerId == a.CustomerId && s.Status != SaleStatus.Cancelled && s.DueDate >= today && s.DueDate <= soon)
                    .Sum(s => (decimal?)(s.GrandTotal - s.PaidAmount)) ?? 0,
                OldestDue = a.CustomerId == null ? null : db.Sales
                    .Where(s => s.CustomerId == a.CustomerId && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0)
                    .Min(s => s.DueDate),
                Last = a.Transactions.Max(t => (DateTime?)t.TransactionDate),
            })
            .ToPagedAsync(query, ct);

        return new PagedResult<AccountSummaryDto>(page.Items.Select(a => new AccountSummaryDto(a.Id, a.Type, a.PartyId, a.Code, a.Name,
            a.CustomerType, a.Phone, a.Balance, a.Overdue, a.DueSoon, a.OldestDue, a.Last)).ToList(), page.TotalCount, page.Page, page.PageSize);
    }

    /// <summary>Müşteri alacaklarının vade yaşlandırması (vadesi gelmemiş, 1–30, 31–60, 61–90, 90+ gün).</summary>
    public async Task<IReadOnlyList<AgingBucketDto>> ReceivablesAgingAsync(CancellationToken ct)
    {
        var today = clock.Today;
        var open = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId != null && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0)
            .Select(s => new { s.DueDate, Remaining = s.GrandTotal - s.PaidAmount })
            .ToListAsync(ct);

        var buckets = new (string Label, Func<int, bool> Match)[]
        {
            ("Vadesi gelmemiş", d => d <= 0),
            ("1–30 gün", d => d is >= 1 and <= 30),
            ("31–60 gün", d => d is >= 31 and <= 60),
            ("61–90 gün", d => d is >= 61 and <= 90),
            ("90+ gün", d => d > 90),
        };

        return buckets.Select(b =>
        {
            var rows = open.Where(o => b.Match(o.DueDate is { } d ? today.DayNumber - d.DayNumber : 0)).ToList();
            return new AgingBucketDto(b.Label, rows.Sum(r => r.Remaining), rows.Count);
        }).ToList();
    }

    public async Task<PagedResult<AccountTransactionRowDto>> TransactionsAsync(AccountTransactionQuery query, CancellationToken ct)
    {
        var q = db.AccountTransactions.AsNoTracking();
        if (query.AccountType is { } accountType)
        {
            q = q.Where(t => t.Account.Type == accountType);
        }

        if (query.CustomerId is { } customerId)
        {
            q = q.Where(t => t.Account.CustomerId == customerId);
        }

        if (query.SupplierId is { } supplierId)
        {
            q = q.Where(t => t.Account.SupplierId == supplierId);
        }

        if (query.Type is { } type)
        {
            q = q.Where(t => t.Type == type);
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
            q = q.Where(t => (t.DocumentNo != null && t.DocumentNo.Contains(term)) || t.Description.Contains(term) ||
                             (t.Account.Customer != null && t.Account.Customer.CompanyName != null && t.Account.Customer.CompanyName.Contains(term)) ||
                             (t.Account.Supplier != null && t.Account.Supplier.CompanyName.Contains(term)));
        }

        return await q.OrderByDescending(t => t.TransactionDate).ThenByDescending(t => t.Id)
            .Select(t => new AccountTransactionRowDto(t.Id, t.TransactionDate, t.Account.Type,
                t.Account.CustomerId ?? t.Account.SupplierId ?? 0,
                t.Account.Customer != null
                    ? t.Account.Customer.CompanyName ?? t.Account.Customer.FirstName + " " + t.Account.Customer.LastName
                    : t.Account.Supplier!.CompanyName,
                t.Type, t.DocumentNo, t.Description, t.Debit, t.Credit, t.BalanceAfter, t.DueDate, t.SourceType, t.SourceId))
            .ToPagedAsync(query, ct);
    }
}
