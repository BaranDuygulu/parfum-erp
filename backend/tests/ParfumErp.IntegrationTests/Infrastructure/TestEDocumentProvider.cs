using System.Collections.Concurrent;
using ParfumErp.Application.Abstractions;
using ParfumErp.Infrastructure.Integrations;

namespace ParfumErp.IntegrationTests.Infrastructure;

/// <summary>
/// Test amaçlı e-belge sağlayıcısı. Varsayılan olarak üretimdeki gibi "yapılandırılmadı" davranır; yalnız gönderimi sınayan test
/// <see cref="Enable"/> ile açar. GİB'e ya da herhangi bir entegratöre bağlantısı YOKTUR.
/// </summary>
public sealed class TestEDocumentProvider : IEDocumentProvider
{
    private static volatile bool _configured;
    private static readonly ConcurrentQueue<EDocumentOutcome> Outcomes = new();

    /// <summary>Gönderilen belgeler (ETTN'in yeniden denemede değişmediğini doğrulamak için).</summary>
    public static readonly ConcurrentBag<EDocumentPayload> Sent = [];

    public string Name => _configured ? "Test entegratörü" : NotConfiguredEDocumentProvider.ProviderName;

    public bool IsConfigured => _configured;

    public static IDisposable Enable(params EDocumentOutcome[] outcomes)
    {
        _configured = true;
        Outcomes.Clear();
        foreach (var outcome in outcomes)
        {
            Outcomes.Enqueue(outcome);
        }

        return new Reset();
    }

    public Task<EDocumentResult> SendAsync(EDocumentPayload payload, CancellationToken cancellationToken = default)
    {
        if (!_configured)
        {
            return new NotConfiguredEDocumentProvider().SendAsync(payload, cancellationToken);
        }

        Sent.Add(payload);
        var outcome = Outcomes.TryDequeue(out var next) ? next : EDocumentOutcome.Accepted;
        return Task.FromResult(outcome switch
        {
            EDocumentOutcome.Accepted => new EDocumentResult(outcome, "P-" + payload.Ettn.ToString("N")[..8], "TST2026" + Random.Shared.Next(100000000, 999999999), "Kabul"),
            EDocumentOutcome.Sent => new EDocumentResult(outcome, "P-" + payload.Ettn.ToString("N")[..8], null, "Kuyrukta"),
            EDocumentOutcome.Rejected => new EDocumentResult(outcome, null, null, "Alıcı VKN hatalı"),
            _ => new EDocumentResult(outcome, null, null, "Zaman aşımı"),
        });
    }

    public Task<EDocumentResult> QueryStatusAsync(Guid ettn, string? providerDocumentId, CancellationToken cancellationToken = default) =>
        Task.FromResult(_configured
            ? new EDocumentResult(EDocumentOutcome.Accepted, providerDocumentId, "TST2026" + Random.Shared.Next(100000000, 999999999), "Kabul")
            : new EDocumentResult(EDocumentOutcome.Failed, providerDocumentId, null, "Yapılandırılmadı"));

    public Task<bool?> IsEInvoiceTaxpayerAsync(string taxNumber, CancellationToken cancellationToken = default) => Task.FromResult<bool?>(null);

    private sealed class Reset : IDisposable
    {
        public void Dispose()
        {
            _configured = false;
            Outcomes.Clear();
        }
    }
}
