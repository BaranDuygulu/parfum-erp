using Microsoft.Extensions.Logging;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Platform;
using ParfumErp.Infrastructure.Persistence;

namespace ParfumErp.Infrastructure.Integrations;

// DEMO / SANDBOX sağlayıcılar. Hiçbiri dış sisteme istek atmaz; yalnızca IntegrationLog tablosuna
// "şu çağrı yapılacaktı" kaydı düşer. Gerçek entegrasyon (GİB e-Arşiv, SMTP, kargo API'si, sanal POS)
// aynı arayüzü uygulayan yeni sınıfla eklenir.

internal static class IntegrationLogWriter
{
    public static void Write(AppDbContext db, TimeProvider time, string provider, string operation, string? reference,
        bool success, string summary) =>
        db.IntegrationLogs.Add(new IntegrationLog
        {
            CreatedAt = time.GetUtcNow().UtcDateTime,
            Provider = provider,
            Operation = operation,
            Reference = reference,
            IsSandbox = true,
            Success = success,
            Summary = summary,
        });
}

public sealed class DemoInvoiceProvider(
    AppDbContext db,
    TimeProvider time,
    IDocumentNumberService numbers,
    ILogger<DemoInvoiceProvider> logger) : IInvoiceProvider
{
    public string Name => "Demo e-Arşiv";

    public async Task<InvoiceResult> IssueAsync(InvoiceRequest request, CancellationToken cancellationToken = default)
    {
        // GİB formatına benzeyen ama geçersiz (DMO önekli) numara: gerçek faturayla karışmaz.
        var year = time.GetUtcNow().Year;
        var seq = await numbers.NextRawAsync($"DMO-{year}", cancellationToken);
        var invoiceNo = $"DMO{year}{seq:D9}";
        IntegrationLogWriter.Write(db, time, Name, "IssueInvoice", request.DocumentNo, true,
            $"Demo fatura taslağı: {invoiceNo} — {request.CustomerName}, {request.GrandTotal:N2} TL (GİB'e gönderilmedi)");
        logger.LogInformation("Demo fatura oluşturuldu {InvoiceNo} ({DocumentNo})", invoiceNo, request.DocumentNo);
        return new InvoiceResult(true, invoiceNo, "Sandbox: fatura GİB'e gönderilmedi.", true);
    }
}

public sealed class DemoEmailProvider(AppDbContext db, TimeProvider time, ILogger<DemoEmailProvider> logger) : IEmailProvider
{
    public string Name => "Demo e-posta";

    public Task<bool> SendAsync(EmailMessage message, CancellationToken cancellationToken = default)
    {
        IntegrationLogWriter.Write(db, time, Name, "SendEmail", message.To, true,
            $"Gönderilmedi (sandbox): \"{message.Subject}\" → {message.To}");
        logger.LogInformation("Demo e-posta (gönderilmedi) {To}: {Subject}", message.To, message.Subject);
        return Task.FromResult(true);
    }
}

public sealed class DemoShippingProvider(AppDbContext db, TimeProvider time, IDocumentNumberService numbers) : IShippingProvider
{
    public string Name => "Demo kargo";

    public async Task<ShipmentResult> CreateShipmentAsync(ShipmentRequest request, CancellationToken cancellationToken = default)
    {
        var seq = await numbers.NextRawAsync("DEMO-KARGO", cancellationToken);
        var tracking = $"DEMO{time.GetUtcNow():yyMMdd}{seq:D5}";
        IntegrationLogWriter.Write(db, time, Name, "CreateShipment", request.OrderNo, true,
            $"{request.Carrier} için demo gönderi: {tracking} ({request.PackageCount} koli) — gerçek kargo oluşturulmadı");
        return new ShipmentResult(true, tracking, "Sandbox takip numarası.", true);
    }
}

public sealed class DemoPaymentProvider(AppDbContext db, TimeProvider time) : IPaymentProvider
{
    public string Name => "Demo sanal POS";

    public Task<PaymentChargeResult> ChargeAsync(PaymentChargeRequest request, CancellationToken cancellationToken = default)
    {
        var id = $"SBX-{Guid.NewGuid():N}"[..16];
        IntegrationLogWriter.Write(db, time, Name, "Charge", request.Reference, true,
            $"Sandbox çekim: {request.Amount:N2} TL — kart çekilmedi");
        return Task.FromResult(new PaymentChargeResult(true, id, "Sandbox: para çekilmedi.", true));
    }
}
