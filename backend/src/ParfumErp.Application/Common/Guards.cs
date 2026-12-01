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

/// <summary>
/// Tek depo: işletmenin tüm stoğu (ürün, hammadde, ambalaj, mamul) tek merkez depoda tutulur. Satış, satın alma, üretim, iade ve
/// stok fişleri hep bu depoya işlenir; istemciden gelen depo seçimi dikkate alınmaz. 2.0 öncesi ek depolar "Tek depoya geçiş"
/// migration'ıyla merkez depoya birleştirilip pasife alınmıştır (geçmiş hareketleri silinmez).
/// </summary>
public sealed class WarehouseResolver(IAppDbContext db)
{
    private int? _central;

    /// <summary>Eski imza: istenen depo ve rol yok sayılır, her zaman merkez depo döner.</summary>
    public Task<int> ResolveAsync(int? requested, WarehouseRole role, CancellationToken ct) => CentralAsync(ct);

    public async Task<int> CentralAsync(CancellationToken ct)
    {
        if (_central is { } cached)
        {
            return cached;
        }

        _central = await db.Warehouses.Where(w => w.IsActive && !w.IsDeleted)
                       .OrderBy(w => w.Type != WarehouseType.Main).ThenBy(w => w.Id)
                       .Select(w => (int?)w.Id).FirstOrDefaultAsync(ct)
                   ?? throw new BusinessRuleException("Merkez depo bulunamadı. Program kurulumunu kontrol edin.");
        return _central.Value;
    }
}
