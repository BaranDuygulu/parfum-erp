using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Features.Settings;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>İlk kurulum sihirbazı (yalnız yönetici).</summary>
[ApiController]
[Route("api/setup")]
[HasPermission(P.SettingsManage)]
public sealed class SetupController(SetupService setup) : ControllerBase
{
    [HttpGet]
    public Task<SetupStatusDto> Status(CancellationToken ct) => setup.StatusAsync(ct);

    [HttpPut("company")]
    public Task<SetupStatusDto> Company(SetupCompanyInput input, CancellationToken ct) => setup.SaveCompanyAsync(input, ct);

    [HttpPut("warehouse")]
    public Task<SetupStatusDto> Warehouse(SetupWarehouseInput input, CancellationToken ct) => setup.SaveWarehouseAsync(input, ct);

    [HttpPost("complete")]
    public Task<SetupStatusDto> Complete(CancellationToken ct) => setup.CompleteAsync(ct);
}
