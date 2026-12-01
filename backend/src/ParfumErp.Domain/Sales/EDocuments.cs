using ParfumErp.Domain.Common;

namespace ParfumErp.Domain.Sales;

/// <summary>Resmî elektronik belge türü.</summary>
public enum EDocumentType
{
    /// <summary>e-Fatura: alıcı GİB e-Fatura mükellefi ise.</summary>
    EInvoice,

    /// <summary>e-Arşiv fatura: alıcı e-Fatura mükellefi değilse (nihai tüketici dahil).</summary>
    EArchive,
}

public enum EDocumentStatus
{
    /// <summary>Taslak hazırlandı (ETTN atandı); henüz entegratöre gönderilmedi.</summary>
    Draft,

    /// <summary>Entegratöre gönderildi, sonuç bekleniyor.</summary>
    Sent,

    /// <summary>Entegratör / GİB tarafından kabul edildi; resmî belge numarası oluştu.</summary>
    Accepted,

    /// <summary>Entegratör / GİB / alıcı reddetti.</summary>
    Rejected,

    /// <summary>Gönderim teknik hatayla sonuçlandı; düzeltilip tekrar gönderilebilir.</summary>
    Failed,

    /// <summary>Gönderilmeden iptal edildi (taslak / hatalı belge).</summary>
    Cancelled,
}

/// <summary>
/// Satışa bağlı resmî e-belge (e-Fatura / e-Arşiv) kaydı ve durum takibi. ETTN belge ilk hazırlandığında bir kez üretilir ve
/// hiçbir yeniden denemede değişmez (aynı belgenin iki kez kesilmesini önler). Resmî belge numarası yalnız entegratör kabul
/// ettiğinde yazılır; program kendi başına fatura numarası üretmez.
/// </summary>
public class EDocument : BaseEntity, IAuditable
{
    public int SaleId { get; set; }
    public Sale Sale { get; set; } = null!;
    public EDocumentType DocumentType { get; set; }
    public EDocumentStatus Status { get; set; }

    /// <summary>Evrensel tekil tanımlayıcı (ETTN / UUID).</summary>
    public Guid Ettn { get; set; }

    public string Provider { get; set; } = "";
    public string? ProviderDocumentId { get; set; }

    /// <summary>Resmî fatura numarası (ör. ABC2026000000001). Yalnız entegratör kabulünden sonra dolar.</summary>
    public string? DocumentNo { get; set; }

    public string ReceiverName { get; set; } = "";
    public string? ReceiverTaxNumber { get; set; }
    public decimal GrandTotal { get; set; }

    public int Attempts { get; set; }
    public DateTime? LastAttemptAt { get; set; }
    public DateTime? SentAt { get; set; }
    public DateTime? AcceptedAt { get; set; }
    public string? LastError { get; set; }
    public string? CancelReason { get; set; }
}
