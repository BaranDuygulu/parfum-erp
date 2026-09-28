using FluentValidation;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Production;

public sealed record ProductionPreviewRequest(int ProductVariantId, decimal Quantity, int? RecipeVersionId, int? SourceWarehouseId);

public sealed record RequirementLine(
    int MaterialId,
    string MaterialCode,
    string MaterialName,
    MaterialType MaterialType,
    UnitOfMeasure Unit,
    decimal PerUnit,
    decimal Required,
    decimal Available,
    decimal Shortage,
    bool IsSufficient,
    decimal? UnitCost,
    decimal? TotalCost,
    decimal? Consumed);

public sealed record ProductionPreviewDto(
    int ProductVariantId,
    string ProductName,
    string Sku,
    int RecipeId,
    int RecipeVersionId,
    int RecipeVersionNo,
    decimal Quantity,
    int SourceWarehouseId,
    string SourceWarehouseName,
    IReadOnlyList<RequirementLine> Lines,
    bool CanProduce,
    decimal MaxProducible,
    decimal? EstimatedUnitCost,
    decimal? EstimatedTotalCost,
    string? Message);

public sealed record ProductionOrderInput(
    int ProductVariantId,
    decimal Quantity,
    int? RecipeVersionId,
    int? SourceWarehouseId,
    int? TargetWarehouseId,
    DateOnly? PlannedDate,
    string? Notes,
    bool CompleteImmediately = false);

public sealed record CompleteProductionInput(decimal? ProducedQuantity, DateOnly? ExpiryDate, string? Notes);

public sealed record CancelInput(string? Reason);

public sealed record ProductionOrderListItemDto(
    int Id,
    string OrderNo,
    int ProductVariantId,
    string ProductName,
    string Sku,
    decimal PlannedQuantity,
    decimal? ProducedQuantity,
    ProductionOrderStatus Status,
    DateOnly PlannedDate,
    DateTime CreatedAt,
    DateTime? CompletedAt,
    string? BatchNo,
    int? BatchId,
    int RecipeVersionNo,
    decimal? EstimatedUnitCost,
    decimal? ActualUnitCost,
    string? CreatedBy);

public sealed record BatchSummaryDto(int Id, string BatchNo, decimal Quantity, decimal WasteQuantity, DateTime ProductionDate,
    DateOnly? ExpiryDate, decimal? UnitCost, decimal? TotalCost);

public sealed record ProductionOrderDetailDto(
    int Id,
    string OrderNo,
    int ProductVariantId,
    string ProductName,
    string Sku,
    int RecipeId,
    int RecipeVersionId,
    int RecipeVersionNo,
    int? MacerationDays,
    decimal PlannedQuantity,
    decimal? ProducedQuantity,
    decimal? WasteQuantity,
    ProductionOrderStatus Status,
    int SourceWarehouseId,
    string SourceWarehouseName,
    int TargetWarehouseId,
    string TargetWarehouseName,
    DateOnly PlannedDate,
    DateTime CreatedAt,
    DateTime? StartedAt,
    DateTime? CompletedAt,
    DateTime? CancelledAt,
    string? Notes,
    decimal? EstimatedUnitCost,
    decimal? EstimatedTotalCost,
    decimal? ActualUnitCost,
    decimal? ActualTotalCost,
    string? CreatedBy,
    string? CompletedBy,
    bool CanProduceNow,
    IReadOnlyList<RequirementLine> Items,
    BatchSummaryDto? Batch);

public sealed record BatchListItemDto(
    int Id,
    string BatchNo,
    int ProductionOrderId,
    string OrderNo,
    int ProductVariantId,
    string ProductName,
    string Sku,
    decimal Quantity,
    decimal WasteQuantity,
    DateTime ProductionDate,
    DateOnly? ExpiryDate,
    int RecipeVersionNo,
    decimal? UnitCost,
    decimal? TotalCost,
    string? ProducedBy,
    decimal RemainingInStock);

public sealed record BatchConsumptionDto(int MaterialId, string MaterialCode, string MaterialName, string? LotNo, decimal Quantity,
    UnitOfMeasure Unit, decimal? UnitCost, decimal? TotalCost, string? SupplierName, DateOnly? LotExpiry);

public sealed record BatchDistributionDto(int SaleId, string SaleNo, DateTime SaleDate, SaleChannel Channel, string CustomerName,
    decimal Quantity);

public sealed record BatchDetailDto(
    BatchListItemDto Batch,
    int RecipeId,
    string? Notes,
    IReadOnlyList<BatchConsumptionDto> Consumptions,
    IReadOnlyList<BatchDistributionDto> Distribution,
    IReadOnlyList<Catalog.WarehouseStockDto> StockByWarehouse);

public sealed class ProductionOrderQuery : PageQuery
{
    public ProductionOrderStatus? Status { get; set; }
    public int? ProductVariantId { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class BatchQuery : PageQuery
{
    public int? ProductVariantId { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class ProductionPreviewRequestValidator : AbstractValidator<ProductionPreviewRequest>
{
    public ProductionPreviewRequestValidator()
    {
        RuleFor(x => x.ProductVariantId).GreaterThan(0).WithMessage("Ürün seçilmeli.");
        RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Üretim miktarı sıfırdan büyük olmalı.")
            .LessThanOrEqualTo(1_000_000).WithMessage("Üretim miktarı çok büyük.");
    }
}

public sealed class ProductionOrderInputValidator : AbstractValidator<ProductionOrderInput>
{
    public ProductionOrderInputValidator()
    {
        RuleFor(x => x.ProductVariantId).GreaterThan(0).WithMessage("Ürün seçilmeli.");
        RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Üretim miktarı sıfırdan büyük olmalı.")
            .LessThanOrEqualTo(1_000_000).WithMessage("Üretim miktarı çok büyük.")
            .Must(q => q == Math.Floor(q)).WithMessage("Üretim miktarı tam sayı (adet) olmalı.");
    }
}

public sealed class CompleteProductionInputValidator : AbstractValidator<CompleteProductionInput>
{
    public CompleteProductionInputValidator()
    {
        RuleFor(x => x.ProducedQuantity).GreaterThan(0).When(x => x.ProducedQuantity is not null)
            .WithMessage("Üretilen miktar sıfırdan büyük olmalı.");
    }
}
