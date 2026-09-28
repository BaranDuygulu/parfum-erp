using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Inventory;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Platform;
using ParfumErp.Domain.Pricing;
using ParfumErp.Domain.Production;
using ParfumErp.Domain.Purchasing;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Infrastructure.Persistence.Interceptors;

/// <summary>
/// <see cref="IAuditable"/> varlıklardaki ekleme / değiştirme / silme işlemlerini alan bazında yakalar ve okunur
/// bir açıklamayla denetim kaydına yazar: "Admin Yönetici, Ocean Blue 100 ml perakende fiyatını 799,00 TL'den
/// 849,00 TL'ye değiştirdi."
/// </summary>
public sealed class AuditLogInterceptor(ICurrentUser currentUser, TimeProvider time) : SaveChangesInterceptor
{
    private static readonly HashSet<string> IgnoredProperties =
    [
        nameof(BaseEntity.CreatedAt), nameof(BaseEntity.UpdatedAt), nameof(BaseEntity.CreatedById),
        nameof(BaseEntity.UpdatedById), nameof(ISoftDelete.DeletedAt), nameof(ISoftDelete.DeletedById), "RowVersion",
        nameof(User.LastLoginAt), nameof(User.FailedLoginCount), nameof(User.LockoutEnd), nameof(Account.Balance),
        nameof(CashAccount.Balance), nameof(Payment.UnallocatedAmount),
    ];

    private static readonly HashSet<string> SensitiveProperties = [nameof(User.PasswordHash)];

    private static readonly HashSet<string> MoneyProperties =
    [
        nameof(ProductVariant.RetailPrice), nameof(ProductVariant.WholesalePrice), nameof(ProductVariant.UnitCost),
        nameof(PriceListItem.UnitPrice), nameof(Customer.CreditLimit), nameof(Payment.Amount),
        nameof(Material.LastPurchasePrice), nameof(WholesaleOrder.GrandTotal), nameof(WholesaleOrder.NetTotal),
        nameof(WholesaleOrder.VatTotal), nameof(WholesaleOrder.GrossAmount), nameof(WholesaleOrder.DiscountTotal),
        nameof(PurchaseOrder.GrandTotal),
    ];

    private static readonly Dictionary<string, string> PropertyLabels = new()
    {
        [nameof(ProductVariant.RetailPrice)] = "perakende fiyatı",
        [nameof(ProductVariant.WholesalePrice)] = "toptan fiyatı",
        [nameof(ProductVariant.UnitCost)] = "maliyeti",
        [nameof(ProductVariant.MinStock)] = "minimum stoğu",
        [nameof(ProductVariant.CaseSize)] = "koli içi adedi",
        [nameof(ProductVariant.VatRate)] = "KDV oranı",
        [nameof(ProductVariant.Barcode)] = "barkodu",
        [nameof(ProductVariant.Sku)] = "SKU'su",
        [nameof(ProductVariant.MinWholesaleQuantity)] = "minimum toptan miktarı",
        [nameof(PriceListItem.UnitPrice)] = "birim fiyatı",
        [nameof(PriceListItem.MinQuantity)] = "kademe başlangıcı",
        [nameof(Product.Name)] = "adı",
        [nameof(User.FullName)] = "adı",
        [nameof(User.Email)] = "e-postası",
        [nameof(User.IsActive)] = "aktiflik durumu",
        [nameof(User.MustChangePassword)] = "şifre değiştirme zorunluluğu",
        [nameof(Customer.CreditLimit)] = "risk limiti",
        [nameof(Customer.PaymentTermDays)] = "vadesi",
        [nameof(Customer.PriceListId)] = "fiyat listesi",
        [nameof(Customer.Phone)] = "telefonu",
        [nameof(Customer.Address)] = "adresi",
        [nameof(WholesaleOrder.Status)] = "durumu",
        [nameof(Material.LastPurchasePrice)] = "son alış fiyatı",
        [nameof(ISoftDelete.IsDeleted)] = "silinme durumu",
        [nameof(Role.DisplayName)] = "görünen adı",
    };

    /// <summary>Tutar alanlarının belirtme hâli ("perakende fiyatını 799 TL'den ... değiştirdi").</summary>
    private static readonly Dictionary<string, string> MoneyAccusative = new()
    {
        [nameof(ProductVariant.RetailPrice)] = "perakende fiyatını",
        [nameof(ProductVariant.WholesalePrice)] = "toptan fiyatını",
        [nameof(ProductVariant.UnitCost)] = "maliyetini",
        [nameof(PriceListItem.UnitPrice)] = "birim fiyatını",
        [nameof(Customer.CreditLimit)] = "risk limitini",
        [nameof(Material.LastPurchasePrice)] = "son alış fiyatını",
        [nameof(Payment.Amount)] = "tutarını",
    };

    private readonly List<PendingAudit> _pending = [];
    private bool _writing;

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
        InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        Capture(eventData.Context);
        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        Capture(eventData.Context);
        return base.SavingChanges(eventData, result);
    }

    public override async ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result,
        CancellationToken cancellationToken = default)
    {
        if (eventData.Context is { } context && _pending.Count > 0 && !_writing)
        {
            await WriteAsync(context, cancellationToken);
        }

        return await base.SavedChangesAsync(eventData, result, cancellationToken);
    }

    public override int SavedChanges(SaveChangesCompletedEventData eventData, int result)
    {
        if (eventData.Context is { } context && _pending.Count > 0 && !_writing)
        {
            WriteAsync(context, CancellationToken.None).GetAwaiter().GetResult();
        }

        return base.SavedChanges(eventData, result);
    }

    public override void SaveChangesFailed(DbContextErrorEventData eventData)
    {
        _pending.Clear();
        base.SaveChangesFailed(eventData);
    }

    public override Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        _pending.Clear();
        return base.SaveChangesFailedAsync(eventData, cancellationToken);
    }

    private void Capture(DbContext? context)
    {
        if (context is null || _writing || AuditScope.IsSuppressed)
        {
            return;
        }

        foreach (var entry in context.ChangeTracker.Entries().Where(e => e.Entity is IAuditable))
        {
            switch (entry.State)
            {
                case EntityState.Added:
                    _pending.Add(new PendingAudit(entry, AuditAction.Create, [], Snapshot(entry)));
                    break;
                case EntityState.Modified:
                {
                    var changes = entry.Properties
                        .Where(p => p.IsModified && !IgnoredProperties.Contains(p.Metadata.Name) &&
                                    !Equals(p.OriginalValue, p.CurrentValue))
                        .Select(p => new PropertyChange(p.Metadata.Name, p.OriginalValue, p.CurrentValue))
                        .ToList();
                    if (changes.Count == 0)
                    {
                        break;
                    }

                    var isSoftDelete = changes.Any(c => c.Name == nameof(ISoftDelete.IsDeleted) && c.New is true);
                    _pending.Add(new PendingAudit(entry, isSoftDelete ? AuditAction.Delete : AuditAction.Update, changes, null));
                    break;
                }
                case EntityState.Deleted:
                    _pending.Add(new PendingAudit(entry, AuditAction.Delete, [], null));
                    break;
            }
        }
    }

    private async Task WriteAsync(DbContext context, CancellationToken ct)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var user = currentUser.UserName ?? "Sistem";
        var items = _pending.ToList();
        _pending.Clear();

        foreach (var p in items)
        {
            var entity = p.Entry.Entity;
            var label = EntityLabel(entity);
            var name = await DisplayNameAsync(context, entity, ct);
            var id = p.Entry.Properties.FirstOrDefault(x => x.Metadata.IsPrimaryKey())?.CurrentValue?.ToString();

            string description;
            string? oldJson = null;
            string? newJson = null;
            switch (p.Action)
            {
                case AuditAction.Create:
                    description = $"{user}, {label} oluşturdu: {name}.";
                    newJson = Serialize(p.Snapshot);
                    break;
                case AuditAction.Delete:
                    description = $"{user}, {label} sildi: {name}.";
                    break;
                default:
                    description = DescribeUpdate(user, label, name, p.Changes);
                    oldJson = Serialize(p.Changes.ToDictionary(c => c.Name, c => Mask(c.Name, c.Old)));
                    newJson = Serialize(p.Changes.ToDictionary(c => c.Name, c => Mask(c.Name, c.New)));
                    break;
            }

            context.Set<AuditLog>().Add(new AuditLog
            {
                CreatedAt = now,
                UserId = currentUser.UserId,
                UserName = currentUser.UserName,
                Action = p.Action,
                EntityType = entity.GetType().Name,
                EntityId = id,
                Description = description.Length > 1990 ? description[..1990] + "…" : description,
                OldValues = oldJson,
                NewValues = newJson,
                IpAddress = currentUser.IpAddress,
            });
        }

        _writing = true;
        try
        {
            await context.SaveChangesAsync(ct);
        }
        finally
        {
            _writing = false;
        }
    }

    private static string DescribeUpdate(string user, string label, string name, IReadOnlyList<PropertyChange> changes)
    {
        if (changes.Count == 1)
        {
            var c = changes[0];
            if (SensitiveProperties.Contains(c.Name))
            {
                return $"{user}, {name} kullanıcısının şifresini değiştirdi.";
            }

            if (MoneyProperties.Contains(c.Name) && c.Old is decimal o && c.New is decimal n)
            {
                var what = MoneyAccusative.GetValueOrDefault(c.Name, "tutarını");
                return $"{user}, {name} {what} {Labels.Money(o)}'den {Labels.Money(n)}'ye değiştirdi.";
            }

            return $"{user}, {name} {Label(c.Name)}: {Format(c.Name, c.Old)} → {Format(c.Name, c.New)}.";
        }

        var parts = changes.Take(6).Select(c => SensitiveProperties.Contains(c.Name)
            ? "şifre değiştirildi"
            : $"{Label(c.Name)}: {Format(c.Name, c.Old)} → {Format(c.Name, c.New)}");
        var more = changes.Count > 6 ? $" (+{changes.Count - 6} alan)" : "";
        return $"{user}, {label} güncelledi: {name} — {string.Join("; ", parts)}{more}.";
    }

    private static string Label(string property) => PropertyLabels.GetValueOrDefault(property, property);

    private static string Format(string property, object? value) => value switch
    {
        null => "—",
        decimal d when MoneyProperties.Contains(property) => Labels.Money(d),
        decimal d => d.ToString("0.####", Labels.Tr),
        bool b => b ? "Evet" : "Hayır",
        DateTime dt => dt.ToString("dd.MM.yyyy HH:mm", CultureInfo.InvariantCulture),
        DateOnly d => d.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture),
        WholesaleOrderStatus s => Labels.OrderStatus(s),
        ProductionOrderStatus s => Labels.ProductionStatus(s),
        PurchaseOrderStatus s => Labels.PurchaseStatus(s),
        _ => value.ToString() ?? "—",
    };

    private static object? Mask(string property, object? value) =>
        SensitiveProperties.Contains(property) ? "***" : value;

    private static Dictionary<string, object?> Snapshot(EntityEntry entry) =>
        entry.Properties
            .Where(p => !IgnoredProperties.Contains(p.Metadata.Name) && !p.Metadata.IsPrimaryKey())
            .ToDictionary(p => p.Metadata.Name, p => Mask(p.Metadata.Name, p.CurrentValue));

    private static string? Serialize(object? value) =>
        value is null ? null : JsonSerializer.Serialize(value, JsonOptions);

    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = false };

    private static string EntityLabel(object entity) => entity switch
    {
        User => "kullanıcı",
        Role => "rol",
        Brand => "marka",
        Category => "kategori",
        Product => "ürün",
        ProductVariant => "ürün varyantı",
        Material => "malzeme",
        PriceList => "fiyat listesi",
        PriceListItem => "fiyat kademesi",
        CustomerPriceListItem => "müşteri özel fiyatı",
        Warehouse => "depo",
        Recipe => "reçete",
        ProductionOrder => "üretim emri",
        Customer => "müşteri",
        Supplier => "tedarikçi",
        WholesaleOrder => "toptan sipariş",
        PurchaseOrder => "satın alma siparişi",
        CashAccount => "kasa/banka hesabı",
        Payment => "tahsilat/ödeme",
        _ => entity.GetType().Name,
    };

    private static async Task<string> DisplayNameAsync(DbContext context, object entity, CancellationToken ct)
    {
        switch (entity)
        {
            case ProductVariant v:
            {
                var productName = v.Product?.Name ?? await context.Set<Product>().IgnoreQueryFilters()
                    .Where(p => p.Id == v.ProductId).Select(p => p.Name).FirstOrDefaultAsync(ct);
                return $"{productName} {v.Name}".Trim();
            }
            case PriceListItem i:
            {
                var variant = await context.Set<ProductVariant>().Where(x => x.Id == i.ProductVariantId)
                    .Select(x => x.Product.Name + " " + x.Name).FirstOrDefaultAsync(ct);
                return $"{variant} ({i.MinQuantity}+ adet)";
            }
            case CustomerPriceListItem c:
            {
                var variant = await context.Set<ProductVariant>().Where(x => x.Id == c.ProductVariantId)
                    .Select(x => x.Product.Name + " " + x.Name).FirstOrDefaultAsync(ct);
                var customer = await context.Set<Customer>().Where(x => x.Id == c.CustomerId)
                    .Select(x => x.CompanyName ?? (x.FirstName + " " + x.LastName)).FirstOrDefaultAsync(ct);
                return $"{customer} — {variant}";
            }
            case User u:
                return u.FullName;
            case Customer c:
                return c.DisplayName;
            case Supplier s:
                return s.CompanyName;
            case WholesaleOrder o:
                return o.OrderNo;
            case PurchaseOrder o:
                return o.OrderNo;
            case ProductionOrder o:
                return o.OrderNo;
            case Payment p:
                return p.PaymentNo;
            case Role r:
                return r.DisplayName;
            case Recipe r:
                return r.Name;
        }

        var nameProperty = entity.GetType().GetProperty("Name");
        return nameProperty?.GetValue(entity)?.ToString() ?? entity.GetType().Name;
    }

    private sealed record PropertyChange(string Name, object? Old, object? New);

    private sealed record PendingAudit(
        EntityEntry Entry,
        AuditAction Action,
        IReadOnlyList<PropertyChange> Changes,
        Dictionary<string, object?>? Snapshot);
}
