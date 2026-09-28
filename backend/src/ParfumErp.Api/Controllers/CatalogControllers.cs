using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Catalog;
using ParfumErp.Application.Features.Materials;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Recipes;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

[ApiController]
[Route("api/catalog")]
public sealed class CatalogController(CatalogService catalog) : ControllerBase
{
    [HttpGet("brands")]
    public Task<IReadOnlyList<BrandDto>> Brands(CancellationToken ct) => catalog.ListBrandsAsync(ct);

    [HttpPost("brands"), HasPermission(P.ProductsManage)]
    public Task<BrandDto> CreateBrand(BrandInput input, CancellationToken ct) => catalog.SaveBrandAsync(null, input, ct);

    [HttpPut("brands/{id:int}"), HasPermission(P.ProductsManage)]
    public Task<BrandDto> UpdateBrand(int id, BrandInput input, CancellationToken ct) => catalog.SaveBrandAsync(id, input, ct);

    [HttpDelete("brands/{id:int}"), HasPermission(P.ProductsManage)]
    public async Task<IActionResult> DeleteBrand(int id, CancellationToken ct)
    {
        await catalog.DeleteBrandAsync(id, ct);
        return NoContent();
    }

    [HttpGet("categories")]
    public Task<IReadOnlyList<CategoryDto>> Categories(CancellationToken ct) => catalog.ListCategoriesAsync(ct);

    [HttpPost("categories"), HasPermission(P.ProductsManage)]
    public Task<CategoryDto> CreateCategory(CategoryInput input, CancellationToken ct) => catalog.SaveCategoryAsync(null, input, ct);

    [HttpPut("categories/{id:int}"), HasPermission(P.ProductsManage)]
    public Task<CategoryDto> UpdateCategory(int id, CategoryInput input, CancellationToken ct) => catalog.SaveCategoryAsync(id, input, ct);

    [HttpDelete("categories/{id:int}"), HasPermission(P.ProductsManage)]
    public async Task<IActionResult> DeleteCategory(int id, CancellationToken ct)
    {
        await catalog.DeleteCategoryAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/products")]
[HasPermission(P.ProductsView, P.PosUse, P.StockView)]
public sealed class ProductsController(CatalogService catalog, IFileStorage storage) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<ProductListItemDto>> List([FromQuery] ProductQuery query, CancellationToken ct) => catalog.ListProductsAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<ProductDetailDto> Get(int id, CancellationToken ct) => catalog.GetProductAsync(id, ct);

    [HttpPost, HasPermission(P.ProductsManage)]
    public Task<ProductDetailDto> Create(ProductInput input, CancellationToken ct) => catalog.CreateProductAsync(input, ct);

    [HttpPut("{id:int}"), HasPermission(P.ProductsManage)]
    public Task<ProductDetailDto> Update(int id, ProductInput input, CancellationToken ct) => catalog.UpdateProductAsync(id, input, ct);

    [HttpDelete("{id:int}"), HasPermission(P.ProductsManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await catalog.DeleteProductAsync(id, ct);
        return NoContent();
    }

    /// <summary>Ürün görseli yükler (PNG/JPG/WEBP, en fazla 5 MB).</summary>
    [HttpPost("{id:int}/image"), HasPermission(P.ProductsManage)]
    [RequestSizeLimit(5 * 1024 * 1024)]
    public async Task<ActionResult<object>> UploadImage(int id, IFormFile file, CancellationToken ct)
    {
        await using var stream = file.OpenReadStream();
        var url = await storage.SaveAsync(stream, file.FileName, "products", ct);
        await catalog.SetProductImageAsync(id, url, ct);
        return new { url };
    }
}

[ApiController]
[Route("api/variants")]
[HasPermission(P.ProductsView, P.PosUse, P.WholesaleView, P.ProductionView, P.StockView, P.PricingManage)]
public sealed class VariantsController(CatalogService catalog) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<VariantLookupDto>> Lookup([FromQuery] VariantQuery query, CancellationToken ct) => catalog.LookupVariantsAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<VariantLookupDto> Get(int id, [FromQuery] int? warehouseId, CancellationToken ct) => catalog.LookupSingleAsync(id, warehouseId, ct);

    /// <summary>Barkod okutma: birincil barkod, ek barkod (koli barkodu çarpanıyla) veya SKU.</summary>
    [HttpGet("barcode/{code}")]
    public Task<BarcodeLookupDto> ByBarcode(string code, [FromQuery] int? warehouseId, CancellationToken ct) =>
        catalog.FindByBarcodeAsync(code, warehouseId, ct);

    [HttpPost("{id:int}/barcodes"), HasPermission(P.ProductsManage)]
    public Task<BarcodeDto> AddBarcode(int id, BarcodeInput input, CancellationToken ct) => catalog.AddBarcodeAsync(id, input, ct);

    [HttpDelete("{id:int}/barcodes/{barcodeId:int}"), HasPermission(P.ProductsManage)]
    public async Task<IActionResult> RemoveBarcode(int id, int barcodeId, CancellationToken ct)
    {
        await catalog.RemoveBarcodeAsync(id, barcodeId, ct);
        return NoContent();
    }

    [HttpPost("{id:int}/generate-barcode"), HasPermission(P.ProductsManage)]
    public async Task<ActionResult<object>> GenerateBarcode(int id, CancellationToken ct) => new { barcode = await catalog.GenerateBarcodeAsync(id, ct) };
}

[ApiController]
[Route("api/materials")]
[HasPermission(P.MaterialsView, P.StockView, P.PurchasingView, P.RecipesView)]
public sealed class MaterialsController(MaterialService materials) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<MaterialListItemDto>> List([FromQuery] MaterialQuery query, CancellationToken ct) => materials.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<MaterialDetailDto> Get(int id, CancellationToken ct) => materials.GetAsync(id, ct);

    [HttpPost, HasPermission(P.MaterialsManage)]
    public Task<MaterialDetailDto> Create(MaterialInput input, CancellationToken ct) => materials.SaveAsync(null, input, ct);

    [HttpPut("{id:int}"), HasPermission(P.MaterialsManage)]
    public Task<MaterialDetailDto> Update(int id, MaterialInput input, CancellationToken ct) => materials.SaveAsync(id, input, ct);

    [HttpDelete("{id:int}"), HasPermission(P.MaterialsManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await materials.DeleteAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/price-lists")]
public sealed class PriceListsController(PricingService pricing) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<PriceListDto>> List(CancellationToken ct) => pricing.ListAsync(ct);

    [HttpGet("{id:int}"), HasPermission(P.PricingManage, P.WholesaleManage)]
    public Task<PriceListDetailDto> Get(int id, CancellationToken ct) => pricing.GetAsync(id, ct);

    [HttpPost, HasPermission(P.PricingManage)]
    public Task<PriceListDto> Create(PriceListInput input, CancellationToken ct) => pricing.SaveAsync(null, input, ct);

    [HttpPut("{id:int}"), HasPermission(P.PricingManage)]
    public Task<PriceListDto> Update(int id, PriceListInput input, CancellationToken ct) => pricing.SaveAsync(id, input, ct);

    [HttpDelete("{id:int}"), HasPermission(P.PricingManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await pricing.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpPut("{id:int}/variants/{variantId:int}/tiers"), HasPermission(P.PricingManage)]
    public Task<PriceListVariantDto> SetTiers(int id, int variantId, IReadOnlyList<TierInput> tiers, CancellationToken ct) =>
        pricing.SetTiersAsync(id, variantId, tiers, ct);

    [HttpPost("{id:int}/bulk-tiers"), HasPermission(P.PricingManage)]
    public async Task<ActionResult<object>> BulkTiers(int id, BulkTierRequest request, CancellationToken ct) =>
        new { updatedVariants = await pricing.ApplyBulkTiersAsync(id, request, ct) };
}

[ApiController]
[Route("api/pricing")]
[HasPermission(P.WholesaleView, P.WholesaleManage, P.PricingManage, P.PosUse)]
public sealed class PricingController(PricingService pricing) : ControllerBase
{
    /// <summary>Toptan satış satırları için fiyat teklifi (özel fiyat → kademe → taban fiyat).</summary>
    [HttpPost("quote")]
    public Task<QuoteResult> Quote(QuoteRequest request, CancellationToken ct) => pricing.QuoteAsync(request, ct);
}

[ApiController]
[Route("api/recipes")]
[HasPermission(P.RecipesView, P.ProductionView)]
public sealed class RecipesController(RecipeService recipes) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<RecipeListItemDto>> List([FromQuery] string? search, CancellationToken ct) => recipes.ListAsync(search, ct);

    [HttpGet("{id:int}")]
    public Task<RecipeDetailDto> Get(int id, CancellationToken ct) => recipes.GetAsync(id, ct);

    [HttpGet("by-variant/{variantId:int}")]
    public async Task<ActionResult<object>> ByVariant(int variantId, CancellationToken ct) => new { recipeId = await recipes.FindByVariantAsync(variantId, ct) };

    [HttpPost, HasPermission(P.RecipesManage)]
    public Task<RecipeDetailDto> Create(RecipeInput input, CancellationToken ct) => recipes.CreateAsync(input, ct);

    [HttpPost("{id:int}/versions"), HasPermission(P.RecipesManage)]
    public Task<RecipeDetailDto> AddVersion(int id, RecipeVersionInput input, CancellationToken ct) => recipes.AddVersionAsync(id, input, ct);

    [HttpPost("{id:int}/versions/{versionId:int}/activate"), HasPermission(P.RecipesManage)]
    public Task<RecipeDetailDto> Activate(int id, int versionId, CancellationToken ct) => recipes.ActivateVersionAsync(id, versionId, ct);

    [HttpDelete("{id:int}"), HasPermission(P.RecipesManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await recipes.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Kaydetmeden maliyet önizleme (reçete editöründe canlı).</summary>
    [HttpPost("cost-preview")]
    public Task<RecipeCostResult> CostPreview(CostPreviewRequest request, CancellationToken ct) => recipes.PreviewCostAsync(request, ct);
}
