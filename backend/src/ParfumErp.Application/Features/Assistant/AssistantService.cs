using FluentValidation;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Features.Assistant;

public sealed record AssistantRequest(string Question);

public sealed record AssistantAnswer(
    string Answer,
    string Engine,
    string? Intent,
    IReadOnlyList<ToolTable> Tables,
    IReadOnlyList<string> Sources,
    string? Link,
    IReadOnlyList<string> Suggestions);

public sealed class AssistantRequestValidator : AbstractValidator<AssistantRequest>
{
    public AssistantRequestValidator() =>
        RuleFor(x => x.Question).NotEmpty().WithMessage("Bir soru yazın.").MaximumLength(500).WithMessage("Soru en fazla 500 karakter olabilir.");
}

/// <summary>
/// Dil modeli sağlayıcısı (opsiyonel). Yapılandırılmışsa asistan önce bunu dener; model yalnızca
/// <see cref="AssistantTools"/> araçlarıyla veri okur. Yapılandırılmamışsa veya hata olursa kural tabanlı motor çalışır.
/// </summary>
public interface IAssistantLanguageModel
{
    bool IsConfigured { get; }
    string Name { get; }
    Task<AssistantAnswer?> AskAsync(string question, AssistantTools tools, CancellationToken ct);
}

/// <summary>
/// AI asistanı. Cevaplar her zaman veritabanındaki gerçek verilerden üretilir; tanımadığı sorularda bilgi uydurmaz,
/// sorabileceği soruları önerir.
/// </summary>
public sealed class AssistantService(AssistantTools tools, ICurrentUser user, IEnumerable<IAssistantLanguageModel> models)
{
    /// <summary>Örnek sorular ve cevapladıkları niyet (takip önerilerinde az önce cevaplanan konu tekrar önerilmez).</summary>
    private static readonly (string Intent, string Question)[] Examples =
    [
        ("sales_summary", "Bu ay kaç TL satış yaptık?"),
        ("top_products", "En çok hangi parfüm satıldı?"),
        ("top_debtors", "Toptan müşterilerden en yüksek borç kimde?"),
        ("critical_materials", "Hangi hammaddeler kritik?"),
        ("product_cost", "Ocean Blue'nun maliyeti ne?"),
        ("overdue", "Vadesi geçen alacaklar"),
        ("pending_orders", "Bekleyen siparişler"),
        ("production", "Bu ay kaç adet üretim yaptık?"),
        ("profit", "Bu ay ne kadar kâr ettik?"),
        ("low_stock", "Stoğu azalan parfümler hangileri?"),
    ];

    public static readonly IReadOnlyList<string> ExampleQuestions = Examples.Select(e => e.Question).ToList();

    /// <summary>Cevaplanan niyetle ilgili olmayan, her seferinde farklı sıradan 3 öneri.</summary>
    private static List<string> FollowUps(string intent)
    {
        var start = Math.Abs(intent.GetHashCode(StringComparison.Ordinal)) % Examples.Length;
        return Examples.Skip(start).Concat(Examples.Take(start))
            .Where(e => e.Intent != intent && !(intent == "top_profit" && e.Intent == "top_products"))
            .Select(e => e.Question).Take(3).ToList();
    }

    public async Task<AssistantAnswer> AskAsync(AssistantRequest request, CancellationToken ct)
    {
        user.Require(Permissions.AssistantUse);
        var model = models.FirstOrDefault(m => m.IsConfigured);
        if (model is not null)
        {
            try
            {
                var answer = await model.AskAsync(request.Question, tools, ct);
                if (answer is not null)
                {
                    return answer;
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException and not ForbiddenException)
            {
                // Dil modeline ulaşılamazsa kural tabanlı motor devam eder.
            }
        }

        return await RuleBasedAsync(request.Question, ct);
    }

    public async Task<AssistantAnswer> RuleBasedAsync(string question, CancellationToken ct)
    {
        var q = AssistantTools.Normalize(question);
        var period = DetectPeriod(q);

        try
        {
            if (Has(q, "yardim", "ne sorabilirim", "neler sorabilirim", "merhaba", "selam"))
            {
                return Help("Merhaba! İşletme verileriniz hakkında soru sorabilirsiniz. Örnekler:");
            }

            // Belirli bir müşterinin bakiyesi / borcu
            if (Has(q, "borc", "bakiye", "alacak") && !Has(q, "en yuksek", "en fazla", "kimde", "vadesi gec", "geciken"))
            {
                var customer = await tools.FindCustomerAsync(question, ct);
                if (customer is not null)
                {
                    return From("customer_balance", await tools.CustomerBalanceAsync(customer.Value.Name, ct));
                }
            }

            if (Has(q, "vadesi gec", "geciken", "gecikmis", "odenmemis"))
            {
                return From("overdue", await tools.OverdueReceivablesAsync(ct));
            }

            if (Has(q, "borc") && Has(q, "en yuksek", "en fazla", "kimde", "en cok"))
            {
                return From("top_debtors", await tools.TopDebtorsAsync(Has(q, "toptan"), 5, ct));
            }

            if (Has(q, "kritik", "azalan", "biten", "tukenen") && Has(q, "hammadde", "malzeme", "ambalaj", "esans", "sise", "kutu"))
            {
                return From("critical_materials", await tools.CriticalMaterialsAsync(ct));
            }

            if (Has(q, "kritik", "azalan", "biten", "tukenen", "dusuk stok"))
            {
                return From("low_stock", await tools.LowStockProductsAsync(ct));
            }

            if (Has(q, "maliyet"))
            {
                var product = await tools.FindProductAsync(question, ct);
                if (product is not null)
                {
                    return From("product_cost", await tools.ProductInfoAsync(product.Value.Name, includeCost: true, ct));
                }
            }

            if (Has(q, "stok", "kac adet var", "kac tane var", "fiyat"))
            {
                var product = await tools.FindProductAsync(question, ct);
                if (product is not null)
                {
                    return From("product_stock", await tools.ProductInfoAsync(product.Value.Name, includeCost: false, ct));
                }
            }

            if (Has(q, "en cok", "en fazla", "en karli", "en iyi") && Has(q, "kar ", "kar getir", "karli", "kazandir"))
            {
                return From("top_profit", await tools.TopProductsAsync(period, byProfit: true, 5, ct));
            }

            if (Has(q, "en cok", "en fazla", "en iyi", "en populer") && Has(q, "sat", "parfum", "urun"))
            {
                return From("top_products", await tools.TopProductsAsync(period, byProfit: false, 5, ct));
            }

            if (Has(q, "siparis") && Has(q, "bekleyen", "acik", "hazirlanan", "kac"))
            {
                return From("pending_orders", await tools.PendingOrdersAsync(ct));
            }

            if (Has(q, "uretim", "uretti", "parti"))
            {
                return From("production", await tools.ProductionSummaryAsync(period, ct));
            }

            if (Has(q, "kar ", "kar?", "karimiz", "kazanc", "kar ne", "ne kadar kar") || q.EndsWith(" kar", StringComparison.Ordinal))
            {
                return From("profit", await tools.ProfitSummaryAsync(period, ct));
            }

            if (Has(q, "satis", "ciro", "kac tl", "hasilat", "sattik", "kazandik"))
            {
                return From("sales_summary", await tools.SalesSummaryAsync(period, ct));
            }
        }
        catch (ForbiddenException)
        {
            return new AssistantAnswer("Bu bilgiyi görme yetkiniz yok. Yöneticinizden yetki isteyebilirsiniz.", "Kural tabanlı", "forbidden", [], [],
                null, ExampleQuestions.Take(4).ToList());
        }

        return Help("Bu soruyu veritabanındaki verilerle eşleştiremedim, bu yüzden tahmin yürütmüyorum. Şu tür sorular sorabilirsiniz:");
    }

    private static AssistantAnswer From(string intent, ToolResult result) =>
        new(result.Summary, "Kural tabanlı", intent, result.Table is null ? [] : [result.Table], [result.Source], result.Link,
            FollowUps(intent));

    private static AssistantAnswer Help(string text) =>
        new(text, "Kural tabanlı", null, [], [], null, ExampleQuestions);

    private static bool Has(string text, params string[] keys) => keys.Any(k => text.Contains(k, StringComparison.Ordinal));

    private static string? DetectPeriod(string q) =>
        Has(q, "bugun") ? "today"
        : Has(q, "dun") ? "yesterday"
        : Has(q, "gecen hafta") ? "last_week"
        : Has(q, "bu hafta") ? "this_week"
        : Has(q, "gecen ay") ? "last_month"
        : Has(q, "son 30", "son otuz") ? "last_30_days"
        : Has(q, "bu yil", "bu sene", "yillik") ? "this_year"
        : "this_month";
}
