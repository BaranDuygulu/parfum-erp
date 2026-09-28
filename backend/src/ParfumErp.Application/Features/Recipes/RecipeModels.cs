using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Recipes;

public sealed record RecipeItemInput(int MaterialId, decimal Quantity, UnitOfMeasure Unit, string? Note);

public sealed record RecipeInput(
    int ProductVariantId,
    string? Name,
    string? Notes,
    int? MacerationDays,
    IReadOnlyList<RecipeItemInput> Items);

public sealed record RecipeVersionInput(string? Notes, int? MacerationDays, bool Activate, IReadOnlyList<RecipeItemInput> Items);

public sealed record CostPreviewRequest(IReadOnlyList<RecipeItemInput> Items, decimal Quantity = 1);

public sealed record RecipeCostLine(
    int MaterialId,
    string MaterialCode,
    string MaterialName,
    MaterialType MaterialType,
    decimal Quantity,
    UnitOfMeasure Unit,
    decimal QuantityInMaterialUnit,
    UnitOfMeasure MaterialUnit,
    decimal? UnitCost,
    decimal? LineCost,
    decimal? SharePercent,
    string? Note);

public sealed record RecipeCostResult(IReadOnlyList<RecipeCostLine> Lines, decimal? UnitCost, decimal Quantity, decimal? TotalCost);

public sealed record RecipeListItemDto(
    int Id,
    int ProductVariantId,
    string ProductName,
    string VariantName,
    string Sku,
    string Name,
    int? ActiveVersionNo,
    int VersionCount,
    int ItemCount,
    decimal? UnitCost,
    decimal? ProductUnitCost,
    decimal RetailPrice,
    DateTime UpdatedAt);

public sealed record RecipeVersionDto(
    int Id,
    int VersionNo,
    bool IsActive,
    string? Notes,
    int? MacerationDays,
    DateTime CreatedAt,
    string? CreatedBy,
    int UsedInProductionCount,
    RecipeCostResult Cost);

public sealed record RecipeDetailDto(
    int Id,
    int ProductVariantId,
    string ProductName,
    string VariantName,
    string Sku,
    decimal VolumeMl,
    decimal RetailPrice,
    decimal WholesalePrice,
    decimal VatRate,
    string Name,
    string? Notes,
    int? ActiveVersionId,
    IReadOnlyList<RecipeVersionDto> Versions);

public sealed class RecipeItemInputValidator : AbstractValidator<RecipeItemInput>
{
    public RecipeItemInputValidator()
    {
        RuleFor(x => x.MaterialId).GreaterThan(0).WithMessage("Malzeme seçilmeli.");
        RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Reçete miktarı sıfırdan büyük olmalı.");
    }
}

public sealed class RecipeInputValidator : AbstractValidator<RecipeInput>
{
    public RecipeInputValidator()
    {
        RuleFor(x => x.ProductVariantId).GreaterThan(0).WithMessage("Ürün seçilmeli.");
        RuleFor(x => x.Items).NotEmpty().WithMessage("Reçetede en az bir malzeme olmalı.");
        RuleForEach(x => x.Items).SetValidator(new RecipeItemInputValidator());
        RuleFor(x => x.Items).Must(i => i.Select(x => x.MaterialId).Distinct().Count() == i.Count)
            .WithMessage("Aynı malzeme reçetede birden fazla satırda olamaz.");
        RuleFor(x => x.MacerationDays).InclusiveBetween(0, 365).When(x => x.MacerationDays is not null);
    }
}

public sealed class RecipeVersionInputValidator : AbstractValidator<RecipeVersionInput>
{
    public RecipeVersionInputValidator()
    {
        RuleFor(x => x.Items).NotEmpty().WithMessage("Reçetede en az bir malzeme olmalı.");
        RuleForEach(x => x.Items).SetValidator(new RecipeItemInputValidator());
        RuleFor(x => x.Items).Must(i => i.Select(x => x.MaterialId).Distinct().Count() == i.Count)
            .WithMessage("Aynı malzeme reçetede birden fazla satırda olamaz.");
    }
}

/// <summary>Reçete maliyeti: Σ (miktar, malzeme birimine çevrilmiş) × malzemenin birim maliyeti.</summary>
public static class RecipeCosting
{
    public static decimal LineQuantityInMaterialUnit(decimal quantity, UnitOfMeasure unit, UnitOfMeasure materialUnit, decimal? density) =>
        UnitConverter.Convert(quantity, unit, materialUnit, density);

    /// <summary>Verilen reçete versiyonlarının 1 adet mamül maliyeti (güncel malzeme maliyetleriyle).</summary>
    public static async Task<Dictionary<int, decimal>> ActiveVersionUnitCostsAsync(IAppDbContext db, IReadOnlyCollection<int> versionIds,
        CancellationToken ct)
    {
        if (versionIds.Count == 0)
        {
            return [];
        }

        var items = await db.RecipeItems.AsNoTracking()
            .Where(i => versionIds.Contains(i.RecipeVersionId))
            .Select(i => new { i.RecipeVersionId, i.Quantity, i.Unit, MaterialUnit = i.Material.Unit, i.Material.Density, i.Material.UnitCost })
            .ToListAsync(ct);

        return items.GroupBy(i => i.RecipeVersionId).ToDictionary(g => g.Key, g => Money.Round(g.Sum(i =>
        {
            var qty = UnitConverter.CanConvert(i.Unit, i.MaterialUnit, i.Density)
                ? UnitConverter.Convert(i.Quantity, i.Unit, i.MaterialUnit, i.Density)
                : 0;
            return qty * i.UnitCost;
        })));
    }
}
