using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Domain.Sales;

namespace ParfumErp.Application.Features.Sales;

public sealed record CardTerminalStatusDto(string Name, bool IsConfigured, string Mode, string Description);

public sealed record CardChargeInput(decimal Amount, int Installments = 1, string? ClientRequestId = null);

public sealed class CardChargeInputValidator : AbstractValidator<CardChargeInput>
{
    public CardChargeInputValidator()
    {
        RuleFor(x => x.Amount).GreaterThan(0).WithMessage("Tutar sıfırdan büyük olmalı.");
        RuleFor(x => x.Installments).InclusiveBetween(1, 12).WithMessage("Taksit 1–12 arasında olmalı.");
        RuleFor(x => x.ClientRequestId).MaximumLength(64);
    }
}

public sealed record CardRefundInput(string Reference);

public sealed class CardRefundInputValidator : AbstractValidator<CardRefundInput>
{
    public CardRefundInputValidator() =>
        RuleFor(x => x.Reference).NotEmpty().WithMessage("İade/iptal slip numarasını yazın.").MaximumLength(100);
}

public sealed record CardTransactionDto(
    int Id,
    DateTime CreatedAt,
    string Mode,
    string Status,
    string StatusLabel,
    decimal Amount,
    int Installments,
    string Provider,
    string? AuthCode,
    string? ProviderTransactionId,
    string? Message,
    int? SaleId,
    string? SaleNo,
    string? RefundReference,
    DateTime? RefundedAt);

/// <summary>
/// Kart çekimleri. Kasada iki yol vardır:
/// <list type="bullet">
/// <item><b>Manuel onay</b> (varsayılan; cihaz programa bağlı değil): kasiyer banka POS cihazında çekimi yapar ve programda
/// "cihazda onaylandı" işaretler. Kayıt <see cref="CardPaymentStatus.ManuallyConfirmed"/> olur.</item>
/// <item><b>Terminal</b> (bir <see cref="ICardPaymentTerminal"/> adaptörü yapılandırıldıysa): önce <see cref="ChargeAsync"/> ile çekim
/// yapılır, satış yalnız onaylı (<see cref="CardPaymentStatus.Approved"/>) ve henüz kullanılmamış işlemle tamamlanır.</item>
/// </list>
/// Onaysız kart ödemesiyle satış tamamlanamaz. Kart numarası hiçbir yerde tutulmaz.
/// </summary>
public sealed class CardPaymentService(
    IAppDbContext db,
    ICurrentUser user,
    BusinessClock clock,
    ICardPaymentTerminal terminal,
    IAuditTrail audit)
{
    public CardTerminalStatusDto TerminalStatus()
    {
        user.Require(Permissions.PosUse);
        return terminal.IsConfigured
            ? new CardTerminalStatusDto(terminal.Name, true, nameof(CardPaymentMode.Terminal),
                "Kart çekimi programa bağlı terminal üzerinden yapılır.")
            : new CardTerminalStatusDto(terminal.Name, false, nameof(CardPaymentMode.Manual),
                "Banka POS cihazı programa bağlı değil. Çekimi cihazdan yapın, onay alındıktan sonra programda işaretleyin.");
    }

    /// <summary>Bağlı terminalden çekim (satıştan önce). Terminal yapılandırılmadıysa hiçbir şey yapmadan reddedilir.</summary>
    public async Task<CardTransactionDto> ChargeAsync(CardChargeInput input, CancellationToken ct)
    {
        user.Require(Permissions.PosUse);
        if (!terminal.IsConfigured)
        {
            throw new BusinessRuleException(
                "Programa bağlı bir POS terminali yok. Çekimi banka POS cihazından yapıp ödeme ekranında \"cihazda onaylandı\" işaretleyin.",
                "terminal_not_configured");
        }

        var requestId = string.IsNullOrWhiteSpace(input.ClientRequestId) ? null : input.ClientRequestId.Trim();
        if (requestId is not null)
        {
            var existing = await db.CardPaymentTransactions.FirstOrDefaultAsync(t => t.ClientRequestId == requestId, ct);
            if (existing is not null)
            {
                return await GetAsync(existing.Id, ct);
            }
        }

        var amount = Money.Round(input.Amount);
        var transaction = new CardPaymentTransaction
        {
            Mode = CardPaymentMode.Terminal,
            Status = CardPaymentStatus.Pending,
            Amount = amount,
            Installments = input.Installments,
            Provider = terminal.Name,
            ClientRequestId = requestId,
        };
        db.CardPaymentTransactions.Add(transaction);
        await db.SaveChangesAsync(ct);

        CardChargeResult result;
        try
        {
            result = await terminal.ChargeAsync(new CardChargeRequest($"KART-{transaction.Id}", amount, input.Installments,
                "Perakende satış"), ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            result = new CardChargeResult(CardChargeOutcome.Failed, null, null,
                "Terminal yanıt vermedi. Çekimin yapılıp yapılmadığını cihazdan kontrol edin. (" + ex.Message + ")");
        }

        transaction.Status = result.Outcome switch
        {
            CardChargeOutcome.Approved => CardPaymentStatus.Approved,
            CardChargeOutcome.Declined => CardPaymentStatus.Declined,
            _ => CardPaymentStatus.Failed,
        };
        transaction.AuthCode = Trim(result.AuthCode, 100);
        transaction.ProviderTransactionId = Trim(result.TransactionId, 100);
        transaction.Message = Trim(result.Message, 500);
        transaction.CompletedAt = clock.UtcNow;
        audit.Record($"Kart çekimi {Labels.Money(amount)}: {StatusLabel(transaction.Status)} ({terminal.Name})",
            nameof(CardPaymentTransaction), transaction.Id.ToString());
        await db.SaveChangesAsync(ct);
        return await GetAsync(transaction.Id, ct);
    }

    /// <summary>
    /// POS satışındaki kart ödemelerini kart işlemlerine bağlar (satış işlemi içinde çağrılır). Her kart ödemesi ya bağlı terminalden
    /// onay almış bir işleme ya da kasiyerin manuel onayına dayanmalıdır; aksi hâlde satış tamamlanmaz.
    /// </summary>
    public async Task AttachToSaleAsync(Sale sale, IEnumerable<PosPaymentInput> payments, CancellationToken ct)
    {
        foreach (var payment in payments.Where(p => p.Method == PaymentMethod.Card && p.Amount > 0))
        {
            var amount = Money.Round(payment.Amount);
            if (payment.CardTransactionId is { } transactionId)
            {
                var transaction = await db.CardPaymentTransactions.FirstOrDefaultAsync(t => t.Id == transactionId, ct)
                                  ?? throw NotFoundException.For("Kart işlemi", transactionId);
                if (transaction.Status != CardPaymentStatus.Approved || transaction.SaleId is not null)
                {
                    throw new BusinessRuleException("Kart işlemi onaylı değil ya da başka bir satışta kullanılmış.", "card_not_approved");
                }

                if (transaction.Amount != amount)
                {
                    throw new BusinessRuleException(
                        $"Kart işlemi tutarı ({Labels.Money(transaction.Amount)}) ödeme tutarıyla ({Labels.Money(amount)}) aynı değil.",
                        "card_amount_mismatch");
                }

                transaction.SaleId = sale.Id;
                continue;
            }

            if (!payment.CardConfirmed)
            {
                throw new BusinessRuleException(
                    "Kart ödemesi onaylanmadı. Çekimi banka POS cihazından yapın ve onay alındıktan sonra \"cihazda onaylandı\" kutusunu işaretleyin.",
                    "card_not_confirmed");
            }

            db.CardPaymentTransactions.Add(new CardPaymentTransaction
            {
                Mode = CardPaymentMode.Manual,
                Status = CardPaymentStatus.ManuallyConfirmed,
                Amount = amount,
                Provider = terminal.IsConfigured ? $"{terminal.Name} (manuel onay)" : terminal.Name,
                AuthCode = Trim(payment.Reference, 100),
                SaleId = sale.Id,
                CompletedAt = clock.UtcNow,
                Message = "Kasiyer, çekimin banka POS cihazında onaylandığını işaretledi.",
            });
        }
    }

    /// <summary>Satış iptalinde: bağlı kart işlemleri "iade bekliyor" olur. Terminal iadeyi destekliyorsa iade denenir.</summary>
    public async Task<int> OnSaleCancelledAsync(int saleId, CancellationToken ct)
    {
        var transactions = await db.CardPaymentTransactions
            .Where(t => t.SaleId == saleId && (t.Status == CardPaymentStatus.Approved || t.Status == CardPaymentStatus.ManuallyConfirmed))
            .ToListAsync(ct);
        var pending = 0;
        foreach (var transaction in transactions)
        {
            if (transaction.Mode == CardPaymentMode.Terminal && terminal.IsConfigured && transaction.ProviderTransactionId is { } providerId)
            {
                CardChargeResult result;
                try
                {
                    result = await terminal.RefundAsync(providerId, transaction.Amount, ct);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    result = new CardChargeResult(CardChargeOutcome.Failed, null, null, ex.Message);
                }

                if (result.Outcome == CardChargeOutcome.Approved)
                {
                    transaction.Status = CardPaymentStatus.Refunded;
                    transaction.RefundReference = Trim(result.AuthCode ?? result.TransactionId, 100);
                    transaction.RefundedAt = clock.UtcNow;
                    continue;
                }

                transaction.Message = Trim("Terminal iadesi başarısız: " + result.Message, 500);
            }

            transaction.Status = CardPaymentStatus.RefundPending;
            pending++;
        }

        return pending;
    }

    /// <summary>Kart iadesinin banka POS cihazından yapıldığını, iade slip numarasıyla kaydeder.</summary>
    public async Task<CardTransactionDto> MarkRefundedAsync(int id, CardRefundInput input, CancellationToken ct)
    {
        user.Require(Permissions.SalesCancel);
        var transaction = await db.CardPaymentTransactions.FirstOrDefaultAsync(t => t.Id == id, ct)
                          ?? throw NotFoundException.For("Kart işlemi", id);
        if (transaction.Status != CardPaymentStatus.RefundPending)
        {
            throw new BusinessRuleException("Yalnız \"iade bekliyor\" durumundaki kart işlemi iade edildi olarak işaretlenebilir.", "invalid_status");
        }

        transaction.Status = CardPaymentStatus.Refunded;
        transaction.RefundReference = input.Reference.Trim();
        transaction.RefundedAt = clock.UtcNow;
        audit.Record($"Kart iadesi işaretlendi: {Labels.Money(transaction.Amount)}, slip {transaction.RefundReference}",
            nameof(CardPaymentTransaction), transaction.Id.ToString());
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<IReadOnlyList<CardTransactionDto>> ListAsync(string? status, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        user.Require(Permissions.SalesView);
        var query = db.CardPaymentTransactions.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<CardPaymentStatus>(status, true, out var parsed))
        {
            query = query.Where(t => t.Status == parsed);
        }

        if (from is { } f)
        {
            var start = clock.StartOfDayUtc(f);
            query = query.Where(t => t.CreatedAt >= start);
        }

        if (to is { } t2)
        {
            var end = clock.StartOfDayUtc(t2.AddDays(1));
            query = query.Where(t => t.CreatedAt < end);
        }

        var rows = await query.OrderByDescending(t => t.Id).Take(500)
            .Select(t => new { t, SaleNo = t.Sale != null ? t.Sale.SaleNo : null })
            .ToListAsync(ct);
        return rows.Select(r => ToDto(r.t, r.SaleNo)).ToList();
    }

    public async Task<CardTransactionDto> GetAsync(int id, CancellationToken ct)
    {
        var row = await db.CardPaymentTransactions.AsNoTracking().Where(t => t.Id == id)
                      .Select(t => new { t, SaleNo = t.Sale != null ? t.Sale.SaleNo : null })
                      .FirstOrDefaultAsync(ct)
                  ?? throw NotFoundException.For("Kart işlemi", id);
        return ToDto(row.t, row.SaleNo);
    }

    public static string StatusLabel(CardPaymentStatus status) => status switch
    {
        CardPaymentStatus.Pending => "Bekliyor",
        CardPaymentStatus.Approved => "Onaylandı (terminal)",
        CardPaymentStatus.Declined => "Reddedildi",
        CardPaymentStatus.Failed => "Hata",
        CardPaymentStatus.ManuallyConfirmed => "Cihazda onaylandı (manuel)",
        CardPaymentStatus.RefundPending => "İade bekliyor",
        CardPaymentStatus.Refunded => "İade edildi",
        _ => status.ToString(),
    };

    private static CardTransactionDto ToDto(CardPaymentTransaction t, string? saleNo) => new(
        t.Id, t.CreatedAt, t.Mode.ToString(), t.Status.ToString(), StatusLabel(t.Status), t.Amount, t.Installments, t.Provider,
        t.AuthCode, t.ProviderTransactionId, t.Message, t.SaleId, saleNo, t.RefundReference, t.RefundedAt);

    private static string? Trim(string? value, int max)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var trimmed = value.Trim();
        return trimmed.Length <= max ? trimmed : trimmed[..max];
    }
}
