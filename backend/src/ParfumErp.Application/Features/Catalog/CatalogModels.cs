using FluentValidation;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Catalog;

public sealed record BrandDto(int Id, string Name, string? Description, bool IsActive, int ProductCount);

public sealed record BrandInput(string Name, string? Description, bool IsActive = true);

public sealed record CategoryDto(int Id, string Name, string? Description, int? ParentId, string? ParentName, bool IsActive,
    int ProductCount);

public sealed record CategoryInput(string Name, string? Description, int? ParentId, bool IsActive = true);

public sealed record VariantSummaryDto(
    int Id,
    string Name,
    string Sku,
    string? Barcode,
    decimal VolumeMl,
    decimal RetailPrice,
    decimal WholesalePrice,
    decimal? UnitCost,
    decimal Stock,
    decimal MinStock,
    int CaseSize,
    bool IsActive,
    bool IsSample,
    string StockStatus);

public sealed record ProductListItemDto(
    int Id,
    string Name,
    int? BrandId,
    string? BrandName,
    int? CategoryId,
    string? CategoryName,
    Gender Gender,
    FragranceFamily FragranceFamily,
    string? ImageUrl,
    bool IsActive,
    decimal TotalStock,
    decimal MinRetailPrice,
    decimal MaxRetailPrice,
    IReadOnlyList<VariantSummaryDto> Variants);

public sealed record BarcodeDto(int Id, string Code, int Multiplier, string? Description);

public sealed record VariantDetailDto(
    int Id,
    string Name,
    string Sku,
    string? Barcode,
    decimal VolumeMl,
    decimal RetailPrice,
    decimal WholesalePrice,
    int MinWholesaleQuantity,
    decimal? UnitCost,
    decimal VatRate,
    decimal MinStock,
    int CaseSize,
    bool IsSample,
    bool IsActive,
    decimal Stock,
    IReadOnlyList<WarehouseStockDto> StockByWarehouse,
    IReadOnlyList<BarcodeDto> Barcodes,
    int? RecipeId,
    int? ActiveRecipeVersionNo,
    decimal? RecipeUnitCost,
    decimal SoldLast30Days,
    decimal? AverageDailySales,
    decimal? DaysOfCover,
    decimal? MarginPercent);

public sealed record WarehouseStockDto(int WarehouseId, string WarehouseName, decimal Quantity);

public sealed record PriceHistoryDto(DateTime ChangedAt, string VariantName, PriceListType PriceType, decimal OldPrice,
    decimal NewPrice, decimal? ChangePercent, string? ChangedBy);

public sealed record CostHistoryDto(DateTime ChangedAt, string ItemName, decimal OldCost, decimal NewCost,
    decimal? ChangePercent, CostChangeReason Reason, string? DocumentNo);

public sealed record ProductDetailDto(
    int Id,
    string Name,
    int? BrandId,
    string? BrandName,
    int? CategoryId,
    string? CategoryName,
    Gender Gender,
    FragranceFamily FragranceFamily,
    string? Description,
    string? TopNotes,
    string? HeartNotes,
    string? BaseNotes,
    string? ImageUrl,
    bool IsActive,
    DateTime CreatedAt,
    IReadOnlyList<VariantDetailDto> Variants,
    IReadOnlyList<PriceHistoryDto> PriceHistory,
    IReadOnlyList<CostHistoryDto> CostHistory);

public sealed record VariantInput(
    int? Id,
    string Name,
    string Sku,
    string? Barcode,
    decimal VolumeMl,
    decimal RetailPrice,
    decimal WholesalePrice,
    int MinWholesaleQuantity,
    decimal? UnitCost,
    decimal VatRate,
    decimal MinStock,
    int CaseSize,
    bool IsSample = false,
    bool IsActive = true);

public sealed record ProductInput(
    string Name,
    int? BrandId,
    int? CategoryId,
    Gender Gender,
    FragranceFamily FragranceFamily,
    string? Description,
    string? TopNotes,
    string? HeartNotes,
    string? BaseNotes,
    string? ImageUrl,
    bool IsActive,
    IReadOnlyList<VariantInput> Variants);

/// <summary>Satış ekranları için sade varyant bilgisi (POS, sipariş, arama).</summary>
public sealed record VariantLookupDto(
    int Id,
    int ProductId,
    string ProductName,
    string Name,
    string DisplayName,
    string Sku,
    string? Barcode,
    decimal RetailPrice,
    decimal WholesalePrice,
    decimal VatRate,
    int CaseSize,
    int MinWholesaleQuantity,
    decimal Stock,
    decimal TotalStock,
    decimal? UnitCost,
    string? ImageUrl,
    int? CategoryId,
    string? CategoryName,
    string? BrandName,
    FragranceFamily FragranceFamily,
    bool IsActive);

public sealed record BarcodeLookupDto(VariantLookupDto Variant, int Multiplier, string Code);

public sealed record BarcodeInput(string Code, int Multiplier, string? Description);

public sealed class VariantQuery : PageQuery
{
    public int? CategoryId { get; set; }
    public int? WarehouseId { get; set; }
    public bool OnlyActive { get; set; } = true;
    public bool InStock { get; set; }
}

public sealed class ProductQuery : PageQuery
{
    public int? CategoryId { get; set; }
    public int? BrandId { get; set; }
    public bool? IsActive { get; set; }
    public string? StockStatus { get; set; }
}

public static class StockStatus
{
    public const string Ok = "ok";
    public const string Low = "low";
    public const string Out = "out";

    public static string Of(decimal quantity, decimal minStock) =>
        quantity <= 0 ? Out : quantity < minStock ? Low : Ok;
}

public sealed class BrandInputValidator : AbstractValidator<BrandInput>
{
    public BrandInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Marka adı zorunludur.").MaximumLength(200);
    }
}

public sealed class CategoryInputValidator : AbstractValidator<CategoryInput>
{
    public CategoryInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Kategori adı zorunludur.").MaximumLength(200);
    }
}

public sealed class ProductInputValidator : AbstractValidator<ProductInput>
{
    public ProductInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Ürün adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.Variants).NotEmpty().WithMessage("En az bir varyant (örn. 100 ml) tanımlanmalı.");
        RuleForEach(x => x.Variants).SetValidator(new VariantInputValidator());
        RuleFor(x => x.Variants)
            .Must(v => v.Select(x => x.Sku.Trim().ToUpperInvariant()).Distinct().Count() == v.Count)
            .WithMessage("Aynı SKU iki varyantta kullanılamaz.");
        RuleFor(x => x.Variants)
            .Must(v => v.Where(x => !string.IsNullOrWhiteSpace(x.Barcode)).Select(x => x.Barcode!.Trim()).Distinct().Count() ==
                       v.Count(x => !string.IsNullOrWhiteSpace(x.Barcode)))
            .WithMessage("Aynı barkod iki varyantta kullanılamaz.");
    }
}

public sealed class VariantInputValidator : AbstractValidator<VariantInput>
{
    public VariantInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Varyant adı zorunludur (örn. 100 ml).").MaximumLength(100);
        RuleFor(x => x.Sku).NotEmpty().WithMessage("SKU zorunludur.").MaximumLength(40)
            .Matches("^[A-Za-z0-9._-]+$").WithMessage("SKU yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.");
        RuleFor(x => x.Barcode).MaximumLength(40)
            .Must(b => string.IsNullOrWhiteSpace(b) || !IsThirteenDigits(b) || Ean13.IsValid(b.Trim()))
            .WithMessage("EAN-13 barkodun kontrol hanesi hatalı.");
        RuleFor(x => x.VolumeMl).GreaterThanOrEqualTo(0).WithMessage("Hacim negatif olamaz.");
        RuleFor(x => x.RetailPrice).GreaterThanOrEqualTo(0).WithMessage("Perakende fiyatı negatif olamaz.");
        RuleFor(x => x.WholesalePrice).GreaterThanOrEqualTo(0).WithMessage("Toptan fiyatı negatif olamaz.");
        RuleFor(x => x.UnitCost).GreaterThanOrEqualTo(0).When(x => x.UnitCost is not null).WithMessage("Maliyet negatif olamaz.");
        RuleFor(x => x.MinWholesaleQuantity).GreaterThanOrEqualTo(1).WithMessage("Minimum toptan miktarı en az 1 olmalı.");
        RuleFor(x => x.VatRate).InclusiveBetween(0, 100).WithMessage("KDV oranı 0–100 arasında olmalı.");
        RuleFor(x => x.MinStock).GreaterThanOrEqualTo(0).WithMessage("Minimum stok negatif olamaz.");
        RuleFor(x => x.CaseSize).GreaterThanOrEqualTo(1).WithMessage("Koli içi adet en az 1 olmalı.");
    }

    private static bool IsThirteenDigits(string value) => value.Trim() is { Length: 13 } v && v.All(char.IsAsciiDigit);
}

public sealed class BarcodeInputValidator : AbstractValidator<BarcodeInput>
{
    public BarcodeInputValidator()
    {
        RuleFor(x => x.Code).NotEmpty().WithMessage("Barkod zorunludur.").MaximumLength(40);
        RuleFor(x => x.Multiplier).GreaterThanOrEqualTo(1).WithMessage("Çarpan en az 1 olmalı.");
    }
}
