using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace ParfumErp.IntegrationTests.Infrastructure;

/// <summary>API'yi gerçek HTTP üzerinden çağıran küçük yardımcı. Başarısız yanıtta gövdeyi hata mesajına ekler.</summary>
public sealed class ApiClient
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    public HttpClient Http { get; }

    public ApiClient(HttpClient http, string? token)
    {
        Http = http;
        if (token is not null)
        {
            Http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
    }

    public async Task<JsonNode> GetAsync(string path) => await Read(await Http.GetAsync(path), "GET", path);

    public async Task<JsonNode> PostAsync(string path, object? body = null) =>
        await Read(await Http.PostAsJsonAsync(path, body ?? new { }, Json), "POST", path);

    public async Task<JsonNode> PutAsync(string path, object body) => await Read(await Http.PutAsJsonAsync(path, body, Json), "PUT", path);

    /// <summary>Hata beklenen çağrılar için: durum kodu + gövde.</summary>
    public async Task<(HttpStatusCode Status, JsonNode? Body)> SendRawAsync(HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body, options: Json);
        }

        var response = await Http.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, string.IsNullOrWhiteSpace(text) ? null : TryParse(text));
    }

    private static async Task<JsonNode> Read(HttpResponseMessage response, string method, string path)
    {
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
        {
            throw new Xunit.Sdk.XunitException($"{method} {path} → {(int)response.StatusCode}: {text}");
        }

        return string.IsNullOrWhiteSpace(text) ? new JsonObject() : JsonNode.Parse(text)!;
    }

    private static JsonNode? TryParse(string text)
    {
        try
        {
            return JsonNode.Parse(text);
        }
        catch (JsonException)
        {
            return JsonValue.Create(text);
        }
    }
}

public static class JsonNodeExtensions
{
    public static decimal Dec(this JsonNode? node, string property) =>
        node?[property]?.GetValue<decimal>() ?? throw new Xunit.Sdk.XunitException($"'{property}' alanı yok: {node?.ToJsonString()}");

    public static int Int(this JsonNode? node, string property) =>
        node?[property]?.GetValue<int>() ?? throw new Xunit.Sdk.XunitException($"'{property}' alanı yok: {node?.ToJsonString()}");

    public static string Str(this JsonNode? node, string property) =>
        node?[property]?.GetValue<string>() ?? throw new Xunit.Sdk.XunitException($"'{property}' alanı yok: {node?.ToJsonString()}");

    public static JsonArray Arr(this JsonNode? node, string property) =>
        node?[property]?.AsArray() ?? throw new Xunit.Sdk.XunitException($"'{property}' dizisi yok: {node?.ToJsonString()}");
}
