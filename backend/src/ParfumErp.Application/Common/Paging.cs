using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;

namespace ParfumErp.Application.Common;

public class PageQuery
{
    public const int MaxPageSize = 200;

    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 25;
    public string? Search { get; set; }
    public string? SortBy { get; set; }
    public bool Desc { get; set; }

    public int SafePage => Math.Max(1, Page);
    public int SafePageSize => Math.Clamp(PageSize, 1, MaxPageSize);
    public string? Term => string.IsNullOrWhiteSpace(Search) ? null : Search.Trim();
}

public sealed record PagedResult<T>(IReadOnlyList<T> Items, int TotalCount, int Page, int PageSize)
{
    public int TotalPages => PageSize == 0 ? 0 : (int)Math.Ceiling(TotalCount / (double)PageSize);
}

public static class QueryableExtensions
{
    public static async Task<PagedResult<T>> ToPagedAsync<T>(
        this IQueryable<T> query, PageQuery page, CancellationToken cancellationToken)
    {
        var total = await query.CountAsync(cancellationToken);
        var items = await query
            .Skip((page.SafePage - 1) * page.SafePageSize)
            .Take(page.SafePageSize)
            .ToListAsync(cancellationToken);
        return new PagedResult<T>(items, total, page.SafePage, page.SafePageSize);
    }

    /// <summary>
    /// İzin verilen sıralama anahtarlarına göre sıralar. İstemciden gelen alan adı doğrudan SQL'e gitmez;
    /// yalnızca sözlükte tanımlı ifadeler kullanılır.
    /// </summary>
    public static IQueryable<T> ApplySort<T>(
        this IQueryable<T> query,
        PageQuery page,
        IReadOnlyDictionary<string, Expression<Func<T, object?>>> sortMap,
        string defaultKey,
        bool defaultDesc = false)
    {
        var key = page.SortBy is not null && sortMap.ContainsKey(page.SortBy) ? page.SortBy : defaultKey;
        var desc = page.SortBy is not null && sortMap.ContainsKey(page.SortBy) ? page.Desc : defaultDesc;
        var expr = sortMap[key];
        return desc ? query.OrderByDescending(expr) : query.OrderBy(expr);
    }
}
