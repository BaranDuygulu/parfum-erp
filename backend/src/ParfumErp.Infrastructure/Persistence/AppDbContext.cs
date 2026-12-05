using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Intermediaries;
using ParfumErp.Domain.Inventory;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Platform;
using ParfumErp.Domain.Pricing;
using ParfumErp.Domain.Production;
using ParfumErp.Domain.Purchasing;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Infrastructure.Persistence;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options), IAppDbContext
{
    private const int MaxAttempts = 3;

    public DbSet<User> Users => Set<User>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();
    public DbSet<RolePermission> RolePermissions => Set<RolePermission>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<UserSession> UserSessions => Set<UserSession>();
    public DbSet<MobileSyncEvent> MobileSyncEvents => Set<MobileSyncEvent>();
    public DbSet<PasswordResetRequest> PasswordResetRequests => Set<PasswordResetRequest>();

    public DbSet<Brand> Brands => Set<Brand>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<ProductVariant> ProductVariants => Set<ProductVariant>();
    public DbSet<Barcode> Barcodes => Set<Barcode>();
    public DbSet<Material> Materials => Set<Material>();

    public DbSet<PriceList> PriceLists => Set<PriceList>();
    public DbSet<PriceListItem> PriceListItems => Set<PriceListItem>();
    public DbSet<CustomerPriceListItem> CustomerPriceListItems => Set<CustomerPriceListItem>();
    public DbSet<PriceHistory> PriceHistories => Set<PriceHistory>();
    public DbSet<CostHistory> CostHistories => Set<CostHistory>();

    public DbSet<Warehouse> Warehouses => Set<Warehouse>();
    public DbSet<StockBalance> StockBalances => Set<StockBalance>();
    public DbSet<StockLot> StockLots => Set<StockLot>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<StockDocument> StockDocuments => Set<StockDocument>();
    public DbSet<StockDocumentLine> StockDocumentLines => Set<StockDocumentLine>();

    public DbSet<Recipe> Recipes => Set<Recipe>();
    public DbSet<RecipeVersion> RecipeVersions => Set<RecipeVersion>();
    public DbSet<RecipeItem> RecipeItems => Set<RecipeItem>();
    public DbSet<ProductionOrder> ProductionOrders => Set<ProductionOrder>();
    public DbSet<ProductionOrderItem> ProductionOrderItems => Set<ProductionOrderItem>();
    public DbSet<ProductionBatch> ProductionBatches => Set<ProductionBatch>();
    public DbSet<ProductionConsumption> ProductionConsumptions => Set<ProductionConsumption>();

    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<AccountTransaction> AccountTransactions => Set<AccountTransaction>();

    public DbSet<Sale> Sales => Set<Sale>();
    public DbSet<SaleItem> SaleItems => Set<SaleItem>();
    public DbSet<SaleItemLot> SaleItemLots => Set<SaleItemLot>();
    public DbSet<SalePayment> SalePayments => Set<SalePayment>();
    public DbSet<CardPaymentTransaction> CardPaymentTransactions => Set<CardPaymentTransaction>();
    public DbSet<EDocument> EDocuments => Set<EDocument>();
    public DbSet<WholesaleOrder> WholesaleOrders => Set<WholesaleOrder>();
    public DbSet<WholesaleOrderItem> WholesaleOrderItems => Set<WholesaleOrderItem>();
    public DbSet<Return> Returns => Set<Return>();
    public DbSet<ReturnItem> ReturnItems => Set<ReturnItem>();

    public DbSet<PurchaseOrder> PurchaseOrders => Set<PurchaseOrder>();
    public DbSet<PurchaseOrderItem> PurchaseOrderItems => Set<PurchaseOrderItem>();
    public DbSet<PurchaseReceipt> PurchaseReceipts => Set<PurchaseReceipt>();
    public DbSet<PurchaseReceiptItem> PurchaseReceiptItems => Set<PurchaseReceiptItem>();

    public DbSet<CashAccount> CashAccounts => Set<CashAccount>();
    public DbSet<CashTransaction> CashTransactions => Set<CashTransaction>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<PaymentAllocation> PaymentAllocations => Set<PaymentAllocation>();

    public DbSet<Intermediary> Intermediaries => Set<Intermediary>();
    public DbSet<IntermediaryCustomer> IntermediaryCustomers => Set<IntermediaryCustomer>();
    public DbSet<IntermediarySale> IntermediarySales => Set<IntermediarySale>();
    public DbSet<IntermediarySaleItem> IntermediarySaleItems => Set<IntermediarySaleItem>();
    public DbSet<IntermediaryCollection> IntermediaryCollections => Set<IntermediaryCollection>();

    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();


    public DbSet<Setting> Settings => Set<Setting>();
    public DbSet<NumberSequence> NumberSequences => Set<NumberSequence>();
    public DbSet<IntegrationLog> IntegrationLogs => Set<IntegrationLog>();

    public async Task<T> ExecuteInTransactionAsync<T>(Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default)
    {
        // İç içe çağrı: dıştaki transaction'a katıl.
        if (Database.CurrentTransaction is not null)
        {
            return await operation(cancellationToken);
        }

        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var strategy = Database.CreateExecutionStrategy();
                var run = 0;
                return await strategy.ExecuteAsync(async ct =>
                {
                    if (run++ > 0)
                    {
                        ChangeTracker.Clear();
                    }

                    await using var transaction = await Database.BeginTransactionAsync(ct);
                    var result = await operation(ct);
                    await SaveChangesAsync(ct);
                    await transaction.CommitAsync(ct);
                    return result;
                }, cancellationToken);
            }
            catch (DbUpdateConcurrencyException) when (attempt < MaxAttempts)
            {
                // Aynı stok/cari satırı eşzamanlı değişti: izlenen durumu at ve işlemi baştan dene.
                ChangeTracker.Clear();
            }
            catch
            {
                ChangeTracker.Clear();
                throw;
            }
        }
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder builder)
    {
        builder.Properties<decimal>().HavePrecision(18, 4);
        builder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(40);
        builder.Properties<DateTime>().HaveConversion<UtcDateTimeConverter>();
        builder.Properties<DateTime?>().HaveConversion<NullableUtcDateTimeConverter>();
        builder.Properties<string>().HaveMaxLength(400);
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);

        // Varsayılan: kayıtlar zincirleme silinmez (belgeler asla fiziksel silinmez; ana veri soft delete).
        foreach (var fk in modelBuilder.Model.GetEntityTypes().SelectMany(e => e.GetForeignKeys()))
        {
            if (fk.DeleteBehavior == DeleteBehavior.Cascade && !fk.IsOwnership &&
                !CascadeAllowed.Contains((fk.PrincipalEntityType.ClrType, fk.DeclaringEntityType.ClrType)))
            {
                fk.DeleteBehavior = DeleteBehavior.Restrict;
            }
        }
    }

    /// <summary>Belge ↔ satır gibi bütünleşik parçalar: üst kayıttan çıkarılan satır silinir.</summary>
    private static readonly HashSet<(Type Principal, Type Dependent)> CascadeAllowed =
    [
        (typeof(User), typeof(UserRole)),
        (typeof(Role), typeof(UserRole)),
        (typeof(Role), typeof(RolePermission)),
        (typeof(User), typeof(RefreshToken)),
        (typeof(ProductVariant), typeof(Barcode)),
        (typeof(PriceList), typeof(PriceListItem)),
        (typeof(RecipeVersion), typeof(RecipeItem)),
        (typeof(ProductionOrder), typeof(ProductionOrderItem)),
        (typeof(ProductionBatch), typeof(ProductionConsumption)),
        (typeof(StockDocument), typeof(StockDocumentLine)),
        (typeof(Sale), typeof(SaleItem)),
        (typeof(SaleItem), typeof(SaleItemLot)),
        (typeof(Sale), typeof(SalePayment)),
        (typeof(WholesaleOrder), typeof(WholesaleOrderItem)),
        (typeof(Return), typeof(ReturnItem)),
        (typeof(PurchaseOrder), typeof(PurchaseOrderItem)),
        (typeof(PurchaseReceipt), typeof(PurchaseReceiptItem)),
        (typeof(Payment), typeof(PaymentAllocation)),
        (typeof(IntermediarySale), typeof(IntermediarySaleItem)),
    ];

    // Tüm zamanlar UTC saklanır; okunurken Kind=Utc işaretlenir (JSON'da "Z" sonekiyle döner).
    private sealed class UtcDateTimeConverter() : ValueConverter<DateTime, DateTime>(
        v => v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : DateTime.SpecifyKind(v, DateTimeKind.Utc),
        v => DateTime.SpecifyKind(v, DateTimeKind.Utc));

    private sealed class NullableUtcDateTimeConverter() : ValueConverter<DateTime?, DateTime?>(
        v => v == null ? v : v.Value.Kind == DateTimeKind.Local ? v.Value.ToUniversalTime() : DateTime.SpecifyKind(v.Value, DateTimeKind.Utc),
        v => v == null ? v : DateTime.SpecifyKind(v.Value, DateTimeKind.Utc));
}
