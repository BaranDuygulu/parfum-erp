using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using ParfumErp.Application.Abstractions;
using ParfumErp.Domain.Common;

namespace ParfumErp.Infrastructure.Persistence.Interceptors;

/// <summary>
/// CreatedAt/UpdatedAt/CreatedById/UpdatedById alanlarını doldurur ve ISoftDelete kayıtlarının fiziksel
/// silinmesini engelleyip "silindi" olarak işaretler.
/// </summary>
public sealed class EntityStampInterceptor(ICurrentUser currentUser, TimeProvider time) : SaveChangesInterceptor
{
    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        Stamp(eventData.Context);
        return base.SavingChanges(eventData, result);
    }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
        InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        Stamp(eventData.Context);
        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    private void Stamp(DbContext? context)
    {
        if (context is null)
        {
            return;
        }

        var now = time.GetUtcNow().UtcDateTime;
        var userId = currentUser.UserId;

        foreach (var entry in context.ChangeTracker.Entries())
        {
            if (entry.State == EntityState.Deleted && entry.Entity is ISoftDelete soft)
            {
                entry.State = EntityState.Modified;
                soft.IsDeleted = true;
                soft.DeletedAt = now;
                soft.DeletedById = userId;
            }

            if (entry.Entity is not BaseEntity entity)
            {
                continue;
            }

            switch (entry.State)
            {
                case EntityState.Added:
                    if (entity.CreatedAt == default)
                    {
                        entity.CreatedAt = now;
                    }

                    entity.CreatedById ??= userId;
                    break;
                case EntityState.Modified:
                    entity.UpdatedAt = now;
                    entity.UpdatedById = userId;
                    break;
            }
        }
    }
}
