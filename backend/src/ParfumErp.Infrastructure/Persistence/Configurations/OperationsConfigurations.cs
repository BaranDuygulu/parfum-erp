using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ParfumErp.Domain.Finance;
using ParfumErp.Domain.Inventory;
using ParfumErp.Domain.Parties;
using ParfumErp.Domain.Production;
using ParfumErp.Domain.Purchasing;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Infrastructure.Persistence.Configurations;

internal sealed class WarehouseConfiguration : IEntityTypeConfiguration<Warehouse>
{
    public void Configure(EntityTypeBuilder<Warehouse> b)
    {
        b.Property(x => x.Code).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Address).HasMaxLength(500);
        b.HasIndex(x => x.Code).IsUnique().HasFilter("[IsDeleted] = 0");
    }
}

internal sealed class StockBalanceConfiguration : IEntityTypeConfiguration<StockBalance>
{
    public void Configure(EntityTypeBuilder<StockBalance> b)
    {
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasIndex(x => new { x.WarehouseId, x.ProductVariantId }).IsUnique().HasFilter("[ProductVariantId] IS NOT NULL");
        b.HasIndex(x => new { x.WarehouseId, x.MaterialId }).IsUnique().HasFilter("[MaterialId] IS NOT NULL");
        b.HasIndex(x => x.ProductVariantId);
        b.HasIndex(x => x.MaterialId);
        b.ToTable("Stock", t => t.HasCheckConstraint("CK_Stock_OneItem",
            "([ProductVariantId] IS NULL AND [MaterialId] IS NOT NULL) OR ([ProductVariantId] IS NOT NULL AND [MaterialId] IS NULL)"));
        b.ToTable(t => t.HasCheckConstraint("CK_Stock_NonNegative", "[Quantity] >= 0"));
    }
}

internal sealed class StockLotConfiguration : IEntityTypeConfiguration<StockLot>
{
    public void Configure(EntityTypeBuilder<StockLot> b)
    {
        b.Property(x => x.LotNo).HasMaxLength(60).IsRequired();
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasIndex(x => new { x.ProductVariantId, x.WarehouseId, x.RemainingQuantity });
        b.HasIndex(x => new { x.MaterialId, x.WarehouseId, x.RemainingQuantity });
        b.HasIndex(x => x.LotNo);
        b.HasIndex(x => x.ExpiryDate);
        b.HasOne(x => x.Supplier).WithMany().HasForeignKey(x => x.SupplierId);
        b.HasOne<ProductionBatch>().WithMany().HasForeignKey(x => x.ProductionBatchId);
        b.ToTable(t =>
        {
            t.HasCheckConstraint("CK_StockLots_OneItem",
                "([ProductVariantId] IS NULL AND [MaterialId] IS NOT NULL) OR ([ProductVariantId] IS NOT NULL AND [MaterialId] IS NULL)");
            t.HasCheckConstraint("CK_StockLots_NonNegative", "[RemainingQuantity] >= 0");
        });
    }
}

internal sealed class StockMovementConfiguration : IEntityTypeConfiguration<StockMovement>
{
    public void Configure(EntityTypeBuilder<StockMovement> b)
    {
        b.Property(x => x.SourceType).HasMaxLength(60).IsRequired();
        b.Property(x => x.DocumentNo).HasMaxLength(Lengths.Code);
        b.Property(x => x.Note).HasMaxLength(500);
        b.HasIndex(x => x.CreatedAt);
        b.HasIndex(x => new { x.ProductVariantId, x.CreatedAt });
        b.HasIndex(x => new { x.MaterialId, x.CreatedAt });
        b.HasIndex(x => new { x.SourceType, x.SourceId });
        b.HasIndex(x => new { x.Type, x.CreatedAt });
        b.HasOne(x => x.StockLot).WithMany().HasForeignKey(x => x.StockLotId);
    }
}

internal sealed class StockDocumentConfiguration : IEntityTypeConfiguration<StockDocument>
{
    public void Configure(EntityTypeBuilder<StockDocument> b)
    {
        b.Property(x => x.DocumentNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Reason).HasMaxLength(200);
        b.Property(x => x.Note).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.DocumentNo).IsUnique();
        b.HasIndex(x => x.DocumentDate);
        b.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId);
        b.HasOne(x => x.TargetWarehouse).WithMany().HasForeignKey(x => x.TargetWarehouseId);
        b.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId);
        b.HasMany(x => x.Lines).WithOne(x => x.StockDocument).HasForeignKey(x => x.StockDocumentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class StockDocumentLineConfiguration : IEntityTypeConfiguration<StockDocumentLine>
{
    public void Configure(EntityTypeBuilder<StockDocumentLine> b)
    {
        b.Property(x => x.LotNo).HasMaxLength(60);
    }
}

internal sealed class RecipeConfiguration : IEntityTypeConfiguration<Recipe>
{
    public void Configure(EntityTypeBuilder<Recipe> b)
    {
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.ProductVariantId).IsUnique().HasFilter("[IsDeleted] = 0");
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
        b.HasMany(x => x.Versions).WithOne(x => x.Recipe).HasForeignKey(x => x.RecipeId);
        b.HasOne(x => x.ActiveVersion).WithMany().HasForeignKey(x => x.ActiveVersionId);
    }
}

internal sealed class RecipeVersionConfiguration : IEntityTypeConfiguration<RecipeVersion>
{
    public void Configure(EntityTypeBuilder<RecipeVersion> b)
    {
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.HasIndex(x => new { x.RecipeId, x.VersionNo }).IsUnique();
        b.HasMany(x => x.Items).WithOne(x => x.RecipeVersion).HasForeignKey(x => x.RecipeVersionId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class RecipeItemConfiguration : IEntityTypeConfiguration<RecipeItem>
{
    public void Configure(EntityTypeBuilder<RecipeItem> b)
    {
        b.Property(x => x.Note).HasMaxLength(500);
        b.HasOne(x => x.Material).WithMany().HasForeignKey(x => x.MaterialId);
    }
}

internal sealed class ProductionOrderConfiguration : IEntityTypeConfiguration<ProductionOrder>
{
    public void Configure(EntityTypeBuilder<ProductionOrder> b)
    {
        b.Property(x => x.OrderNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.OrderNo).IsUnique();
        b.HasIndex(x => new { x.Status, x.PlannedDate });
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
        b.HasOne(x => x.RecipeVersion).WithMany().HasForeignKey(x => x.RecipeVersionId);
        b.HasOne(x => x.SourceWarehouse).WithMany().HasForeignKey(x => x.SourceWarehouseId);
        b.HasOne(x => x.TargetWarehouse).WithMany().HasForeignKey(x => x.TargetWarehouseId);
        b.HasMany(x => x.Items).WithOne(x => x.ProductionOrder).HasForeignKey(x => x.ProductionOrderId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class ProductionOrderItemConfiguration : IEntityTypeConfiguration<ProductionOrderItem>
{
    public void Configure(EntityTypeBuilder<ProductionOrderItem> b)
    {
        b.HasOne(x => x.Material).WithMany().HasForeignKey(x => x.MaterialId);
    }
}

internal sealed class ProductionBatchConfiguration : IEntityTypeConfiguration<ProductionBatch>
{
    public void Configure(EntityTypeBuilder<ProductionBatch> b)
    {
        b.Property(x => x.BatchNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.BatchNo).IsUnique();
        b.HasIndex(x => x.ProductionDate);
        b.HasOne(x => x.ProductionOrder).WithOne(x => x.Batch).HasForeignKey<ProductionBatch>(x => x.ProductionOrderId);
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
        b.HasOne(x => x.RecipeVersion).WithMany().HasForeignKey(x => x.RecipeVersionId);
        b.HasMany(x => x.Consumptions).WithOne(x => x.ProductionBatch).HasForeignKey(x => x.ProductionBatchId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class ProductionConsumptionConfiguration : IEntityTypeConfiguration<ProductionConsumption>
{
    public void Configure(EntityTypeBuilder<ProductionConsumption> b)
    {
        b.Property(x => x.LotNo).HasMaxLength(60);
        b.HasOne(x => x.Material).WithMany().HasForeignKey(x => x.MaterialId);
        b.HasOne(x => x.StockLot).WithMany().HasForeignKey(x => x.StockLotId);
        b.HasIndex(x => x.MaterialId);
    }
}

internal sealed class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    public void Configure(EntityTypeBuilder<Customer> b)
    {
        b.Property(x => x.Code).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.FirstName).HasMaxLength(100);
        b.Property(x => x.LastName).HasMaxLength(100);
        b.Property(x => x.CompanyName).HasMaxLength(Lengths.Name);
        b.Property(x => x.Phone).HasMaxLength(40);
        b.Property(x => x.Email).HasMaxLength(256);
        b.Property(x => x.Address).HasMaxLength(500);
        b.Property(x => x.City).HasMaxLength(80);
        b.Property(x => x.District).HasMaxLength(80);
        b.Property(x => x.TaxNumber).HasMaxLength(20);
        b.Property(x => x.TaxOffice).HasMaxLength(100);
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.Property(x => x.CreditLimit).HasPrecision(18, 2);
        b.HasIndex(x => x.Code).IsUnique().HasFilter("[IsDeleted] = 0");
        b.HasIndex(x => x.CompanyName);
        b.HasIndex(x => new { x.LastName, x.FirstName });
        b.HasIndex(x => x.Phone);
        b.HasIndex(x => x.Type);
        b.HasOne(x => x.PriceList).WithMany().HasForeignKey(x => x.PriceListId);
        b.Ignore(x => x.DisplayName);
    }
}

internal sealed class SupplierConfiguration : IEntityTypeConfiguration<Supplier>
{
    public void Configure(EntityTypeBuilder<Supplier> b)
    {
        b.Property(x => x.Code).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.CompanyName).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.ContactName).HasMaxLength(Lengths.Name);
        b.Property(x => x.Phone).HasMaxLength(40);
        b.Property(x => x.Email).HasMaxLength(256);
        b.Property(x => x.Address).HasMaxLength(500);
        b.Property(x => x.City).HasMaxLength(80);
        b.Property(x => x.TaxNumber).HasMaxLength(20);
        b.Property(x => x.TaxOffice).HasMaxLength(100);
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.Code).IsUnique().HasFilter("[IsDeleted] = 0");
        b.HasIndex(x => x.CompanyName);
    }
}

internal sealed class AccountConfiguration : IEntityTypeConfiguration<Account>
{
    public void Configure(EntityTypeBuilder<Account> b)
    {
        b.Property(x => x.Balance).HasPrecision(18, 2);
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasOne(x => x.Customer).WithOne(x => x.Account).HasForeignKey<Account>(x => x.CustomerId);
        b.HasOne(x => x.Supplier).WithOne(x => x.Account).HasForeignKey<Account>(x => x.SupplierId);
        b.HasIndex(x => x.CustomerId).IsUnique().HasFilter("[CustomerId] IS NOT NULL");
        b.HasIndex(x => x.SupplierId).IsUnique().HasFilter("[SupplierId] IS NOT NULL");
        b.ToTable(t => t.HasCheckConstraint("CK_Accounts_OneParty",
            "([CustomerId] IS NULL AND [SupplierId] IS NOT NULL) OR ([CustomerId] IS NOT NULL AND [SupplierId] IS NULL)"));
    }
}

internal sealed class AccountTransactionConfiguration : IEntityTypeConfiguration<AccountTransaction>
{
    public void Configure(EntityTypeBuilder<AccountTransaction> b)
    {
        b.Property(x => x.Debit).HasPrecision(18, 2);
        b.Property(x => x.Credit).HasPrecision(18, 2);
        b.Property(x => x.BalanceAfter).HasPrecision(18, 2);
        b.Property(x => x.DocumentNo).HasMaxLength(Lengths.Code);
        b.Property(x => x.SourceType).HasMaxLength(60);
        b.Property(x => x.Description).HasMaxLength(500).IsRequired();
        b.HasIndex(x => new { x.AccountId, x.TransactionDate });
        b.HasIndex(x => x.DueDate);
        b.HasOne(x => x.Account).WithMany(x => x.Transactions).HasForeignKey(x => x.AccountId);
    }
}

internal sealed class SaleConfiguration : IEntityTypeConfiguration<Sale>
{
    public void Configure(EntityTypeBuilder<Sale> b)
    {
        b.Property(x => x.SaleNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.InvoiceNo).HasMaxLength(60);
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.Property(x => x.ClientRequestId).HasMaxLength(64);
        foreach (var p in new[] { nameof(Sale.GrossAmount), nameof(Sale.DiscountTotal), nameof(Sale.NetTotal),
                     nameof(Sale.VatTotal), nameof(Sale.GrandTotal), nameof(Sale.CostTotal), nameof(Sale.GrossProfit),
                     nameof(Sale.PaidAmount), nameof(Sale.ReturnedAmount), nameof(Sale.ReturnedNetAmount), nameof(Sale.ReturnedCost) })
        {
            b.Property(p).HasPrecision(18, 2);
        }

        b.HasIndex(x => x.SaleNo).IsUnique();
        b.HasIndex(x => x.SaleDate);
        b.HasIndex(x => new { x.Channel, x.SaleDate });
        b.HasIndex(x => new { x.CustomerId, x.SaleDate });
        b.HasIndex(x => x.DueDate);
        b.HasIndex(x => x.ClientRequestId).IsUnique().HasFilter("[ClientRequestId] IS NOT NULL");
        b.Ignore(x => x.RemainingAmount);
        b.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId);
        b.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId);
        b.HasOne(x => x.WholesaleOrder).WithMany(x => x.Shipments).HasForeignKey(x => x.WholesaleOrderId);
        b.HasMany(x => x.Items).WithOne(x => x.Sale).HasForeignKey(x => x.SaleId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(x => x.Payments).WithOne(x => x.Sale).HasForeignKey(x => x.SaleId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class SaleItemConfiguration : IEntityTypeConfiguration<SaleItem>
{
    public void Configure(EntityTypeBuilder<SaleItem> b)
    {
        foreach (var p in new[] { nameof(SaleItem.UnitPrice), nameof(SaleItem.DiscountAmount), nameof(SaleItem.NetAmount),
                     nameof(SaleItem.VatAmount), nameof(SaleItem.LineTotal), nameof(SaleItem.CostTotal),
                     nameof(SaleItem.GrossProfit) })
        {
            b.Property(p).HasPrecision(18, 2);
        }

        b.Property(x => x.DiscountPercent).HasPrecision(5, 2);
        b.Property(x => x.VatRate).HasPrecision(5, 2);
        b.Property(x => x.PriceSource).HasMaxLength(200);
        b.HasIndex(x => x.ProductVariantId);
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
        b.HasMany(x => x.Lots).WithOne(x => x.SaleItem).HasForeignKey(x => x.SaleItemId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class SaleItemLotConfiguration : IEntityTypeConfiguration<SaleItemLot>
{
    public void Configure(EntityTypeBuilder<SaleItemLot> b)
    {
        b.HasOne(x => x.StockLot).WithMany().HasForeignKey(x => x.StockLotId);
        b.HasIndex(x => x.StockLotId);
    }
}

internal sealed class SalePaymentConfiguration : IEntityTypeConfiguration<SalePayment>
{
    public void Configure(EntityTypeBuilder<SalePayment> b)
    {
        b.Property(x => x.Amount).HasPrecision(18, 2);
        b.Property(x => x.Reference).HasMaxLength(100);
        b.HasOne(x => x.CashAccount).WithMany().HasForeignKey(x => x.CashAccountId);
    }
}

internal sealed class CardPaymentTransactionConfiguration : IEntityTypeConfiguration<CardPaymentTransaction>
{
    public void Configure(EntityTypeBuilder<CardPaymentTransaction> b)
    {
        b.Property(x => x.Amount).HasPrecision(18, 2);
        b.Property(x => x.Provider).HasMaxLength(100).IsRequired();
        b.Property(x => x.AuthCode).HasMaxLength(100);
        b.Property(x => x.ProviderTransactionId).HasMaxLength(100);
        b.Property(x => x.Message).HasMaxLength(500);
        b.Property(x => x.ClientRequestId).HasMaxLength(64);
        b.Property(x => x.RefundReference).HasMaxLength(100);
        b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.SaleId);
        b.HasIndex(x => x.SaleId);
        b.HasIndex(x => x.Status);
        b.HasIndex(x => x.ClientRequestId).IsUnique().HasFilter("[ClientRequestId] IS NOT NULL");
    }
}

internal sealed class EDocumentConfiguration : IEntityTypeConfiguration<EDocument>
{
    public void Configure(EntityTypeBuilder<EDocument> b)
    {
        b.Property(x => x.Provider).HasMaxLength(100).IsRequired();
        b.Property(x => x.ProviderDocumentId).HasMaxLength(100);
        b.Property(x => x.DocumentNo).HasMaxLength(60);
        b.Property(x => x.ReceiverName).HasMaxLength(300).IsRequired();
        b.Property(x => x.ReceiverTaxNumber).HasMaxLength(20);
        b.Property(x => x.GrandTotal).HasPrecision(18, 2);
        b.Property(x => x.LastError).HasMaxLength(1000);
        b.Property(x => x.CancelReason).HasMaxLength(300);
        b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.SaleId);
        b.HasIndex(x => x.Ettn).IsUnique();
        b.HasIndex(x => x.Status);
        // Bir satışta en fazla bir etkin (iptal edilmemiş) e-belge.
        b.HasIndex(x => x.SaleId).IsUnique().HasFilter("[Status] <> 'Cancelled'");
    }
}

internal sealed class WholesaleOrderConfiguration : IEntityTypeConfiguration<WholesaleOrder>
{
    public void Configure(EntityTypeBuilder<WholesaleOrder> b)
    {
        b.Property(x => x.OrderNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.ShippingCompany).HasMaxLength(100);
        b.Property(x => x.TrackingNumber).HasMaxLength(100);
        b.Property(x => x.ShippingAddress).HasMaxLength(500);
        b.Property(x => x.CancelReason).HasMaxLength(500);
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        foreach (var p in new[] { nameof(WholesaleOrder.GrossAmount), nameof(WholesaleOrder.DiscountTotal),
                     nameof(WholesaleOrder.NetTotal), nameof(WholesaleOrder.VatTotal), nameof(WholesaleOrder.GrandTotal) })
        {
            b.Property(p).HasPrecision(18, 2);
        }

        b.HasIndex(x => x.OrderNo).IsUnique();
        b.HasIndex(x => new { x.Status, x.OrderDate });
        b.HasIndex(x => new { x.CustomerId, x.OrderDate });
        b.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId);
        b.HasOne(x => x.PriceList).WithMany().HasForeignKey(x => x.PriceListId);
        b.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId);
        b.HasMany(x => x.Items).WithOne(x => x.WholesaleOrder).HasForeignKey(x => x.WholesaleOrderId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class WholesaleOrderItemConfiguration : IEntityTypeConfiguration<WholesaleOrderItem>
{
    public void Configure(EntityTypeBuilder<WholesaleOrderItem> b)
    {
        foreach (var p in new[] { nameof(WholesaleOrderItem.UnitPrice), nameof(WholesaleOrderItem.DiscountAmount),
                     nameof(WholesaleOrderItem.NetAmount), nameof(WholesaleOrderItem.VatAmount), nameof(WholesaleOrderItem.LineTotal) })
        {
            b.Property(p).HasPrecision(18, 2);
        }

        b.Property(x => x.DiscountPercent).HasPrecision(5, 2);
        b.Property(x => x.VatRate).HasPrecision(5, 2);
        b.Property(x => x.PriceSource).HasMaxLength(200);
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
    }
}

internal sealed class ReturnConfiguration : IEntityTypeConfiguration<Return>
{
    public void Configure(EntityTypeBuilder<Return> b)
    {
        b.Property(x => x.ReturnNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Reason).HasMaxLength(500).IsRequired();
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        foreach (var p in new[] { nameof(Return.NetTotal), nameof(Return.VatTotal), nameof(Return.GrandTotal),
                     nameof(Return.RestockedCost), nameof(Return.DamagedCost) })
        {
            b.Property(p).HasPrecision(18, 2);
        }

        b.HasIndex(x => x.ReturnNo).IsUnique();
        b.HasIndex(x => x.ReturnDate);
        b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.SaleId);
        b.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId);
        b.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId);
        b.HasOne(x => x.CashAccount).WithMany().HasForeignKey(x => x.CashAccountId);
        b.HasMany(x => x.Items).WithOne(x => x.Return).HasForeignKey(x => x.ReturnId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class ReturnItemConfiguration : IEntityTypeConfiguration<ReturnItem>
{
    public void Configure(EntityTypeBuilder<ReturnItem> b)
    {
        foreach (var p in new[] { nameof(ReturnItem.NetAmount), nameof(ReturnItem.VatAmount), nameof(ReturnItem.LineTotal) })
        {
            b.Property(p).HasPrecision(18, 2);
        }

        b.HasOne(x => x.SaleItem).WithMany().HasForeignKey(x => x.SaleItemId);
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
    }
}

internal sealed class PurchaseOrderConfiguration : IEntityTypeConfiguration<PurchaseOrder>
{
    public void Configure(EntityTypeBuilder<PurchaseOrder> b)
    {
        b.Property(x => x.OrderNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.Property(x => x.NetTotal).HasPrecision(18, 2);
        b.Property(x => x.VatTotal).HasPrecision(18, 2);
        b.Property(x => x.GrandTotal).HasPrecision(18, 2);
        b.HasIndex(x => x.OrderNo).IsUnique();
        b.HasIndex(x => new { x.Status, x.OrderDate });
        b.HasOne(x => x.Supplier).WithMany().HasForeignKey(x => x.SupplierId);
        b.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId);
        b.HasMany(x => x.Items).WithOne(x => x.PurchaseOrder).HasForeignKey(x => x.PurchaseOrderId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(x => x.Receipts).WithOne(x => x.PurchaseOrder).HasForeignKey(x => x.PurchaseOrderId);
    }
}

internal sealed class PurchaseOrderItemConfiguration : IEntityTypeConfiguration<PurchaseOrderItem>
{
    public void Configure(EntityTypeBuilder<PurchaseOrderItem> b)
    {
        b.Property(x => x.NetAmount).HasPrecision(18, 2);
        b.Property(x => x.VatAmount).HasPrecision(18, 2);
        b.Property(x => x.LineTotal).HasPrecision(18, 2);
        b.Property(x => x.VatRate).HasPrecision(5, 2);
        b.HasOne(x => x.Material).WithMany().HasForeignKey(x => x.MaterialId);
    }
}

internal sealed class PurchaseReceiptConfiguration : IEntityTypeConfiguration<PurchaseReceipt>
{
    public void Configure(EntityTypeBuilder<PurchaseReceipt> b)
    {
        b.Property(x => x.ReceiptNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.SupplierInvoiceNo).HasMaxLength(60);
        b.Property(x => x.Notes).HasMaxLength(Lengths.Text);
        b.Property(x => x.NetTotal).HasPrecision(18, 2);
        b.Property(x => x.VatTotal).HasPrecision(18, 2);
        b.Property(x => x.GrandTotal).HasPrecision(18, 2);
        b.HasIndex(x => x.ReceiptNo).IsUnique();
        b.HasIndex(x => x.ReceiptDate);
        b.HasIndex(x => x.SupplierId);
        b.HasOne(x => x.Supplier).WithMany().HasForeignKey(x => x.SupplierId);
        b.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId);
        b.HasMany(x => x.Items).WithOne(x => x.PurchaseReceipt).HasForeignKey(x => x.PurchaseReceiptId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class PurchaseReceiptItemConfiguration : IEntityTypeConfiguration<PurchaseReceiptItem>
{
    public void Configure(EntityTypeBuilder<PurchaseReceiptItem> b)
    {
        b.Property(x => x.LotNo).HasMaxLength(60).IsRequired();
        b.Property(x => x.NetAmount).HasPrecision(18, 2);
        b.Property(x => x.VatAmount).HasPrecision(18, 2);
        b.Property(x => x.LineTotal).HasPrecision(18, 2);
        b.Property(x => x.VatRate).HasPrecision(5, 2);
        b.HasOne(x => x.Material).WithMany().HasForeignKey(x => x.MaterialId);
        b.HasOne(x => x.StockLot).WithMany().HasForeignKey(x => x.StockLotId);
        b.HasIndex(x => x.MaterialId);
    }
}

internal sealed class CashAccountConfiguration : IEntityTypeConfiguration<CashAccount>
{
    public void Configure(EntityTypeBuilder<CashAccount> b)
    {
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Iban).HasMaxLength(40);
        b.Property(x => x.Currency).HasMaxLength(3);
        b.Property(x => x.Balance).HasPrecision(18, 2);
        b.Property(x => x.RowVersion).IsRowVersion();
    }
}

internal sealed class CashTransactionConfiguration : IEntityTypeConfiguration<CashTransaction>
{
    public void Configure(EntityTypeBuilder<CashTransaction> b)
    {
        b.Property(x => x.Amount).HasPrecision(18, 2);
        b.Property(x => x.BalanceAfter).HasPrecision(18, 2);
        b.Property(x => x.ExpenseCategory).HasMaxLength(80);
        b.Property(x => x.DocumentNo).HasMaxLength(Lengths.Code);
        b.Property(x => x.SourceType).HasMaxLength(60);
        b.Property(x => x.Description).HasMaxLength(500).IsRequired();
        b.HasIndex(x => new { x.CashAccountId, x.TransactionDate });
        b.HasIndex(x => new { x.Category, x.TransactionDate });
        b.HasOne(x => x.CashAccount).WithMany().HasForeignKey(x => x.CashAccountId);
    }
}

internal sealed class PaymentConfiguration : IEntityTypeConfiguration<Payment>
{
    public void Configure(EntityTypeBuilder<Payment> b)
    {
        b.Property(x => x.PaymentNo).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Amount).HasPrecision(18, 2);
        b.Property(x => x.UnallocatedAmount).HasPrecision(18, 2);
        b.Property(x => x.Description).HasMaxLength(500);
        b.HasIndex(x => x.PaymentNo).IsUnique();
        b.HasIndex(x => x.PaymentDate);
        b.HasIndex(x => new { x.CustomerId, x.PaymentDate });
        b.HasIndex(x => new { x.SupplierId, x.PaymentDate });
        b.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId);
        b.HasOne(x => x.Supplier).WithMany().HasForeignKey(x => x.SupplierId);
        b.HasOne(x => x.CashAccount).WithMany().HasForeignKey(x => x.CashAccountId);
        b.HasOne(x => x.WholesaleOrder).WithMany().HasForeignKey(x => x.WholesaleOrderId);
        b.HasMany(x => x.Allocations).WithOne(x => x.Payment).HasForeignKey(x => x.PaymentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class PaymentAllocationConfiguration : IEntityTypeConfiguration<PaymentAllocation>
{
    public void Configure(EntityTypeBuilder<PaymentAllocation> b)
    {
        b.Property(x => x.Amount).HasPrecision(18, 2);
        b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.SaleId);
        b.HasIndex(x => x.SaleId);
    }
}
