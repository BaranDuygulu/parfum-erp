using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Parties;

namespace ParfumErp.Application.Features.Parties;

public sealed class SupplierService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    IDocumentNumberService numbers,
    AccountLedger ledger)
{
    public async Task<PagedResult<SupplierListItemDto>> ListAsync(SupplierQuery query, CancellationToken ct)
    {
        var q = db.Suppliers.AsNoTracking().Where(s => !s.IsDeleted);
        if (query.IsActive is { } active)
        {
            q = q.Where(s => s.IsActive == active);
        }

        if (query.Term is { } term)
        {
            q = q.Where(s => s.CompanyName.Contains(term) || s.Code.Contains(term) || (s.ContactName != null && s.ContactName.Contains(term)) ||
                             (s.Phone != null && s.Phone.Contains(term)));
        }

        var ordered = query.SortBy switch
        {
            "balance" => query.Desc ? q.OrderByDescending(s => s.Account!.Balance) : q.OrderBy(s => s.Account!.Balance),
            "purchases" => query.Desc
                ? q.OrderByDescending(s => db.PurchaseReceipts.Where(r => r.SupplierId == s.Id).Sum(r => (decimal?)r.GrandTotal))
                : q.OrderBy(s => db.PurchaseReceipts.Where(r => r.SupplierId == s.Id).Sum(r => (decimal?)r.GrandTotal)),
            _ => q.OrderBy(s => s.CompanyName),
        };

        return await ordered.Select(s => new SupplierListItemDto(s.Id, s.Code, s.CompanyName, s.ContactName, s.Phone, s.Email, s.City,
                s.PaymentTermDays, s.Account != null ? s.Account.Balance : 0,
                db.PurchaseReceipts.Where(r => r.SupplierId == s.Id).Sum(r => (decimal?)r.GrandTotal) ?? 0,
                db.PurchaseReceipts.Where(r => r.SupplierId == s.Id).Max(r => (DateTime?)r.ReceiptDate),
                db.PurchaseReceiptItems.Where(i => i.PurchaseReceipt.SupplierId == s.Id).Select(i => i.MaterialId).Distinct().Count(),
                s.IsActive))
            .ToPagedAsync(query, ct);
    }

    public async Task<SupplierDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var s = await db.Suppliers.AsNoTracking().Include(x => x.Account).FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct)
                ?? throw NotFoundException.For("Tedarikçi", id);

        var receipts = db.PurchaseReceipts.AsNoTracking().Where(r => r.SupplierId == id);
        var total = await receipts.SumAsync(r => (decimal?)r.GrandTotal, ct) ?? 0;
        var count = await receipts.CountAsync(ct);
        var paid = await db.Payments.Where(p => p.SupplierId == id && p.Direction == PaymentDirection.Outgoing && !p.IsCancelled)
                       .SumAsync(p => (decimal?)p.Amount, ct) ?? 0;
        var openOrders = await db.PurchaseOrders.CountAsync(o => o.SupplierId == id &&
                                                                 (o.Status == PurchaseOrderStatus.Ordered || o.Status == PurchaseOrderStatus.PartiallyReceived), ct);

        var materialRows = await db.PurchaseReceiptItems.AsNoTracking()
            .Where(i => i.PurchaseReceipt.SupplierId == id)
            .Select(i => new { i.MaterialId, i.Material.Code, i.Material.Name, i.UnitPrice, i.Material.Unit, i.PurchaseReceipt.ReceiptDate })
            .ToListAsync(ct);
        var materials = materialRows.GroupBy(m => m.MaterialId)
            .Select(g => g.OrderByDescending(x => x.ReceiptDate).First())
            .Select(m => new SupplierMaterialDto(m.MaterialId, m.Code, m.Name, user.CanSeeCosts() ? m.UnitPrice : 0, m.Unit, m.ReceiptDate))
            .OrderBy(m => m.Name).ToList();

        var recentReceipts = await receipts.OrderByDescending(r => r.ReceiptDate).Take(10)
            .Select(r => new SupplierReceiptDto(r.Id, r.ReceiptNo, r.ReceiptDate, r.SupplierInvoiceNo, r.GrandTotal, r.DueDate))
            .ToListAsync(ct);
        var recentPayments = await db.Payments.AsNoTracking().Where(p => p.SupplierId == id).OrderByDescending(p => p.PaymentDate).Take(10)
            .Select(p => new RecentPaymentDto(p.Id, p.PaymentNo, p.PaymentDate, p.Amount, p.Method, p.IsCreditNote, p.IsCancelled))
            .ToListAsync(ct);

        return new SupplierDetailDto(s.Id, s.Code, s.CompanyName, s.ContactName, s.Phone, s.Email, s.Address, s.City, s.TaxNumber,
            s.TaxOffice, s.PaymentTermDays, s.Notes, s.IsActive, s.Account?.Balance ?? 0, total, paid, count, openOrders, materials,
            recentReceipts, recentPayments);
    }

    public async Task<SupplierDetailDto> SaveAsync(int? id, SupplierInput input, CancellationToken ct)
    {
        user.Require(Permissions.SuppliersManage);
        var savedId = await db.ExecuteInTransactionAsync(async token =>
        {
            var supplier = id is null
                ? new Supplier { Code = $"{DocumentPrefixes.Supplier}-{await numbers.NextRawAsync(DocumentPrefixes.Supplier, token):D4}" }
                : await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, token) ?? throw NotFoundException.For("Tedarikçi", id);

            supplier.CompanyName = input.CompanyName.Trim();
            supplier.ContactName = input.ContactName?.Trim();
            supplier.Phone = input.Phone?.Trim();
            supplier.Email = input.Email?.Trim().ToLowerInvariant();
            supplier.Address = input.Address?.Trim();
            supplier.City = input.City?.Trim();
            supplier.TaxNumber = input.TaxNumber?.Trim();
            supplier.TaxOffice = input.TaxOffice?.Trim();
            supplier.PaymentTermDays = input.PaymentTermDays;
            supplier.Notes = input.Notes?.Trim();
            supplier.IsActive = input.IsActive;

            if (id is null)
            {
                db.Suppliers.Add(supplier);
                await db.SaveChangesAsync(token);
                await ledger.GetOrCreateSupplierAccountAsync(supplier.Id, token);
            }

            await db.SaveChangesAsync(token);
            return supplier.Id;
        }, ct);

        return await GetAsync(savedId, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.SuppliersManage);
        var supplier = await db.Suppliers.Include(s => s.Account).FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted, ct)
                       ?? throw NotFoundException.For("Tedarikçi", id);
        if (supplier.Account is { Balance: not 0 })
        {
            throw new BusinessRuleException($"Tedarikçinin {Labels.Money(supplier.Account.Balance)} cari bakiyesi var. Bakiye kapanmadan silinemez.");
        }

        db.Suppliers.Remove(supplier);
        await db.SaveChangesAsync(ct);
    }

    public async Task<StatementDto> StatementAsync(int supplierId, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        var supplier = await db.Suppliers.AsNoTracking().FirstOrDefaultAsync(s => s.Id == supplierId, ct)
                       ?? throw NotFoundException.For("Tedarikçi", supplierId);
        var account = await ledger.GetOrCreateSupplierAccountAsync(supplierId, ct);
        if (account.Id == 0)
        {
            await db.SaveChangesAsync(ct);
        }

        return await AccountStatements.BuildAsync(db, clock, account.Id, supplier.CompanyName, AccountType.Supplier, from, to, ct);
    }
}
