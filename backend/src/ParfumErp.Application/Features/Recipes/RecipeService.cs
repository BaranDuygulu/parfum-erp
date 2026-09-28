using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Production;

namespace ParfumErp.Application.Features.Recipes;

public sealed class RecipeService(IAppDbContext db, ICurrentUser user, IAuditTrail audit)
{
    public async Task<IReadOnlyList<RecipeListItemDto>> ListAsync(string? search, CancellationToken ct)
    {
        var q = db.Recipes.AsNoTracking().Where(r => !r.IsDeleted);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            q = q.Where(r => r.Name.Contains(term) || r.ProductVariant.Product.Name.Contains(term) || r.ProductVariant.Sku.Contains(term));
        }

        var rows = await q.OrderBy(r => r.ProductVariant.Product.Name).ThenBy(r => r.ProductVariant.VolumeMl)
            .Select(r => new
            {
                r.Id, r.ProductVariantId, Product = r.ProductVariant.Product.Name, Variant = r.ProductVariant.Name,
                r.ProductVariant.Sku, r.Name, r.ActiveVersionId,
                ActiveVersionNo = r.ActiveVersion != null ? r.ActiveVersion.VersionNo : (int?)null,
                VersionCount = r.Versions.Count,
                ItemCount = r.ActiveVersion != null ? r.ActiveVersion.Items.Count : 0,
                r.ProductVariant.UnitCost, r.ProductVariant.RetailPrice,
                UpdatedAt = r.UpdatedAt ?? r.CreatedAt,
            })
            .ToListAsync(ct);

        var costs = await RecipeCosting.ActiveVersionUnitCostsAsync(db,
            rows.Where(r => r.ActiveVersionId != null).Select(r => r.ActiveVersionId!.Value).ToList(), ct);

        return rows.Select(r => new RecipeListItemDto(r.Id, r.ProductVariantId, r.Product, r.Variant, r.Sku, r.Name,
            r.ActiveVersionNo, r.VersionCount, r.ItemCount,
            user.Cost(r.ActiveVersionId is { } v ? costs.GetValueOrDefault(v) : null), user.Cost(r.UnitCost), r.RetailPrice,
            r.UpdatedAt)).ToList();
    }

    public async Task<RecipeDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var recipe = await db.Recipes.AsNoTracking()
                         .Include(r => r.ProductVariant).ThenInclude(v => v.Product)
                         .Include(r => r.Versions).ThenInclude(v => v.Items).ThenInclude(i => i.Material)
                         .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted, ct)
                     ?? throw NotFoundException.For("Reçete", id);

        var versionIds = recipe.Versions.Select(v => v.Id).ToList();
        var usage = await db.ProductionOrders.AsNoTracking()
            .Where(o => versionIds.Contains(o.RecipeVersionId))
            .GroupBy(o => o.RecipeVersionId).Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        var creatorIds = recipe.Versions.Where(v => v.CreatedById != null).Select(v => v.CreatedById!.Value).Distinct().ToList();
        var creators = await db.Users.AsNoTracking().Where(u => creatorIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName, ct);

        var versions = recipe.Versions.OrderByDescending(v => v.VersionNo).Select(v => new RecipeVersionDto(
            v.Id, v.VersionNo, v.Id == recipe.ActiveVersionId, v.Notes, v.MacerationDays, v.CreatedAt,
            v.CreatedById is { } c ? creators.GetValueOrDefault(c) : null, usage.GetValueOrDefault(v.Id),
            BuildCost(v.Items.OrderBy(i => i.SortOrder).Select(i => (i.Material, i.Quantity, i.Unit, i.Note)).ToList(), 1))).ToList();

        var variant = recipe.ProductVariant;
        return new RecipeDetailDto(recipe.Id, variant.Id, variant.Product.Name, variant.Name, variant.Sku, variant.VolumeMl,
            variant.RetailPrice, variant.WholesalePrice, variant.VatRate, recipe.Name, recipe.Notes, recipe.ActiveVersionId, versions);
    }

    public async Task<int?> FindByVariantAsync(int variantId, CancellationToken ct) =>
        await db.Recipes.Where(r => r.ProductVariantId == variantId && !r.IsDeleted).Select(r => (int?)r.Id).FirstOrDefaultAsync(ct);

    public async Task<RecipeDetailDto> CreateAsync(RecipeInput input, CancellationToken ct)
    {
        user.Require(Permissions.RecipesManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            var variant = await db.ProductVariants.Include(v => v.Product)
                              .FirstOrDefaultAsync(v => v.Id == input.ProductVariantId && !v.IsDeleted, token)
                          ?? throw NotFoundException.For("Ürün", input.ProductVariantId);
            if (await db.Recipes.AnyAsync(r => r.ProductVariantId == variant.Id && !r.IsDeleted, token))
            {
                throw new BusinessRuleException($"{variant.Product.Name} {variant.Name} için zaten bir reçete var. Yeni versiyon ekleyin.");
            }

            await ValidateItemsAsync(input.Items, token);
            var recipe = new Recipe
            {
                ProductVariantId = variant.Id,
                Name = string.IsNullOrWhiteSpace(input.Name) ? $"{variant.Product.Name} {variant.Name}" : input.Name.Trim(),
                Notes = input.Notes,
            };
            var version = new RecipeVersion { Recipe = recipe, VersionNo = 1, Notes = "İlk versiyon", MacerationDays = input.MacerationDays };
            version.Items.AddRange(ToItems(input.Items));
            db.Recipes.Add(recipe);
            db.RecipeVersions.Add(version);
            await db.SaveChangesAsync(token);

            recipe.ActiveVersionId = version.Id;
            await db.SaveChangesAsync(token);
            return recipe.Id;
        }, ct);

        return await GetAsync(id, ct);
    }

    /// <summary>
    /// Yeni reçete versiyonu. Mevcut versiyonlar değiştirilmez (geçmiş üretimlerin izlenebilirliği korunur).
    /// </summary>
    public async Task<RecipeDetailDto> AddVersionAsync(int recipeId, RecipeVersionInput input, CancellationToken ct)
    {
        user.Require(Permissions.RecipesManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            var recipe = await db.Recipes.Include(r => r.Versions).Include(r => r.ProductVariant).ThenInclude(v => v.Product)
                             .FirstOrDefaultAsync(r => r.Id == recipeId && !r.IsDeleted, token)
                         ?? throw NotFoundException.For("Reçete", recipeId);
            await ValidateItemsAsync(input.Items, token);

            var nextNo = recipe.Versions.Count == 0 ? 1 : recipe.Versions.Max(v => v.VersionNo) + 1;
            var version = new RecipeVersion
            {
                RecipeId = recipe.Id, VersionNo = nextNo, Notes = input.Notes, MacerationDays = input.MacerationDays,
            };
            version.Items.AddRange(ToItems(input.Items));
            db.RecipeVersions.Add(version);
            await db.SaveChangesAsync(token);

            if (input.Activate || recipe.ActiveVersionId is null)
            {
                recipe.ActiveVersionId = version.Id;
            }

            audit.Record($"{recipe.Name} reçetesine v{nextNo} eklendi{(input.Activate ? " ve aktif yapıldı" : "")}.",
                nameof(Recipe), recipe.Id.ToString());
            await db.SaveChangesAsync(token);
            return true;
        }, ct);

        return await GetAsync(recipeId, ct);
    }

    public async Task<RecipeDetailDto> ActivateVersionAsync(int recipeId, int versionId, CancellationToken ct)
    {
        user.Require(Permissions.RecipesManage);
        var recipe = await db.Recipes.Include(r => r.Versions).FirstOrDefaultAsync(r => r.Id == recipeId && !r.IsDeleted, ct)
                     ?? throw NotFoundException.For("Reçete", recipeId);
        var version = recipe.Versions.FirstOrDefault(v => v.Id == versionId) ?? throw NotFoundException.For("Reçete versiyonu", versionId);
        recipe.ActiveVersionId = version.Id;
        audit.Record($"{recipe.Name} reçetesinde aktif versiyon v{version.VersionNo} yapıldı.", nameof(Recipe), recipe.Id.ToString());
        await db.SaveChangesAsync(ct);
        return await GetAsync(recipeId, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.RecipesManage);
        var recipe = await db.Recipes.FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted, ct) ?? throw NotFoundException.For("Reçete", id);
        var open = await db.ProductionOrders.AnyAsync(o => o.RecipeVersion.RecipeId == id &&
                                                            (o.Status == Domain.Enums.ProductionOrderStatus.Planned ||
                                                             o.Status == Domain.Enums.ProductionOrderStatus.InProgress), ct);
        if (open)
        {
            throw new BusinessRuleException("Bu reçeteyi kullanan açık üretim emirleri var. Önce onları tamamlayın veya iptal edin.");
        }

        db.Recipes.Remove(recipe);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Reçete editöründe canlı maliyet hesabı (kaydetmeden).</summary>
    public async Task<RecipeCostResult> PreviewCostAsync(CostPreviewRequest request, CancellationToken ct)
    {
        var ids = request.Items.Select(i => i.MaterialId).Distinct().ToList();
        var materials = await db.Materials.AsNoTracking().Where(m => ids.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        var lines = request.Items
            .Where(i => materials.ContainsKey(i.MaterialId))
            .Select(i => (materials[i.MaterialId], i.Quantity, i.Unit, i.Note))
            .ToList();
        return BuildCost(lines, request.Quantity <= 0 ? 1 : request.Quantity);
    }

    private RecipeCostResult BuildCost(IReadOnlyList<(Domain.Catalog.Material Material, decimal Quantity, Domain.Enums.UnitOfMeasure Unit, string? Note)> items,
        decimal quantity)
    {
        var showCost = user.CanSeeCosts();
        var computed = items.Select(i =>
        {
            var convertible = UnitConverter.CanConvert(i.Unit, i.Material.Unit, i.Material.Density);
            var exact = convertible ? UnitConverter.Convert(i.Quantity, i.Unit, i.Material.Unit, i.Material.Density) : 0m;
            return (i, qtyInMaterialUnit: Money.RoundQuantity(exact), lineCost: Money.RoundCost(exact * i.Material.UnitCost));
        }).ToList();

        var unitCost = Money.Round(computed.Sum(c => c.lineCost));
        var lines = computed.Select(c => new RecipeCostLine(
            c.i.Material.Id, c.i.Material.Code, c.i.Material.Name, c.i.Material.Type, c.i.Quantity, c.i.Unit,
            c.qtyInMaterialUnit, c.i.Material.Unit,
            showCost ? c.i.Material.UnitCost : null,
            showCost ? Money.Round(c.lineCost) : null,
            showCost && unitCost > 0 ? Math.Round(c.lineCost / unitCost * 100, 1) : null,
            c.i.Note)).ToList();

        return new RecipeCostResult(lines, showCost ? unitCost : null, quantity, showCost ? Money.Round(unitCost * quantity) : null);
    }

    private async Task ValidateItemsAsync(IReadOnlyList<RecipeItemInput> items, CancellationToken ct)
    {
        var ids = items.Select(i => i.MaterialId).Distinct().ToList();
        var materials = await db.Materials.Where(m => ids.Contains(m.Id) && !m.IsDeleted).ToDictionaryAsync(m => m.Id, ct);
        foreach (var item in items)
        {
            if (!materials.TryGetValue(item.MaterialId, out var material))
            {
                throw new BusinessRuleException($"Reçetedeki malzeme bulunamadı (#{item.MaterialId}).");
            }

            if (!UnitConverter.CanConvert(item.Unit, material.Unit, material.Density))
            {
                throw new BusinessRuleException(
                    $"{material.Name}: reçete birimi ({Labels.Unit(item.Unit)}) malzemenin stok birimine ({Labels.Unit(material.Unit)}) çevrilemiyor." +
                    (UnitConverter.DimensionOf(item.Unit) != UnitDimension.Count && UnitConverter.DimensionOf(material.Unit) != UnitDimension.Count
                        ? " Malzeme kartına yoğunluk (g/ml) girin."
                        : ""));
            }
        }
    }

    private static IEnumerable<RecipeItem> ToItems(IReadOnlyList<RecipeItemInput> items) =>
        items.Select((i, index) => new RecipeItem
        {
            MaterialId = i.MaterialId,
            Quantity = Money.RoundQuantity(i.Quantity),
            Unit = i.Unit,
            Note = i.Note,
            SortOrder = index,
        });
}
