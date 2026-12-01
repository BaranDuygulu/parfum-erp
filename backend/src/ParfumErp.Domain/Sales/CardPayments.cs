using ParfumErp.Domain.Common;

namespace ParfumErp.Domain.Sales;

/// <summary>Kart çekiminin nasıl onaylandığı.</summary>
public enum CardPaymentMode
{
    /// <summary>Banka POS cihazı programa bağlı değil: kasiyer cihazda çekimi yapar, onayı programda elle işaretler.</summary>
    Manual,

    /// <summary>Programa bağlı bir terminal adaptörü (<c>ICardPaymentTerminal</c>) üzerinden çekim.</summary>
    Terminal,
}

public enum CardPaymentStatus
{
    /// <summary>Terminale gönderildi, sonuç bekleniyor.</summary>
    Pending,

    /// <summary>Terminal onay verdi (henüz satışa bağlanmamış olabilir).</summary>
    Approved,

    /// <summary>Terminal / banka reddetti.</summary>
    Declined,

    /// <summary>Teknik hata (bağlantı, zaman aşımı); para çekilip çekilmediği cihazdan kontrol edilmelidir.</summary>
    Failed,

    /// <summary>Kasiyer, banka POS cihazında çekimin onaylandığını işaretledi.</summary>
    ManuallyConfirmed,

    /// <summary>Satış iptal edildi; kart iadesi banka POS cihazından yapılmalı.</summary>
    RefundPending,

    /// <summary>Kart iadesi yapıldı (cihazdan iade/iptal, referansı kaydedildi).</summary>
    Refunded,
}

/// <summary>
/// Her kart çekiminin kaydı. Satışa bağlı kart ödemesi (<see cref="SalePayment"/>) bu kayıt olmadan oluşmaz:
/// ya bağlı terminalden onay gelmiştir ya da kasiyer cihazdaki onayı elle işaretlemiştir. Kart numarası tutulmaz.
/// </summary>
public class CardPaymentTransaction : BaseEntity, IAuditable
{
    public CardPaymentMode Mode { get; set; }
    public CardPaymentStatus Status { get; set; }
    public decimal Amount { get; set; }
    public int Installments { get; set; } = 1;

    /// <summary>Terminal adaptörünün adı (manuel modda "Banka POS cihazı (bağlı değil)").</summary>
    public string Provider { get; set; } = "";

    /// <summary>Slip / provizyon (onay) numarası.</summary>
    public string? AuthCode { get; set; }

    /// <summary>Terminal tarafındaki işlem kimliği.</summary>
    public string? ProviderTransactionId { get; set; }

    public string? Message { get; set; }

    public int? SaleId { get; set; }
    public Sale? Sale { get; set; }

    /// <summary>Aynı terminal isteğinin iki kez gönderilmesini önler.</summary>
    public string? ClientRequestId { get; set; }

    public DateTime? CompletedAt { get; set; }
    public string? RefundReference { get; set; }
    public DateTime? RefundedAt { get; set; }
}
