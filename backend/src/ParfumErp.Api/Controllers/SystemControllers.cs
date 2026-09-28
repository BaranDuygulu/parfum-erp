using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Assistant;
using ParfumErp.Application.Features.Dashboard;
using ParfumErp.Application.Features.Reports;
using ParfumErp.Application.Features.Search;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Application.Features.Users;
using ParfumErp.Domain.Identity;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

[ApiController]
[Route("api/dashboard")]
[HasPermission(P.DashboardView)]
public sealed class DashboardController(DashboardService dashboard, AlertService alerts) : ControllerBase
{
    [HttpGet]
    public Task<DashboardDto> Get([FromQuery] DashboardQuery query, CancellationToken ct) => dashboard.GetAsync(query, ct);

    /// <summary>Akıllı uyarılar (gerçek verilerden; tahminler işaretli).</summary>
    [HttpGet("alerts")]
    public Task<IReadOnlyList<AlertDto>> Alerts(CancellationToken ct) => alerts.GetAsync(ct);
}

[ApiController]
[Route("api/reports")]
[HasPermission(P.ReportsView, P.ReportsFinancial)]
public sealed class ReportsController(ReportService reports, IReportExporter exporter, SettingsReader settings) : ControllerBase
{
    [HttpGet]
    public IReadOnlyList<ReportDefinitionDto> List() => reports.List();

    [HttpGet("{key}")]
    public Task<ReportTable> Run(string key, [FromQuery] ReportQuery query, CancellationToken ct) => reports.RunAsync(key, query, ct);

    /// <summary>Raporu Excel (xlsx) veya PDF olarak indirir.</summary>
    [HttpGet("{key}/export")]
    public async Task<IActionResult> Export(string key, [FromQuery] ReportQuery query, [FromQuery] string format, CancellationToken ct)
    {
        var table = await reports.RunAsync(key, query, ct);
        var company = await settings.GetAsync(SettingKeys.CompanyName, ct) ?? "Parfüm ERP";
        var stamp = DateTime.UtcNow.ToString("yyyyMMdd-HHmm");
        return format?.ToLowerInvariant() switch
        {
            "pdf" => File(exporter.ToPdf(table, company), "application/pdf", $"{key}-{stamp}.pdf"),
            _ => File(exporter.ToExcel(table, company), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"{key}-{stamp}.xlsx"),
        };
    }
}

[ApiController]
[Route("api/search")]
public sealed class SearchController(SearchService search) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<SearchGroupDto>> Search([FromQuery] string? q, CancellationToken ct) => search.SearchAsync(q, ct);
}

[ApiController]
[Route("api/assistant")]
[HasPermission(P.AssistantUse)]
public sealed class AssistantController(AssistantService assistant, IEnumerable<IAssistantLanguageModel> models) : ControllerBase
{
    [HttpPost("ask")]
    public Task<AssistantAnswer> Ask(AssistantRequest request, CancellationToken ct) => assistant.AskAsync(request, ct);

    [HttpGet("info")]
    public ActionResult<object> Info()
    {
        var model = models.FirstOrDefault(m => m.IsConfigured);
        return new
        {
            engine = model?.Name ?? "Kural tabanlı",
            languageModelConfigured = model is not null,
            examples = AssistantService.ExampleQuestions,
        };
    }
}

[ApiController]
[Route("api/settings")]
public sealed class SettingsController(SettingsService settings) : ControllerBase
{
    /// <summary>Tüm oturum açmış kullanıcılar için: firma adı, logo, KDV oranları, POS ayarları.</summary>
    [HttpGet("public")]
    public Task<PublicSettingsDto> Public(CancellationToken ct) => settings.GetPublicAsync(ct);

    [HttpGet, HasPermission(P.SettingsManage)]
    public Task<SystemSettingsDto> Get(CancellationToken ct) => settings.GetAsync(ct);

    [HttpPut, HasPermission(P.SettingsManage)]
    public Task<SystemSettingsDto> Update(SystemSettingsDto input, CancellationToken ct) => settings.UpdateAsync(input, ct);

    [HttpPost("logo"), HasPermission(P.SettingsManage)]
    [RequestSizeLimit(2 * 1024 * 1024)]
    public async Task<ActionResult<object>> Logo(IFormFile file, CancellationToken ct)
    {
        await using var stream = file.OpenReadStream();
        return new { url = await settings.UploadLogoAsync(stream, file.FileName, ct) };
    }

    [HttpGet("integration-logs"), HasPermission(P.SettingsManage)]
    public Task<IReadOnlyList<IntegrationLogDto>> IntegrationLogs([FromQuery] int take, CancellationToken ct) =>
        settings.IntegrationLogsAsync(take == 0 ? 100 : take, ct);
}

[ApiController]
[Route("api/users")]
[HasPermission(P.UsersManage)]
public sealed class UsersController(UserService users) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<UserDto>> List(CancellationToken ct) => users.ListAsync(ct);

    [HttpPost]
    public Task<UserDto> Create(UserInput input, CancellationToken ct) => users.SaveAsync(null, input, ct);

    [HttpPut("{id:int}")]
    public Task<UserDto> Update(int id, UserInput input, CancellationToken ct) => users.SaveAsync(id, input, ct);

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await users.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpPost("{id:int}/reset-password")]
    public async Task<IActionResult> ResetPassword(int id, ResetPasswordInput input, CancellationToken ct)
    {
        await users.ResetPasswordAsync(id, input, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/roles")]
[HasPermission(P.UsersManage)]
public sealed class RolesController(UserService users) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<RoleDto>> List(CancellationToken ct) => users.ListRolesAsync(ct);

    [HttpGet("permissions")]
    public IReadOnlyList<PermissionGroupDto> Permissions() => users.PermissionCatalog();

    [HttpPost]
    public Task<RoleDto> Create(RoleInput input, CancellationToken ct) => users.SaveRoleAsync(null, input, ct);

    [HttpPut("{id:int}")]
    public Task<RoleDto> Update(int id, RoleInput input, CancellationToken ct) => users.SaveRoleAsync(id, input, ct);

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await users.DeleteRoleAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/audit-logs")]
[HasPermission(P.AuditView)]
public sealed class AuditLogsController(UserService users) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<AuditLogDto>> List([FromQuery] AuditQuery query, CancellationToken ct) => users.AuditAsync(query, ct);
}
