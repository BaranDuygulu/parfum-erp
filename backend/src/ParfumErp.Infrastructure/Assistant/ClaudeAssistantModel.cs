using System.Text.Json;
using Anthropic;
using Anthropic.Models.Beta.Messages;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using ParfumErp.Application.Features.Assistant;
using ParfumErp.Domain.Common;

namespace ParfumErp.Infrastructure.Assistant;

public sealed class AiOptions
{
    public const string Section = "Ai";

    /// <summary>"RuleBased" (varsayılan) veya "Anthropic".</summary>
    public string Provider { get; set; } = "RuleBased";
    public string? AnthropicApiKey { get; set; }
    public string Model { get; set; } = "claude-opus-5";
    public int MaxToolTurns { get; set; } = 6;
}

/// <summary>
/// Claude ile çalışan asistan motoru (opsiyonel; .env'de Ai__Provider=Anthropic ve Ai__AnthropicApiKey verilirse devreye girer).
/// Model veritabanına doğrudan erişmez: yalnızca <see cref="AssistantTools"/> araçlarını çağırır ve cevabını bu araçların
/// döndürdüğü gerçek verilere dayandırır. Güvenlik sınıflandırıcısı reddederse sunucu tarafı yedek model devreye girer
/// (fallbacks: "default"); yine de cevap alınamazsa kural tabanlı motora düşülür.
/// </summary>
public sealed class ClaudeAssistantModel(IConfiguration configuration, ILogger<ClaudeAssistantModel> logger) : IAssistantLanguageModel
{
    private const string SystemPrompt = """
        Sen bir parfüm üretim ve satış işletmesinin ERP asistanısın. Kullanıcıya Türkçe, kısa ve net cevap ver.
        Sayısal bilgileri yalnızca araçların döndürdüğü verilerden al; araçlardan gelmeyen bir rakamı, ürünü veya müşteriyi asla uydurma.
        Soru araçlarla cevaplanamıyorsa bunu açıkça söyle ve hangi soruları cevaplayabileceğini belirt.
        Tahmin içeren bilgileri (ör. stok kaç gün yeter) "geçmiş satış hızına göre tahmini" diye belirt.
        Tutarları "12.345,67 TL" biçiminde yaz. Bir araç yetki hatası dönerse kullanıcıya bu bilgiyi görme yetkisi olmadığını söyle.
        """;

    private readonly AiOptions _options = configuration.GetSection(AiOptions.Section).Get<AiOptions>() ?? new AiOptions();

    public bool IsConfigured =>
        string.Equals(_options.Provider, "Anthropic", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(_options.AnthropicApiKey);

    public string Name => "Claude";

    public async Task<AssistantAnswer?> AskAsync(string question, AssistantTools tools, CancellationToken ct)
    {
        var client = new AnthropicClient { ApiKey = _options.AnthropicApiKey };
        List<BetaMessageParam> messages = [new() { Role = Role.User, Content = question }];
        var tables = new List<ToolTable>();
        var sources = new List<string>();
        string? link = null;

        for (var turn = 0; turn < _options.MaxToolTurns; turn++)
        {
            var response = await client.Beta.Messages.Create(new MessageCreateParams
            {
                Model = _options.Model,
                MaxTokens = 4096,
                System = SystemPrompt,
                Messages = messages,
                Tools = ToolDefinitions,
                // Basit soru-cevap: düşük efor yeterli ve hızlı.
                OutputConfig = new BetaOutputConfig { Effort = Effort.Low },
                // Güvenlik reddi olursa sunucu tarafında varsayılan yedek modele geçilir.
                Betas = ["server-side-fallback-2026-07-01"],
                Fallbacks = new Default(),
            }, ct);

            if (response.StopReason == "refusal")
            {
                logger.LogInformation("Asistan isteği reddedildi; kural tabanlı motora geçiliyor.");
                return null;
            }

            var assistantContent = new List<BetaContentBlockParam>();
            var toolResults = new List<BetaContentBlockParam>();
            var text = new List<string>();

            foreach (var block in response.Content)
            {
                if (block.TryPickText(out BetaTextBlock? t))
                {
                    text.Add(t.Text);
                    assistantContent.Add(new BetaTextBlockParam { Text = t.Text });
                }
                else if (block.TryPickThinking(out BetaThinkingBlock? thinking))
                {
                    assistantContent.Add(new BetaThinkingBlockParam { Thinking = thinking.Thinking, Signature = thinking.Signature });
                }
                else if (block.TryPickRedactedThinking(out BetaRedactedThinkingBlock? redacted))
                {
                    assistantContent.Add(new BetaRedactedThinkingBlockParam { Data = redacted.Data });
                }
                else if (block.TryPickToolUse(out BetaToolUseBlock? toolUse))
                {
                    assistantContent.Add(new BetaToolUseBlockParam { ID = toolUse.ID, Name = toolUse.Name, Input = toolUse.Input });
                    var (content, isError, result) = await RunToolAsync(tools, toolUse.Name, toolUse.Input, ct);
                    if (result is not null)
                    {
                        if (result.Table is not null)
                        {
                            tables.Add(result.Table);
                        }

                        sources.Add(result.Source);
                        link ??= result.Link;
                    }

                    toolResults.Add(new BetaToolResultBlockParam { ToolUseID = toolUse.ID, Content = content, IsError = isError });
                }
            }

            if (response.StopReason != "tool_use" || toolResults.Count == 0)
            {
                var answer = string.Join("\n", text).Trim();
                return answer.Length == 0
                    ? null
                    : new AssistantAnswer(answer, $"Claude ({_options.Model})", "llm", tables, sources.Distinct().ToList(), link,
                        AssistantService.ExampleQuestions.Take(3).ToList());
            }

            messages.Add(new BetaMessageParam { Role = Role.Assistant, Content = assistantContent });
            messages.Add(new BetaMessageParam { Role = Role.User, Content = toolResults });
        }

        return null;
    }

    private static async Task<(string Content, bool IsError, ToolResult? Result)> RunToolAsync(AssistantTools tools, string name,
        IReadOnlyDictionary<string, JsonElement> input, CancellationToken ct)
    {
        string? Str(string key) => input.TryGetValue(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        bool Bool(string key) => input.TryGetValue(key, out var v) && v.ValueKind == JsonValueKind.True;

        try
        {
            ToolResult result = name switch
            {
                "get_sales_summary" => await tools.SalesSummaryAsync(Str("period"), ct),
                "get_profit_summary" => await tools.ProfitSummaryAsync(Str("period"), ct),
                "get_top_products" => await tools.TopProductsAsync(Str("period"), Str("rank_by") == "profit", 5, ct),
                "get_top_debtors" => await tools.TopDebtorsAsync(Bool("wholesale_only"), 5, ct),
                "get_critical_materials" => await tools.CriticalMaterialsAsync(ct),
                "get_low_stock_products" => await tools.LowStockProductsAsync(ct),
                "get_product_info" => await tools.ProductInfoAsync(Str("product_name") ?? "", Bool("include_cost"), ct),
                "get_customer_balance" => await tools.CustomerBalanceAsync(Str("customer_name") ?? "", ct),
                "get_overdue_receivables" => await tools.OverdueReceivablesAsync(ct),
                "get_pending_orders" => await tools.PendingOrdersAsync(ct),
                "get_production_summary" => await tools.ProductionSummaryAsync(Str("period"), ct),
                _ => throw new InvalidOperationException($"Bilinmeyen araç: {name}"),
            };
            return (JsonSerializer.Serialize(new { summary = result.Summary, table = result.Table, source = result.Source }), false, result);
        }
        catch (ForbiddenException)
        {
            return ("Kullanıcının bu bilgiyi görme yetkisi yok.", true, null);
        }
        catch (InvalidOperationException ex)
        {
            return (ex.Message, true, null);
        }
    }

    private static readonly JsonElement PeriodSchema = JsonSerializer.SerializeToElement(new
    {
        type = "string",
        description = "Dönem. Belirtilmezse bu ay.",
        @enum = new[] { "today", "yesterday", "this_week", "last_week", "this_month", "last_month", "last_30_days", "this_year" },
    });

    private static BetaTool Tool(string name, string description, Dictionary<string, JsonElement>? properties = null, string[]? required = null) =>
        new()
        {
            Name = name,
            Description = description,
            InputSchema = new() { Properties = properties ?? [], Required = required ?? [] },
        };

    private static readonly List<BetaToolUnion> ToolDefinitions =
    [
        Tool("get_sales_summary", "Seçilen dönemdeki toplam satış (ciro), kanal kırılımı (perakende/toptan) ve satılan adet.",
            new() { ["period"] = PeriodSchema }),
        Tool("get_profit_summary", "Seçilen dönemdeki brüt kâr (net satış − satılan malın maliyeti) ve marj.", new() { ["period"] = PeriodSchema }),
        Tool("get_top_products", "Dönemin en çok satan (adet) veya en çok kâr getiren ürünleri.", new()
        {
            ["period"] = PeriodSchema,
            ["rank_by"] = JsonSerializer.SerializeToElement(new { type = "string", @enum = new[] { "quantity", "profit" } }),
        }),
        Tool("get_top_debtors", "Cari borcu en yüksek müşteriler ve vadesi geçen tutarları.", new()
        {
            ["wholesale_only"] = JsonSerializer.SerializeToElement(new { type = "boolean", description = "Yalnızca toptan müşteriler" }),
        }),
        Tool("get_critical_materials", "Minimum stok seviyesinin altındaki hammadde ve ambalajlar."),
        Tool("get_low_stock_products", "Stoğu düşük veya geçmiş satış hızına göre 14 günden az yetecek ürünler (tahmin)."),
        Tool("get_product_info", "Bir parfümün varyantları, stok, satış fiyatları ve (istenirse) birim maliyeti.", new()
        {
            ["product_name"] = JsonSerializer.SerializeToElement(new { type = "string", description = "Ürün adı, örn. Ocean Blue" }),
            ["include_cost"] = JsonSerializer.SerializeToElement(new { type = "boolean" }),
        }, ["product_name"]),
        Tool("get_customer_balance", "Bir müşterinin cari bakiyesi, vadesi geçen tutarı ve açık belgeleri.", new()
        {
            ["customer_name"] = JsonSerializer.SerializeToElement(new { type = "string" }),
        }, ["customer_name"]),
        Tool("get_overdue_receivables", "Vadesi geçmiş müşteri alacakları."),
        Tool("get_pending_orders", "Henüz sevk edilmemiş toptan siparişler."),
        Tool("get_production_summary", "Dönemde tamamlanan üretim partileri ve adetleri.", new() { ["period"] = PeriodSchema }),
    ];
}
