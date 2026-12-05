using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Platform;
using ParfumErp.Domain.Pricing;

namespace ParfumErp.Infrastructure.Persistence.Configurations;

internal static class Lengths
{
    public const int Code = 40;
    public const int Name = 200;
    public const int Text = 2000;
}

internal sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> b)
    {
        b.Property(x => x.Email).HasMaxLength(256).IsRequired();
        b.Property(x => x.FullName).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Phone).HasMaxLength(40);
        b.Property(x => x.PasswordHash).HasMaxLength(512).IsRequired();
        b.HasIndex(x => x.Email).IsUnique().HasFilter("[IsDeleted] = 0");
    }
}

internal sealed class RoleConfiguration : IEntityTypeConfiguration<Role>
{
    public void Configure(EntityTypeBuilder<Role> b)
    {
        b.Property(x => x.Name).HasMaxLength(60).IsRequired();
        b.Property(x => x.DisplayName).HasMaxLength(100).IsRequired();
        b.HasIndex(x => x.Name).IsUnique();
        b.HasMany(x => x.Permissions).WithOne(x => x.Role).HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class UserRoleConfiguration : IEntityTypeConfiguration<UserRole>
{
    public void Configure(EntityTypeBuilder<UserRole> b)
    {
        b.HasKey(x => new { x.UserId, x.RoleId });
        b.HasOne(x => x.User).WithMany(x => x.UserRoles).HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(x => x.Role).WithMany(x => x.UserRoles).HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class RolePermissionConfiguration : IEntityTypeConfiguration<RolePermission>
{
    public void Configure(EntityTypeBuilder<RolePermission> b)
    {
        b.Property(x => x.Permission).HasMaxLength(80).IsRequired();
        b.HasIndex(x => new { x.RoleId, x.Permission }).IsUnique();
    }
}

internal sealed class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    public void Configure(EntityTypeBuilder<RefreshToken> b)
    {
        b.Property(x => x.TokenHash).HasMaxLength(128).IsRequired();
        b.Property(x => x.ReplacedByHash).HasMaxLength(128);
        b.Property(x => x.CreatedByIp).HasMaxLength(64);
        b.HasIndex(x => x.TokenHash).IsUnique();
        b.HasIndex(x => x.SessionId);
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class UserSessionConfiguration : IEntityTypeConfiguration<UserSession>
{
    public void Configure(EntityTypeBuilder<UserSession> b)
    {
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.Client).HasMaxLength(16).IsRequired();
        b.Property(x => x.DeviceName).HasMaxLength(120);
        b.Property(x => x.AppVersion).HasMaxLength(40);
        b.Property(x => x.CreatedByIp).HasMaxLength(64);
        b.Property(x => x.LastIp).HasMaxLength(64);
        b.Property(x => x.RevokedReason).HasMaxLength(200);
        b.Ignore(x => x.IsActive);
        b.HasIndex(x => new { x.UserId, x.RevokedAt });
        b.HasIndex(x => x.LastSeenAt);
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class MobileSyncEventConfiguration : IEntityTypeConfiguration<MobileSyncEvent>
{
    public void Configure(EntityTypeBuilder<MobileSyncEvent> b)
    {
        b.Property(x => x.UserName).HasMaxLength(150).IsRequired();
        b.Property(x => x.Client).HasMaxLength(16).IsRequired();
        b.Property(x => x.Kind).HasMaxLength(40).IsRequired();
        b.Property(x => x.ClientRequestId).HasMaxLength(80);
        b.Property(x => x.Message).HasMaxLength(500);
        b.Property(x => x.DocumentNo).HasMaxLength(40);
        b.HasIndex(x => x.CreatedAt);
        b.HasIndex(x => new { x.UserId, x.CreatedAt });
    }
}

internal sealed class PasswordResetRequestConfiguration : IEntityTypeConfiguration<PasswordResetRequest>
{
    public void Configure(EntityTypeBuilder<PasswordResetRequest> b)
    {
        b.Property(x => x.Email).HasMaxLength(200).IsRequired();
        b.Property(x => x.IpAddress).HasMaxLength(64);
        b.Property(x => x.HandledBy).HasMaxLength(150);
        b.HasIndex(x => x.CreatedAt);
    }
}

internal sealed class BrandConfiguration : IEntityTypeConfiguration<Brand>
{
    public void Configure(EntityTypeBuilder<Brand> b)
    {
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Description).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.Name).IsUnique().HasFilter("[IsDeleted] = 0");
    }
}

internal sealed class CategoryConfiguration : IEntityTypeConfiguration<Category>
{
    public void Configure(EntityTypeBuilder<Category> b)
    {
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Description).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.Name).IsUnique().HasFilter("[IsDeleted] = 0");
        b.HasOne(x => x.Parent).WithMany().HasForeignKey(x => x.ParentId);
    }
}

internal sealed class ProductConfiguration : IEntityTypeConfiguration<Product>
{
    public void Configure(EntityTypeBuilder<Product> b)
    {
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Description).HasMaxLength(Lengths.Text);
        b.Property(x => x.TopNotes).HasMaxLength(500);
        b.Property(x => x.HeartNotes).HasMaxLength(500);
        b.Property(x => x.BaseNotes).HasMaxLength(500);
        b.Property(x => x.ImageUrl).HasMaxLength(500);
        b.HasIndex(x => x.Name);
        b.HasOne(x => x.Brand).WithMany().HasForeignKey(x => x.BrandId);
        b.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId);
        b.HasMany(x => x.Variants).WithOne(x => x.Product).HasForeignKey(x => x.ProductId);
    }
}

internal sealed class ProductVariantConfiguration : IEntityTypeConfiguration<ProductVariant>
{
    public void Configure(EntityTypeBuilder<ProductVariant> b)
    {
        b.Property(x => x.Name).HasMaxLength(100).IsRequired();
        b.Property(x => x.Sku).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Barcode).HasMaxLength(Lengths.Code);
        b.Property(x => x.RetailPrice).HasPrecision(18, 2);
        b.Property(x => x.WholesalePrice).HasPrecision(18, 2);
        b.Property(x => x.VatRate).HasPrecision(5, 2);
        b.HasIndex(x => x.Sku).IsUnique().HasFilter("[IsDeleted] = 0");
        b.HasIndex(x => x.Barcode).IsUnique().HasFilter("[Barcode] IS NOT NULL AND [IsDeleted] = 0");
        b.Ignore(x => x.DisplayName);
        b.HasMany(x => x.Barcodes).WithOne(x => x.ProductVariant).HasForeignKey(x => x.ProductVariantId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class BarcodeConfiguration : IEntityTypeConfiguration<Barcode>
{
    public void Configure(EntityTypeBuilder<Barcode> b)
    {
        b.Property(x => x.Code).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Description).HasMaxLength(Lengths.Name);
        b.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class MaterialConfiguration : IEntityTypeConfiguration<Material>
{
    public void Configure(EntityTypeBuilder<Material> b)
    {
        b.Property(x => x.Code).HasMaxLength(Lengths.Code).IsRequired();
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Description).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.Code).IsUnique().HasFilter("[IsDeleted] = 0");
        b.HasIndex(x => x.Name);
        b.HasIndex(x => new { x.Kind, x.Type });
        b.HasOne(x => x.DefaultSupplier).WithMany().HasForeignKey(x => x.DefaultSupplierId);
    }
}

internal sealed class PriceListConfiguration : IEntityTypeConfiguration<PriceList>
{
    public void Configure(EntityTypeBuilder<PriceList> b)
    {
        b.Property(x => x.Name).HasMaxLength(Lengths.Name).IsRequired();
        b.Property(x => x.Description).HasMaxLength(Lengths.Text);
        b.HasMany(x => x.Items).WithOne(x => x.PriceList).HasForeignKey(x => x.PriceListId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class PriceListItemConfiguration : IEntityTypeConfiguration<PriceListItem>
{
    public void Configure(EntityTypeBuilder<PriceListItem> b)
    {
        b.Property(x => x.UnitPrice).HasPrecision(18, 2);
        b.HasIndex(x => new { x.PriceListId, x.ProductVariantId, x.MinQuantity }).IsUnique();
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
    }
}

internal sealed class CustomerPriceListItemConfiguration : IEntityTypeConfiguration<CustomerPriceListItem>
{
    public void Configure(EntityTypeBuilder<CustomerPriceListItem> b)
    {
        b.Property(x => x.UnitPrice).HasPrecision(18, 2);
        b.Property(x => x.Note).HasMaxLength(500);
        b.HasIndex(x => new { x.CustomerId, x.ProductVariantId }).IsUnique();
        b.HasOne(x => x.Customer).WithMany(x => x.SpecialPrices).HasForeignKey(x => x.CustomerId);
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
    }
}

internal sealed class PriceHistoryConfiguration : IEntityTypeConfiguration<PriceHistory>
{
    public void Configure(EntityTypeBuilder<PriceHistory> b)
    {
        b.Property(x => x.OldPrice).HasPrecision(18, 2);
        b.Property(x => x.NewPrice).HasPrecision(18, 2);
        b.HasIndex(x => new { x.ProductVariantId, x.CreatedAt });
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
    }
}

internal sealed class CostHistoryConfiguration : IEntityTypeConfiguration<CostHistory>
{
    public void Configure(EntityTypeBuilder<CostHistory> b)
    {
        b.Property(x => x.DocumentNo).HasMaxLength(Lengths.Code);
        b.Property(x => x.ChangePercent).HasPrecision(9, 2);
        b.HasIndex(x => new { x.ProductVariantId, x.CreatedAt });
        b.HasIndex(x => new { x.MaterialId, x.CreatedAt });
        b.HasOne(x => x.ProductVariant).WithMany().HasForeignKey(x => x.ProductVariantId);
        b.HasOne(x => x.Material).WithMany().HasForeignKey(x => x.MaterialId);
    }
}

internal sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> b)
    {
        b.Property(x => x.UserName).HasMaxLength(Lengths.Name);
        b.Property(x => x.EntityType).HasMaxLength(80);
        b.Property(x => x.EntityId).HasMaxLength(40);
        b.Property(x => x.Description).HasMaxLength(Lengths.Text).IsRequired();
        b.Property(x => x.OldValues).HasColumnType("nvarchar(max)");
        b.Property(x => x.NewValues).HasColumnType("nvarchar(max)");
        b.Property(x => x.IpAddress).HasMaxLength(64);
        b.HasIndex(x => x.CreatedAt);
        b.HasIndex(x => new { x.EntityType, x.EntityId });
        b.HasIndex(x => x.UserId);
    }
}

internal sealed class SettingConfiguration : IEntityTypeConfiguration<Setting>
{
    public void Configure(EntityTypeBuilder<Setting> b)
    {
        b.Property(x => x.Key).HasMaxLength(100).IsRequired();
        b.Property(x => x.Value).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.Key).IsUnique();
    }
}

internal sealed class NumberSequenceConfiguration : IEntityTypeConfiguration<NumberSequence>
{
    public void Configure(EntityTypeBuilder<NumberSequence> b)
    {
        b.Property(x => x.Key).HasMaxLength(60).IsRequired();
        b.HasIndex(x => x.Key).IsUnique();
    }
}

internal sealed class IntegrationLogConfiguration : IEntityTypeConfiguration<IntegrationLog>
{
    public void Configure(EntityTypeBuilder<IntegrationLog> b)
    {
        b.Property(x => x.Provider).HasMaxLength(80).IsRequired();
        b.Property(x => x.Operation).HasMaxLength(80).IsRequired();
        b.Property(x => x.Reference).HasMaxLength(100);
        b.Property(x => x.Summary).HasMaxLength(Lengths.Text);
        b.HasIndex(x => x.CreatedAt);
    }
}
