using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Sales;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Intermediaries;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Intermediaries;

/// <summary>
/// Aracı satıcı yönetimi (ana işletme) ve iki tarafın da kullandığı çekirdek işlemler.
/// <para>
/// Finansal ayrım kuralı: ana işletmenin ciro ve kârı yalnız kendi <see cref="Sale"/> belgelerinden gelir (aracıya satış fiyatı).
/// Aracının son müşteri fiyatı, cirosu, fiyat farkı ve tahsilatları yalnız <see cref="IntermediarySale"/> /
/// <see cref="IntermediaryCollection"/> tablolarındadır ve ana işletme toplamlarına eklenmez.
/// </para>
/// </summary>
public sealed class IntermediaryService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    IPasswordHasher hasher,
    SalesService sales,
    IntermediaryStockService stock,
    SaleComposer composer,
    WarehouseResolver warehouses,
    AccountLedger accounts,
    IDocumentNumberService numbers,
    IAuditTrail audit)
{
    // =====================================================================================================
    // Yönetim
    // =====================================================================================================

    public async Task<IReadOnlyList<IntermediaryListItemDto>> ListAsync(CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var showCost = user.HasPermission(Permissions.CostsView);
        var (monthFrom, monthTo) = MonthRange();
        var items = await db.Intermediaries.AsNoTracking().OrderBy(i => i.Name)
            .Select(i => new { i.Id, i.Name, i.Phone, i.Email, i.IsActive, i.CustomerId, i.UserId })
            .ToListAsync(ct);
        var userEmails = await UserEmailsAsync(items.Where(i => i.UserId != null).Select(i => i.UserId!.Value), ct);

        var result = new List<IntermediaryListItemDto>();
        foreach (var i in items)
        {
            var month = await FiguresAsync(i.Id, monthFrom, monthTo, ct);
            result.Add(new IntermediaryListItemDto(i.Id, i.Name, i.Phone, i.Email, i.IsActive, i.CustomerId,
                i.UserId is { } uid ? userEmails.GetValueOrDefault(uid) : null, await BalanceAsync(i.CustomerId, ct), month,
                showCost ? await MainProfitAsync(i.Id, monthFrom, monthTo, ct) : null));
        }

        return result;
    }

    public async Task<IntermediaryDetailDto> GetAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var showCost = user.HasPermission(Permissions.CostsView);
        var i = await db.Intermediaries.AsNoTracking().Include(x => x.Customer).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw NotFoundException.For("Aracı", id);
        var login = i.UserId is { } uid ? await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid, ct) : null;
        var (monthFrom, monthTo) = MonthRange();
        var allFrom = DateTime.MinValue;
        var allTo = DateTime.MaxValue;
        return new IntermediaryDetailDto(i.Id, i.Name, i.Phone, i.Email, i.Notes, i.IsActive, i.CustomerId, i.Customer.Code, i.WarehouseId,
            i.Customer.PaymentTermDays, i.Customer.CreditLimit, login?.Email, login?.MustChangePassword ?? false, await BalanceAsync(i.CustomerId, ct),
            await FiguresAsync(i.Id, monthFrom, monthTo, ct), await FiguresAsync(i.Id, allFrom, allTo, ct),
            showCost ? await MainProfitAsync(i.Id, monthFrom, monthTo, ct) : null, showCost ? await MainProfitAsync(i.Id, allFrom, allTo, ct) : null,
            await SalesAsync(i.Id, null, null, 50, ct), await CollectionsAsync(i.Id, 50, ct), await HoldingsAsync(i, ct),
            await PurchasesAsync(i.CustomerId, 50, ct));
    }

    public async Task<IntermediaryDetailDto> SaveAsync(int? id, IntermediaryInput input, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var savedId = await db.ExecuteInTransactionAsync(async token =>
        {
            Intermediary entity;
            if (id is null)
            {
                // Aracı, ana işletmede toptan müşteri (cari) olarak açılır: borcu ve tahsilatları mevcut cari altyapısında izlenir.
                var customer = new Customer
                {
                    Code = $"{DocumentPrefixes.Customer}-{await numbers.NextRawAsync(DocumentPrefixes.Customer, token):D4}",
                    Type = CustomerType.Wholesale,
                    Notes = "Aracı satıcı cari hesabı",
                };
                db.Customers.Add(customer);
                entity = new Intermediary { Customer = customer };
                db.Intermediaries.Add(entity);
            }
            else
            {
                entity = await db.Intermediaries.Include(x => x.Customer).FirstOrDefaultAsync(x => x.Id == id, token)
                         ?? throw NotFoundException.For("Aracı", id);
            }

            entity.Name = input.Name.Trim();
            entity.Phone = input.Phone?.Trim();
            entity.Email = input.Email?.Trim();
            entity.Notes = input.Notes?.Trim();
            entity.IsActive = input.IsActive;
            entity.WarehouseId = null; // tek merkez depo
            entity.Customer.CompanyName = entity.Name;
            entity.Customer.Phone = entity.Phone;
            entity.Customer.Email = entity.Email;
            entity.Customer.PaymentTermDays = input.PaymentTermDays;
            entity.Customer.CreditLimit = input.CreditLimit;
            entity.Customer.IsActive = input.IsActive;

            await SaveLoginAsync(entity, input, token);
            await db.SaveChangesAsync(token);
            audit.Record(id is null ? $"Aracı satıcı eklendi: {entity.Name}" : $"Aracı satıcı güncellendi: {entity.Name}", nameof(Intermediary),
                entity.Id.ToString());
            return entity.Id;
        }, ct);

        return await GetAsync(savedId, ct);
    }

    /// <summary>Aracının giriş hesabı ("Aracı Satıcı" rolü). Yeni şifre verilirse ilk girişte değiştirmesi istenir.</summary>
    private async Task SaveLoginAsync(Intermediary entity, IntermediaryInput input, CancellationToken ct)
    {
        var email = input.LoginEmail?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(email))
        {
            return;
        }

        var existing = entity.UserId is { } uid ? await db.Users.FirstOrDefaultAsync(u => u.Id == uid, ct) : null;
        if (await db.Users.AnyAsync(u => u.Email == email && !u.IsDeleted && (existing == null || u.Id != existing.Id), ct))
        {
            throw new BusinessRuleException("Bu e-posta ile kayıtlı başka bir kullanıcı var.");
        }

        if (existing is null)
        {
            if (string.IsNullOrEmpty(input.LoginPassword))
            {
                throw new BusinessRuleException("Aracının giriş hesabı için geçici şifre girin.");
            }

            var role = await db.Roles.FirstOrDefaultAsync(r => r.Name == SystemRoles.Intermediary, ct)
                       ?? throw new BusinessRuleException("Aracı Satıcı rolü bulunamadı. Programı yeniden başlatın.");
            existing = new User { Email = email, FullName = entity.Name, IsActive = true, MustChangePassword = true };
            existing.UserRoles.Add(new UserRole { Role = role });
            db.Users.Add(existing);
            await db.SaveChangesAsync(ct);
            entity.UserId = existing.Id;
        }

        existing.Email = email;
        existing.FullName = entity.Name;
        existing.IsActive = entity.IsActive;
        if (!string.IsNullOrEmpty(input.LoginPassword))
        {
            existing.PasswordHash = hasher.Hash(input.LoginPassword);
            existing.MustChangePassword = true;
            existing.PasswordChangedAt = clock.UtcNow;
        }
    }

    /// <summary>
    /// Ana işletmenin dönem cirosu: doğrudan satışlar ve aracı üzerinden satışlar ayrı (kâr yalnız maliyet yetkisiyle).
    /// Aracı üzerinden = müşterisi aracının carisi olan satışlar (portal satışları ve aracıya yapılan diğer toptan sevkiyatlar);
    /// "Doğrudan / aracı satış ayrımı" raporu ile aynı kural.
    /// </summary>
    public async Task<ChannelSplitDto> ChannelSplitAsync(DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var showCost = user.HasPermission(Permissions.CostsView);
        var f = from ?? new DateOnly(clock.Today.Year, clock.Today.Month, 1);
        var t = to ?? clock.Today;
        var (fromUtc, toUtc) = clock.RangeUtc(f, t);
        var sales = db.Sales.AsNoTracking().Where(s => s.SaleDate >= fromUtc && s.SaleDate < toUtc && s.Status != SaleStatus.Cancelled);
        var intermediaryCustomers = db.Intermediaries.Select(i => (int?)i.CustomerId);
        var linked = db.Sales.Where(s => intermediaryCustomers.Contains(s.CustomerId)).Select(s => s.Id);

        var total = await sales.SumAsync(s => (decimal?)(s.NetTotal - s.ReturnedNetAmount), ct) ?? 0;
        var viaIntermediary = await sales.Where(s => linked.Contains(s.Id)).SumAsync(s => (decimal?)(s.NetTotal - s.ReturnedNetAmount), ct) ?? 0;
        decimal? totalProfit = null, viaProfit = null;
        if (showCost)
        {
            totalProfit = await sales.SumAsync(s => (decimal?)(s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost), ct) ?? 0;
            viaProfit = await sales.Where(s => linked.Contains(s.Id)).SumAsync(s => (decimal?)(s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost), ct) ?? 0;
        }

        var figures = await FiguresAsync(null, fromUtc, toUtc, ct);
        return new ChannelSplitDto(f, t, total, total - viaIntermediary, viaIntermediary, totalProfit, totalProfit - viaProfit, viaProfit,
            figures.EndTurnover, figures.IntermediaryMargin);
    }

    // =====================================================================================================
    // Çekirdek: iki adımlı aracılı satış
    // =====================================================================================================

    /// <summary>
    /// 1. adım — Ana işletme (Satıcı 1) ürünü aracıya (Satıcı 2) satar. Birim fiyat elle girilir. Normal toptan satış belgesi oluşur:
    /// ana işletmenin cirosu ve kârı yalnız bu belgeden gelir, stok burada (merkez depodan, FEFO) bir kez düşer, aracının carisine vadeli
    /// borç yazılır. Ürün aracının elindeki stoğa geçer. Aynı <see cref="IntermediaryPurchaseInput.ClientRequestId"/> tekrar gelirse
    /// yeni belge oluşmaz.
    /// </summary>
    public async Task<SaleDetailDto> SellToIntermediaryAsync(int intermediaryId, IntermediaryPurchaseInput input, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var intermediary = await db.Intermediaries.AsNoTracking().FirstOrDefaultAsync(i => i.Id == intermediaryId, ct)
                           ?? throw NotFoundException.For("Aracı", intermediaryId);
        if (!intermediary.IsActive)
        {
            throw new BusinessRuleException("Aracı pasif; satış yapılamaz.", "intermediary_inactive");
        }

        var requestId = "ARC-" + input.ClientRequestId.Trim();
        var existing = await db.Sales.Where(s => s.ClientRequestId == requestId).Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
        if (existing is { } existingId)
        {
            return await sales.GetAsync(existingId, ct);
        }

        var saleId = await db.ExecuteInTransactionAsync(async token =>
        {
            var customer = await db.Customers.Include(c => c.Account).FirstAsync(c => c.Id == intermediary.CustomerId, token);
            var variantIds = input.Lines.Select(l => l.ProductVariantId).Distinct().ToList();
            var variants = await db.ProductVariants.Include(v => v.Product).Where(v => variantIds.Contains(v.Id) && !v.IsDeleted)
                .ToDictionaryAsync(v => v.Id, token);
            foreach (var l in input.Lines)
            {
                if (!variants.TryGetValue(l.ProductVariantId, out var v))
                {
                    throw NotFoundException.For("Ürün", l.ProductVariantId);
                }

                if (!v.IsActive || !v.Product.IsActive)
                {
                    throw new BusinessRuleException($"{v.Product.Name} {v.Name} satışa kapalı.");
                }
            }

            var sale = new Sale
            {
                SaleNo = await numbers.NextAsync(DocumentPrefixes.WholesaleSale, token),
                Channel = SaleChannel.Wholesale,
                Status = SaleStatus.Completed,
                SaleDate = clock.UtcNow,
                CustomerId = customer.Id,
                Customer = customer,
                WarehouseId = await warehouses.CentralAsync(token),
                PricesIncludeVat = input.PricesIncludeVat,
                DueDate = clock.Today.AddDays(customer.PaymentTermDays),
                Notes = string.IsNullOrWhiteSpace(input.Notes) ? $"Aracıya satış — {intermediary.Name}" : $"Aracıya satış — {intermediary.Name}: {input.Notes.Trim()}",
                ClientRequestId = requestId,
            };
            db.Sales.Add(sale);
            await db.SaveChangesAsync(token);

            var composed = input.Lines.Select(l =>
            {
                var v = variants[l.ProductVariantId];
                return new ComposedLine(v.Id, l.Quantity, l.UnitPrice, 0, v.VatRate, false, "Aracıya elle girilen fiyat", ReferencePrice: v.WholesalePrice);
            }).ToList();
            await composer.ComposeAsync(sale, composed, 0, 0, token);

            if (customer.CreditLimit > 0 && (customer.Account?.Balance ?? 0) + sale.GrandTotal > customer.CreditLimit)
            {
                throw new BusinessRuleException(
                    $"Aracının risk limiti aşılıyor. Limit: {Labels.Money(customer.CreditLimit)}, mevcut borç: {Labels.Money(customer.Account?.Balance ?? 0)}.",
                    "credit_limit");
            }

            var account = await accounts.GetOrCreateCustomerAccountAsync(customer.Id, token);
            accounts.Post(account, new LedgerPosting(AccountTransactionType.Sale, sale.GrandTotal, 0,
                $"Aracıya satış {sale.SaleNo} ({intermediary.Name})", sale.SaleNo, nameof(Sale), sale.Id, sale.DueDate));
            audit.Record($"Aracıya satış: {sale.SaleNo} → {intermediary.Name}, {Labels.Money(sale.GrandTotal)} " +
                         $"({(sale.PricesIncludeVat ? "KDV dahil" : "KDV hariç")} elle girilen fiyatlarla).", nameof(Sale), sale.Id.ToString());
            await db.SaveChangesAsync(token);
            return sale.Id;
        }, ct);

        return await sales.GetAsync(saleId, ct);
    }

    internal Task<List<IntermediaryHoldingDto>> HoldingsAsync(Intermediary intermediary, CancellationToken ct) =>
        stock.HoldingsAsync(intermediary.Id, intermediary.CustomerId, ct);

    internal async Task<IReadOnlyList<IntermediaryPurchaseSummaryDto>> PurchasesAsync(int customerId, int take, CancellationToken ct) =>
        await db.Sales.AsNoTracking().Where(s => s.CustomerId == customerId)
            .OrderByDescending(s => s.SaleDate).ThenByDescending(s => s.Id).Take(take)
            .Select(s => new IntermediaryPurchaseSummaryDto(s.Id, s.SaleNo, s.SaleDate, s.Items.Sum(i => i.Quantity), s.NetTotal, s.GrandTotal,
                s.PricesIncludeVat, s.Status.ToString()))
            .ToListAsync(ct);

    /// <summary>
    /// 2. adım — Aracı (Satıcı 2) elindeki üründen kendi müşterisine (Satıcı 3) satar. Fiyat elle girilir. Yalnız aracının kayıtlarına
    /// yazılır: ana işletmenin stoğu, cirosu, kârı ve carisi değişmez. Elindeki stoktan fazlası satılamaz.
    /// Aynı <see cref="PortalSaleInput.ClientRequestId"/> ikinci kez gelirse ilk kayıt döner.
    /// </summary>
    internal async Task<int> RecordSaleAsync(Intermediary intermediary, PortalSaleInput input, CancellationToken ct)
    {
        var requestId = input.ClientRequestId.Trim();
        var existing = await db.IntermediarySales.Where(s => s.ClientRequestId == requestId && s.IntermediaryId == intermediary.Id)
            .Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
        if (existing is { } existingId)
        {
            return existingId;
        }

        if (!intermediary.IsActive)
        {
            throw new BusinessRuleException("Aracı hesabı pasif. Ana işletmeyle görüşün.", "intermediary_inactive");
        }

        return await db.ExecuteInTransactionAsync(async token =>
        {
            IntermediaryCustomer? endCustomer = null;
            if (input.CustomerId is { } endCustomerId)
            {
                endCustomer = await db.IntermediaryCustomers.FirstOrDefaultAsync(c => c.Id == endCustomerId && c.IntermediaryId == intermediary.Id, token)
                              ?? throw NotFoundException.For("Müşteri", endCustomerId);
            }

            var lines = input.Lines.GroupBy(l => (l.ProductVariantId, l.EndUnitPrice))
                .Select(g => new PortalSaleLineInput(g.Key.ProductVariantId, g.Sum(x => x.Quantity), g.Key.EndUnitPrice)).ToList();
            var holdings = (await HoldingsAsync(intermediary, token)).ToDictionary(h => h.ProductVariantId);
            foreach (var group in lines.GroupBy(l => l.ProductVariantId))
            {
                var wanted = group.Sum(l => l.Quantity);
                var onHand = holdings.TryGetValue(group.Key, out var h) ? h.OnHand : 0;
                if (wanted > onHand)
                {
                    var name = h?.ProductName ?? await db.ProductVariants.Where(v => v.Id == group.Key)
                        .Select(v => v.Product.Name + " " + v.Name).FirstOrDefaultAsync(token) ?? $"#{group.Key}";
                    throw new BusinessRuleException(
                        $"{name}: elinizde {onHand:0.##} adet var, {wanted:0.##} adet satılamaz. Önce ana işletmeden ürün alın.", "intermediary_stock");
                }
            }

            var record = new IntermediarySale
            {
                SaleNo = await numbers.NextAsync(DocumentPrefixes.IntermediarySale, token),
                IntermediaryId = intermediary.Id,
                IntermediaryCustomerId = endCustomer?.Id,
                SaleDate = clock.UtcNow,
                Notes = input.Notes?.Trim(),
                ClientRequestId = requestId,
                PricesIncludeVat = input.PricesIncludeVat,
            };
            foreach (var l in lines)
            {
                var h = holdings[l.ProductVariantId];
                // Girilen fiyat KDV dahilse KDV içinden ayrılır, hariçse üstüne eklenir. Ciro ve fiyat farkı KDV hariç tutardan hesaplanır
                // (ana işletmenin cirosu da KDV hariçtir).
                var entered = Money.Round(l.Quantity * l.EndUnitPrice);
                var net = input.PricesIncludeVat && h.VatRate > 0 ? Money.Round(entered / (1 + h.VatRate / 100m)) : entered;
                var vat = input.PricesIncludeVat ? entered - net : Money.Round(net * h.VatRate / 100m);
                record.Items.Add(new IntermediarySaleItem
                {
                    ProductVariantId = l.ProductVariantId,
                    Quantity = l.Quantity,
                    ReferencePrice = h.ReferencePrice,
                    PurchaseUnitPrice = h.AveragePurchasePrice,
                    EndUnitPrice = l.EndUnitPrice,
                    VatRate = h.VatRate,
                    PurchaseTotal = Money.Round(l.Quantity * h.AveragePurchasePrice),
                    EndTotal = net,
                    EndVatAmount = vat,
                });
            }

            record.EndTotal = record.Items.Sum(x => x.EndTotal);
            record.EndVatTotal = record.Items.Sum(x => x.EndVatAmount);
            record.EndGrandTotal = record.EndTotal + record.EndVatTotal;
            record.PurchaseTotal = record.Items.Sum(x => x.PurchaseTotal);
            record.Margin = record.EndTotal - record.PurchaseTotal;
            db.IntermediarySales.Add(record);

            if (input.Collection is { Amount: > 0 } collection)
            {
                db.IntermediaryCollections.Add(new IntermediaryCollection
                {
                    IntermediaryId = intermediary.Id,
                    IntermediaryCustomerId = endCustomer?.Id,
                    IntermediarySale = record,
                    CollectedAt = clock.UtcNow,
                    Amount = Money.Round(collection.Amount),
                    Method = NormalizeMethod(collection.Method),
                    Notes = "Satışta alınan",
                });
            }

            await db.SaveChangesAsync(token);
            audit.Record($"Aracının kendi müşterisine satışı: {record.SaleNo} ({intermediary.Name}), {Labels.Money(record.EndTotal)}. " +
                         "Ana işletmenin stoğu ve cirosu değişmedi.", nameof(IntermediarySale), record.Id.ToString());
            await db.SaveChangesAsync(token);
            return record.Id;
        }, ct);
    }

    /// <summary>
    /// Aracının kendi müşterisine satışını iptal eder: kayıt silinmez ("İptal" olur), ürünler aracının elindeki stoğa döner. Satışta alınan
    /// tahsilat varsa eksi tutarlı bir "tahsilat iadesi" satırıyla geri alınır. Ana işletmenin stoğu, cirosu ve carisi değişmez.
    /// </summary>
    internal async Task CancelEndSaleAsync(Intermediary intermediary, int saleId, string reason, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length < 3)
        {
            throw new BusinessRuleException("İptal gerekçesi yazın (en az 3 karakter).", "reason_required");
        }

        await db.ExecuteInTransactionAsync(async token =>
        {
            var sale = await db.IntermediarySales.FirstOrDefaultAsync(s => s.Id == saleId && s.IntermediaryId == intermediary.Id, token)
                       ?? throw NotFoundException.For("Satış", saleId);
            if (sale.Status == IntermediarySaleStatus.Cancelled)
            {
                throw new BusinessRuleException("Bu satış zaten iptal edilmiş.", "already_cancelled");
            }

            if (sale.SaleId is not null)
            {
                throw new BusinessRuleException(
                    "Bu kayıt eski (birleşik) akışla oluşturuldu; ana işletme belgesine bağlı. İptal için ana işletme satış belgesinden iade alın.",
                    "legacy_sale");
            }

            sale.Status = IntermediarySaleStatus.Cancelled;
            sale.CancelledAt = clock.UtcNow;
            sale.CancelReason = reason.Trim();
            var collected = await db.IntermediaryCollections.Where(c => c.IntermediarySaleId == sale.Id).SumAsync(c => (decimal?)c.Amount, token) ?? 0;
            if (collected > 0)
            {
                db.IntermediaryCollections.Add(new IntermediaryCollection
                {
                    IntermediaryId = intermediary.Id,
                    IntermediaryCustomerId = sale.IntermediaryCustomerId,
                    IntermediarySaleId = sale.Id,
                    CollectedAt = clock.UtcNow,
                    Amount = -collected,
                    Method = "Other",
                    Notes = $"Satış iptali — tahsilat iadesi ({sale.SaleNo})",
                });
            }

            audit.Record($"Aracı satışı iptal edildi: {sale.SaleNo} ({intermediary.Name}). Gerekçe: {sale.CancelReason}", nameof(IntermediarySale),
                sale.Id.ToString());
            await db.SaveChangesAsync(token);
            return sale.Id;
        }, ct);
    }

    /// <summary>Yönetim ekranından aracı satışını iptal.</summary>
    public async Task<IntermediarySaleDto> CancelEndSaleForAsync(int intermediaryId, int saleId, string reason, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var intermediary = await db.Intermediaries.AsNoTracking().FirstOrDefaultAsync(i => i.Id == intermediaryId, ct)
                           ?? throw NotFoundException.For("Aracı", intermediaryId);
        await CancelEndSaleAsync(intermediary, saleId, reason, ct);
        return (await SalesAsync(intermediaryId, null, null, 1000, ct)).First(s => s.Id == saleId);
    }

    /// <summary>Yönetim: aracının elindeki tek ürünün hareket geçmişi.</summary>
    public async Task<IReadOnlyList<IntermediaryStockMovementDto>> StockHistoryAsync(int intermediaryId, int variantId, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var intermediary = await db.Intermediaries.AsNoTracking().FirstOrDefaultAsync(i => i.Id == intermediaryId, ct)
                           ?? throw NotFoundException.For("Aracı", intermediaryId);
        return await stock.HistoryAsync(intermediary.Id, intermediary.CustomerId, variantId, ct);
    }

    /// <summary>Yönetim ekranından, aracı adına kendi müşterisine satış kaydı (aracının telefonu yoksa).</summary>
    public async Task<IntermediarySaleDto> RecordSaleForAsync(int intermediaryId, PortalSaleInput input, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var intermediary = await db.Intermediaries.AsNoTracking().FirstOrDefaultAsync(i => i.Id == intermediaryId, ct)
                           ?? throw NotFoundException.For("Aracı", intermediaryId);
        var id = await RecordSaleAsync(intermediary, input, ct);
        return (await SalesAsync(intermediaryId, null, null, 200, ct)).First(s => s.Id == id);
    }

    internal async Task<int> RecordCollectionAsync(Intermediary intermediary, PortalCollectionInput input, CancellationToken ct)
    {
        var requestId = input.ClientRequestId.Trim();
        var existing = await db.IntermediaryCollections.Where(c => c.ClientRequestId == requestId && c.IntermediaryId == intermediary.Id)
            .Select(c => (int?)c.Id).FirstOrDefaultAsync(ct);
        if (existing is { } existingId)
        {
            return existingId;
        }

        if (input.CustomerId is { } cid && !await db.IntermediaryCustomers.AnyAsync(c => c.Id == cid && c.IntermediaryId == intermediary.Id, ct))
        {
            throw NotFoundException.For("Müşteri", cid);
        }

        if (input.SaleId is { } sid && !await db.IntermediarySales.AnyAsync(s => s.Id == sid && s.IntermediaryId == intermediary.Id, ct))
        {
            throw NotFoundException.For("Satış", sid);
        }

        var entity = new IntermediaryCollection
        {
            IntermediaryId = intermediary.Id,
            IntermediaryCustomerId = input.CustomerId,
            IntermediarySaleId = input.SaleId,
            CollectedAt = clock.UtcNow,
            Amount = Money.Round(input.Amount),
            Method = NormalizeMethod(input.Method),
            Notes = input.Notes?.Trim(),
            ClientRequestId = requestId,
        };
        db.IntermediaryCollections.Add(entity);
        await db.SaveChangesAsync(ct);
        return entity.Id;
    }

    private static string NormalizeMethod(string? method) => method is "Cash" or "Card" or "BankTransfer" or "Other" ? method : "Other";

    // =====================================================================================================
    // Sorgular
    // =====================================================================================================

    internal (DateTime From, DateTime To) MonthRange()
    {
        var today = clock.Today;
        return clock.RangeUtc(new DateOnly(today.Year, today.Month, 1), today);
    }

    internal (DateTime From, DateTime To) TodayRange() => clock.RangeUtc(clock.Today, clock.Today);

    internal async Task<IntermediaryFigures> FiguresAsync(int? intermediaryId, DateTime fromUtc, DateTime toUtc, CancellationToken ct)
    {
        var sales = db.IntermediarySales.AsNoTracking()
            .Where(s => s.Status == IntermediarySaleStatus.Completed && s.SaleDate >= fromUtc && s.SaleDate < toUtc &&
                        (intermediaryId == null || s.IntermediaryId == intermediaryId));
        var count = await sales.CountAsync(ct);
        var end = await sales.SumAsync(s => (decimal?)s.EndTotal, ct) ?? 0;
        var margin = await sales.SumAsync(s => (decimal?)s.Margin, ct) ?? 0;
        // Ana işletmenin aracıya satış cirosu: aracı carisine kesilen satış belgeleri (KDV hariç, iadeler düşülmüş).
        var customerIds = db.Intermediaries.Where(i => intermediaryId == null || i.Id == intermediaryId).Select(i => (int?)i.CustomerId);
        var mainRevenue = await db.Sales.AsNoTracking()
            .Where(s => customerIds.Contains(s.CustomerId) && s.Status != SaleStatus.Cancelled && s.SaleDate >= fromUtc && s.SaleDate < toUtc)
            .SumAsync(s => (decimal?)(s.NetTotal - s.ReturnedNetAmount), ct) ?? 0;
        var collections = await db.IntermediaryCollections.AsNoTracking()
            .Where(c => c.CollectedAt >= fromUtc && c.CollectedAt < toUtc && (intermediaryId == null || c.IntermediaryId == intermediaryId))
            .SumAsync(c => (decimal?)c.Amount, ct) ?? 0;
        return new IntermediaryFigures(count, mainRevenue, end, margin, collections);
    }

    private async Task<decimal> MainProfitAsync(int intermediaryId, DateTime fromUtc, DateTime toUtc, CancellationToken ct) =>
        await db.Sales.AsNoTracking()
            .Where(s => db.Intermediaries.Any(i => i.Id == intermediaryId && i.CustomerId == s.CustomerId) && s.Status != SaleStatus.Cancelled &&
                        s.SaleDate >= fromUtc && s.SaleDate < toUtc)
            .SumAsync(s => (decimal?)(s.GrossProfit - s.ReturnedNetAmount + s.ReturnedCost), ct) ?? 0;

    internal async Task<decimal> BalanceAsync(int customerId, CancellationToken ct) =>
        await db.Accounts.AsNoTracking().Where(a => a.CustomerId == customerId).Select(a => (decimal?)a.Balance).FirstOrDefaultAsync(ct) ?? 0;

    internal async Task<IReadOnlyList<IntermediarySaleDto>> SalesAsync(int intermediaryId, DateTime? fromUtc, DateTime? toUtc, int take,
        CancellationToken ct)
    {
        var query = db.IntermediarySales.AsNoTracking().Where(s => s.IntermediaryId == intermediaryId);
        if (fromUtc is { } f)
        {
            query = query.Where(s => s.SaleDate >= f);
        }

        if (toUtc is { } t)
        {
            query = query.Where(s => s.SaleDate < t);
        }

        var rows = await query.OrderByDescending(s => s.SaleDate).ThenByDescending(s => s.Id).Take(take)
            .Include(s => s.IntermediaryCustomer)
            .Include(s => s.Sale)
            .Include(s => s.Items).ThenInclude(i => i.ProductVariant).ThenInclude(v => v.Product)
            .ToListAsync(ct);
        return rows.Select(ToDto).ToList();
    }

    internal static IntermediarySaleDto ToDto(IntermediarySale s) => new(s.Id, s.SaleNo, s.SaleDate, s.Status, s.IntermediaryCustomerId,
        s.IntermediaryCustomer?.Name, s.SaleId, s.Sale?.SaleNo, s.EndTotal, s.PurchaseTotal, s.Margin, s.Sale?.GrandTotal, s.Notes,
        s.Items.OrderBy(i => i.Id).Select(i => new IntermediarySaleLineDto(i.ProductVariantId, $"{i.ProductVariant.Product.Name} {i.ProductVariant.Name}",
            i.ProductVariant.Sku, i.Quantity, i.ReferencePrice, i.PurchaseUnitPrice, i.EndUnitPrice, i.PurchaseTotal, i.EndTotal, i.VatRate,
            i.EndVatAmount, i.ProductVariant.Barcode)).ToList(),
        s.PricesIncludeVat, s.EndVatTotal, s.EndGrandTotal, s.CancelledAt, s.CancelReason);

    internal async Task<IReadOnlyList<IntermediaryCollectionDto>> CollectionsAsync(int intermediaryId, int take, CancellationToken ct) =>
        await db.IntermediaryCollections.AsNoTracking().Where(c => c.IntermediaryId == intermediaryId)
            .OrderByDescending(c => c.CollectedAt).ThenByDescending(c => c.Id).Take(take)
            .Select(c => new IntermediaryCollectionDto(c.Id, c.CollectedAt, c.Amount, c.Method,
                c.IntermediaryCustomer != null ? c.IntermediaryCustomer.Name : null,
                c.IntermediarySale != null ? c.IntermediarySale.SaleNo : null, c.Notes))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<IntermediarySaleDto>> ListSalesAsync(int intermediaryId, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        user.Require(Permissions.IntermediariesManage);
        var (f, t) = clock.RangeUtc(from ?? clock.Today.AddDays(-30), to ?? clock.Today);
        return await SalesAsync(intermediaryId, f, t, 1000, ct);
    }

    private async Task<Dictionary<int, string>> UserEmailsAsync(IEnumerable<int> ids, CancellationToken ct)
    {
        var list = ids.ToList();
        return list.Count == 0
            ? []
            : await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Email, ct);
    }
}
