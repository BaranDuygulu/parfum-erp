namespace ParfumErp.Application.Abstractions;

// Dış sistem entegrasyonları. Şu an yalnızca "demo/sandbox" sağlayıcılar kayıtlıdır: gerçek fatura kesilmez,
// e-posta/SMS gönderilmez, kargo oluşturulmaz, para çekilmez. Gerçek sağlayıcı eklemek için bu arayüzleri
// uygulayan yeni sınıf yazıp Infrastructure/DependencyInjection içinde kaydı değiştirmek yeterlidir.

public sealed record InvoiceRequest(
    string DocumentNo,
    string CustomerName,
    string? TaxNumber,
    string? TaxOffice,
    DateTime IssueDate,
    decimal NetTotal,
    decimal VatTotal,
    decimal GrandTotal,
    IReadOnlyList<InvoiceLine> Lines);

public sealed record InvoiceLine(string Description, decimal Quantity, decimal UnitPrice, decimal VatRate, decimal LineTotal);

public sealed record InvoiceResult(bool Success, string? InvoiceNo, string? Message, bool IsSandbox);

public interface IInvoiceProvider
{
    string Name { get; }
    Task<InvoiceResult> IssueAsync(InvoiceRequest request, CancellationToken cancellationToken = default);
}

public sealed record EmailMessage(string To, string Subject, string Body);

public interface IEmailProvider
{
    string Name { get; }
    Task<bool> SendAsync(EmailMessage message, CancellationToken cancellationToken = default);
}

public sealed record ShipmentRequest(string OrderNo, string Carrier, string RecipientName, string? Address, string? Phone, int PackageCount);

public sealed record ShipmentResult(bool Success, string? TrackingNumber, string? Message, bool IsSandbox);

public interface IShippingProvider
{
    string Name { get; }
    Task<ShipmentResult> CreateShipmentAsync(ShipmentRequest request, CancellationToken cancellationToken = default);
}

public sealed record PaymentChargeRequest(string Reference, decimal Amount, string Description);

public sealed record PaymentChargeResult(bool Success, string? TransactionId, string? Message, bool IsSandbox);

public interface IPaymentProvider
{
    string Name { get; }
    Task<PaymentChargeResult> ChargeAsync(PaymentChargeRequest request, CancellationToken cancellationToken = default);
}
