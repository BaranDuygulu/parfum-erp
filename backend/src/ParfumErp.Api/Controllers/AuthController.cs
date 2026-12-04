using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ParfumErp.Application.Features.Auth;

namespace ParfumErp.Api.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthController(AuthService auth, IConfiguration configuration) : ControllerBase
{
    private const string RefreshCookie = "perp_rt";

    [HttpGet("demo-mode")]
    [AllowAnonymous]
    public ActionResult<object> DemoMode() => new { demoMode = configuration.GetValue("Seed:DemoData", true) };

    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<AuthResult>> Login(LoginRequest request, CancellationToken ct)
    {
        var session = await auth.LoginAsync(request, Ip, ct);
        SetRefreshCookie(session);
        return session.Result;
    }

    /// <summary>Temiz kurulumun ilk açılışında yönetici hesabı sihirbazdan oluşturulabilir mi (anahtarı açıklamaz).</summary>
    [HttpGet("first-run")]
    [AllowAnonymous]
    public async Task<ActionResult<object>> FirstRun(CancellationToken ct) =>
        new { available = await auth.FirstAdminAvailableAsync(configuration["Security:SetupToken"], ct) };

    /// <summary>İlk yönetici hesabını oluşturur (tek seferlik, kurulum anahtarı gerekir) ve oturum açar.</summary>
    [HttpPost("first-admin")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<AuthResult>> FirstAdmin(FirstAdminRequest request, CancellationToken ct)
    {
        var session = await auth.ClaimFirstAdminAsync(request, configuration["Security:SetupToken"], Ip, ct);
        SetRefreshCookie(session);
        return session.Result;
    }

    [HttpPost("refresh")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<AuthResult>> Refresh(CancellationToken ct)
    {
        if (!Request.Cookies.TryGetValue(RefreshCookie, out var token) || string.IsNullOrEmpty(token))
        {
            return Unauthorized(new ProblemDetails { Status = 401, Title = "Oturum bulunamadı.", Extensions = { ["code"] = "no_session" } });
        }

        var session = await auth.RefreshAsync(token, Ip, ct);
        SetRefreshCookie(session);
        return session.Result;
    }

    [HttpPost("logout")]
    [AllowAnonymous]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        Request.Cookies.TryGetValue(RefreshCookie, out var token);
        await auth.LogoutAsync(token, ct);
        Response.Cookies.Delete(RefreshCookie, CookieOptions(DateTimeOffset.UnixEpoch));
        return NoContent();
    }

    [HttpGet("me")]
    public Task<AuthUserDto> Me(CancellationToken ct) => auth.MeAsync(ct);

    [HttpPost("change-password")]
    public async Task<ActionResult<AuthResult>> ChangePassword(ChangePasswordRequest request, CancellationToken ct)
    {
        var session = await auth.ChangePasswordAsync(request, Ip, ct);
        SetRefreshCookie(session);
        return session.Result;
    }

    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();

    private void SetRefreshCookie(AuthSession session) =>
        Response.Cookies.Append(RefreshCookie, session.RefreshToken, CookieOptions(session.RefreshExpiresAt));

    private CookieOptions CookieOptions(DateTimeOffset expires) => new()
    {
        HttpOnly = true,
        Secure = Request.IsHttps,
        SameSite = SameSiteMode.Strict,
        Path = "/api/auth",
        Expires = expires,
        IsEssential = true,
    };
}
