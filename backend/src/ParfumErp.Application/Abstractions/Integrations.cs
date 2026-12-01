namespace ParfumErp.Application.Abstractions;

// Dış sistem entegrasyonları. Gerçek sağlayıcı eklemek için bu arayüzleri uygulayan yeni sınıf yazıp
// Infrastructure/DependencyInjection içinde kaydı değiştirmek yeterlidir.
// - e-Fatura / e-Arşiv ve kart POS: sağlayıcı seçilmedi → "yapılandırılmadı" varsayılanları (hiçbir şeyi başarılı göstermez).
// - e-posta ve kargo: demo (sandbox) sağlayıcılar; yalnız IntegrationLog'a kayıt düşer, dışarı istek atılmaz.

// ---- e-Fatura / e-Arşiv (özel entegratör) ----

public sealed record EDocumentParty(
    string Name,
    string? TaxNumber,
    string? TaxOffice,
    string? Address,
    string? Phone,
    string? Email);

public sealed record EDocumentLine(
    string Description,
    decimal Quantity,
    string Unit,
    decimal UnitPrice,
    decimal DiscountAmount,
    decimal VatRate,
    decimal NetAmount,
    decimal VatAmount,
    decimal LineTotal);

/// <summary>Entegratöre gönderilecek belge. Tutarlar satış kaydından olduğu gibi alınır (program KDV'yi yeniden hesaplamaz).</summary>
public sealed record EDocumentPayload(
    Guid Ettn,
    string DocumentType,
    string SourceDocumentNo,
    DateTime IssueDateUtc,
    string Currency,
    EDocumentParty Seller,
    EDocumentParty Buyer,
    IReadOnlyList<EDocumentLine> Lines,
    decimal NetTotal,
    decimal DiscountTotal,
    decimal VatTotal,
    decimal GrandTotal,
    string? Notes);

public enum EDocumentOutcome
{
    /// <summary>Gönderildi, sonuç sonra sorgulanacak.</summary>
    Sent,
    Accepted,
    Rejected,
    Failed,
}

public sealed record EDocumentResult(EDocumentOutcome Outcome, string? ProviderDocumentId, string? DocumentNo, string? Message);

public interface IEDocumentProvider
{
    string Name { get; }

    /// <summary>Gerçek bir entegratöre bağlı ve kullanıma hazır mı? false ise hiçbir belge gönderilmez.</summary>
    bool IsConfigured { get; }

    Task<EDocumentResult> SendAsync(EDocumentPayload payload, CancellationToken cancellationToken = default);

    Task<EDocumentResult> QueryStatusAsync(Guid ettn, string? providerDocumentId, CancellationToken cancellationToken = default);

    /// <summary>Vergi numarası GİB e-Fatura mükellefi mi? Bilinmiyorsa null.</summary>
    Task<bool?> IsEInvoiceTaxpayerAsync(string taxNumber, CancellationToken cancellationToken = default);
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

// ---- Kart POS terminali ----
// Banka / ÖKC / POS cihazı henüz seçilmedi. Varsayılan kayıt NotConfiguredCardTerminal'dir: hiçbir çekim yapmaz ve
// "yapılandırılmadı" der; kasada kart ödemesi manuel onay moduyla alınır (cihazda çekim + programda onay işareti).
// Gerçek cihaz/banka seçildiğinde bu arayüzü uygulayan adaptör yazılıp DI kaydı değiştirilir.

public sealed record CardChargeRequest(string Reference, decimal Amount, int Installments, string Description);

public enum CardChargeOutcome
{
    Approved,
    Declined,
    Failed,
}

public sealed record CardChargeResult(CardChargeOutcome Outcome, string? AuthCode, string? TransactionId, string? Message);

public interface ICardPaymentTerminal
{
    string Name { get; }

    /// <summary>Gerçek bir cihaza/bankaya bağlı ve kullanıma hazır mı? false ise kasada yalnız manuel onay kullanılır.</summary>
    bool IsConfigured { get; }

    Task<CardChargeResult> ChargeAsync(CardChargeRequest request, CancellationToken cancellationToken = default);

    /// <summary>Onaylı çekimi iptal/iade eder. Desteklemeyen adaptör Failed döndürür; iade cihazdan elle yapılır.</summary>
    Task<CardChargeResult> RefundAsync(string transactionId, decimal amount, CancellationToken cancellationToken = default);
}
