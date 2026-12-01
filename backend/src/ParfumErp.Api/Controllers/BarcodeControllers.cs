using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Features.Catalog;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>Barkod içe aktarma sihirbazı: dosya okuma → doğrulama (kuru çalıştırma) → toplu kayıt.</summary>
[ApiController]
[Route("api/barcodes/import")]
[HasPermission(P.ProductsManage)]
public sealed class BarcodeImportController(BarcodeImportService import) : ControllerBase
{
    [HttpPost("parse")]
    [RequestSizeLimit(20 * 1024 * 1024)]
    public ActionResult<ParsedFileDto> Parse(IFormFile file)
    {
        using var stream = file.OpenReadStream();
        return import.Parse(stream, file.FileName);
    }

    [HttpPost("validate")]
    public Task<ImportValidateResult> Validate(ImportValidateRequest request, CancellationToken ct) => import.ValidateAsync(request, ct);

    [HttpPost("commit")]
    public Task<ImportCommitResult> Commit(ImportCommitRequest request, CancellationToken ct) => import.CommitAsync(request, ct);
}

/// <summary>Etiket şablonları, yazıcı ayarı ve baskı kaydı.</summary>
[ApiController]
[Route("api/labels")]
[HasPermission(P.ProductsView)]
public sealed class LabelsController(LabelService labels) : ControllerBase
{
    [HttpGet("config")]
    public Task<LabelConfig> Get(CancellationToken ct) => labels.GetAsync(ct);

    [HttpPut("config"), HasPermission(P.ProductsManage)]
    public Task<LabelConfig> Save(LabelConfig input, CancellationToken ct) => labels.SaveAsync(input, ct);

    [HttpPost("print-log")]
    public async Task<IActionResult> Log(LabelPrintLog log, CancellationToken ct)
    {
        await labels.LogAsync(log, ct);
        return NoContent();
    }
}
