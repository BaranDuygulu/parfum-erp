using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Platform;
using ParfumErp.Infrastructure.Persistence;

namespace ParfumErp.Infrastructure.Services;

/// <summary>
/// Belge numarası: SQL Server MERGE + HOLDLOCK ile atomik artırım. Çağıranın transaction'ına katılır;
/// işlem geri alınırsa sayaç da geri alınır (numara boşluğu oluşmaz).
/// </summary>
public sealed class DocumentNumberService(AppDbContext db, BusinessClock clock) : IDocumentNumberService
{
    private const string Sql = """
        MERGE [NumberSequences] WITH (HOLDLOCK) AS t
        USING (SELECT {0} AS [Key]) AS s ON t.[Key] = s.[Key]
        WHEN MATCHED THEN UPDATE SET t.[LastValue] = t.[LastValue] + 1
        WHEN NOT MATCHED THEN INSERT ([Key], [LastValue]) VALUES (s.[Key], 1)
        OUTPUT inserted.[LastValue] AS [Value];
        """;

    public async Task<string> NextAsync(string prefix, CancellationToken cancellationToken = default)
    {
        var year = clock.Today.Year;
        var value = await NextRawAsync($"{prefix}-{year}", cancellationToken);
        return DocumentNumbers.Format(prefix, year, value);
    }

    public async Task<int> NextRawAsync(string key, CancellationToken cancellationToken = default)
    {
        var result = await db.Database.SqlQueryRaw<int>(Sql.Replace("{0}", "@key"),
                new Microsoft.Data.SqlClient.SqlParameter("@key", key))
            .ToListAsync(cancellationToken);
        return result.Single();
    }
}

/// <summary>PBKDF2 (ASP.NET Core Identity v3 formatı, HMAC-SHA512, 100.000 iterasyon). Düz metin şifre saklanmaz.</summary>
public sealed class PasswordHasherService : IPasswordHasher
{
    private readonly PasswordHasher<object> _hasher = new();
    private static readonly object Subject = new();

    public string Hash(string password) => _hasher.HashPassword(Subject, password);

    public bool Verify(string hash, string password) =>
        _hasher.VerifyHashedPassword(Subject, hash, password) is PasswordVerificationResult.Success
            or PasswordVerificationResult.SuccessRehashNeeded;
}

public sealed class AuditTrail(AppDbContext db, ICurrentUser currentUser, TimeProvider time) : IAuditTrail
{
    public void Record(string description, string? entityType = null, string? entityId = null, object? oldValues = null,
        object? newValues = null)
    {
        db.AuditLogs.Add(new AuditLog
        {
            CreatedAt = time.GetUtcNow().UtcDateTime,
            UserId = currentUser.UserId,
            UserName = currentUser.UserName,
            Action = AuditAction.Business,
            EntityType = entityType,
            EntityId = entityId,
            Description = description,
            OldValues = oldValues is null ? null : JsonSerializer.Serialize(oldValues),
            NewValues = newValues is null ? null : JsonSerializer.Serialize(newValues),
            IpAddress = currentUser.IpAddress,
        });
    }
}

/// <summary>Yüklenen dosyaları sunucu diskinde saklar (docker'da kalıcı birime bağlanır).</summary>
public sealed class LocalFileStorage(string rootPath) : IFileStorage
{
    private static readonly HashSet<string> AllowedExtensions = [".png", ".jpg", ".jpeg", ".webp", ".svg"];

    public async Task<string> SaveAsync(Stream content, string fileName, string folder, CancellationToken cancellationToken = default)
    {
        var ext = Path.GetExtension(fileName).ToLowerInvariant();
        if (!AllowedExtensions.Contains(ext))
        {
            throw new Domain.Common.BusinessRuleException("Yalnızca PNG, JPG, WEBP veya SVG görseller yüklenebilir.");
        }

        var safeFolder = string.Concat(folder.Where(char.IsAsciiLetterOrDigit));
        var dir = Path.Combine(rootPath, safeFolder);
        Directory.CreateDirectory(dir);
        var name = $"{Guid.NewGuid():N}{ext}";
        await using (var file = File.Create(Path.Combine(dir, name)))
        {
            await content.CopyToAsync(file, cancellationToken);
        }

        return $"/uploads/{safeFolder}/{name}";
    }

    public Task DeleteAsync(string url, CancellationToken cancellationToken = default)
    {
        if (!url.StartsWith("/uploads/", StringComparison.Ordinal))
        {
            return Task.CompletedTask;
        }

        var relative = url["/uploads/".Length..].Replace('/', Path.DirectorySeparatorChar);
        var full = Path.GetFullPath(Path.Combine(rootPath, relative));
        if (full.StartsWith(Path.GetFullPath(rootPath), StringComparison.OrdinalIgnoreCase) && File.Exists(full))
        {
            File.Delete(full);
        }

        return Task.CompletedTask;
    }
}
