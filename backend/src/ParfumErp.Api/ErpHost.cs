using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.IdentityModel.Tokens;
using ParfumErp.Api.Infrastructure;
using ParfumErp.Api.Security;
using ParfumErp.Api.Seeding;
using ParfumErp.Application;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Features.Auth;
using ParfumErp.Infrastructure;
using ParfumErp.Infrastructure.Persistence;
using Scalar.AspNetCore;

namespace ParfumErp.Api;

/// <summary>Sunucuyu barındıran uygulamanın (web API ya da masaüstü uygulaması) verebileceği seçenekler.</summary>
public sealed class ErpHostOptions
{
    public string[] Args { get; init; } = [];

    /// <summary>Depo kökündeki .env dosyası yüklensin mi (masaüstü uygulamasında kapalı).</summary>
    public bool LoadDotEnv { get; init; } = true;

    public string? ContentRootPath { get; init; }
    public string? EnvironmentName { get; init; }

    /// <summary>Ortam değişkenlerinden önceliklidir (masaüstü uygulaması tüm ayarları buradan verir).</summary>
    public IReadOnlyDictionary<string, string?>? Configuration { get; init; }

    /// <summary>Dinlenecek adresler (ör. yalnız bu bilgisayar: http://127.0.0.1:5095).</summary>
    public string? Urls { get; init; }

    public Action<ILoggingBuilder>? ConfigureLogging { get; init; }
}

/// <summary>
/// Parfüm ERP sunucusunun kurulumu: servisler, güvenlik, istek hattı ve ön yüz dosyaları. Hem web API (Program.cs)
/// hem Windows masaüstü uygulaması bu sınıfla aynı sunucuyu ayağa kaldırır.
/// </summary>
public static class ErpHost
{
    public static WebApplication Build(ErpHostOptions options)
    {
        var envFile = options.LoadDotEnv ? DotEnv.Load(Directory.GetCurrentDirectory()) : null;

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = options.Args,
            ContentRootPath = options.ContentRootPath,
            EnvironmentName = options.EnvironmentName,
        });

        if (options.Configuration is { Count: > 0 })
        {
            builder.Configuration.AddInMemoryCollection(options.Configuration);
        }

        if (options.Urls is { Length: > 0 })
        {
            builder.WebHost.UseUrls(options.Urls);
        }

        options.ConfigureLogging?.Invoke(builder.Logging);

        var uploadsRoot = builder.Configuration["Storage:UploadsPath"] is { Length: > 0 } configuredUploads
            ? configuredUploads
            : Path.Combine(builder.Environment.ContentRootPath, "uploads");
        Directory.CreateDirectory(uploadsRoot);

        // --- Uygulama katmanları ---
        builder.Services.AddApplication();
        builder.Services.AddInfrastructure(builder.Configuration, uploadsRoot);
        builder.Services.AddHttpContextAccessor();
        builder.Services.AddScoped<ICurrentUser, CurrentUser>();
        builder.Services.AddScoped<DatabaseInitializer>();
        builder.Services.AddScoped<DemoDataSeeder>();

        // --- Kimlik doğrulama (JWT) ---
        builder.Services.AddOptions<JwtOptions>().Bind(builder.Configuration.GetSection(JwtOptions.Section));
        var jwt = builder.Configuration.GetSection(JwtOptions.Section).Get<JwtOptions>() ?? new JwtOptions();
        jwt.Validate(builder.Environment.IsProduction());
        builder.Services.AddSingleton<ITokenService, TokenService>();

        builder.Services
            .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(o =>
            {
                o.MapInboundClaims = false;
                o.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = jwt.Issuer,
                    ValidateAudience = true,
                    ValidAudience = jwt.Audience,
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = jwt.SigningKey,
                    ValidateLifetime = true,
                    ClockSkew = TimeSpan.FromSeconds(30),
                    NameClaimType = ClaimNames.FullName,
                    RoleClaimType = "role",
                };
            });

        builder.Services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
        builder.Services.AddSingleton<IAuthorizationHandler, PermissionHandler>();

        // --- MVC / JSON --- (controller'lar bu derlemede; sunucuyu başka bir uygulama barındırsa da bulunur)
        builder.Services
            .AddControllers(o => o.Filters.Add<ValidationFilter>())
            .AddApplicationPart(typeof(ErpHost).Assembly)
            .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()))
            .ConfigureApiBehaviorOptions(o => o.InvalidModelStateResponseFactory = InvalidModelStateResponse.Create);

        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
        builder.Services.AddOpenApi();

        // --- CORS (geliştirmede Vite 5173; üretimde ön yüz aynı origin'den sunulur) ---
        var origins = (builder.Configuration["Cors:Origins"] ?? "http://localhost:5173")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

        // --- Giriş denemelerine hız sınırı (kaba kuvvet koruması) ---
        // Varsayılan: IP başına dakikada 20 giriş denemesi (yalnız otomatik testler daha yüksek değer verir).
        var authAttemptsPerMinute = Math.Max(1, builder.Configuration.GetValue("Security:AuthAttemptsPerMinute", 20));
        builder.Services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "anon",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = authAttemptsPerMinute, Window = TimeSpan.FromMinutes(1) }));
            o.OnRejected = async (ctx, ct) =>
            {
                ctx.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
                await ctx.HttpContext.Response.WriteAsJsonAsync(new ProblemDetails
                {
                    Status = 429,
                    Title = "Çok fazla deneme yapıldı. Lütfen bir dakika sonra tekrar deneyin.",
                }, ct);
            };
        });

        builder.Services.Configure<ForwardedHeadersOptions>(o =>
        {
            o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            o.KnownIPNetworks.Clear();
            o.KnownProxies.Clear();
        });

        var app = builder.Build();

        if (envFile is not null)
        {
            app.Logger.LogInformation("Ortam değişkenleri yüklendi: {EnvFile}", envFile);
        }

        app.UseForwardedHeaders();
        app.UseExceptionHandler();
        app.UseMiddleware<BackupMaintenanceMiddleware>();

        if (app.Environment.IsDevelopment())
        {
            app.MapOpenApi().AllowAnonymous();
            app.MapScalarApiReference("/docs", o => o.WithTitle("Parfüm ERP API")).AllowAnonymous();
        }

        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new PhysicalFileProvider(uploadsRoot),
            RequestPath = "/uploads",
            // Yüklenen dosyalar tarayıcıda içerik türü tahminiyle çalıştırılmasın.
            OnPrepareResponse = ctx => ctx.Context.Response.Headers["X-Content-Type-Options"] = "nosniff",
        });

        // Ön yüz derlemesi wwwroot'taysa (Docker imajı / masaüstü uygulaması) API onu da sunar.
        var webRoot = app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");
        var serveSpa = File.Exists(Path.Combine(webRoot, "index.html"));
        if (serveSpa)
        {
            app.UseDefaultFiles();
            app.UseStaticFiles(new StaticFileOptions
            {
                // /assets altındaki dosya adları içerik özetini taşır (Vite): kalıcı önbelleğe alınır, her açılışta yeniden indirilmez ve
                // tarayıcının derlenmiş kod önbelleği kullanılabilir. index.html her seferinde doğrulanır (yeni sürüm hemen gelir).
                OnPrepareResponse = ctx =>
                {
                    var path = ctx.Context.Request.Path;
                    ctx.Context.Response.Headers.CacheControl = path.StartsWithSegments("/assets")
                        ? "public, max-age=31536000, immutable"
                        : "no-cache";
                },
            });
        }

        app.UseCors();
        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseMiddleware<PasswordChangeGateMiddleware>();
        app.UseAuthorization();

        app.MapControllers();
        app.MapGet("/health", async (AppDbContext db, CancellationToken ct) =>
            await db.Database.CanConnectAsync(ct)
                ? Results.Ok(new { status = "ok", app = "ParfumERP" })
                : Results.Problem("Veritabanına ulaşılamıyor.", statusCode: 503)).AllowAnonymous();

        if (serveSpa)
        {
            // Bilinmeyen API adresi ön yüz sayfası değil 404 döndürsün.
            app.Map("/api/{**rest}", () => Results.Problem("İstenen adres bulunamadı.", statusCode: StatusCodes.Status404NotFound))
                .AllowAnonymous();
            app.MapFallbackToFile("index.html", new StaticFileOptions
            {
                OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache",
            }).AllowAnonymous();
        }

        return app;
    }

    /// <summary>Migration + kurulum verisi + (açık ve veritabanı boşsa) demo işletme geçmişi.</summary>
    public static async Task InitializeDatabaseAsync(WebApplication app, CancellationToken ct)
    {
        using var scope = app.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<DatabaseInitializer>().InitializeAsync(ct);
    }
}
