using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Intermediaries;
using ParfumErp.Domain.Inventory;

namespace ParfumErp.Infrastructure.Persistence.Configurations;

internal sealed class IntermediaryConfiguration : IEntityTypeConfiguration<Intermediary>
{
    public void Configure(EntityTypeBuilder<Intermediary> b)
    {
        b.Property(x => x.Name).HasMaxLength(200).IsRequired();
        b.Property(x => x.Phone).HasMaxLength(40);
        b.Property(x => x.Email).HasMaxLength(200);
        b.Property(x => x.Notes).HasMaxLength(1000);
        b.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId);
        b.HasIndex(x => x.CustomerId).IsUnique();
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId);
        b.HasIndex(x => x.UserId).IsUnique().HasFilter("[UserId] IS NOT NULL");
        b.HasOne<Warehouse>().WithMany().HasForeignKey(x => x.WarehouseId);
    }
}

internal sealed class IntermediaryCustomerConfiguration : IEntityTypeConfiguration<IntermediaryCustomer>
{
    public void Configure(EntityTypeBuilder<IntermediaryCustomer> b)
    {
        b.Property(x => x.Name).HasMaxLength(200).IsRequired();
        b.Property(x => x.Phone).HasMaxLength(40);
        b.Property(x => x.Notes).HasMaxLength(1000);
        b.HasOne(x => x.Intermediary).WithMany().HasForeignKey(x => x.IntermediaryId);
        b.HasIndex(x => new { x.IntermediaryId, x.Name });
    }
}

internal sealed class IntermediarySaleConfiguration : IEntityTypeConfiguration<IntermediarySale>
{
    public void Configure(EntityTypeBuilder<IntermediarySale> b)
    {
        b.Property(x => x.SaleNo).HasMaxLength(40).IsRequired();
        b.HasIndex(x => x.SaleNo).IsUnique();
        b.Property(x => x.Notes).HasMaxLength(1000);
        b.Property(x => x.ClientRequestId).HasMaxLength(80);
        b.HasIndex(x => x.ClientRequestId).IsUnique().HasFilter("[ClientRequestId] IS NOT NULL");
        b.HasOne(x => x.Intermediary).WithMany().HasForeignKey(x => x.IntermediaryId);
        b.HasOne(x => x.IntermediaryCustomer).WithMany().HasForeignKey(x => x.IntermediaryCustomerId);
        b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.SaleId);
        b.HasIndex(x => x.SaleId).IsUnique().HasFilter("[SaleId] IS NOT NULL");
        b.HasIndex(x => new { x.IntermediaryId, x.SaleDate });
        b.HasMany(x => x.Items).WithOne(x => x.IntermediarySale).HasForeignKey(x => x.IntermediarySaleId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class IntermediarySaleItemConfiguration : IEntityTypeConfiguration<IntermediarySaleItem>
{
    public void Configure(EntityTypeBuilder<IntermediarySaleItem> b)
    {
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
    }
}

internal sealed class IntermediaryCollectionConfiguration : IEntityTypeConfiguration<IntermediaryCollection>
{
    public void Configure(EntityTypeBuilder<IntermediaryCollection> b)
    {
        b.Property(x => x.Method).HasMaxLength(40).IsRequired();
        b.Property(x => x.Notes).HasMaxLength(1000);
        b.Property(x => x.ClientRequestId).HasMaxLength(80);
        b.HasIndex(x => x.ClientRequestId).IsUnique().HasFilter("[ClientRequestId] IS NOT NULL");
        b.HasOne(x => x.Intermediary).WithMany().HasForeignKey(x => x.IntermediaryId);
        b.HasOne(x => x.IntermediaryCustomer).WithMany().HasForeignKey(x => x.IntermediaryCustomerId);
        b.HasOne(x => x.IntermediarySale).WithMany().HasForeignKey(x => x.IntermediarySaleId);
        b.HasIndex(x => new { x.IntermediaryId, x.CollectedAt });
    }
}
