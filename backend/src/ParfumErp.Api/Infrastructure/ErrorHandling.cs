using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Domain.Common;

namespace ParfumErp.Api.Infrastructure;

/// <summary>
/// Tüm hataları kullanıcı dostu Türkçe mesajlara çevirir. Teknik ayrıntı (stack trace, SQL hatası)
/// yalnızca loglara yazılır; istemciye takip numarası (traceId) döner.
/// </summary>
public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger, IHostEnvironment env) : IExceptionHandler
{
    public const string GenericMessage = "İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin.";

    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        var traceId = context.TraceIdentifier;
        var (status, title, code, extras) = Map(exception);

        if (status >= 500)
        {
            logger.LogError(exception, "Beklenmeyen hata {TraceId} {Path}", traceId, context.Request.Path);
        }
        else
        {
            logger.LogInformation("İş kuralı / istemci hatası {Status} {Code}: {Message}", status, code, exception.Message);
        }

        var problem = new ProblemDetails
        {
            Status = status,
            Title = title,
            Extensions =
            {
                ["code"] = code,
                ["traceId"] = traceId,
            },
        };
        foreach (var (key, value) in extras)
        {
            problem.Extensions[key] = value;
        }

        if (env.IsDevelopment() && status >= 500)
        {
            problem.Detail = exception.Message;
        }

        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(problem, ct);
        return true;
    }

    private static (int Status, string Title, string Code, Dictionary<string, object?> Extras) Map(Exception exception) =>
        exception switch
        {
            InsufficientStockException e => (409, e.Message, e.Code,
                new Dictionary<string, object?> { ["shortages"] = e.Shortages }),
            BusinessRuleException e => (400, e.Message, e.Code, []),
            ValidationException e => (400, e.Errors.FirstOrDefault()?.ErrorMessage ?? "Girilen bilgiler geçersiz.",
                "validation", new Dictionary<string, object?>
                {
                    ["errors"] = e.Errors
                        .GroupBy(x => ToCamel(x.PropertyName))
                        .ToDictionary(g => g.Key, g => g.Select(x => x.ErrorMessage).Distinct().ToArray()),
                }),
            NotFoundException e => (404, e.Message, "not_found", []),
            ForbiddenException e => (403, e.Message, "forbidden", []),
            DbUpdateConcurrencyException => (409,
                "Kayıt aynı anda başka bir işlemle değişti. Lütfen sayfayı yenileyip tekrar deneyin.", "concurrency", []),
            DbUpdateException { InnerException: SqlException { Number: 2601 or 2627 } } => (409,
                "Bu değer başka bir kayıtta zaten kullanılıyor (tekrarlanan SKU, barkod, kod veya e-posta).", "duplicate", []),
            DbUpdateException { InnerException: SqlException { Number: 2628 or 8152 } } => (400,
                "Girilen metinlerden biri izin verilen uzunluğu aşıyor. Lütfen kısaltıp tekrar deneyin.", "too_long", []),
            DbUpdateException { InnerException: SqlException { Number: 547 } } => (409,
                "Bu kayıt başka kayıtlarla ilişkili olduğu için işlem yapılamadı.", "constraint", []),
            BadHttpRequestException => (400, "İstek okunamadı. Girilen bilgileri kontrol edin.", "bad_request", []),
            OperationCanceledException => (499, "İstek iptal edildi.", "cancelled", []),
            _ => (500, GenericMessage, "server_error", []),
        };

    private static string ToCamel(string name) =>
        string.IsNullOrEmpty(name) ? name : string.Join('.', name.Split('.').Select(p => char.ToLowerInvariant(p[0]) + p[1..]));
}

/// <summary>Eylem parametrelerini FluentValidation doğrulayıcılarıyla kontrol eder.</summary>
public sealed class ValidationFilter(IServiceProvider services) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        foreach (var argument in context.ActionArguments.Values)
        {
            // Yalnızca istek gövdesi / sorgu modelleri doğrulanır; string, sayı, tarih gibi basit parametreler değil.
            if (argument is null || argument is string || argument.GetType().IsPrimitive || argument.GetType().IsValueType)
            {
                continue;
            }

            var validatorType = typeof(IValidator<>).MakeGenericType(argument.GetType());
            if (services.GetService(validatorType) is not IValidator validator)
            {
                continue;
            }

            var result = await validator.ValidateAsync(new ValidationContext<object>(argument), context.HttpContext.RequestAborted);
            if (!result.IsValid)
            {
                throw new ValidationException(result.Errors);
            }
        }

        await next();
    }
}

/// <summary>Model bağlama hatalarını (yanlış JSON tipi vb.) aynı Türkçe biçime çevirir.</summary>
public static class InvalidModelStateResponse
{
    public static IActionResult Create(ActionContext context)
    {
        var errors = context.ModelState
            .Where(kv => kv.Value?.Errors.Count > 0)
            .ToDictionary(kv => kv.Key, kv => kv.Value!.Errors.Select(_ => "Değer geçersiz veya eksik.").Distinct().ToArray());
        var problem = new ProblemDetails
        {
            Status = 400,
            Title = "Girilen bilgiler geçersiz. Lütfen alanları kontrol edin.",
            Extensions = { ["code"] = "validation", ["errors"] = errors, ["traceId"] = context.HttpContext.TraceIdentifier },
        };
        return new BadRequestObjectResult(problem);
    }
}
