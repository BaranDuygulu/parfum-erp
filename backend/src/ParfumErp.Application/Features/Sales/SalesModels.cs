using FluentValidation;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Sales;

public sealed record PosLineInput(int ProductVariantId, decimal Quantity, decimal? UnitPrice, decimal DiscountPercent, bool IsGift = false);

/// <param name="CardConfirmed">Kart (manuel mod): kasiyer çekimin banka POS cihazında onaylandığını işaretledi.</param>
/// <param name="CardTransactionId">Kart (terminal modu): bağlı terminalden onay almış işlem.</param>
public sealed record PosPaymentInput(
    PaymentMethod Method,
    decimal Amount,
    string? Reference = null,
    bool CardConfirmed = false,
    int? CardTransactionId = null);

public sealed record PosSaleInput(
    int? WarehouseId,
    int? CustomerId,
    IReadOnlyList<PosLineInput> Lines,
    IReadOnlyList<PosPaymentInput> Payments,
    decimal CartDiscountAmount = 0,
    decimal CartDiscountPercent = 0,
    string? Notes = null,
    string? ClientRequestId = null);

public sealed record PosSaleResult(SaleDetailDto Sale, decimal ChangeAmount);

/// <summary>POS ekranı fiyat sorgusu: seçili müşteriye göre perakende fiyatı (liste ya da etiket fiyatı).</summary>
public sealed record PosPriceRequest(int? CustomerId, IReadOnlyList<int> VariantIds);

public sealed record PosPriceDto(int ProductVariantId, decimal UnitPrice, string Source);

public sealed record SaleLotDto(int StockLotId, string LotNo, decimal Quantity);

public sealed record SaleItemDto(
    int Id,
    int ProductVariantId,
    string ProductName,
    string Sku,
    decimal Quantity,
    int CaseSize,
    decimal UnitPrice,
    decimal DiscountPercent,
    decimal DiscountAmount,
    decimal VatRate,
    decimal NetAmount,
    decimal VatAmount,
    decimal LineTotal,
    decimal? UnitCost,
    decimal? CostTotal,
    decimal? GrossProfit,
    bool IsGift,
    string? PriceSource,
    decimal ReturnedQuantity,
    IReadOnlyList<SaleLotDto> Lots,
    decimal? ReferencePrice = null);

public sealed record SalePaymentDto(PaymentMethod Method, decimal Amount, string? CashAccountName, string? Reference);

public sealed record SaleAllocationDto(int PaymentId, string PaymentNo, DateTime PaymentDate, decimal Amount, bool IsCreditNote);

public sealed record SaleReturnSummaryDto(int Id, string ReturnNo, DateTime ReturnDate, decimal GrandTotal, PaymentMethod RefundMethod);

public sealed record SaleDetailDto(
    int Id,
    string SaleNo,
    SaleChannel Channel,
    SaleStatus Status,
    DateTime SaleDate,
    int? CustomerId,
    string CustomerName,
    string? CustomerPhone,
    int WarehouseId,
    string WarehouseName,
    int? WholesaleOrderId,
    string? OrderNo,
    bool PricesIncludeVat,
    decimal GrossAmount,
    decimal DiscountTotal,
    decimal NetTotal,
    decimal VatTotal,
    decimal GrandTotal,
    decimal? CostTotal,
    decimal? GrossProfit,
    decimal? MarginPercent,
    decimal PaidAmount,
    decimal RemainingAmount,
    decimal ReturnedAmount,
    DateOnly? DueDate,
    string? InvoiceNo,
    string? Notes,
    string? CreatedBy,
    IReadOnlyList<SaleItemDto> Items,
    IReadOnlyList<SalePaymentDto> Payments,
    IReadOnlyList<SaleAllocationDto> Allocations,
    IReadOnlyList<SaleReturnSummaryDto> Returns);

public sealed record SaleListItemDto(
    int Id,
    string SaleNo,
    SaleChannel Channel,
    SaleStatus Status,
    DateTime SaleDate,
    int? CustomerId,
    string CustomerName,
    int ItemCount,
    decimal TotalQuantity,
    decimal NetTotal,
    decimal GrandTotal,
    decimal? GrossProfit,
    decimal PaidAmount,
    decimal RemainingAmount,
    DateOnly? DueDate,
    bool IsOverdue,
    string? PaymentSummary,
    string? OrderNo,
    string? CreatedBy);

public sealed record SalesSummaryDto(int Count, decimal GrandTotal, decimal NetTotal, decimal? GrossProfit, decimal Remaining, decimal Quantity);

public sealed record SaleListResult(PagedResult<SaleListItemDto> Page, SalesSummaryDto Summary);

public sealed class SaleQuery : PageQuery
{
    public SaleChannel? Channel { get; set; }
    public int? CustomerId { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
    public SaleStatus? Status { get; set; }
    /// <summary>paid | open | overdue</summary>
    public string? PaymentStatus { get; set; }
    public int? ProductVariantId { get; set; }
}

public sealed record ReturnLineInput(int SaleItemId, decimal Quantity, ReturnCondition Condition);

public sealed record ReturnInput(int SaleId, IReadOnlyList<ReturnLineInput> Lines, PaymentMethod RefundMethod, string Reason, string? Notes);

public sealed record ReturnItemDto(int Id, int SaleItemId, int ProductVariantId, string ProductName, decimal Quantity, ReturnCondition Condition,
    decimal NetAmount, decimal VatAmount, decimal LineTotal, decimal? UnitCost);

public sealed record ReturnDetailDto(
    int Id,
    string ReturnNo,
    int SaleId,
    string SaleNo,
    SaleChannel Channel,
    int? CustomerId,
    string CustomerName,
    string WarehouseName,
    DateTime ReturnDate,
    string Reason,
    PaymentMethod RefundMethod,
    string? CashAccountName,
    decimal NetTotal,
    decimal VatTotal,
    decimal GrandTotal,
    decimal? RestockedCost,
    decimal? DamagedCost,
    string? Notes,
    string? CreatedBy,
    IReadOnlyList<ReturnItemDto> Items);

public sealed record ReturnListItemDto(int Id, string ReturnNo, DateTime ReturnDate, int SaleId, string SaleNo, SaleChannel Channel,
    string CustomerName, decimal Quantity, decimal GrandTotal, PaymentMethod RefundMethod, string Reason, string? CreatedBy);

public sealed class ReturnQuery : PageQuery
{
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
    public SaleChannel? Channel { get; set; }
}

public sealed class PosSaleInputValidator : AbstractValidator<PosSaleInput>
{
    public PosSaleInputValidator()
    {
        RuleFor(x => x.Lines).NotEmpty().WithMessage("Sepet boş.");
        RuleForEach(x => x.Lines).ChildRules(l =>
        {
            l.RuleFor(x => x.ProductVariantId).GreaterThan(0);
            l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Miktar sıfırdan büyük olmalı.")
                .Must(q => q == Math.Floor(q)).WithMessage("Satış miktarı tam sayı olmalı.");
            l.RuleFor(x => x.DiscountPercent).InclusiveBetween(0, 100).WithMessage("İndirim oranı 0–100 arasında olmalı.");
            l.RuleFor(x => x.UnitPrice).GreaterThanOrEqualTo(0).When(x => x.UnitPrice is not null);
        });
        RuleFor(x => x.Payments).NotEmpty().WithMessage("Ödeme türü seçilmeli.");
        RuleForEach(x => x.Payments).ChildRules(p =>
            p.RuleFor(x => x.Amount).GreaterThanOrEqualTo(0).WithMessage("Ödeme tutarı negatif olamaz."));
        RuleFor(x => x.CartDiscountAmount).GreaterThanOrEqualTo(0);
        RuleFor(x => x.CartDiscountPercent).InclusiveBetween(0, 100);
        RuleFor(x => x.ClientRequestId).MaximumLength(64);
    }
}

public sealed class ReturnInputValidator : AbstractValidator<ReturnInput>
{
    public ReturnInputValidator()
    {
        RuleFor(x => x.SaleId).GreaterThan(0);
        RuleFor(x => x.Lines).NotEmpty().WithMessage("İade edilecek ürün seçilmeli.");
        RuleForEach(x => x.Lines).ChildRules(l =>
            l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("İade miktarı sıfırdan büyük olmalı."));
        RuleFor(x => x.Reason).NotEmpty().WithMessage("İade nedeni zorunludur.").MaximumLength(500);
    }
}
