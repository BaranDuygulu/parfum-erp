using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;

namespace ParfumErp.Application.Common;

public static class CurrentUserExtensions
{
    /// <summary>Kullanıcı maliyet/kâr görebilir mi? (Kasiyer göremez.)</summary>
    public static bool CanSeeCosts(this ICurrentUser user) => user.HasPermission(Permissions.CostsView);

    /// <summary>Verilen yetkilerden en az biri yoksa işlemi reddeder.</summary>
    public static void Require(this ICurrentUser user, params string[] anyOf)
    {
        if (!anyOf.Any(user.HasPermission))
        {
            throw new ForbiddenException();
        }
    }

    /// <summary>Maliyet alanını yetkisiz kullanıcı için gizler.</summary>
    public static decimal? Cost(this ICurrentUser user, decimal value) => user.CanSeeCosts() ? value : null;

    public static decimal? Cost(this ICurrentUser user, decimal? value) => user.CanSeeCosts() ? value : null;
}

public enum WarehouseRole
{
    Pos,
    Wholesale,
    ProductionSource,
    ProductionTarget,
    Purchasing,
}

/// <summary>İşlem türüne göre varsayılan depoyu ayarlardan bulur; ayar yoksa ilk ana depo.</summary>
public sealed class WarehouseResolver(IAppDbContext db, SettingsReader settings)
{
    public async Task<int> ResolveAsync(int? requested, WarehouseRole role, CancellationToken ct)
    {
        if (requested is { } id)
        {
            var ok = await db.Warehouses.AnyAsync(w => w.Id == id && w.IsActive, ct);
            return ok ? id : throw new BusinessRuleException("Seçilen depo bulunamadı veya pasif.");
        }

        var key = role switch
        {
            WarehouseRole.Pos => SettingKeys.PosWarehouseId,
            WarehouseRole.Wholesale => SettingKeys.WholesaleWarehouseId,
            WarehouseRole.ProductionSource => SettingKeys.ProductionSourceWarehouseId,
            WarehouseRole.ProductionTarget => SettingKeys.ProductionTargetWarehouseId,
            _ => SettingKeys.PurchasingWarehouseId,
        };

        var configured = await settings.GetIntAsync(key, ct);
        if (configured is not null && await db.Warehouses.AnyAsync(w => w.Id == configured && w.IsActive, ct))
        {
            return configured.Value;
        }

        return await db.Warehouses.Where(w => w.IsActive)
                   .OrderBy(w => w.Type != WarehouseType.Main).ThenBy(w => w.Id)
                   .Select(w => (int?)w.Id).FirstOrDefaultAsync(ct)
               ?? throw new BusinessRuleException("Tanımlı bir depo yok. Önce Stok > Depolar'dan depo ekleyin.");
    }
}
