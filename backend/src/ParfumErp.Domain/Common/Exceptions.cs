namespace ParfumErp.Domain.Common;

/// <summary>
/// İş kuralı ihlali. Mesajı doğrudan kullanıcıya gösterilir; bu yüzden her zaman Türkçe ve anlaşılır olmalıdır.
/// </summary>
public class BusinessRuleException : Exception
{
    public string Code { get; }

    public BusinessRuleException(string message, string code = "business_rule") : base(message)
    {
        Code = code;
    }
}

/// <summary>Stok yetersizliği; eksik kalemler listesiyle birlikte döner.</summary>
public sealed class InsufficientStockException : BusinessRuleException
{
    public IReadOnlyList<StockShortage> Shortages { get; }

    public InsufficientStockException(string message, IReadOnlyList<StockShortage> shortages)
        : base(message, "insufficient_stock")
    {
        Shortages = shortages;
    }
}

public sealed record StockShortage(string ItemName, decimal Required, decimal Available, string Unit)
{
    public decimal Missing => Required - Available;
}

public sealed class NotFoundException : Exception
{
    public NotFoundException(string message) : base(message)
    {
    }

    public static NotFoundException For(string entityName, object id) =>
        new($"{entityName} bulunamadı (#{id}).");
}

public sealed class ForbiddenException : Exception
{
    public ForbiddenException(string message = "Bu işlem için yetkiniz bulunmuyor.") : base(message)
    {
    }
}
