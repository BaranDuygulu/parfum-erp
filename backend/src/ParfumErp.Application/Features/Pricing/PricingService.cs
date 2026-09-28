using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Pricing;

namespace ParfumErp.Application.Features.Pricing;

public sealed record PriceListDto(int Id, string Name, PriceListType Type, bool PricesIncludeVat, bool IsDefault, bool IsActive,
    string? Description, int VariantCount, int TierCount, int CustomerCount);

public sealed record PriceListInput(string Name, PriceListType Type, bool PricesIncludeVat, bool IsDefault, bool IsActive, string? Description);

public sealed record TierDto(int Id, int MinQuantity, decimal UnitPrice, string Range);

public sealed record PriceListVariantDto(int ProductVariantId, string DisplayName, string Sku, decimal RetailPrice, decimal WholesalePrice,
    decimal? UnitCost, decimal VatRate, IReadOnlyList<TierDto> Tiers);

public sealed record PriceListDetailDto(PriceListDto Header, IReadOnlyList<PriceListVariantDto> Variants);

public sealed record TierInput(int MinQuantity, decimal UnitPrice);

public sealed record BulkTierRule(int MinQuantity, decimal DiscountPercent);

/// <summary>
/// Toplu kademe aracı: her varyant için taban fiyattan yüzde indirimle kademe üretir.
/// Basis: "Wholesale" = toptan taban fiyatı, "RetailNet" = KDV hariç perakende fiyatı.
/// </summary>
public sealed record BulkTierRequest(IReadOnlyList<BulkTierRule> Rules, string Basis, decimal RoundTo, IReadOnlyList<int>? ProductVariantIds);

public sealed record SpecialPriceDto(int Id, int ProductVariantId, string DisplayName, string Sku, decimal UnitPrice, decimal ListPrice,
    decimal? DiscountPercent, DateOnly? ValidUntil, string? Note, bool IsExpired);

public sealed record SpecialPriceInput(decimal UnitPrice, DateOnly? ValidUntil, string? Note);

public sealed record QuoteLineInput(int ProductVariantId, decimal Quantity);

public sealed record QuoteRequest(int? CustomerId, int? PriceListId, IReadOnlyList<QuoteLineInput> Lines);

public sealed record QuoteLineDto(
    int ProductVariantId,
    decimal Quantity,
    decimal UnitPrice,
    string Source,
    string? TierRange,
    IReadOnlyList<TierDto> Tiers,
    decimal? NextTierQuantity,
    decimal? NextTierPrice);

public sealed record QuoteResult(int? PriceListId, string? PriceListName, bool PricesIncludeVat, IReadOnlyList<QuoteLineDto> Lines);

public sealed class PriceListInputValidator : AbstractValidator<PriceListInput>
{
    public PriceListInputValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Liste adı zorunludur.").MaximumLength(200);
    }
}

public sealed class SpecialPriceInputValidator : AbstractValidator<SpecialPriceInput>
{
    public SpecialPriceInputValidator()
    {
        RuleFor(x => x.UnitPrice).GreaterThan(0).WithMessage("Özel fiyat sıfırdan büyük olmalı.");
    }
}

public sealed class BulkTierRequestValidator : AbstractValidator<BulkTierRequest>
{
    public BulkTierRequestValidator()
    {
        RuleFor(x => x.Rules).NotEmpty().WithMessage("En az bir kademe girin.");
        RuleForEach(x => x.Rules).ChildRules(r =>
        {
            r.RuleFor(x => x.MinQuantity).GreaterThanOrEqualTo(1).WithMessage("Kademe başlangıcı en az 1 olmalı.");
            r.RuleFor(x => x.DiscountPercent).InclusiveBetween(-100, 99).WithMessage("İndirim oranı geçersiz.");
        });
        RuleFor(x => x.Rules).Must(r => r.Select(x => x.MinQuantity).Distinct().Count() == r.Count)
            .WithMessage("Aynı kademe başlangıcı iki kez girilemez.");
        RuleFor(x => x.Basis).Must(b => b is "Wholesale" or "RetailNet").WithMessage("Taban fiyat türü geçersiz.");
        RuleFor(x => x.RoundTo).InclusiveBetween(0, 100);
    }
}

/// <summary>
/// Fiyat çözümleme sırası (toptan): 1) müşteriye özel fiyat → 2) müşterinin fiyat listesindeki miktar kademesi
/// → 3) varsayılan toptan listedeki kademe → 4) ürün kartındaki taban toptan fiyatı.
/// </summary>
public sealed class PricingService(IAppDbContext db, ICurrentUser user, BusinessClock clock, SettingsReader settings)
{
    public async Task<IReadOnlyList<PriceListDto>> ListAsync(CancellationToken ct) =>
        await db.PriceLists.AsNoTracking().Where(p => !p.IsDeleted).OrderBy(p => p.Type).ThenByDescending(p => p.IsDefault).ThenBy(p => p.Name)
            .Select(p => new PriceListDto(p.Id, p.Name, p.Type, p.PricesIncludeVat, p.IsDefault, p.IsActive, p.Description,
                p.Items.Select(i => i.ProductVariantId).Distinct().Count(), p.Items.Count,
                db.Customers.Count(c => c.PriceListId == p.Id && !c.IsDeleted)))
            .ToListAsync(ct);

    public async Task<PriceListDetailDto> GetAsync(int id, CancellationToken ct)
    {
        var header = (await ListAsync(ct)).FirstOrDefault(p => p.Id == id) ?? throw NotFoundException.For("Fiyat listesi", id);
        var items = await db.PriceListItems.AsNoTracking().Where(i => i.PriceListId == id).ToListAsync(ct);
        var variants = await db.ProductVariants.AsNoTracking()
            .Where(v => !v.IsDeleted && v.IsActive && !v.Product.IsDeleted)
            .OrderBy(v => v.Product.Name).ThenBy(v => v.VolumeMl)
            .Select(v => new { v.Id, Name = v.Product.Name + " " + v.Name, v.Sku, v.RetailPrice, v.WholesalePrice, v.UnitCost, v.VatRate })
            .ToListAsync(ct);

        var rows = variants.Select(v =>
        {
            var tiers = items.Where(i => i.ProductVariantId == v.Id).OrderBy(i => i.MinQuantity)
                .Select(i => new PriceTier(i.MinQuantity, i.UnitPrice)).ToList();
            var tierIds = items.Where(i => i.ProductVariantId == v.Id).ToDictionary(i => i.MinQuantity, i => i.Id);
            return new PriceListVariantDto(v.Id, v.Name, v.Sku, v.RetailPrice, v.WholesalePrice, user.Cost(v.UnitCost), v.VatRate,
                tiers.Select(t => new TierDto(tierIds[t.MinQuantity], t.MinQuantity, t.UnitPrice, TierPricing.Describe(tiers, t))).ToList());
        }).ToList();

        return new PriceListDetailDto(header, rows);
    }

    public async Task<PriceListDto> SaveAsync(int? id, PriceListInput input, CancellationToken ct)
    {
        user.Require(Permissions.PricingManage);
        var list = id is null
            ? new PriceList()
            : await db.PriceLists.FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct) ?? throw NotFoundException.For("Fiyat listesi", id);

        list.Name = input.Name.Trim();
        list.Type = input.Type;
        list.PricesIncludeVat = input.PricesIncludeVat;
        list.IsActive = input.IsActive;
        list.Description = input.Description?.Trim();

        if (input.IsDefault && !list.IsDefault)
        {
            await db.PriceLists.Where(p => p.Type == input.Type && p.IsDefault && p.Id != (id ?? 0))
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsDefault, false), ct);
        }

        list.IsDefault = input.IsDefault;
        if (id is null)
        {
            db.PriceLists.Add(list);
        }

        await db.SaveChangesAsync(ct);
        return (await ListAsync(ct)).First(p => p.Id == list.Id);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        user.Require(Permissions.PricingManage);
        var list = await db.PriceLists.FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct) ?? throw NotFoundException.For("Fiyat listesi", id);
        if (list.IsDefault)
        {
            throw new BusinessRuleException("Varsayılan fiyat listesi silinemez. Önce başka bir listeyi varsayılan yapın.");
        }

        if (await db.Customers.AnyAsync(c => c.PriceListId == id && !c.IsDeleted, ct))
        {
            throw new BusinessRuleException("Bu listeye atanmış müşteriler var. Önce müşterilerin fiyat listesini değiştirin.");
        }

        db.PriceLists.Remove(list);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Bir varyantın kademelerini topluca değiştirir (boş liste = kademeleri kaldır).</summary>
    public async Task<PriceListVariantDto> SetTiersAsync(int priceListId, int variantId, IReadOnlyList<TierInput> tiers, CancellationToken ct)
    {
        user.Require(Permissions.PricingManage);
        if (tiers.Any(t => t.MinQuantity < 1 || t.UnitPrice < 0))
        {
            throw new BusinessRuleException("Kademe başlangıcı en az 1, fiyat negatif olmayan bir değer olmalı.");
        }

        if (tiers.Select(t => t.MinQuantity).Distinct().Count() != tiers.Count)
        {
            throw new BusinessRuleException("Aynı kademe başlangıcı iki kez girilemez.");
        }

        await db.ExecuteInTransactionAsync(async token =>
        {
            if (!await db.PriceLists.AnyAsync(p => p.Id == priceListId && !p.IsDeleted, token))
            {
                throw NotFoundException.For("Fiyat listesi", priceListId);
            }

            var existing = await db.PriceListItems.Where(i => i.PriceListId == priceListId && i.ProductVariantId == variantId).ToListAsync(token);
            foreach (var old in existing.Where(e => tiers.All(t => t.MinQuantity != e.MinQuantity)))
            {
                db.PriceListItems.Remove(old);
            }

            foreach (var tier in tiers)
            {
                var row = existing.FirstOrDefault(e => e.MinQuantity == tier.MinQuantity);
                if (row is null)
                {
                    db.PriceListItems.Add(new PriceListItem
                    {
                        PriceListId = priceListId, ProductVariantId = variantId, MinQuantity = tier.MinQuantity,
                        UnitPrice = Money.Round(tier.UnitPrice),
                    });
                }
                else
                {
                    row.UnitPrice = Money.Round(tier.UnitPrice);
                }
            }

            await db.SaveChangesAsync(token);
            return true;
        }, ct);

        var detail = await GetAsync(priceListId, ct);
        return detail.Variants.First(v => v.ProductVariantId == variantId);
    }

    public async Task<int> ApplyBulkTiersAsync(int priceListId, BulkTierRequest request, CancellationToken ct)
    {
        user.Require(Permissions.PricingManage);
        return await db.ExecuteInTransactionAsync(async token =>
        {
            var list = await db.PriceLists.FirstOrDefaultAsync(p => p.Id == priceListId && !p.IsDeleted, token)
                       ?? throw NotFoundException.For("Fiyat listesi", priceListId);
            var variants = await db.ProductVariants
                .Where(v => !v.IsDeleted && v.IsActive && (request.ProductVariantIds == null || request.ProductVariantIds.Contains(v.Id)))
                .Select(v => new { v.Id, v.WholesalePrice, v.RetailPrice, v.VatRate })
                .ToListAsync(token);

            var ids = variants.Select(v => v.Id).ToList();
            await db.PriceListItems.Where(i => i.PriceListId == priceListId && ids.Contains(i.ProductVariantId)).ExecuteDeleteAsync(token);

            foreach (var v in variants)
            {
                var basis = request.Basis == "RetailNet" ? MarginMath.RemoveVat(v.RetailPrice, v.VatRate) : v.WholesalePrice;
                if (list.PricesIncludeVat)
                {
                    basis = request.Basis == "RetailNet" ? v.RetailPrice : MarginMath.AddVat(v.WholesalePrice, v.VatRate);
                }

                foreach (var rule in request.Rules.OrderBy(r => r.MinQuantity))
                {
                    var price = basis * (1 - rule.DiscountPercent / 100m);
                    if (request.RoundTo > 0)
                    {
                        price = Math.Round(price / request.RoundTo, MidpointRounding.AwayFromZero) * request.RoundTo;
                    }

                    db.PriceListItems.Add(new PriceListItem
                    {
                        PriceListId = priceListId, ProductVariantId = v.Id, MinQuantity = rule.MinQuantity, UnitPrice = Money.Round(price),
                    });
                }
            }

            await db.SaveChangesAsync(token);
            return variants.Count;
        }, ct);
    }

    // ---------------- Müşteriye özel fiyatlar ----------------

    public async Task<IReadOnlyList<SpecialPriceDto>> ListSpecialPricesAsync(int customerId, CancellationToken ct)
    {
        var today = clock.Today;
        var rows = await db.CustomerPriceListItems.AsNoTracking().Where(s => s.CustomerId == customerId)
            .OrderBy(s => s.ProductVariant.Product.Name).ThenBy(s => s.ProductVariant.VolumeMl)
            .Select(s => new
            {
                s.Id, s.ProductVariantId, Name = s.ProductVariant.Product.Name + " " + s.ProductVariant.Name, s.ProductVariant.Sku,
                s.UnitPrice, List = s.ProductVariant.WholesalePrice, s.ValidUntil, s.Note,
            })
            .ToListAsync(ct);
        return rows.Select(s => new SpecialPriceDto(s.Id, s.ProductVariantId, s.Name, s.Sku, s.UnitPrice, s.List,
            s.List == 0 ? null : Math.Round((s.List - s.UnitPrice) / s.List * 100, 1), s.ValidUntil, s.Note,
            s.ValidUntil < today)).ToList();
    }

    public async Task<SpecialPriceDto> SetSpecialPriceAsync(int customerId, int variantId, SpecialPriceInput input, CancellationToken ct)
    {
        user.Require(Permissions.PricingManage);
        if (!await db.Customers.AnyAsync(c => c.Id == customerId && !c.IsDeleted, ct))
        {
            throw NotFoundException.For("Müşteri", customerId);
        }

        if (!await db.ProductVariants.AnyAsync(v => v.Id == variantId && !v.IsDeleted, ct))
        {
            throw NotFoundException.For("Ürün", variantId);
        }

        var row = await db.CustomerPriceListItems.FirstOrDefaultAsync(s => s.CustomerId == customerId && s.ProductVariantId == variantId, ct);
        if (row is null)
        {
            row = new CustomerPriceListItem { CustomerId = customerId, ProductVariantId = variantId };
            db.CustomerPriceListItems.Add(row);
        }

        row.UnitPrice = Money.Round(input.UnitPrice);
        row.ValidUntil = input.ValidUntil;
        row.Note = input.Note?.Trim();
        await db.SaveChangesAsync(ct);
        return (await ListSpecialPricesAsync(customerId, ct)).First(s => s.ProductVariantId == variantId);
    }

    public async Task RemoveSpecialPriceAsync(int customerId, int variantId, CancellationToken ct)
    {
        user.Require(Permissions.PricingManage);
        var row = await db.CustomerPriceListItems.FirstOrDefaultAsync(s => s.CustomerId == customerId && s.ProductVariantId == variantId, ct)
                  ?? throw NotFoundException.For("Özel fiyat", variantId);
        db.CustomerPriceListItems.Remove(row);
        await db.SaveChangesAsync(ct);
    }

    // ---------------- Fiyat çözümleme ----------------

    /// <summary>Toptan satış satırları için fiyat teklifi (sipariş ekranında canlı kullanılır).</summary>
    public async Task<QuoteResult> QuoteAsync(QuoteRequest request, CancellationToken ct)
    {
        var customer = request.CustomerId is { } cid
            ? await db.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == cid && !c.IsDeleted, ct)
            : null;

        var listId = request.PriceListId ?? customer?.PriceListId ?? await settings.GetIntAsync(SettingKeys.DefaultWholesalePriceListId, ct);
        var list = listId is null ? null : await db.PriceLists.AsNoTracking().FirstOrDefaultAsync(p => p.Id == listId && !p.IsDeleted && p.IsActive, ct);
        var defaultWholesaleId = await settings.GetIntAsync(SettingKeys.DefaultWholesalePriceListId, ct);

        var variantIds = request.Lines.Select(l => l.ProductVariantId).Distinct().ToList();
        var variants = await db.ProductVariants.AsNoTracking().Where(v => variantIds.Contains(v.Id))
            .ToDictionaryAsync(v => v.Id, ct);
        var listIds = new[] { list?.Id, defaultWholesaleId }.Where(x => x is not null).Select(x => x!.Value).Distinct().ToList();
        var tiers = await db.PriceListItems.AsNoTracking()
            .Where(i => listIds.Contains(i.PriceListId) && variantIds.Contains(i.ProductVariantId))
            .ToListAsync(ct);
        var today = clock.Today;
        var specials = customer is null
            ? []
            : await db.CustomerPriceListItems.AsNoTracking()
                .Where(s => s.CustomerId == customer.Id && variantIds.Contains(s.ProductVariantId) && (s.ValidUntil == null || s.ValidUntil >= today))
                .ToDictionaryAsync(s => s.ProductVariantId, ct);

        var pricesIncludeVat = list?.PricesIncludeVat ?? false;
        var lines = request.Lines.Select(line =>
        {
            if (!variants.TryGetValue(line.ProductVariantId, out var variant))
            {
                throw NotFoundException.For("Ürün", line.ProductVariantId);
            }

            var ownTiers = tiers.Where(t => t.PriceListId == list?.Id && t.ProductVariantId == variant.Id)
                .Select(t => new PriceTier(t.MinQuantity, t.UnitPrice)).OrderBy(t => t.MinQuantity).ToList();
            var fallbackTiers = tiers.Where(t => t.PriceListId == defaultWholesaleId && t.ProductVariantId == variant.Id)
                .Select(t => new PriceTier(t.MinQuantity, t.UnitPrice)).OrderBy(t => t.MinQuantity).ToList();
            var effectiveTiers = ownTiers.Count > 0 ? ownTiers : fallbackTiers;
            var tierDtos = effectiveTiers.Select(t => new TierDto(0, t.MinQuantity, t.UnitPrice, TierPricing.Describe(effectiveTiers, t))).ToList();
            var next = effectiveTiers.Where(t => t.MinQuantity > line.Quantity).MinBy(t => t.MinQuantity);

            if (specials.TryGetValue(variant.Id, out var special))
            {
                return new QuoteLineDto(variant.Id, line.Quantity, special.UnitPrice, "Müşteri özel fiyatı", null, tierDtos, null, null);
            }

            var tier = TierPricing.Resolve(effectiveTiers, line.Quantity);
            if (tier is not null)
            {
                var source = ownTiers.Count > 0 ? list!.Name : "Varsayılan toptan liste";
                var range = TierPricing.Describe(effectiveTiers, tier);
                return new QuoteLineDto(variant.Id, line.Quantity, tier.UnitPrice, $"{source} ({range} adet)", range, tierDtos,
                    next?.MinQuantity, next?.UnitPrice);
            }

            var basePrice = pricesIncludeVat ? MarginMath.AddVat(variant.WholesalePrice, variant.VatRate) : variant.WholesalePrice;
            return new QuoteLineDto(variant.Id, line.Quantity, basePrice, "Ürün kartı toptan fiyatı", null, tierDtos, next?.MinQuantity,
                next?.UnitPrice);
        }).ToList();

        return new QuoteResult(list?.Id, list?.Name, pricesIncludeVat, lines);
    }

    /// <summary>Perakende satış fiyatı: müşteriye perakende tipinde liste atanmışsa oradan, değilse ürün kartından (KDV dahil).</summary>
    public async Task<Dictionary<int, (decimal Price, string Source)>> RetailPricesAsync(int? customerId, IReadOnlyCollection<int> variantIds,
        CancellationToken ct)
    {
        var variants = await db.ProductVariants.AsNoTracking().Where(v => variantIds.Contains(v.Id))
            .Select(v => new { v.Id, v.RetailPrice }).ToListAsync(ct);
        var result = variants.ToDictionary(v => v.Id, v => (v.RetailPrice, "Etiket fiyatı"));

        var listId = customerId is { } cid
            ? await db.Customers.Where(c => c.Id == cid && c.PriceList != null && c.PriceList.Type == PriceListType.Retail &&
                                            c.PriceList.PricesIncludeVat && c.PriceList.IsActive)
                .Select(c => c.PriceListId).FirstOrDefaultAsync(ct)
            : null;
        if (listId is null)
        {
            return result;
        }

        var listName = await db.PriceLists.Where(p => p.Id == listId).Select(p => p.Name).FirstAsync(ct);
        var rows = await db.PriceListItems.AsNoTracking()
            .Where(i => i.PriceListId == listId && variantIds.Contains(i.ProductVariantId) && i.MinQuantity == 1)
            .ToListAsync(ct);
        foreach (var row in rows)
        {
            result[row.ProductVariantId] = (row.UnitPrice, listName);
        }

        return result;
    }
}
