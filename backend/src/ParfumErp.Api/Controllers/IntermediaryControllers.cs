using ParfumErp.Api.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Features.Intermediaries;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>Aracı satıcı yönetimi (ana işletme).</summary>
[ApiController]
[Route("api/intermediaries")]
[HasPermission(P.IntermediariesManage)]
public sealed class IntermediariesController(IntermediaryService intermediaries) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<IntermediaryListItemDto>> List(CancellationToken ct) => intermediaries.ListAsync(ct);

    /// <summary>Ana işletme cirosu: doğrudan satış / aracı üzerinden satış ayrımı.</summary>
    [HttpGet("channel-split")]
    public Task<ChannelSplitDto> ChannelSplit([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        intermediaries.ChannelSplitAsync(from, to, ct);

    [HttpGet("{id:int}")]
    public Task<IntermediaryDetailDto> Get(int id, CancellationToken ct) => intermediaries.GetAsync(id, ct);

    [HttpGet("{id:int}/sales")]
    public Task<IReadOnlyList<IntermediarySaleDto>> Sales(int id, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        intermediaries.ListSalesAsync(id, from, to, ct);

    /// <summary>1. adım: ana işletmeden aracıya satış (fiyat elle; stok burada düşer, aracının carisine borç).</summary>
    [HttpPost("{id:int}/purchases")]
    public Task<Application.Features.Sales.SaleDetailDto> SellToIntermediary(int id, IntermediaryPurchaseInput input, CancellationToken ct) =>
        intermediaries.SellToIntermediaryAsync(id, input, ct);

    /// <summary>2. adım (aracı adına): aracının elindeki üründen kendi müşterisine satışı (ana işletmeye yansımaz).</summary>
    [HttpPost("{id:int}/end-sales")]
    public Task<IntermediarySaleDto> RecordEndSale(int id, PortalSaleInput input, CancellationToken ct) =>
        intermediaries.RecordSaleForAsync(id, input, ct);

    [HttpPost("{id:int}/end-sales/{saleId:int}/cancel")]
    public Task<IntermediarySaleDto> CancelEndSale(int id, int saleId, CancelEndSaleInput input, CancellationToken ct) =>
        intermediaries.CancelEndSaleForAsync(id, saleId, input.Reason, ct);

    [HttpGet("{id:int}/stock/{variantId:int}/history")]
    public Task<IReadOnlyList<IntermediaryStockMovementDto>> StockHistory(int id, int variantId, CancellationToken ct) =>
        intermediaries.StockHistoryAsync(id, variantId, ct);

    [HttpPost]
    public Task<IntermediaryDetailDto> Create(IntermediaryInput input, CancellationToken ct) => intermediaries.SaveAsync(null, input, ct);

    [HttpPut("{id:int}")]
    public Task<IntermediaryDetailDto> Update(int id, IntermediaryInput input, CancellationToken ct) => intermediaries.SaveAsync(id, input, ct);
}

/// <summary>Aracı satıcı portalı (mobil). Yalnız "Aracı Satıcı" hesabının kendi kayıtları.</summary>
[ApiController]
[Route("api/portal")]
[HasPermission(P.IntermediaryPortal)]
public sealed class IntermediaryPortalController(IntermediaryPortalService portal) : ControllerBase
{
    [HttpGet("summary")]
    public Task<PortalSummaryDto> Summary(CancellationToken ct) => portal.SummaryAsync(ct);

    [HttpGet("products")]
    public Task<IReadOnlyList<PortalProductDto>> Products([FromQuery] string? search, CancellationToken ct) => portal.ProductsAsync(search, ct);

    [HttpGet("customers")]
    public Task<IReadOnlyList<PortalCustomerDto>> Customers([FromQuery] string? search, CancellationToken ct) => portal.CustomersAsync(search, ct);

    [HttpPost("customers"), MobileSync("customer")]
    public Task<PortalCustomerDto> CreateCustomer(PortalCustomerInput input, CancellationToken ct) => portal.CreateCustomerAsync(input, ct);

    [HttpGet("sales")]
    public Task<IReadOnlyList<IntermediarySaleDto>> Sales([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        portal.SalesAsync(from, to, ct);

    /// <summary>Satış bildirimi. Aynı clientRequestId ile tekrar gönderim yeni satış oluşturmaz (zayıf bağlantıda güvenli).</summary>
    [HttpPost("sales"), MobileSync("sale")]
    public Task<IntermediarySaleDto> CreateSale(PortalSaleInput input, CancellationToken ct) => portal.CreateSaleAsync(input, ct);

    [HttpPost("sales/{id:int}/cancel"), MobileSync("sale-cancel")]
    public Task<IntermediarySaleDto> CancelSale(int id, CancelEndSaleInput input, CancellationToken ct) => portal.CancelSaleAsync(id, input.Reason, ct);

    /// <summary>Elimdeki ürünler (yalnız bu aracının kayıtları).</summary>
    [HttpGet("stock")]
    public Task<IReadOnlyList<IntermediaryHoldingDto>> Stock(CancellationToken ct) => portal.StockAsync(ct);

    [HttpGet("stock/{variantId:int}/history")]
    public Task<IReadOnlyList<IntermediaryStockMovementDto>> StockHistory(int variantId, CancellationToken ct) => portal.StockHistoryAsync(variantId, ct);

    [HttpGet("collections")]
    public Task<IReadOnlyList<IntermediaryCollectionDto>> Collections(CancellationToken ct) => portal.CollectionsAsync(ct);

    [HttpPost("collections"), MobileSync("collection")]
    public Task<IntermediaryCollectionDto> CreateCollection(PortalCollectionInput input, CancellationToken ct) => portal.CreateCollectionAsync(input, ct);

    [HttpGet("report")]
    public Task<PortalReportDto> Report([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? groupBy, CancellationToken ct) =>
        portal.ReportAsync(from, to, groupBy, ct);
}
