using System.Security.Claims;
using ParfumErp.Application.Abstractions;

namespace ParfumErp.Api.Security;

public static class ClaimNames
{
    public const string Permission = "perm";
    public const string MustChangePassword = "must_change_pwd";
    public const string FullName = "name";
    public const string UserId = "sub";
    public const string SessionId = "sid";
    public const string Client = "cli";
}

/// <summary>
/// HTTP isteğindeki JWT'den kullanıcıyı okur. Arka plan işleri (demo veri üretimi) için
/// <see cref="Impersonate"/> ile geçici kullanıcı tanımlanabilir.
/// </summary>
public sealed class CurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    private static readonly AsyncLocal<Identity?> Override = new();

    public int? UserId => Override.Value?.UserId ?? ParseId();
    public string? UserName => Override.Value?.UserName ?? Principal?.FindFirstValue(ClaimNames.FullName);
    public string? IpAddress => Override.Value is not null ? "sistem" : accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();
    public bool IsAuthenticated => Override.Value is not null || Principal?.Identity?.IsAuthenticated == true;

    public IReadOnlySet<string> Permissions =>
        Override.Value?.Permissions ??
        Principal?.FindAll(ClaimNames.Permission).Select(c => c.Value).ToHashSet() ?? [];

    public bool HasPermission(string permission) => Permissions.Contains(permission);

    public Guid? SessionId => Override.Value is null && Guid.TryParse(Principal?.FindFirstValue(ClaimNames.SessionId), out var sid) ? sid : null;

    public string Client => Principal?.FindFirstValue(ClaimNames.Client) ?? "web";

    private ClaimsPrincipal? Principal => accessor.HttpContext?.User;

    private int? ParseId() =>
        int.TryParse(Principal?.FindFirstValue(ClaimNames.UserId) ?? Principal?.FindFirstValue(ClaimTypes.NameIdentifier),
            out var id) ? id : null;

    public static IDisposable Impersonate(int? userId, string userName, IEnumerable<string> permissions)
    {
        var previous = Override.Value;
        Override.Value = new Identity(userId, userName, permissions.ToHashSet());
        return new Restore(() => Override.Value = previous);
    }

    private sealed record Identity(int? UserId, string UserName, IReadOnlySet<string> Permissions);

    private sealed class Restore(Action action) : IDisposable
    {
        public void Dispose() => action();
    }
}
