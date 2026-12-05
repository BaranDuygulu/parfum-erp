using System.Security.Claims;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using ParfumErp.Application.Features.Auth;

namespace ParfumErp.Api.Security;

public sealed class JwtOptions
{
    public const string Section = "Jwt";
    private const string InsecureDefault = "change-this";

    public string Secret { get; set; } = "";
    public string Issuer { get; set; } = "ParfumErp";
    public string Audience { get; set; } = "ParfumErp.Web";
    public int AccessTokenMinutes { get; set; } = 30;
    public int RefreshTokenDays { get; set; } = 14;

    public void Validate(bool isProduction)
    {
        if (string.IsNullOrWhiteSpace(Secret) || Secret.Length < 32)
        {
            throw new InvalidOperationException(
                "Jwt:Secret en az 32 karakter olmalı. .env dosyasına veya ortam değişkenine (Jwt__Secret) güçlü bir değer yazın.");
        }

        if (isProduction && Secret.StartsWith(InsecureDefault, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Üretimde varsayılan Jwt:Secret kullanılamaz.");
        }
    }

    public SymmetricSecurityKey SigningKey => new(Encoding.UTF8.GetBytes(Secret));
}

public sealed class TokenService(IOptions<JwtOptions> options, TimeProvider time) : ITokenService
{
    private readonly JwtOptions _options = options.Value;
    private readonly JsonWebTokenHandler _handler = new();

    public int RefreshTokenDays => _options.RefreshTokenDays;

    public (string Token, DateTime ExpiresAt) CreateAccessToken(TokenUser user)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var expires = now.AddMinutes(_options.AccessTokenMinutes);

        var claims = new List<Claim>
        {
            new(ClaimNames.UserId, user.Id.ToString()),
            new(ClaimNames.FullName, user.FullName),
            new("email", user.Email),
            new(ClaimNames.MustChangePassword, user.MustChangePassword ? "true" : "false"),
            new(ClaimNames.Client, user.Client),
        };
        if (user.SessionId is { } sid)
        {
            claims.Add(new Claim(ClaimNames.SessionId, sid.ToString()));
        }

        claims.AddRange(user.Roles.Select(r => new Claim("role", r)));
        claims.AddRange(user.Permissions.Select(p => new Claim(ClaimNames.Permission, p)));

        var token = _handler.CreateToken(new SecurityTokenDescriptor
        {
            Subject = new ClaimsIdentity(claims),
            Issuer = _options.Issuer,
            Audience = _options.Audience,
            IssuedAt = now,
            NotBefore = now,
            Expires = expires,
            SigningCredentials = new SigningCredentials(_options.SigningKey, SecurityAlgorithms.HmacSha256),
        });

        return (token, expires);
    }
}
