using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Recipes;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Pricing;

namespace ParfumErp.Application.Features.Catalog;

public sealed class CatalogService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    SettingsReader settings,
    IDocumentNumberService numbers)
{
    // ---------------- Markalar ----------------

    public async Task<IReadOnlyList<BrandDto>> ListBrandsAsync(CancellationToken ct) =>
        await db.Brands.Where(b => !b.IsDeleted).OrderBy(b => b.Name)
            .Select(b => new BrandDto(b.Id, b.Name, b.Description, b.IsActive,
                db.Products.Count(p => p.BrandId == b.Id && !p.IsDeleted)))
            .ToListAsync(ct);

    public async Task<BrandDto> SaveBrandAsync(int? id, BrandInput input, CancellationToken ct)
    {
        var name = input.Name.Trim();
        if (await db.Brands.AnyAsync(b => b.Name == name && !b.IsDeleted && b.Id != id, ct))
        {
            throw new BusinessRuleException($"\"{name}\" adında bir marka zaten var.");
        }

        var brand = id is null ? new Brand() : await db.Brands.FirstOrDefaultAsync(b => b.Id == id && !b.IsDeleted, ct)
                                                ?? throw NotFoundException.For("Marka", id);
        brand.Name = name;
        brand.Description = input.Description?.Trim();
        brand.IsActive = input.IsActive;
        if (id is null)
        {
            db.Brands.Add(brand);
        }

        await db.SaveChangesAsync(ct);
        return (await ListBrandsAsync(ct)).First(b => b.Id == brand.Id);
    }

    public async Task DeleteBrandAsync(int id, CancellationToken ct)
    {
        var brand = await db.Brands.FirstOrDefaultAsync(b => b.Id == id && !b.IsDeleted, ct) ?? throw NotFoundException.For("Marka", id);
        if (await db.Products.AnyAsync(p => p.BrandId == id && !p.IsDeleted, ct))
        {
            throw new BusinessRuleException("Bu markaya bağlı ürünler var. Önce ürünlerin markasını değiştirin veya markayı pasife alın.");
        }

        db.Brands.Remove(brand);
        await db.SaveChangesAsync(ct);
    }

    // ---------------- Kategoriler ----------------

    public async Task<IReadOnlyList<CategoryDto>> ListCategoriesAsync(CancellationToken ct) =>
        await db.Categories.Where(c => !c.IsDeleted).OrderBy(c => c.Name)
            .Select(c => new CategoryDto(c.Id, c.Name, c.Description, c.ParentId, c.Parent != null ? c.Parent.Name : null,
                c.IsActive, db.Products.Count(p => p.CategoryId == c.Id && !p.IsDeleted)))
            .ToListAsync(ct);

    public async Task<CategoryDto> SaveCategoryAsync(int? id, CategoryInput input, CancellationToken ct)
    {
        var name = input.Name.Trim();
        if (await db.Categories.AnyAsync(c => c.Name == name && !c.IsDeleted && c.Id != id, ct))
        {
            throw new BusinessRuleException($"\"{name}\" adında bir kategori zaten var.");
        }

        if (id is not null && input.ParentId == id)
        {
            throw new BusinessRuleException("Kategori kendi alt kategorisi olamaz.");
        }

        var category = id is null ? new Category() : await db.Categories.FirstOrDefaultAsync(c => c.Id == id && !c.IsDeleted, ct)
                                                      ?? throw NotFoundException.For("Kategori", id);
        category.Name = name;
        category.Description = input.Description?.Trim();
        category.ParentId = input.ParentId;
        category.IsActive = input.IsActive;
        if (id is null)
        {
            db.Categories.Add(category);
        }

        await db.SaveChangesAsync(ct);
        return (await ListCategoriesAsync(ct)).First(c => c.Id == category.Id);
    }

    public async Task DeleteCategoryAsync(int id, CancellationToken ct)
    {
        var category = await db.Categories.FirstOrDefaultAsync(c => c.Id == id && !c.IsDeleted, ct)
                       ?? throw NotFoundException.For("Kategori", id);
        if (await db.Products.AnyAsync(p => p.CategoryId == id && !p.IsDeleted, ct))
        {
            throw new BusinessRuleException("Bu kategoride ürünler var. Önce ürünleri başka kategoriye taşıyın.");
        }

        if (await db.Categories.AnyAsync(c => c.ParentId == id && !c.IsDeleted, ct))
        {
            throw new BusinessRuleException("Bu kategorinin alt kategorileri var. Önce alt kategorileri silin ya da başka kategoriye taşıyın.");
        }

        db.Categories.Remove(category);
        await db.SaveChangesAsync(ct);
    }

    // ---------------- Ürünler ----------------

    private static readonly Dictionary<string, Expression<Func<Product, object?>>> ProductSort = new()
    {
        ["name"] = p => p.Name,
        ["brand"] = p => p.Brand != null ? p.Brand.Name : null,
        ["category"] = p => p.Category != null ? p.Category.Name : null,
        ["createdAt"] = p => p.CreatedAt,
    };

    public async Task<PagedResult<ProductListItemDto>> ListProductsAsync(ProductQuery query, CancellationToken ct)
    {
        var q = db.Products.AsNoTracking().Where(p => !p.IsDeleted);
        if (query.Term is { } term)
        {
            q = q.Where(p => p.Name.Contains(term) ||
                             p.Variants.Any(v => !v.IsDeleted && (v.Sku.Contains(term) || v.Barcode == term)) ||
                             (p.Brand != null && p.Brand.Name.Contains(term)));
        }

        if (query.CategoryId is { } categoryId)
        {
            q = q.Where(p => p.CategoryId == categoryId);
        }

        if (query.BrandId is { } brandId)
        {
            q = q.Where(p => p.BrandId == brandId);
        }

        if (query.IsActive is { } active)
        {
            q = q.Where(p => p.IsActive == active);
        }

        if (query.StockStatus is StockStatus.Low or StockStatus.Out)
        {
            var wantOut = query.StockStatus == StockStatus.Out;
            q = q.Where(p => p.Variants.Any(v => !v.IsDeleted && v.IsActive &&
                (wantOut
                    ? (db.StockBalances.Where(b => b.ProductVariantId == v.Id).Sum(b => (decimal?)b.Quantity) ?? 0) <= 0
                    : (db.StockBalances.Where(b => b.ProductVariantId == v.Id).Sum(b => (decimal?)b.Quantity) ?? 0) < v.MinStock)));
        }

        var page = await q.ApplySort(query, ProductSort, "name")
            .Select(p => new
            {
                p.Id, p.Name, p.BrandId, Brand = p.Brand != null ? p.Brand.Name : null, p.CategoryId,
                Category = p.Category != null ? p.Category.Name : null, p.Gender, p.FragranceFamily, p.ImageUrl, p.IsActive,
            })
            .ToPagedAsync(query, ct);

        var productIds = page.Items.Select(p => p.Id).ToList();
        var variants = await db.ProductVariants.AsNoTracking()
            .Where(v => productIds.Contains(v.ProductId) && !v.IsDeleted)
            .OrderBy(v => v.VolumeMl).ThenBy(v => v.Name)
            .ToListAsync(ct);
        var stock = await StockByVariantAsync(variants.Select(v => v.Id).ToList(), null, ct);

        var items = page.Items.Select(p =>
        {
            var vs = variants.Where(v => v.ProductId == p.Id).Select(v => ToSummary(v, stock.GetValueOrDefault(v.Id))).ToList();
            return new ProductListItemDto(p.Id, p.Name, p.BrandId, p.Brand, p.CategoryId, p.Category, p.Gender,
                p.FragranceFamily, p.ImageUrl, p.IsActive, vs.Sum(v => v.Stock),
                vs.Count == 0 ? 0 : vs.Min(v => v.RetailPrice), vs.Count == 0 ? 0 : vs.Max(v => v.RetailPrice), vs);
        }).ToList();

        return new PagedResult<ProductListItemDto>(items, page.TotalCount, page.Page, page.PageSize);
    }

    private VariantSummaryDto ToSummary(ProductVariant v, decimal stock) =>
        new(v.Id, v.Name, v.Sku, v.Barcode, v.VolumeMl, v.RetailPrice, v.WholesalePrice, user.Cost(v.UnitCost), stock,
            v.MinStock, v.CaseSize, v.IsActive, v.IsSample, StockStatus.Of(stock, v.MinStock));

    public async Task<ProductDetailDto> GetProductAsync(int id, CancellationToken ct)
    {
        var product = await db.Products.AsNoTracking()
                          .Include(p => p.Brand).Include(p => p.Category)
                          .Include(p => p.Variants.Where(v => !v.IsDeleted)).ThenInclude(v => v.Barcodes)
                          .FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct)
                      ?? throw NotFoundException.For("Ürün", id);

        var variantIds = product.Variants.Select(v => v.Id).ToList();
        var balances = await db.StockBalances.AsNoTracking()
            .Where(b => b.ProductVariantId != null && variantIds.Contains(b.ProductVariantId.Value))
            .Select(b => new { VariantId = b.ProductVariantId!.Value, b.WarehouseId, Warehouse = b.Warehouse.Name, b.Quantity })
            .ToListAsync(ct);

        var recipes = await db.Recipes.AsNoTracking()
            .Where(r => variantIds.Contains(r.ProductVariantId) && !r.IsDeleted)
            .Select(r => new { r.Id, r.ProductVariantId, r.ActiveVersionId, VersionNo = r.ActiveVersion != null ? r.ActiveVersion.VersionNo : (int?)null })
            .ToListAsync(ct);
        var recipeCosts = await RecipeCosting.ActiveVersionUnitCostsAsync(db, recipes.Where(r => r.ActiveVersionId != null)
            .Select(r => r.ActiveVersionId!.Value).ToList(), ct);

        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var since = clock.UtcNow.AddDays(-window);
        var sold = await db.SaleItems.AsNoTracking()
            .Where(i => variantIds.Contains(i.ProductVariantId) && i.Sale.SaleDate >= since && i.Sale.Status != SaleStatus.Cancelled)
            .GroupBy(i => i.ProductVariantId)
            .Select(g => new { g.Key, Qty = g.Sum(i => i.Quantity - i.ReturnedQuantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);

        var variants = product.Variants.OrderBy(v => v.VolumeMl).ThenBy(v => v.Name).Select(v =>
        {
            var byWarehouse = balances.Where(b => b.VariantId == v.Id)
                .Select(b => new WarehouseStockDto(b.WarehouseId, b.Warehouse, b.Quantity)).ToList();
            var total = byWarehouse.Sum(b => b.Quantity);
            var recipe = recipes.FirstOrDefault(r => r.ProductVariantId == v.Id);
            var soldQty = sold.GetValueOrDefault(v.Id);
            var avg = StockForecast.AverageDaily(soldQty, window);
            var netRetail = MarginMath.RemoveVat(v.RetailPrice, v.VatRate);
            return new VariantDetailDto(v.Id, v.Name, v.Sku, v.Barcode, v.VolumeMl, v.RetailPrice, v.WholesalePrice,
                v.MinWholesaleQuantity, user.Cost(v.UnitCost), v.VatRate, v.MinStock, v.CaseSize, v.IsSample, v.IsActive, total,
                byWarehouse, v.Barcodes.OrderBy(b => b.Multiplier).Select(b => new BarcodeDto(b.Id, b.Code, b.Multiplier, b.Description)).ToList(),
                recipe?.Id, recipe?.VersionNo,
                user.Cost(recipe?.ActiveVersionId is { } avId ? recipeCosts.GetValueOrDefault(avId) : null),
                soldQty, avg > 0 ? avg : null, StockForecast.DaysOfCover(total, avg),
                user.CanSeeCosts() ? MarginMath.MarginPercent(netRetail, v.UnitCost) : null);
        }).ToList();

        var priceHistory = await db.PriceHistories.AsNoTracking()
            .Where(h => variantIds.Contains(h.ProductVariantId))
            .OrderByDescending(h => h.CreatedAt).Take(30)
            .Select(h => new PriceHistoryDto(h.CreatedAt, h.ProductVariant.Name, h.PriceType, h.OldPrice, h.NewPrice,
                h.OldPrice == 0 ? null : Math.Round((h.NewPrice - h.OldPrice) / h.OldPrice * 100, 2),
                db.Users.Where(u => u.Id == h.CreatedById).Select(u => u.FullName).FirstOrDefault()))
            .ToListAsync(ct);

        var costHistory = user.CanSeeCosts()
            ? await db.CostHistories.AsNoTracking()
                .Where(h => h.ProductVariantId != null && variantIds.Contains(h.ProductVariantId.Value))
                .OrderByDescending(h => h.CreatedAt).Take(30)
                .Select(h => new CostHistoryDto(h.CreatedAt, h.ProductVariant!.Name, h.OldCost, h.NewCost, h.ChangePercent,
                    h.Reason, h.DocumentNo))
                .ToListAsync(ct)
            : [];

        return new ProductDetailDto(product.Id, product.Name, product.BrandId, product.Brand?.Name, product.CategoryId,
            product.Category?.Name, product.Gender, product.FragranceFamily, product.Description, product.TopNotes,
            product.HeartNotes, product.BaseNotes, product.ImageUrl, product.IsActive, product.CreatedAt, variants,
            priceHistory, costHistory);
    }

    public async Task<ProductDetailDto> CreateProductAsync(ProductInput input, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        var id = await db.ExecuteInTransactionAsync(async token =>
        {
            await EnsureUniqueAsync(input.Variants, null, token);
            var product = new Product();
            Apply(product, input);
            foreach (var v in input.Variants)
            {
                var variant = new ProductVariant();
                ApplyVariant(variant, v, isNew: true);
                product.Variants.Add(variant);
            }

            db.Products.Add(product);
            await db.SaveChangesAsync(token);
            return product.Id;
        }, ct);

        return await GetProductAsync(id, ct);
    }

    public async Task<ProductDetailDto> UpdateProductAsync(int id, ProductInput input, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        await db.ExecuteInTransactionAsync(async token =>
        {
            var product = await db.Products.Include(p => p.Variants.Where(v => !v.IsDeleted))
                              .FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, token)
                          ?? throw NotFoundException.For("Ürün", id);

            await EnsureUniqueAsync(input.Variants, product.Id, token);
            Apply(product, input);

            var incomingIds = input.Variants.Where(v => v.Id is not null).Select(v => v.Id!.Value).ToHashSet();
            foreach (var removed in product.Variants.Where(v => !incomingIds.Contains(v.Id)).ToList())
            {
                var stock = await db.StockBalances.Where(b => b.ProductVariantId == removed.Id).SumAsync(b => b.Quantity, token);
                if (stock > 0)
                {
                    throw new BusinessRuleException(
                        $"{removed.Name} varyantında {stock:0.##} adet stok var. Silmek yerine pasife alın.");
                }

                removed.IsDeleted = true;
                removed.DeletedAt = clock.UtcNow;
                removed.DeletedById = user.UserId;
            }

            foreach (var v in input.Variants)
            {
                if (v.Id is { } variantId)
                {
                    var variant = product.Variants.FirstOrDefault(x => x.Id == variantId)
                                  ?? throw new BusinessRuleException("Varyant bu ürüne ait değil.");
                    RecordPriceChanges(variant, v);
                    ApplyVariant(variant, v, isNew: false);
                }
                else
                {
                    var variant = new ProductVariant();
                    ApplyVariant(variant, v, isNew: true);
                    product.Variants.Add(variant);
                }
            }

            await db.SaveChangesAsync(token);
            return true;
        }, ct);

        return await GetProductAsync(id, ct);
    }

    public async Task DeleteProductAsync(int id, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        var product = await db.Products.Include(p => p.Variants).FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct)
                      ?? throw NotFoundException.For("Ürün", id);
        var variantIds = product.Variants.Select(v => v.Id).ToList();
        var stock = await db.StockBalances.Where(b => b.ProductVariantId != null && variantIds.Contains(b.ProductVariantId.Value))
            .SumAsync(b => (decimal?)b.Quantity, ct) ?? 0;
        if (stock > 0)
        {
            throw new BusinessRuleException($"Üründe {stock:0.##} adet stok var. Silmek yerine pasife alın.");
        }

        foreach (var v in product.Variants)
        {
            v.IsDeleted = true;
            v.DeletedAt = clock.UtcNow;
            v.DeletedById = user.UserId;
        }

        db.Products.Remove(product);
        await db.SaveChangesAsync(ct);
    }

    public async Task SetProductImageAsync(int id, string? imageUrl, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        var product = await db.Products.FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct) ?? throw NotFoundException.For("Ürün", id);
        product.ImageUrl = imageUrl;
        await db.SaveChangesAsync(ct);
    }

    private static void Apply(Product product, ProductInput input)
    {
        product.Name = input.Name.Trim();
        product.BrandId = input.BrandId;
        product.CategoryId = input.CategoryId;
        product.Gender = input.Gender;
        product.FragranceFamily = input.FragranceFamily;
        product.Description = input.Description?.Trim();
        product.TopNotes = input.TopNotes?.Trim();
        product.HeartNotes = input.HeartNotes?.Trim();
        product.BaseNotes = input.BaseNotes?.Trim();
        product.ImageUrl = input.ImageUrl;
        product.IsActive = input.IsActive;
    }

    private void ApplyVariant(ProductVariant variant, VariantInput v, bool isNew)
    {
        variant.Name = v.Name.Trim();
        variant.Sku = v.Sku.Trim().ToUpperInvariant();
        variant.Barcode = string.IsNullOrWhiteSpace(v.Barcode) ? null : v.Barcode.Trim();
        variant.VolumeMl = v.VolumeMl;
        variant.RetailPrice = Money.Round(v.RetailPrice);
        variant.WholesalePrice = Money.Round(v.WholesalePrice);
        variant.MinWholesaleQuantity = v.MinWholesaleQuantity;
        variant.VatRate = v.VatRate;
        variant.MinStock = v.MinStock;
        variant.CaseSize = v.CaseSize;
        variant.IsSample = v.IsSample;
        variant.IsActive = v.IsActive;

        // Maliyeti yalnızca maliyet görebilen kullanıcı elle değiştirebilir.
        if (v.UnitCost is { } cost && user.CanSeeCosts() && cost != variant.UnitCost)
        {
            if (!isNew)
            {
                db.CostHistories.Add(new CostHistory
                {
                    ProductVariantId = variant.Id,
                    OldCost = variant.UnitCost,
                    NewCost = cost,
                    ChangePercent = Money.PercentChange(variant.UnitCost, cost),
                    Reason = CostChangeReason.Manual,
                });
            }

            variant.UnitCost = Money.RoundCost(cost);
        }
    }

    private void RecordPriceChanges(ProductVariant variant, VariantInput v)
    {
        if (Money.Round(v.RetailPrice) != variant.RetailPrice)
        {
            db.PriceHistories.Add(new PriceHistory
            {
                ProductVariantId = variant.Id, PriceType = PriceListType.Retail, OldPrice = variant.RetailPrice,
                NewPrice = Money.Round(v.RetailPrice),
            });
        }

        if (Money.Round(v.WholesalePrice) != variant.WholesalePrice)
        {
            db.PriceHistories.Add(new PriceHistory
            {
                ProductVariantId = variant.Id, PriceType = PriceListType.Wholesale, OldPrice = variant.WholesalePrice,
                NewPrice = Money.Round(v.WholesalePrice),
            });
        }
    }

    private async Task EnsureUniqueAsync(IReadOnlyList<VariantInput> variants, int? productId, CancellationToken ct)
    {
        foreach (var v in variants)
        {
            var sku = v.Sku.Trim().ToUpperInvariant();
            var clash = await db.ProductVariants
                .Where(x => x.Sku == sku && !x.IsDeleted && x.Id != (v.Id ?? 0))
                .Select(x => x.Product.Name + " " + x.Name).FirstOrDefaultAsync(ct);
            if (clash is not null)
            {
                throw new BusinessRuleException($"SKU \"{sku}\" başka bir üründe kullanılıyor: {clash}.");
            }

            if (!string.IsNullOrWhiteSpace(v.Barcode))
            {
                var code = v.Barcode.Trim();
                var barcodeClash = await db.ProductVariants
                                       .Where(x => x.Barcode == code && !x.IsDeleted && x.Id != (v.Id ?? 0))
                                       .Select(x => x.Product.Name + " " + x.Name).FirstOrDefaultAsync(ct)
                                   ?? await db.Barcodes.Where(b => b.Code == code)
                                       .Select(b => b.ProductVariant.Product.Name + " " + b.ProductVariant.Name + " (ek barkod)")
                                       .FirstOrDefaultAsync(ct);
                if (barcodeClash is not null)
                {
                    throw new BusinessRuleException($"Barkod \"{code}\" başka bir üründe kullanılıyor: {barcodeClash}.");
                }
            }
        }
    }

    // ---------------- Varyant arama / barkod ----------------

    public async Task<PagedResult<VariantLookupDto>> LookupVariantsAsync(VariantQuery query, CancellationToken ct)
    {
        var q = db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && !v.Product.IsDeleted);
        if (query.OnlyActive)
        {
            q = q.Where(v => v.IsActive && v.Product.IsActive);
        }

        if (query.Term is { } term)
        {
            q = q.Where(v => v.Product.Name.Contains(term) || v.Sku.Contains(term) || v.Barcode == term || v.Name.Contains(term) ||
                             v.Barcodes.Any(b => b.Code == term));
        }

        if (query.CategoryId is { } categoryId)
        {
            q = q.Where(v => v.Product.CategoryId == categoryId);
        }

        if (query.InStock)
        {
            var wh = query.WarehouseId;
            q = q.Where(v => db.StockBalances.Any(b => b.ProductVariantId == v.Id && (wh == null || b.WarehouseId == wh) && b.Quantity > 0));
        }

        var page = await q.OrderBy(v => v.Product.Name).ThenBy(v => v.VolumeMl)
            .Select(v => new
            {
                v.Id, v.ProductId, ProductName = v.Product.Name, v.Name, v.Sku, v.Barcode, v.RetailPrice, v.WholesalePrice,
                v.VatRate, v.CaseSize, v.MinWholesaleQuantity, v.UnitCost, v.Product.ImageUrl, v.Product.CategoryId,
                Category = v.Product.Category != null ? v.Product.Category.Name : null,
                Brand = v.Product.Brand != null ? v.Product.Brand.Name : null, v.Product.FragranceFamily,
                Active = v.IsActive && v.Product.IsActive,
            })
            .ToPagedAsync(query, ct);

        var ids = page.Items.Select(v => v.Id).ToList();
        var total = await StockByVariantAsync(ids, null, ct);
        var inWarehouse = query.WarehouseId is { } w ? await StockByVariantAsync(ids, w, ct) : total;

        var items = page.Items.Select(v => new VariantLookupDto(v.Id, v.ProductId, v.ProductName, v.Name,
            $"{v.ProductName} {v.Name}", v.Sku, v.Barcode, v.RetailPrice, v.WholesalePrice, v.VatRate, v.CaseSize,
            v.MinWholesaleQuantity, inWarehouse.GetValueOrDefault(v.Id), total.GetValueOrDefault(v.Id), user.Cost(v.UnitCost),
            v.ImageUrl, v.CategoryId, v.Category, v.Brand, v.FragranceFamily, v.Active)).ToList();
        return new PagedResult<VariantLookupDto>(items, page.TotalCount, page.Page, page.PageSize);
    }

    /// <summary>Barkod okutma: birincil barkod veya ek barkod (koli barkodu → çarpan) ile ürünü bulur.</summary>
    public async Task<BarcodeLookupDto> FindByBarcodeAsync(string code, int? warehouseId, CancellationToken ct)
    {
        var clean = code.Trim();
        var variantId = await db.ProductVariants.Where(v => v.Barcode == clean && !v.IsDeleted).Select(v => (int?)v.Id).FirstOrDefaultAsync(ct);
        var multiplier = 1;
        if (variantId is null)
        {
            var extra = await db.Barcodes.Where(b => b.Code == clean && !b.ProductVariant.IsDeleted)
                .Select(b => new { b.ProductVariantId, b.Multiplier }).FirstOrDefaultAsync(ct);
            if (extra is null)
            {
                // SKU ile de denenir (etiketsiz ürün elle girildiğinde).
                variantId = await db.ProductVariants.Where(v => v.Sku == clean.ToUpper() && !v.IsDeleted)
                    .Select(v => (int?)v.Id).FirstOrDefaultAsync(ct);
            }
            else
            {
                variantId = extra.ProductVariantId;
                multiplier = extra.Multiplier;
            }
        }

        if (variantId is null)
        {
            throw new NotFoundException($"\"{clean}\" barkoduna ait ürün bulunamadı.");
        }

        var variant = await LookupSingleAsync(variantId.Value, warehouseId, ct);
        if (!variant.IsActive)
        {
            throw new BusinessRuleException($"{variant.DisplayName} satışa kapalı (pasif ürün).");
        }

        return new BarcodeLookupDto(variant, multiplier, clean);
    }

    public async Task<VariantLookupDto> LookupSingleAsync(int variantId, int? warehouseId, CancellationToken ct)
    {
        var v = await db.ProductVariants.AsNoTracking().Where(x => x.Id == variantId)
                    .Select(x => new
                    {
                        x.Id, x.ProductId, ProductName = x.Product.Name, x.Name, x.Sku, x.Barcode, x.RetailPrice, x.WholesalePrice,
                        x.VatRate, x.CaseSize, x.MinWholesaleQuantity, x.UnitCost, x.Product.ImageUrl, x.Product.CategoryId,
                        Category = x.Product.Category != null ? x.Product.Category.Name : null,
                        Brand = x.Product.Brand != null ? x.Product.Brand.Name : null, x.Product.FragranceFamily,
                        Active = x.IsActive && x.Product.IsActive && !x.IsDeleted,
                    }).FirstOrDefaultAsync(ct)
                ?? throw NotFoundException.For("Ürün", variantId);
        var total = (await StockByVariantAsync([variantId], null, ct)).GetValueOrDefault(variantId);
        var inWh = warehouseId is { } w ? (await StockByVariantAsync([variantId], w, ct)).GetValueOrDefault(variantId) : total;
        return new VariantLookupDto(v.Id, v.ProductId, v.ProductName, v.Name, $"{v.ProductName} {v.Name}", v.Sku, v.Barcode,
            v.RetailPrice, v.WholesalePrice, v.VatRate, v.CaseSize, v.MinWholesaleQuantity, inWh, total, user.Cost(v.UnitCost),
            v.ImageUrl, v.CategoryId, v.Category, v.Brand, v.FragranceFamily, v.Active);
    }

    public async Task<BarcodeDto> AddBarcodeAsync(int variantId, BarcodeInput input, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        var variant = await db.ProductVariants.FirstOrDefaultAsync(v => v.Id == variantId && !v.IsDeleted, ct)
                      ?? throw NotFoundException.For("Varyant", variantId);
        var code = input.Code.Trim();
        if (await db.Barcodes.AnyAsync(b => b.Code == code, ct) ||
            await db.ProductVariants.AnyAsync(v => v.Barcode == code && !v.IsDeleted, ct))
        {
            throw new BusinessRuleException($"Barkod \"{code}\" zaten kullanılıyor.");
        }

        var barcode = new Barcode { ProductVariantId = variant.Id, Code = code, Multiplier = input.Multiplier, Description = input.Description };
        db.Barcodes.Add(barcode);
        await db.SaveChangesAsync(ct);
        return new BarcodeDto(barcode.Id, barcode.Code, barcode.Multiplier, barcode.Description);
    }

    public async Task RemoveBarcodeAsync(int variantId, int barcodeId, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        var barcode = await db.Barcodes.FirstOrDefaultAsync(b => b.Id == barcodeId && b.ProductVariantId == variantId, ct)
                      ?? throw NotFoundException.For("Barkod", barcodeId);
        db.Barcodes.Remove(barcode);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Barkodu olmayan varyant için ayarlardaki önekle geçerli bir EAN-13 üretir.</summary>
    public async Task<string> GenerateBarcodeAsync(int variantId, CancellationToken ct)
    {
        user.Require(Domain.Identity.Permissions.ProductsManage);
        return await db.ExecuteInTransactionAsync(async token =>
        {
            var variant = await db.ProductVariants.FirstOrDefaultAsync(v => v.Id == variantId && !v.IsDeleted, token)
                          ?? throw NotFoundException.For("Varyant", variantId);
            if (!string.IsNullOrWhiteSpace(variant.Barcode))
            {
                throw new BusinessRuleException("Bu varyantın zaten bir barkodu var.");
            }

            var prefix = await settings.GetAsync(SettingKeys.BarcodePrefix, token) ?? "8690001";
            string code;
            do
            {
                var seq = await numbers.NextRawAsync("BARCODE", token);
                code = Ean13.Generate(prefix, seq);
            } while (await db.ProductVariants.AnyAsync(v => v.Barcode == code, token) || await db.Barcodes.AnyAsync(b => b.Code == code, token));

            variant.Barcode = code;
            await db.SaveChangesAsync(token);
            return code;
        }, ct);
    }

    public async Task<Dictionary<int, decimal>> StockByVariantAsync(IReadOnlyCollection<int> variantIds, int? warehouseId, CancellationToken ct)
    {
        if (variantIds.Count == 0)
        {
            return [];
        }

        return await db.StockBalances.AsNoTracking()
            .Where(b => b.ProductVariantId != null && variantIds.Contains(b.ProductVariantId.Value) &&
                        (warehouseId == null || b.WarehouseId == warehouseId))
            .GroupBy(b => b.ProductVariantId!.Value)
            .Select(g => new { g.Key, Qty = g.Sum(b => b.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);
    }
}
