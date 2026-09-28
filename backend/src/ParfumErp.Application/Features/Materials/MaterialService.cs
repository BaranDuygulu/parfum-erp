using System.Linq.Expressions;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Catalog;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Pricing;

namespace ParfumErp.Application.Features.Materials;

public sealed record MaterialListItemDto(
    int Id,
    string Code,
    string Name,
    MaterialKind Kind,
    MaterialType Type,
    UnitOfMeasure Unit,
    decimal? UnitCost,
    decimal? LastPurchasePrice,
    decimal Stock,
    decimal MinStock,
    string StockStatus,
    decimal? StockValue,
    int? DefaultSupplierId,
    string? DefaultSupplierName,
    DateOnly? NearestExpiry,
    bool IsActive);

public sealed record MaterialLotDto(
    int Id,
    string LotNo,
    int WarehouseId,
    string WarehouseName,
    decimal InitialQuantity,
    decimal RemainingQuantity,
    decimal? UnitCost,
    DateOnly? ExpiryDate,
    bool IsExpired,
    int? DaysToExpiry,
    string? SupplierName,
    DateTime ReceivedAt);

public sealed record MaterialUsageDto(int RecipeId, string ProductName, string VariantName, decimal Quantity, UnitOfMeasure Unit, bool ActiveVersion);

public sealed record MaterialDetailDto(
    int Id,
    string Code,
    string Name,
    MaterialKind Kind,
    MaterialType Type,
    UnitOfMeasure Unit,
    decimal? UnitCost,
    decimal? LastPurchasePrice,
    decimal MinStock,
    decimal? Density,
    int? ShelfLifeDays,
    int? DefaultSupplierId,
    string? DefaultSupplierName,
    string? Description,
    bool IsActive,
    decimal Stock,
    decimal UsableStock,
    string StockStatus,
    decimal ConsumedLast30Days,
    decimal? AverageDailyUsage,
    decimal? DaysOfCover,
    IReadOnlyList<MaterialLotDto> Lots,
    IReadOnlyList<MaterialUsageDto> UsedIn,
    IReadOnlyList<Catalog.CostHistoryDto> CostHistory);

public sealed record MaterialInput(
    string? Code,
    string Name,
    MaterialKind? Kind,
    MaterialType Type,
    UnitOfMeasure Unit,
    decimal? UnitCost,
    decimal MinStock,
    decimal? Density,
    int? ShelfLifeDays,
    int? DefaultSupplierId,
    string? Description,
    bool IsActive = true);

public sealed class MaterialQuery : PageQuery
{
    public MaterialKind? Kind { get; set; }
    public MaterialType? Type { get; set; }
    public bool CriticalOnly { get; set; }
    public bool? IsActive { get; set; }
}

public sealed class MaterialInputValidator : AbstractValidator<MaterialInput>
{
    public MaterialInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Malzeme adı zorunludur.").MaximumLength(200);
        RuleFor(x => x.Code).MaximumLength(40);
        RuleFor(x => x.UnitCost).GreaterThanOrEqualTo(0).When(x => x.UnitCost is not null).WithMessage("Birim maliyet negatif olamaz.");
        RuleFor(x => x.MinStock).GreaterThanOrEqualTo(0).WithMessage("Minimum stok negatif olamaz.");
        RuleFor(x => x.Density).GreaterThan(0).When(x => x.Density is not null).WithMessage("Yoğunluk sıfırdan büyük olmalı.");
        RuleFor(x => x.ShelfLifeDays).InclusiveBetween(1, 3650).When(x => x.ShelfLifeDays is not null)
            .WithMessage("Raf ömrü 1–3650 gün arasında olmalı.");
    }
}

public sealed class MaterialService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    SettingsReader settings,
    IDocumentNumberService numbers)
{
    private static readonly Dictionary<string, Expression<Func<Material, object?>>> Sort = new()
    {
        ["code"] = m => m.Code,
        ["name"] = m => m.Name,
        ["type"] = m => m.Type,
        ["unitCost"] = m => m.UnitCost,
        ["minStock"] = m => m.MinStock,
    };

    public async Task<PagedResult<MaterialListItemDto>> ListAsync(MaterialQuery query, CancellationToken ct)
    {
        var q = db.Materials.AsNoTracking().Where(m => !m.IsDeleted);
        if (query.Kind is { } kind)
        {
            q = q.Where(m => m.Kind == kind);
        }

        if (query.Type is { } type)
        {
            q = q.Where(m => m.Type == type);
        }

        if (query.IsActive is { } active)
        {
            q = q.Where(m => m.IsActive == active);
        }

        if (query.Term is { } term)
        {
            q = q.Where(m => m.Name.Contains(term) || m.Code.Contains(term));
        }

        if (query.CriticalOnly)
        {
            q = q.Where(m => (db.StockBalances.Where(b => b.MaterialId == m.Id).Sum(b => (decimal?)b.Quantity) ?? 0) < m.MinStock);
        }

        var page = await q.ApplySort(query, Sort, "name")
            .Select(m => new
            {
                m.Id, m.Code, m.Name, m.Kind, m.Type, m.Unit, m.UnitCost, m.LastPurchasePrice, m.MinStock, m.DefaultSupplierId,
                Supplier = m.DefaultSupplier != null ? m.DefaultSupplier.CompanyName : null, m.IsActive,
            })
            .ToPagedAsync(query, ct);

        var ids = page.Items.Select(m => m.Id).ToList();
        var stock = await StockByMaterialAsync(ids, ct);
        var expiries = await db.StockLots.AsNoTracking()
            .Where(l => l.MaterialId != null && ids.Contains(l.MaterialId.Value) && l.RemainingQuantity > 0 && l.ExpiryDate != null)
            .GroupBy(l => l.MaterialId!.Value)
            .Select(g => new { g.Key, Nearest = g.Min(l => l.ExpiryDate) })
            .ToDictionaryAsync(x => x.Key, x => x.Nearest, ct);

        var items = page.Items.Select(m =>
        {
            var qty = stock.GetValueOrDefault(m.Id);
            return new MaterialListItemDto(m.Id, m.Code, m.Name, m.Kind, m.Type, m.Unit, user.Cost(m.UnitCost),
                user.Cost(m.LastPurchasePrice), qty, m.MinStock, Catalog.StockStatus.Of(qty, m.MinStock),
                user.Cost(Money.Round(qty * m.UnitCost)), m.DefaultSupplierId, m.Supplier, expiries.GetValueOrDefault(m.Id),
                m.IsActive);
        }).ToList();

        return new PagedResult<MaterialListItemDto>(items, page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<MaterialDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var m = await db.Materials.AsNoTracking().Include(x => x.DefaultSupplier)
                    .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct)
                ?? throw NotFoundException.For("Malzeme", id);
        var today = clock.Today;

        var lots = await db.StockLots.AsNoTracking()
            .Where(l => l.MaterialId == id && (l.RemainingQuantity > 0 || l.ReceivedAt >= clock.UtcNow.AddDays(-90)))
            .OrderBy(l => l.RemainingQuantity <= 0).ThenBy(l => l.ExpiryDate == null).ThenBy(l => l.ExpiryDate).ThenBy(l => l.ReceivedAt)
            .Select(l => new
            {
                l.Id, l.LotNo, l.WarehouseId, Warehouse = l.Warehouse.Name, l.InitialQuantity, l.RemainingQuantity, l.UnitCost,
                l.ExpiryDate, Supplier = l.Supplier != null ? l.Supplier.CompanyName : null, l.ReceivedAt,
            })
            .Take(50)
            .ToListAsync(ct);

        var stock = (await StockByMaterialAsync([id], ct)).GetValueOrDefault(id);
        var usable = lots.Where(l => l.RemainingQuantity > 0 && (l.ExpiryDate == null || l.ExpiryDate >= today)).Sum(l => l.RemainingQuantity);

        var window = await settings.GetIntAsync(SettingKeys.ForecastWindowDays, 30, ct);
        var since = clock.UtcNow.AddDays(-window);
        var consumed = -(await db.StockMovements.AsNoTracking()
            .Where(x => x.MaterialId == id && x.Type == StockMovementType.ProductionConsumption && x.CreatedAt >= since)
            .SumAsync(x => (decimal?)x.Quantity, ct) ?? 0);
        var avg = StockForecast.AverageDaily(consumed, window);

        var usedIn = await db.RecipeItems.AsNoTracking()
            .Where(i => i.MaterialId == id && !i.RecipeVersion.Recipe.IsDeleted)
            .Select(i => new
            {
                i.RecipeVersion.RecipeId, Product = i.RecipeVersion.Recipe.ProductVariant.Product.Name,
                Variant = i.RecipeVersion.Recipe.ProductVariant.Name, i.Quantity, i.Unit,
                Active = i.RecipeVersion.Recipe.ActiveVersionId == i.RecipeVersionId,
            })
            .ToListAsync(ct);

        var costHistory = user.CanSeeCosts()
            ? await db.CostHistories.AsNoTracking().Where(h => h.MaterialId == id).OrderByDescending(h => h.CreatedAt).Take(20)
                .Select(h => new Catalog.CostHistoryDto(h.CreatedAt, m.Name, h.OldCost, h.NewCost, h.ChangePercent, h.Reason, h.DocumentNo))
                .ToListAsync(ct)
            : [];

        return new MaterialDetailDto(m.Id, m.Code, m.Name, m.Kind, m.Type, m.Unit, user.Cost(m.UnitCost),
            user.Cost(m.LastPurchasePrice), m.MinStock, m.Density, m.ShelfLifeDays, m.DefaultSupplierId,
            m.DefaultSupplier?.CompanyName, m.Description, m.IsActive, stock, usable, Catalog.StockStatus.Of(stock, m.MinStock),
            consumed, avg > 0 ? avg : null, StockForecast.DaysOfCover(usable, avg),
            lots.Select(l => new MaterialLotDto(l.Id, l.LotNo, l.WarehouseId, l.Warehouse, l.InitialQuantity, l.RemainingQuantity,
                user.Cost(l.UnitCost), l.ExpiryDate, l.ExpiryDate < today,
                l.ExpiryDate is { } e ? e.DayNumber - today.DayNumber : null, l.Supplier, l.ReceivedAt)).ToList(),
            usedIn.Where(u => u.Active).Select(u => new MaterialUsageDto(u.RecipeId, u.Product, u.Variant, u.Quantity, u.Unit, u.Active))
                .DistinctBy(u => u.RecipeId).ToList(),
            costHistory);
    }

    public async Task<MaterialDetailDto> SaveAsync(int? id, MaterialInput input, CancellationToken ct)
    {
        user.Require(Permissions.MaterialsManage);
        var savedId = await db.ExecuteInTransactionAsync(async token =>
        {
            var material = id is null
                ? new Material()
                : await db.Materials.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, token) ?? throw NotFoundException.For("Malzeme", id);

            var code = string.IsNullOrWhiteSpace(input.Code)
                ? material.Code is { Length: > 0 } existing ? existing : $"{DocumentPrefixes.Material}-{await numbers.NextRawAsync(DocumentPrefixes.Material, token):D4}"
                : input.Code.Trim().ToUpperInvariant();
            if (await db.Materials.AnyAsync(x => x.Code == code && !x.IsDeleted && x.Id != (id ?? 0), token))
            {
                throw new BusinessRuleException($"\"{code}\" kodu başka bir malzemede kullanılıyor.");
            }

            if (id is not null && material.Unit != input.Unit &&
                await db.StockBalances.AnyAsync(b => b.MaterialId == id && b.Quantity != 0, token))
            {
                throw new BusinessRuleException("Stokta miktar varken malzemenin birimi değiştirilemez.");
            }

            material.Code = code;
            material.Name = input.Name.Trim();
            material.Type = input.Type;
            material.Kind = input.Kind ?? Material.KindOf(input.Type);
            material.Unit = input.Unit;
            material.MinStock = input.MinStock;
            material.Density = input.Density;
            material.ShelfLifeDays = input.ShelfLifeDays;
            material.DefaultSupplierId = input.DefaultSupplierId;
            material.Description = input.Description?.Trim();
            material.IsActive = input.IsActive;

            if (input.UnitCost is { } cost && user.CanSeeCosts() && cost != material.UnitCost)
            {
                if (id is not null)
                {
                    db.CostHistories.Add(new CostHistory
                    {
                        MaterialId = material.Id, OldCost = material.UnitCost, NewCost = cost,
                        ChangePercent = Money.PercentChange(material.UnitCost, cost), Reason = CostChangeReason.Manual,
                    });
                }

                material.UnitCost = Money.RoundCost(cost);
            }

            if (id is null)
            {
                db.Materials.Add(material);
            }

            await db.SaveChangesAsync(token);
            return material.Id;
        }, ct);

        return await GetAsync(savedId, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.MaterialsManage);
        var material = await db.Materials.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw NotFoundException.For("Malzeme", id);
        if (await db.StockBalances.AnyAsync(b => b.MaterialId == id && b.Quantity > 0, ct))
        {
            throw new BusinessRuleException("Stokta miktar olan malzeme silinemez. Pasife alabilirsiniz.");
        }

        if (await db.RecipeItems.AnyAsync(i => i.MaterialId == id && i.RecipeVersion.Recipe.ActiveVersionId == i.RecipeVersionId &&
                                               !i.RecipeVersion.Recipe.IsDeleted, ct))
        {
            throw new BusinessRuleException("Bu malzeme aktif bir reçetede kullanılıyor. Önce reçeteyi güncelleyin.");
        }

        db.Materials.Remove(material);
        await db.SaveChangesAsync(ct);
    }

    private async Task<Dictionary<int, decimal>> StockByMaterialAsync(IReadOnlyCollection<int> ids, CancellationToken ct) =>
        ids.Count == 0
            ? []
            : await db.StockBalances.AsNoTracking()
                .Where(b => b.MaterialId != null && ids.Contains(b.MaterialId.Value))
                .GroupBy(b => b.MaterialId!.Value)
                .Select(g => new { g.Key, Qty = g.Sum(b => b.Quantity) })
                .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);
}
