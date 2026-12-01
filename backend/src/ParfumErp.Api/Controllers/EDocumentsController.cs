using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Features.Sales;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>e-Fatura / e-Arşiv: entegratör durumu, satışa bağlı taslak, gönderim ve durum takibi.</summary>
[ApiController]
[Route("api/edocuments")]
public sealed class EDocumentsController(EDocumentService documents) : ControllerBase
{
    [HttpGet("provider"), HasPermission(P.SalesView)]
    public EDocumentProviderStatusDto Provider() => documents.ProviderStatus();

    [HttpGet, HasPermission(P.SalesView)]
    public Task<IReadOnlyList<EDocumentDto>> List([FromQuery] string? status, CancellationToken ct) => documents.ListAsync(status, ct);

    [HttpGet("sale/{saleId:int}"), HasPermission(P.SalesView)]
    public Task<SaleEDocumentDto> ForSale(int saleId, CancellationToken ct) => documents.ForSaleAsync(saleId, ct);

    [HttpPost("sale/{saleId:int}"), HasPermission(P.EDocumentsManage)]
    public Task<EDocumentDto> Prepare(int saleId, PrepareEDocumentInput input, CancellationToken ct) => documents.PrepareAsync(saleId, input, ct);

    [HttpGet("{id:int}/payload"), HasPermission(P.EDocumentsManage)]
    public Task<EDocumentPayload> Payload(int id, CancellationToken ct) => documents.PayloadAsync(id, ct);

    [HttpPost("{id:int}/send"), HasPermission(P.EDocumentsManage)]
    public Task<EDocumentDto> Send(int id, CancellationToken ct) => documents.SendAsync(id, ct);

    [HttpPost("{id:int}/refresh"), HasPermission(P.EDocumentsManage)]
    public Task<EDocumentDto> Refresh(int id, CancellationToken ct) => documents.RefreshAsync(id, ct);

    [HttpPost("{id:int}/cancel"), HasPermission(P.EDocumentsManage)]
    public Task<EDocumentDto> Cancel(int id, CancelEDocumentInput input, CancellationToken ct) => documents.CancelAsync(id, input, ct);
}
