using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Features.Sales;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>Kart POS: terminal durumu, (bağlı terminal varsa) çekim, kart işlemleri listesi ve iade işaretleme.</summary>
[ApiController]
[Route("api/card-payments")]
public sealed class CardPaymentsController(CardPaymentService cards) : ControllerBase
{
    [HttpGet("terminal"), HasPermission(P.PosUse)]
    public CardTerminalStatusDto Terminal() => cards.TerminalStatus();

    [HttpPost("charge"), HasPermission(P.PosUse)]
    public Task<CardTransactionDto> Charge(CardChargeInput input, CancellationToken ct) => cards.ChargeAsync(input, ct);

    [HttpGet, HasPermission(P.SalesView)]
    public Task<IReadOnlyList<CardTransactionDto>> List([FromQuery] string? status, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        CancellationToken ct) => cards.ListAsync(status, from, to, ct);

    [HttpPost("{id:int}/refunded"), HasPermission(P.SalesCancel)]
    public Task<CardTransactionDto> MarkRefunded(int id, CardRefundInput input, CancellationToken ct) => cards.MarkRefundedAsync(id, input, ct);
}
