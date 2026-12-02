using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Search;

public sealed record SearchHitDto(string Type, int Id, string Title, string? Subtitle, string Url, string? Badge);

public sealed record SearchGroupDto(string Type, string Label, IReadOnlyList<SearchHitDto> Hits);

/// <summary>Ctrl+K global arama: ürün (ad/SKU/barkod), müşteri, sipariş, satış, tedarikçi, hammadde, parti. Yetkiye göre gruplanır.</summary>
public sealed class SearchService(IAppDbContext db, ICurrentUser user)
{
    private const int PerGroup = 5;

    public async Task<IReadOnlyList<SearchGroupDto>> SearchAsync(string? query, CancellationToken ct)
    {
        var term = query?.Trim();
        if (string.IsNullOrEmpty(term) || term.Length < 2)
        {
            return [];
        }

        var groups = new List<SearchGroupDto>();

        if (user.HasPermission(Permissions.ProductsView) || user.HasPermission(Permissions.PosUse))
        {
            var products = await db.ProductVariants.AsNoTracking()
                .Where(v => !v.IsDeleted && !v.Product.IsDeleted &&
                            (v.Product.Name.Contains(term) || v.Sku.Contains(term) || v.Barcode == term || v.Barcodes.Any(b => b.Code == term)))
                .OrderByDescending(v => v.Barcode == term || v.Sku == term).ThenBy(v => v.Product.Name).ThenBy(v => v.VolumeMl)
                .Take(PerGroup)
                .Select(v => new SearchHitDto("product", v.ProductId, v.Product.Name + " " + v.Name,
                    v.Sku + (v.Barcode != null ? " · " + v.Barcode : ""), "/products/" + v.ProductId,
                    Labels.Money(v.RetailPrice)))
                .ToListAsync(ct);
            Add(groups, "product", "Ürünler", products);
        }

        if (user.HasPermission(Permissions.CustomersView))
        {
            var customers = await db.Customers.AsNoTracking()
                .Where(c => !c.IsDeleted && ((c.CompanyName != null && c.CompanyName.Contains(term)) || (c.FirstName != null && c.FirstName.Contains(term)) ||
                                             (c.LastName != null && c.LastName.Contains(term)) || (c.Phone != null && c.Phone.Contains(term)) ||
                                             c.Code.Contains(term) || c.TaxNumber == term))
                .OrderBy(c => c.CompanyName ?? c.LastName).Take(PerGroup)
                .Select(c => new SearchHitDto("customer", c.Id, c.CompanyName ?? c.FirstName + " " + c.LastName,
                    c.Code + (c.Phone != null ? " · " + c.Phone : ""), "/customers/" + c.Id,
                    c.Type == Domain.Enums.CustomerType.Wholesale ? "Toptan" : "Perakende"))
                .ToListAsync(ct);
            Add(groups, "customer", "Müşteriler", customers);
        }

        if (user.HasPermission(Permissions.WholesaleView))
        {
            var orders = await db.WholesaleOrders.AsNoTracking()
                .Where(o => o.OrderNo.Contains(term) || (o.Customer.CompanyName != null && o.Customer.CompanyName.Contains(term)) ||
                            (o.TrackingNumber != null && o.TrackingNumber == term))
                .OrderByDescending(o => o.OrderDate).Take(PerGroup)
                .Select(o => new { o.Id, o.OrderNo, Customer = o.Customer.CompanyName ?? o.Customer.LastName, o.Status, o.GrandTotal })
                .ToListAsync(ct);
            Add(groups, "order", "Siparişler", orders.Select(o => new SearchHitDto("order", o.Id, o.OrderNo, o.Customer, "/orders/" + o.Id,
                Labels.OrderStatus(o.Status))).ToList());
        }

        // Satış ve fatura numaraları rakam içerir; rakamsız aramada (isim, ürün adı) satış tablosu taranmaz.
        if (user.HasPermission(Permissions.SalesView) && term.Any(char.IsDigit))
        {
            var sales = await db.Sales.AsNoTracking()
                .Where(s => s.SaleNo.Contains(term) || (s.InvoiceNo != null && s.InvoiceNo == term))
                .OrderByDescending(s => s.SaleDate).Take(PerGroup)
                .Select(s => new SearchHitDto("sale", s.Id, s.SaleNo,
                    s.Customer != null ? s.Customer.CompanyName ?? s.Customer.FirstName + " " + s.Customer.LastName : "Genel Müşteri",
                    "/sales/" + s.Id, Labels.Money(s.GrandTotal)))
                .ToListAsync(ct);
            Add(groups, "sale", "Satışlar", sales);
        }

        if (user.HasPermission(Permissions.SuppliersView))
        {
            var suppliers = await db.Suppliers.AsNoTracking()
                .Where(s => !s.IsDeleted && (s.CompanyName.Contains(term) || s.Code.Contains(term) || (s.ContactName != null && s.ContactName.Contains(term))))
                .OrderBy(s => s.CompanyName).Take(PerGroup)
                .Select(s => new SearchHitDto("supplier", s.Id, s.CompanyName, s.Code + (s.ContactName != null ? " · " + s.ContactName : ""),
                    "/suppliers/" + s.Id, null))
                .ToListAsync(ct);
            Add(groups, "supplier", "Tedarikçiler", suppliers);
        }

        if (user.HasPermission(Permissions.MaterialsView))
        {
            var materials = await db.Materials.AsNoTracking()
                .Where(m => !m.IsDeleted && (m.Name.Contains(term) || m.Code.Contains(term)))
                .OrderBy(m => m.Name).Take(PerGroup)
                .Select(m => new { m.Id, m.Name, m.Code, m.Type, m.Kind })
                .ToListAsync(ct);
            Add(groups, "material", "Hammadde / Ambalaj", materials.Select(m => new SearchHitDto("material", m.Id, m.Name, m.Code,
                "/materials/" + m.Id, Labels.MaterialType(m.Type))).ToList());
        }

        if (user.HasPermission(Permissions.ProductionView))
        {
            var batches = await db.ProductionBatches.AsNoTracking()
                .Where(b => b.BatchNo.Contains(term))
                .OrderByDescending(b => b.ProductionDate).Take(PerGroup)
                .Select(b => new SearchHitDto("batch", b.Id, b.BatchNo, b.ProductVariant.Product.Name + " " + b.ProductVariant.Name,
                    "/production/batches/" + b.Id, b.Quantity + " adet"))
                .ToListAsync(ct);
            Add(groups, "batch", "Partiler", batches);
        }

        return groups;
    }

    private static void Add(List<SearchGroupDto> groups, string type, string label, IReadOnlyList<SearchHitDto> hits)
    {
        if (hits.Count > 0)
        {
            groups.Add(new SearchGroupDto(type, label, hits));
        }
    }
}
