using FluentValidation;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Enums;

namespace ParfumErp.Application.Features.Inventory;

public sealed record WarehouseDto(int Id, string Code, string Name, WarehouseType Type, string? Address, bool IsActive, int ItemCount,
    decimal? StockValue);

public sealed record WarehouseInput(string Code, string Name, WarehouseType Type, string? Address, bool IsActive = true);

public sealed record WarehouseQuantityDto(int WarehouseId, string WarehouseName, decimal Quantity);

public sealed record StockItemDto(
    string Kind,
    int ItemId,
    int? ProductId,
    string Code,
    string Name,
    string? Group,
    UnitOfMeasure Unit,
    decimal Quantity,
    decimal MinStock,
    string Status,
    IReadOnlyList<WarehouseQuantityDto> ByWarehouse,
    decimal? UnitCost,
    decimal? StockValue,
    decimal? AverageDailyUsage,
    decimal? DaysOfCover,
    decimal OpenOrderQuantity,
    DateOnly? NearestExpiry);

public sealed record StockOverviewDto(
    decimal? ProductStockValue,
    decimal? MaterialStockValue,
    int ProductSkuCount,
    int MaterialCount,
    int LowCount,
    int OutCount,
    int ExpiringLotCount);

public sealed record StockMovementDto(
    long Id,
    DateTime CreatedAt,
    string Kind,
    int ItemId,
    string ItemName,
    string? ItemCode,
    UnitOfMeasure Unit,
    int WarehouseId,
    string WarehouseName,
    StockMovementType Type,
    decimal Quantity,
    decimal QuantityBefore,
    decimal QuantityAfter,
    decimal? UnitCost,
    decimal? TotalCost,
    string? LotNo,
    string SourceType,
    int? SourceId,
    string? DocumentNo,
    string? Note,
    string? CreatedBy,
    int? ProductId = null);

public sealed record LotDto(
    int Id,
    string Kind,
    int ItemId,
    string ItemName,
    UnitOfMeasure Unit,
    string LotNo,
    int WarehouseId,
    string WarehouseName,
    decimal InitialQuantity,
    decimal RemainingQuantity,
    decimal? UnitCost,
    DateOnly? ExpiryDate,
    int? DaysToExpiry,
    string? SupplierName,
    int? ProductionBatchId,
    DateTime ReceivedAt);

public sealed record StockDocumentLineInput(int? ProductVariantId, int? MaterialId, decimal Quantity, int? LotId, decimal? UnitCost, string? LotNo,
    DateOnly? ExpiryDate);

public sealed record StockDocumentInput(
    StockDocumentType Type,
    int WarehouseId,
    int? TargetWarehouseId,
    int? CustomerId,
    string? Reason,
    string? Note,
    IReadOnlyList<StockDocumentLineInput> Lines);

public sealed record StockDocumentLineDto(int Id, string Kind, int ItemId, string ItemName, UnitOfMeasure Unit, decimal Quantity, decimal? UnitCost,
    decimal? TotalCost, string? LotNo);

public sealed record StockDocumentDto(
    int Id,
    string DocumentNo,
    StockDocumentType Type,
    DateTime DocumentDate,
    int WarehouseId,
    string WarehouseName,
    int? TargetWarehouseId,
    string? TargetWarehouseName,
    int? CustomerId,
    string? CustomerName,
    string? Reason,
    string? Note,
    decimal? TotalCost,
    int LineCount,
    string? CreatedBy,
    IReadOnlyList<StockDocumentLineDto> Lines);

public sealed class StockQuery : PageQuery
{
    /// <summary>product | material | raw | packaging</summary>
    public string? Kind { get; set; }
    public int? WarehouseId { get; set; }
    /// <summary>ok | low | out | critical (low+out)</summary>
    public string? Status { get; set; }
}

public sealed class MovementQuery : PageQuery
{
    public int? ProductVariantId { get; set; }
    public int? MaterialId { get; set; }
    public int? WarehouseId { get; set; }
    public StockMovementType? Type { get; set; }
    public string? Kind { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class LotQuery : PageQuery
{
    public string? Kind { get; set; }
    public int? ProductVariantId { get; set; }
    public int? MaterialId { get; set; }
    public int? WarehouseId { get; set; }
    public int? ExpiringWithinDays { get; set; }
    public bool IncludeEmpty { get; set; }
}

public sealed class StockDocumentQuery : PageQuery
{
    public StockDocumentType? Type { get; set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }
}

public sealed class WarehouseInputValidator : AbstractValidator<WarehouseInput>
{
    public WarehouseInputValidator()
    {
        RuleFor(x => x.Code).NotEmpty().WithMessage("Depo kodu zorunludur.").MaximumLength(40);
        RuleFor(x => x.Name).NotEmpty().WithMessage("Depo adı zorunludur.").MaximumLength(200);
    }
}

public sealed class StockDocumentInputValidator : AbstractValidator<StockDocumentInput>
{
    public StockDocumentInputValidator()
    {
        RuleFor(x => x.WarehouseId).GreaterThan(0).WithMessage("Depo seçilmeli.");
        RuleFor(x => x.TargetWarehouseId).NotNull().When(x => x.Type == StockDocumentType.Transfer).WithMessage("Hedef depo seçilmeli.");
        RuleFor(x => x.TargetWarehouseId).NotEqual(x => x.WarehouseId).When(x => x.Type == StockDocumentType.Transfer)
            .WithMessage("Kaynak ve hedef depo aynı olamaz.");
        RuleFor(x => x.Reason).NotEmpty().When(x => x.Type is StockDocumentType.Waste or StockDocumentType.Adjustment)
            .WithMessage("Neden girilmeli.");
        RuleFor(x => x.Lines).NotEmpty().WithMessage("En az bir satır girilmeli.");
        RuleForEach(x => x.Lines).ChildRules(l =>
        {
            l.RuleFor(x => x).Must(x => (x.ProductVariantId is not null) ^ (x.MaterialId is not null))
                .WithMessage("Her satırda ürün veya malzemeden biri seçilmeli.").WithName("productVariantId");
            l.RuleFor(x => x.Quantity).NotEqual(0).WithMessage("Miktar sıfır olamaz.");
        });
        RuleForEach(x => x.Lines).ChildRules(l => l.RuleFor(x => x.Quantity).GreaterThan(0).WithMessage("Miktar sıfırdan büyük olmalı."))
            .When(x => x.Type != StockDocumentType.Adjustment);
    }
}
