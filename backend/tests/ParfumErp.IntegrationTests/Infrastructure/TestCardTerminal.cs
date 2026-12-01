using ParfumErp.Application.Abstractions;
using ParfumErp.Infrastructure.Integrations;

namespace ParfumErp.IntegrationTests.Infrastructure;

/// <summary>
/// Test amaçlı kart terminali. Varsayılan olarak üretimdeki gibi "yapılandırılmadı" davranır; yalnız terminal modunu sınayan test
/// <see cref="Enable"/> ile açar. Gerçek bir cihaz ya da bankayla HİÇBİR bağlantısı yoktur.
/// </summary>
public sealed class TestCardTerminal : ICardPaymentTerminal
{
    private static volatile bool _configured;
    private static CardChargeOutcome _nextOutcome = CardChargeOutcome.Approved;

    public string Name => _configured ? "Test terminali" : NotConfiguredCardTerminal.ProviderName;

    public bool IsConfigured => _configured;

    public static IDisposable Enable(CardChargeOutcome outcome = CardChargeOutcome.Approved)
    {
        _configured = true;
        _nextOutcome = outcome;
        return new Reset();
    }

    public static void SetOutcome(CardChargeOutcome outcome) => _nextOutcome = outcome;

    public Task<CardChargeResult> ChargeAsync(CardChargeRequest request, CancellationToken cancellationToken = default)
    {
        if (!_configured)
        {
            return new NotConfiguredCardTerminal().ChargeAsync(request, cancellationToken);
        }

        var outcome = _nextOutcome;
        return Task.FromResult(outcome == CardChargeOutcome.Approved
            ? new CardChargeResult(outcome, "OK" + Random.Shared.Next(100000, 999999), "T-" + Guid.NewGuid().ToString("N")[..10], "Onaylandı")
            : new CardChargeResult(outcome, null, null, outcome == CardChargeOutcome.Declined ? "Yetersiz bakiye" : "Bağlantı hatası"));
    }

    public Task<CardChargeResult> RefundAsync(string transactionId, decimal amount, CancellationToken cancellationToken = default) =>
        Task.FromResult(_configured
            ? new CardChargeResult(CardChargeOutcome.Approved, "IADE" + Random.Shared.Next(1000, 9999), transactionId, "İade edildi")
            : new CardChargeResult(CardChargeOutcome.Failed, null, null, "Terminal yok"));

    private sealed class Reset : IDisposable
    {
        public void Dispose()
        {
            _configured = false;
            _nextOutcome = CardChargeOutcome.Approved;
        }
    }
}
