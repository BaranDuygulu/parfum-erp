using Microsoft.EntityFrameworkCore;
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

namespace ParfumErp.Application.Abstractions;

/// <summary>
/// Uygulama katmanının veritabanına açılan kapısı. EF Core LINQ doğrudan kullanılır (parametreli sorgular →
/// SQL injection koruması). Birden çok tabloyu etkileyen iş işlemleri <see cref="ExecuteInTransactionAsync{T}"/> ile
/// tek transaction içinde çalışır.
/// </summary>
public interface IAppDbContext
{
    DbSet<User> Users { get; }
    DbSet<Role> Roles { get; }
    DbSet<UserRole> UserRoles { get; }
    DbSet<RolePermission> RolePermissions { get; }
    DbSet<RefreshToken> RefreshTokens { get; }
    DbSet<UserSession> UserSessions { get; }
    DbSet<MobileSyncEvent> MobileSyncEvents { get; }
    DbSet<PasswordResetRequest> PasswordResetRequests { get; }

    DbSet<Brand> Brands { get; }
    DbSet<Category> Categories { get; }
    DbSet<Product> Products { get; }
    DbSet<ProductVariant> ProductVariants { get; }
    DbSet<Barcode> Barcodes { get; }
    DbSet<Material> Materials { get; }

    DbSet<PriceList> PriceLists { get; }
    DbSet<PriceListItem> PriceListItems { get; }
    DbSet<CustomerPriceListItem> CustomerPriceListItems { get; }
    DbSet<PriceHistory> PriceHistories { get; }
    DbSet<CostHistory> CostHistories { get; }

    DbSet<Warehouse> Warehouses { get; }
    DbSet<StockBalance> StockBalances { get; }
    DbSet<StockLot> StockLots { get; }
    DbSet<StockMovement> StockMovements { get; }
    DbSet<StockDocument> StockDocuments { get; }
    DbSet<StockDocumentLine> StockDocumentLines { get; }

    DbSet<Recipe> Recipes { get; }
    DbSet<RecipeVersion> RecipeVersions { get; }
    DbSet<RecipeItem> RecipeItems { get; }
    DbSet<ProductionOrder> ProductionOrders { get; }
    DbSet<ProductionOrderItem> ProductionOrderItems { get; }
    DbSet<ProductionBatch> ProductionBatches { get; }
    DbSet<ProductionConsumption> ProductionConsumptions { get; }

    DbSet<Customer> Customers { get; }
    DbSet<Supplier> Suppliers { get; }
    DbSet<Account> Accounts { get; }
    DbSet<AccountTransaction> AccountTransactions { get; }

    DbSet<Sale> Sales { get; }
    DbSet<SaleItem> SaleItems { get; }
    DbSet<SaleItemLot> SaleItemLots { get; }
    DbSet<SalePayment> SalePayments { get; }
    DbSet<CardPaymentTransaction> CardPaymentTransactions { get; }
    DbSet<EDocument> EDocuments { get; }
    DbSet<WholesaleOrder> WholesaleOrders { get; }
    DbSet<WholesaleOrderItem> WholesaleOrderItems { get; }
    DbSet<Return> Returns { get; }
    DbSet<ReturnItem> ReturnItems { get; }

    DbSet<PurchaseOrder> PurchaseOrders { get; }
    DbSet<PurchaseOrderItem> PurchaseOrderItems { get; }
    DbSet<PurchaseReceipt> PurchaseReceipts { get; }
    DbSet<PurchaseReceiptItem> PurchaseReceiptItems { get; }

    DbSet<CashAccount> CashAccounts { get; }
    DbSet<CashTransaction> CashTransactions { get; }
    DbSet<Payment> Payments { get; }
    DbSet<PaymentAllocation> PaymentAllocations { get; }

    DbSet<Intermediary> Intermediaries { get; }
    DbSet<IntermediaryCustomer> IntermediaryCustomers { get; }
    DbSet<IntermediarySale> IntermediarySales { get; }
    DbSet<IntermediarySaleItem> IntermediarySaleItems { get; }
    DbSet<IntermediaryCollection> IntermediaryCollections { get; }

    DbSet<AuditLog> AuditLogs { get; }
    DbSet<Setting> Settings { get; }
    DbSet<NumberSequence> NumberSequences { get; }
    DbSet<IntegrationLog> IntegrationLogs { get; }

    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// İşlemi tek transaction içinde çalıştırır. Eşzamanlılık çakışmasında (aynı stok satırını iki kasa
    /// aynı anda düşürürse) değişiklikleri atıp işlemi baştan en fazla 3 kez dener; bu yüzden
    /// <paramref name="operation"/> her denemede verisini yeniden okumalıdır.
    /// </summary>
    Task<T> ExecuteInTransactionAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default);
}
