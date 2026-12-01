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

/// <summary>
/// Varsayılan e-belge sağlayıcısı: hiçbir entegratöre bağlı değildir, belge göndermez ve asla "kabul edildi" döndürmez.
/// Program bu durumda yalnız taslak (ETTN + içerik) hazırlar; resmî fatura kesilmez.
/// </summary>
public sealed class NotConfiguredEDocumentProvider : IEDocumentProvider
{
    public const string ProviderName = "e-Fatura entegratörü (yapılandırılmadı)";

    public string Name => ProviderName;

    public bool IsConfigured => false;

    public Task<EDocumentResult> SendAsync(EDocumentPayload payload, CancellationToken cancellationToken = default) =>
        Task.FromResult(new EDocumentResult(EDocumentOutcome.Failed, null, null, "e-Fatura / e-Arşiv entegratörü yapılandırılmadı; belge gönderilmedi."));

    public Task<EDocumentResult> QueryStatusAsync(Guid ettn, string? providerDocumentId, CancellationToken cancellationToken = default) =>
        Task.FromResult(new EDocumentResult(EDocumentOutcome.Failed, providerDocumentId, null, "Entegratör yapılandırılmadı."));

    public Task<bool?> IsEInvoiceTaxpayerAsync(string taxNumber, CancellationToken cancellationToken = default) =>
        Task.FromResult<bool?>(null);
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

/// <summary>
/// Varsayılan kart terminali: hiçbir cihaza bağlı değildir ve asla "başarılı" döndürmez. Kasada kart ödemeleri
/// manuel onay moduyla (banka POS cihazında çekim + programda onay işareti) alınır.
/// </summary>
public sealed class NotConfiguredCardTerminal : ICardPaymentTerminal
{
    public const string ProviderName = "Banka POS cihazı (programa bağlı değil)";

    public string Name => ProviderName;

    public bool IsConfigured => false;

    public Task<CardChargeResult> ChargeAsync(CardChargeRequest request, CancellationToken cancellationToken = default) =>
        Task.FromResult(new CardChargeResult(CardChargeOutcome.Failed, null, null,
            "Programa bağlı bir POS terminali yapılandırılmadı. Çekimi banka POS cihazından yapıp manuel onay kullanın."));

    public Task<CardChargeResult> RefundAsync(string transactionId, decimal amount, CancellationToken cancellationToken = default) =>
        Task.FromResult(new CardChargeResult(CardChargeOutcome.Failed, null, null,
            "Programa bağlı bir POS terminali yok. İadeyi banka POS cihazından yapın."));
}
