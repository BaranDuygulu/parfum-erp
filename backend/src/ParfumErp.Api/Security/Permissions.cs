using Microsoft.AspNetCore.Authorization;

namespace ParfumErp.Api.Security;

public sealed record PermissionRequirement(string[] AnyOf) : IAuthorizationRequirement;

/// <summary>
/// Uç noktayı bir veya birden fazla yetkiye bağlar: <c>[HasPermission(Permissions.ProductsManage)]</c>.
/// Birden çok yetki verilirse herhangi biri yeterlidir.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true)]
public sealed class HasPermissionAttribute(params string[] permissions) : AuthorizeAttribute, IAuthorizationRequirementData
{
    public IEnumerable<IAuthorizationRequirement> GetRequirements() => [new PermissionRequirement(permissions)];
}

public sealed class PermissionHandler : AuthorizationHandler<PermissionRequirement>
{
    protected override Task HandleRequirementAsync(AuthorizationHandlerContext context, PermissionRequirement requirement)
    {
        if (requirement.AnyOf.Any(p => context.User.HasClaim(ClaimNames.Permission, p)))
        {
            context.Succeed(requirement);
        }

        return Task.CompletedTask;
    }
}

/// <summary>
/// Şifre değiştirmesi zorunlu kullanıcı (ilk giriş / demo hesabı) şifresini değiştirene kadar yalnızca
/// oturum uç noktalarına erişebilir.
/// </summary>
public sealed class PasswordChangeGateMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context)
    {
        if (context.User.Identity?.IsAuthenticated == true &&
            context.User.HasClaim(ClaimNames.MustChangePassword, "true") &&
            context.Request.Path.StartsWithSegments("/api") &&
            !context.Request.Path.StartsWithSegments("/api/auth"))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new
            {
                title = "Devam etmeden önce şifrenizi değiştirmeniz gerekiyor.",
                status = 403,
                code = "password_change_required",
            });
            return;
        }

        await next(context);
    }
}
