using FluentValidation;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Wholesale;

/// <summary>Sipariş satırı. Miktar ya doğrudan adet (Quantity) ya da koli + adet (Cases + LooseUnits) olarak girilir.</summary>
public sealed record WholesaleLineInput(
    int ProductVariantId,
    decimal? Quantity,
    int? Cases,
    decimal? LooseUnits,
    decimal? UnitPrice,
    decimal DiscountPercent = 0,
    bool IsGift = false);

public sealed record QuickPaymentInput(decimal Amount, PaymentMethod Method, int? CashAccountId);

public sealed record WholesaleOrderInput(
    int CustomerId,
    int? WarehouseId,
    int? PriceListId,
    DateOnly? RequestedDeliveryDate,
    int? PaymentTermDays,
    string? ShippingAddress,
    string? ShippingCompany,
    string? Notes,
    IReadOnlyList<WholesaleLineInput> Lines,
    bool Confirm = true,
    /// <summary>Hızlı toptan satış: siparişi oluşturup hemen tamamını sevk et.</summary>
    bool ShipNow = false,
    /// <summary>Hızlı satışta alınan peşin ödeme / kısmi tahsilat.</summary>
    QuickPaymentInput? Payment = null);

public sealed record ShipLineInput(int OrderItemId, decimal Quantity);

public sealed record ShipInput(IReadOnlyList<ShipLineInput>? Lines, string? ShippingCompany, string? TrackingNumber, bool CreateShipment = true);

public sealed record OrderStatusInput(WholesaleOrderStatus Status);

public sealed record CancelOrderInput(string? Reason);

public sealed record WholesaleOrderItemDto(
    int Id,
    int ProductVariantId,
    string ProductName,
    string Sku,
    decimal Quantity,
    int CaseSize,
    int Cases,
    decimal LooseUnits,
    string QuantityLabel,
    decimal UnitPrice,
    string? PriceSource,
    decimal DiscountPercent,
    decimal DiscountAmount,
    decimal VatRate,
    decimal NetAmount,
    decimal VatAmount,
    decimal LineTotal,
    decimal ShippedQuantity,
    decimal RemainingQuantity,
    decimal AvailableStock,
    bool IsGift,
    decimal? UnitCost,
    decimal? EstimatedProfit);

public sealed record OrderShipmentDto(int SaleId, string SaleNo, DateTime SaleDate, decimal Quantity, decimal GrandTotal, decimal PaidAmount,
    decimal Remaining, DateOnly? DueDate, string? InvoiceNo);

public sealed record OrderPaymentDto(int PaymentId, string PaymentNo, DateTime PaymentDate, decimal Amount, PaymentMethod Method, bool IsCreditNote);

public sealed record WholesaleOrderDetailDto(
    int Id,
    string OrderNo,
    int CustomerId,
    string CustomerName,
    string? CustomerPhone,
    decimal CustomerBalance,
    decimal CustomerCreditLimit,
    WholesaleOrderStatus Status,
    DateTime OrderDate,
    DateOnly? RequestedDeliveryDate,
    int? PriceListId,
    string? PriceListName,
    bool PricesIncludeVat,
    int WarehouseId,
    string WarehouseName,
    int PaymentTermDays,
    decimal GrossAmount,
    decimal DiscountTotal,
    decimal NetTotal,
    decimal VatTotal,
    decimal GrandTotal,
    decimal ShippedTotal,
    decimal PaidAmount,
    decimal RemainingAmount,
    DateOnly? DueDate,
    decimal? EstimatedCost,
    decimal? EstimatedProfit,
    string? ShippingCompany,
    string? TrackingNumber,
    string? ShippingAddress,
    DateTime? ConfirmedAt,
    DateTime? ShippedAt,
    DateTime? DeliveredAt,
    DateTime? CancelledAt,
    string? CancelReason,
    string? Notes,
    string? CreatedBy,
    decimal TotalQuantity,
    int TotalCases,
    bool CanEdit,
    bool CanShip,
    bool IsPartiallyShipped,
    IReadOnlyList<WholesaleOrderStatus> AllowedTransitions,
    IReadOnlyList<WholesaleOrderItemDto> Items,
    IReadOnlyList<OrderShipmentDto> Shipments,
    IReadOnlyList<OrderPaymentDto> Payments);

public sealed record WholesaleOrderListItemDto(
    int Id,
    string OrderNo,
    int CustomerId,
    string CustomerName,
    WholesaleOrderStatus Status,
    DateTime OrderDate,
    DateOnly? RequestedDeliveryDate,
    int ItemCount,
    decimal TotalQuantity,
    decimal GrandTotal,
    decimal ShippedQuantity,
    decimal PaidAmount,
    decimal RemainingAmount,
    DateOnly? DueDate,
    bool IsOverdue,
    bool IsPartiallyShipped,
    string? TrackingNumber);

public sealed record OrderStatusCountDto(WholesaleOrderStatus Status, int Count, decimal Amount);

public sealed record WholesaleOrderListResult(PagedResult<WholesaleOrderListItemDto> Page, IReadOnlyList<OrderStatusCountDto> StatusCounts);

public sealed class WholesaleOrderQuery : PageQuery
{
    public WholesaleOrderStatus? Status { get; set; }
    /// <summary>open = taslak/onaylı/hazırlanıyor/hazır</summary>
    public bool OpenOnly { get; set; }
    public int? CustomerId { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class WholesaleLineInputValidator : AbstractValidator<WholesaleLineInput>
{
    public WholesaleLineInputValidator()
    {
        RuleFor(x => x.ProductVariantId).GreaterThan(0).WithMessage("Ürün seçilmeli.");
        RuleFor(x => x).Must(x => (x.Quantity ?? 0) > 0 || (x.Cases ?? 0) > 0 || (x.LooseUnits ?? 0) > 0)
            .WithMessage("Miktar (adet veya koli) girilmeli.").WithName("quantity");
        RuleFor(x => x.Quantity).Must(q => q is null || q == Math.Floor(q.Value)).WithMessage("Adet tam sayı olmalı.");
        RuleFor(x => x.Cases).GreaterThanOrEqualTo(0).When(x => x.Cases is not null);
        RuleFor(x => x.LooseUnits).GreaterThanOrEqualTo(0).When(x => x.LooseUnits is not null);
        RuleFor(x => x.DiscountPercent).InclusiveBetween(0, 100).WithMessage("İskonto 0–100 arasında olmalı.");
        RuleFor(x => x.UnitPrice).GreaterThanOrEqualTo(0).When(x => x.UnitPrice is not null);
    }
}

public sealed class WholesaleOrderInputValidator : AbstractValidator<WholesaleOrderInput>
{
    public WholesaleOrderInputValidator()
    {
        RuleFor(x => x.CustomerId).GreaterThan(0).WithMessage("Müşteri seçilmeli.");
        RuleFor(x => x.Lines).NotEmpty().WithMessage("Siparişte en az bir ürün olmalı.");
        RuleForEach(x => x.Lines).SetValidator(new WholesaleLineInputValidator());
        RuleFor(x => x.PaymentTermDays).InclusiveBetween(0, 365).When(x => x.PaymentTermDays is not null);
        RuleFor(x => x.Payment!.Amount).GreaterThan(0).When(x => x.Payment is not null).WithMessage("Tahsilat tutarı sıfırdan büyük olmalı.");
        RuleFor(x => x.Payment!.Method).NotEqual(PaymentMethod.OnAccount).When(x => x.Payment is not null);
        RuleFor(x => x.Notes).MaximumLength(2000);
    }
}
