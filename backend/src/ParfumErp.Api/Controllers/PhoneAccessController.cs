using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

/// <summary>
/// Telefon erişimi: masaüstü kurulumunun ayarladığı güvenli adres (Tailscale "serve" adresi, Portal:PublicUrl). Aracıya gönderilecek
/// "telefona yükle" bağlantısı bu adresten üretilir. Adres yoksa boş döner (tünel kurulmamış).
/// </summary>
[ApiController]
[Route("api/system/phone-access")]
[HasPermission(P.IntermediariesManage)]
public sealed class PhoneAccessController(IConfiguration configuration) : ControllerBase
{
    [HttpGet]
    public ActionResult<object> Get()
    {
        var url = configuration["Portal:PublicUrl"];
        return new { url = string.IsNullOrWhiteSpace(url) ? null : url.TrimEnd('/') };
    }
}
