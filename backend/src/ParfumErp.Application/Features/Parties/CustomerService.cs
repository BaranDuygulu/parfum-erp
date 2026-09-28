using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Application.Features.Parties;

public sealed class CustomerService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    SettingsReader settings,
    IDocumentNumberService numbers,
    AccountLedger ledger)
{
    public const decimal RetailVipThreshold = 15_000m;
    public const decimal WholesaleVipThreshold = 250_000m;

    // Sıralanabilir projeksiyon: EF'in üzerine OrderBy çevirebilmesi için üye atamalı (member-init) sınıf.
    private sealed class Row
    {
        public int Id { get; init; }
        public string Code { get; init; } = "";
        public CustomerType Type { get; init; }
        public string? CompanyName { get; init; }
        public string? FirstName { get; init; }
        public string? LastName { get; init; }
        public string? Phone { get; init; }
        public string? Email { get; init; }
        public string? City { get; init; }
        public string? PriceList { get; init; }
        public int PaymentTermDays { get; init; }
        public decimal Balance { get; init; }
        public decimal Overdue { get; init; }
        public decimal Revenue { get; init; }
        public int Orders { get; init; }
        public DateTime? LastPurchase { get; init; }
        public bool IsActive { get; init; }
    }

    public async Task<PagedResult<CustomerListItemDto>> ListAsync(CustomerQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var q = db.Customers.AsNoTracking().Where(c => !c.IsDeleted);
        if (query.Type is { } type)
        {
            q = q.Where(c => c.Type == type);
        }

        if (query.IsActive is { } active)
        {
            q = q.Where(c => c.IsActive == active);
        }

        if (query.Term is { } term)
        {
            q = q.Where(c => (c.CompanyName != null && c.CompanyName.Contains(term)) || (c.FirstName != null && c.FirstName.Contains(term)) ||
                             (c.LastName != null && c.LastName.Contains(term)) || (c.Phone != null && c.Phone.Contains(term)) ||
                             c.Code.Contains(term) || (c.Email != null && c.Email.Contains(term)) ||
                             (c.TaxNumber != null && c.TaxNumber == term));
        }

        if (query.WithBalanceOnly)
        {
            q = q.Where(c => c.Account != null && c.Account.Balance != 0);
        }

        if (query.OverdueOnly)
        {
            q = q.Where(c => db.Sales.Any(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0 &&
                                               s.DueDate < today));
        }

        var projected = q.Select(c => new Row
        {
            Id = c.Id,
            Code = c.Code,
            Type = c.Type,
            CompanyName = c.CompanyName,
            FirstName = c.FirstName,
            LastName = c.LastName,
            Phone = c.Phone,
            Email = c.Email,
            City = c.City,
            PriceList = c.PriceList != null ? c.PriceList.Name : null,
            PaymentTermDays = c.PaymentTermDays,
            Balance = c.Account != null ? c.Account.Balance : 0,
            Overdue = db.Sales.Where(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled && s.DueDate < today)
                .Sum(s => (decimal?)(s.GrandTotal - s.PaidAmount)) ?? 0,
            Revenue = db.Sales.Where(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled)
                .Sum(s => (decimal?)(s.GrandTotal - s.ReturnedAmount)) ?? 0,
            Orders = db.Sales.Count(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled),
            LastPurchase = db.Sales.Where(s => s.CustomerId == c.Id && s.Status != SaleStatus.Cancelled).Max(s => (DateTime?)s.SaleDate),
            IsActive = c.IsActive,
        });

        var sort = new Dictionary<string, Expression<Func<Row, object?>>>
        {
            ["name"] = r => r.CompanyName ?? r.FirstName,
            ["code"] = r => r.Code,
            ["balance"] = r => r.Balance,
            ["revenue"] = r => r.Revenue,
            ["lastPurchase"] = r => r.LastPurchase,
            ["overdue"] = r => r.Overdue,
        };

        var page = await projected.ApplySort(query, sort, "name").ToPagedAsync(query, ct);
        var nowUtc = clock.UtcNow;
        return new PagedResult<CustomerListItemDto>(page.Items.Select(r =>
        {
            var name = !string.IsNullOrWhiteSpace(r.CompanyName) ? r.CompanyName! : $"{r.FirstName} {r.LastName}".Trim();
            int? days = r.LastPurchase is { } lp ? (int)(nowUtc - lp).TotalDays : null;
            var vip = r.Type == CustomerType.Wholesale ? WholesaleVipThreshold : RetailVipThreshold;
            return new CustomerListItemDto(r.Id, r.Code, r.Type, name, r.CompanyName, r.FirstName, r.LastName, r.Phone, r.Email, r.City,
                r.PriceList, r.PaymentTermDays, r.Balance, Math.Max(0, r.Overdue), r.Revenue, r.Orders, r.LastPurchase,
                CustomerSegments.Of(r.Orders, r.Revenue, days, vip), r.IsActive);
        }).ToList(), page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<CustomerDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var c = await db.Customers.AsNoTracking().Include(x => x.PriceList).Include(x => x.Account)
                    .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct)
                ?? throw NotFoundException.For("Müşteri", id);
        var today = clock.Today;
        var dueSoonDays = await settings.GetIntAsync(SettingKeys.DueSoonDays, 7, ct);

        var sales = db.Sales.AsNoTracking().Where(s => s.CustomerId == id && s.Status != SaleStatus.Cancelled);
        var stats = await sales.GroupBy(_ => 1).OrderBy(g => g.Key).Select(g => new
        {
            Revenue = g.Sum(s => s.GrandTotal - s.ReturnedAmount),
            Profit = g.Sum(s => s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost),
            Count = g.Count(),
            First = g.Min(s => s.SaleDate),
            Last = g.Max(s => s.SaleDate),
        }).FirstOrDefaultAsync(ct);

        var totalPaid = await db.Payments.Where(p => p.CustomerId == id && p.Direction == PaymentDirection.Incoming && !p.IsCancelled && !p.IsCreditNote)
                            .SumAsync(p => (decimal?)p.Amount, ct) ?? 0;
        var posPaid = await db.SalePayments.Where(p => p.Sale.CustomerId == id && p.Method != PaymentMethod.OnAccount)
                          .SumAsync(p => (decimal?)p.Amount, ct) ?? 0;

        var openInvoices = await OpenInvoicesAsync(id, ct);
        var overdue = openInvoices.Where(i => i.DaysOverdue > 0).Sum(i => i.Remaining);
        var dueSoon = openInvoices.Where(i => i.DueDate is { } d && d >= today && d <= today.AddDays(dueSoonDays)).Sum(i => i.Remaining);

        var topProducts = await db.SaleItems.AsNoTracking()
            .Where(i => i.Sale.CustomerId == id && i.Sale.Status != SaleStatus.Cancelled)
            .GroupBy(i => new { i.ProductVariantId, i.ProductVariant.ProductId, Name = i.ProductVariant.Product.Name + " " + i.ProductVariant.Name })
            .Select(g => new { g.Key.ProductVariantId, g.Key.ProductId, g.Key.Name, Qty = g.Sum(i => i.Quantity - i.ReturnedQuantity), Revenue = g.Sum(i => i.LineTotal) })
            .OrderByDescending(x => x.Qty).ThenBy(x => x.ProductVariantId).Take(5)
            .Select(x => new TopProductDto(x.ProductVariantId, x.Name, x.Qty, x.Revenue, x.ProductId))
            .ToListAsync(ct);

        var recentSales = await sales.OrderByDescending(s => s.SaleDate).Take(10)
            .Select(s => new RecentSaleDto(s.Id, s.SaleNo, s.Channel, s.SaleDate, s.GrandTotal, s.GrandTotal - s.PaidAmount, s.Status))
            .ToListAsync(ct);
        var recentPayments = await db.Payments.AsNoTracking().Where(p => p.CustomerId == id)
            .OrderByDescending(p => p.PaymentDate).Take(10)
            .Select(p => new RecentPaymentDto(p.Id, p.PaymentNo, p.PaymentDate, p.Amount, p.Method, p.IsCreditNote, p.IsCancelled))
            .ToListAsync(ct);

        var start = new DateOnly(today.Year, today.Month, 1).AddMonths(-11);
        var startUtc = clock.StartOfDayUtc(start);
        var offset = clock.OffsetHours;
        var monthly = await sales.Where(s => s.SaleDate >= startUtc)
            .GroupBy(s => new { s.SaleDate.AddHours(offset).Year, s.SaleDate.AddHours(offset).Month })
            .Select(g => new { g.Key.Year, g.Key.Month, Amount = g.Sum(s => s.GrandTotal - s.ReturnedAmount) })
            .ToListAsync(ct);
        var monthlyRevenue = Enumerable.Range(0, 12).Select(i =>
        {
            var m = start.AddMonths(i);
            var amount = monthly.FirstOrDefault(x => x.Year == m.Year && x.Month == m.Month)?.Amount ?? 0;
            return new MonthlyAmountDto($"{m.Year}-{m.Month:D2}", amount);
        }).ToList();

        var revenue = stats?.Revenue ?? 0;
        var count = stats?.Count ?? 0;
        int? daysSince = stats is null ? null : (int)(clock.UtcNow - stats.Last).TotalDays;
        var vip = c.Type == CustomerType.Wholesale ? WholesaleVipThreshold : RetailVipThreshold;
        var balance = c.Account?.Balance ?? 0;

        var analytics = new CustomerAnalyticsDto(
            revenue, totalPaid + posPaid, balance, overdue, dueSoon, count, count == 0 ? 0 : Money.Round(revenue / count),
            stats?.First, stats?.Last, daysSince, topProducts.FirstOrDefault()?.DisplayName,
            user.Cost(stats?.Profit ?? 0), CustomerSegments.Of(count, revenue, daysSince, vip), c.CreditLimit,
            c.CreditLimit > 0 ? c.CreditLimit - balance : null);

        var specialCount = await db.CustomerPriceListItems.CountAsync(s => s.CustomerId == id, ct);

        return new CustomerDetailDto(c.Id, c.Code, c.Type, c.DisplayName, c.FirstName, c.LastName, c.CompanyName, c.Phone, c.Email,
            c.Address, c.City, c.District, c.TaxNumber, c.TaxOffice, c.PriceListId, c.PriceList?.Name, c.PaymentTermDays, c.CreditLimit,
            c.Notes, c.IsActive, c.CreatedAt, analytics, topProducts, recentSales, recentPayments, openInvoices, monthlyRevenue,
            specialCount);
    }

    public async Task<IReadOnlyList<OpenInvoiceDto>> OpenInvoicesAsync(int customerId, CancellationToken ct)
    {
        var today = clock.Today;
        var rows = await db.Sales.AsNoTracking()
            .Where(s => s.CustomerId == customerId && s.Status != SaleStatus.Cancelled && s.GrandTotal - s.PaidAmount > 0)
            .OrderBy(s => s.DueDate == null).ThenBy(s => s.DueDate).ThenBy(s => s.SaleDate)
            .Select(s => new
            {
                s.Id, s.SaleNo, s.Channel, s.SaleDate, s.DueDate, s.GrandTotal, s.PaidAmount,
                OrderNo = s.WholesaleOrder != null ? s.WholesaleOrder.OrderNo : null,
            })
            .ToListAsync(ct);
        return rows.Select(s => new OpenInvoiceDto(s.Id, s.SaleNo, s.Channel, s.SaleDate, s.DueDate, s.GrandTotal, s.PaidAmount,
            s.GrandTotal - s.PaidAmount, s.DueDate is { } d && d < today ? today.DayNumber - d.DayNumber : null, s.OrderNo)).ToList();
    }

    public async Task<CustomerDetailDto> SaveAsync(int? id, CustomerInput input, CancellationToken ct)
    {
        user.Require(Permissions.CustomersManage);
        var savedId = await db.ExecuteInTransactionAsync(async token =>
        {
            var customer = id is null
                ? new Customer { Code = $"{DocumentPrefixes.Customer}-{await numbers.NextRawAsync(DocumentPrefixes.Customer, token):D4}" }
                : await db.Customers.FirstOrDefaultAsync(c => c.Id == id && !c.IsDeleted, token) ?? throw NotFoundException.For("Müşteri", id);

            if (!string.IsNullOrWhiteSpace(input.TaxNumber) &&
                await db.Customers.AnyAsync(c => c.TaxNumber == input.TaxNumber.Trim() && !c.IsDeleted && c.Id != (id ?? 0), token))
            {
                throw new BusinessRuleException($"{input.TaxNumber} vergi numarasıyla kayıtlı başka bir müşteri var.");
            }

            var defaultTerm = input.Type == CustomerType.Wholesale
                ? await settings.GetIntAsync(SettingKeys.WholesalePaymentTermDays, 30, token)
                : 0;

            // Kasiyer müşteri açabilir ama ticari koşulları (fiyat listesi, vade, limit) değiştiremez.
            var canSetTerms = user.HasPermission(Permissions.PricingManage) || user.HasPermission(Permissions.AccountsView);
            customer.Type = input.Type;
            customer.FirstName = input.FirstName?.Trim();
            customer.LastName = input.LastName?.Trim();
            customer.CompanyName = string.IsNullOrWhiteSpace(input.CompanyName) ? null : input.CompanyName.Trim();
            customer.Phone = input.Phone?.Trim();
            customer.Email = input.Email?.Trim().ToLowerInvariant();
            customer.Address = input.Address?.Trim();
            customer.City = input.City?.Trim();
            customer.District = input.District?.Trim();
            customer.TaxNumber = input.TaxNumber?.Trim();
            customer.TaxOffice = input.TaxOffice?.Trim();
            customer.Notes = input.Notes?.Trim();
            customer.IsActive = input.IsActive;
            if (canSetTerms || id is null)
            {
                customer.PriceListId = canSetTerms ? input.PriceListId : null;
                customer.PaymentTermDays = canSetTerms ? input.PaymentTermDays ?? defaultTerm : defaultTerm;
                customer.CreditLimit = canSetTerms ? input.CreditLimit : 0;
            }

            if (id is null)
            {
                db.Customers.Add(customer);
                await db.SaveChangesAsync(token);
                await ledger.GetOrCreateCustomerAccountAsync(customer.Id, token);
            }

            await db.SaveChangesAsync(token);
            return customer.Id;
        }, ct);

        return await GetAsync(savedId, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.CustomersManage);
        var customer = await db.Customers.Include(c => c.Account).FirstOrDefaultAsync(c => c.Id == id && !c.IsDeleted, ct)
                       ?? throw NotFoundException.For("Müşteri", id);
        if (customer.Account is { Balance: not 0 })
        {
            throw new BusinessRuleException($"Müşterinin {Labels.Money(customer.Account.Balance)} cari bakiyesi var. Bakiye kapanmadan silinemez.");
        }

        if (await db.WholesaleOrders.AnyAsync(o => o.CustomerId == id && o.Status != WholesaleOrderStatus.Delivered &&
                                                   o.Status != WholesaleOrderStatus.Cancelled && o.Status != WholesaleOrderStatus.Shipped, ct))
        {
            throw new BusinessRuleException("Müşterinin açık siparişleri var.");
        }

        db.Customers.Remove(customer);
        await db.SaveChangesAsync(ct);
    }

    public async Task<StatementDto> StatementAsync(int customerId, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        var customer = await db.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == customerId, ct)
                       ?? throw NotFoundException.For("Müşteri", customerId);
        var account = await ledger.GetOrCreateCustomerAccountAsync(customerId, ct);
        if (account.Id == 0)
        {
            await db.SaveChangesAsync(ct);
        }

        return await AccountStatements.BuildAsync(db, clock, account.Id, customer.DisplayName, AccountType.Customer, from, to, ct);
    }
}
