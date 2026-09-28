using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Production;
using ParfumErp.Application.Features.Purchasing;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

[ApiController]
[Route("api/production")]
[HasPermission(P.ProductionView)]
public sealed class ProductionController(ProductionService production) : ControllerBase
{
    [HttpGet("orders")]
    public Task<PagedResult<ProductionOrderListItemDto>> Orders([FromQuery] ProductionOrderQuery query, CancellationToken ct) =>
        production.ListAsync(query, ct);

    [HttpGet("orders/{id:int}")]
    public Task<ProductionOrderDetailDto> Order(int id, CancellationToken ct) => production.GetAsync(id, ct);

    /// <summary>Reçeteden malzeme ihtiyacı ve stok yeterliliği (kaydetmeden).</summary>
    [HttpPost("preview")]
    public Task<ProductionPreviewDto> Preview(ProductionPreviewRequest request, CancellationToken ct) => production.PreviewAsync(request, ct);

    [HttpPost("orders"), HasPermission(P.ProductionManage)]
    public Task<ProductionOrderDetailDto> Create(ProductionOrderInput input, CancellationToken ct) => production.CreateAsync(input, ct);

    [HttpPost("orders/{id:int}/start"), HasPermission(P.ProductionManage)]
    public Task<ProductionOrderDetailDto> Start(int id, CancellationToken ct) => production.StartAsync(id, ct);

    [HttpPost("orders/{id:int}/complete"), HasPermission(P.ProductionManage)]
    public Task<ProductionOrderDetailDto> Complete(int id, CompleteProductionInput input, CancellationToken ct) =>
        production.CompleteAsync(id, input, ct);

    [HttpPost("orders/{id:int}/cancel"), HasPermission(P.ProductionManage)]
    public Task<ProductionOrderDetailDto> Cancel(int id, CancelInput input, CancellationToken ct) => production.CancelAsync(id, input, ct);

    [HttpGet("batches")]
    public Task<PagedResult<BatchListItemDto>> Batches([FromQuery] BatchQuery query, CancellationToken ct) => production.ListBatchesAsync(query, ct);

    [HttpGet("batches/{id:int}")]
    public Task<BatchDetailDto> Batch(int id, CancellationToken ct) => production.GetBatchAsync(id, ct);
}

[ApiController]
[Route("api/stock")]
[HasPermission(P.StockView)]
public sealed class StockController(StockService stock) : ControllerBase
{
    [HttpGet("overview")]
    public Task<StockOverviewDto> Overview(CancellationToken ct) => stock.OverviewAsync(ct);

    [HttpGet]
    public Task<PagedResult<StockItemDto>> List([FromQuery] StockQuery query, CancellationToken ct) => stock.ListStockAsync(query, ct);

    [HttpGet("movements")]
    public Task<PagedResult<StockMovementDto>> Movements([FromQuery] MovementQuery query, CancellationToken ct) => stock.MovementsAsync(query, ct);

    [HttpGet("lots")]
    public Task<PagedResult<LotDto>> Lots([FromQuery] LotQuery query, CancellationToken ct) => stock.LotsAsync(query, ct);

    [HttpGet("documents")]
    public Task<PagedResult<StockDocumentDto>> Documents([FromQuery] StockDocumentQuery query, CancellationToken ct) =>
        stock.ListDocumentsAsync(query, ct);

    [HttpGet("documents/{id:int}")]
    public Task<StockDocumentDto> Document(int id, CancellationToken ct) => stock.GetDocumentAsync(id, ct);

    /// <summary>Fire, numune, hediye, sayım düzeltmesi, depolar arası transfer veya açılış stoğu.</summary>
    [HttpPost("documents"), HasPermission(P.StockManage)]
    public Task<StockDocumentDto> CreateDocument(StockDocumentInput input, CancellationToken ct) => stock.CreateDocumentAsync(input, ct);
}

[ApiController]
[Route("api/warehouses")]
public sealed class WarehousesController(StockService stock) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<WarehouseDto>> List(CancellationToken ct) => stock.ListWarehousesAsync(ct);

    [HttpPost, HasPermission(P.StockManage, P.SettingsManage)]
    public Task<WarehouseDto> Create(WarehouseInput input, CancellationToken ct) => stock.SaveWarehouseAsync(null, input, ct);

    [HttpPut("{id:int}"), HasPermission(P.StockManage, P.SettingsManage)]
    public Task<WarehouseDto> Update(int id, WarehouseInput input, CancellationToken ct) => stock.SaveWarehouseAsync(id, input, ct);

    [HttpDelete("{id:int}"), HasPermission(P.StockManage, P.SettingsManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await stock.DeleteWarehouseAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/purchasing")]
[HasPermission(P.PurchasingView)]
public sealed class PurchasingController(PurchasingService purchasing) : ControllerBase
{
    [HttpGet("orders")]
    public Task<PagedResult<PurchaseOrderListItemDto>> Orders([FromQuery] PurchaseOrderQuery query, CancellationToken ct) =>
        purchasing.ListOrdersAsync(query, ct);

    [HttpGet("orders/{id:int}")]
    public Task<PurchaseOrderDetailDto> Order(int id, CancellationToken ct) => purchasing.GetOrderAsync(id, ct);

    [HttpPost("orders"), HasPermission(P.PurchasingManage)]
    public Task<PurchaseOrderDetailDto> Create(PurchaseOrderInput input, CancellationToken ct) => purchasing.CreateOrderAsync(input, ct);

    [HttpPut("orders/{id:int}"), HasPermission(P.PurchasingManage)]
    public Task<PurchaseOrderDetailDto> Update(int id, PurchaseOrderInput input, CancellationToken ct) => purchasing.UpdateOrderAsync(id, input, ct);

    [HttpPost("orders/{id:int}/place"), HasPermission(P.PurchasingManage)]
    public Task<PurchaseOrderDetailDto> Place(int id, CancellationToken ct) => purchasing.PlaceOrderAsync(id, ct);

    [HttpPost("orders/{id:int}/cancel"), HasPermission(P.PurchasingManage)]
    public Task<PurchaseOrderDetailDto> Cancel(int id, CancellationToken ct) => purchasing.CancelOrderAsync(id, ct);

    /// <summary>Mal kabul: lot/SKT ile stok girişi, maliyet güncelleme ve tedarikçi carisi.</summary>
    [HttpPost("orders/{id:int}/receive"), HasPermission(P.PurchasingManage)]
    public Task<ReceiptDetailDto> Receive(int id, ReceiveInput input, CancellationToken ct) => purchasing.ReceiveAsync(id, input, ct);

    [HttpGet("receipts")]
    public Task<PagedResult<ReceiptListItemDto>> Receipts([FromQuery] ReceiptQuery query, CancellationToken ct) =>
        purchasing.ListReceiptsAsync(query, ct);

    [HttpGet("receipts/{id:int}")]
    public Task<ReceiptDetailDto> Receipt(int id, CancellationToken ct) => purchasing.GetReceiptAsync(id, ct);

    /// <summary>Siparişsiz hızlı alış (faturayla gelen malzemeyi doğrudan stoğa al).</summary>
    [HttpPost("receipts"), HasPermission(P.PurchasingManage)]
    public Task<ReceiptDetailDto> QuickPurchase(QuickPurchaseInput input, CancellationToken ct) => purchasing.QuickPurchaseAsync(input, ct);

    [HttpGet("suggestions")]
    public Task<IReadOnlyList<PurchaseSuggestionDto>> Suggestions(CancellationToken ct) => purchasing.SuggestionsAsync(ct);
}
