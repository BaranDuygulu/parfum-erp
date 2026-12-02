using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Domain.Common;

namespace ParfumErp.Infrastructure.Backups;

/// <summary>
/// Günlük otomatik yedek. Sunucu açıldıktan 5 dakika sonra (açılıştaki yoğunlukla çakışmasın; düşük donanımda yedek + doğrulama
/// disk ve işlemciyi birkaç dakika meşgul eder) ve ardından 15 dakikada bir, son otomatik yedeğin üzerinden
/// <see cref="BackupOptions.AutomaticIntervalHours"/> geçip geçmediğine bakar. Masaüstü uygulamasında sunucu yalnız program
/// açıkken çalıştığı için yedek "günün ilk açılışında" alınmış olur. Her otomatik yedek ardından geri yükleme testinden geçirilir.
/// </summary>
public sealed class BackupScheduler(IDatabaseBackupService backups, IOptions<BackupOptions> options, ILogger<BackupScheduler> logger)
    : BackgroundService
{
    private static readonly TimeSpan StartupDelay = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan CheckInterval = TimeSpan.FromMinutes(15);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!backups.IsEnabled || !options.Value.SchedulerEnabled)
        {
            return;
        }

        try
        {
            await Task.Delay(StartupDelay, stoppingToken);
            using var timer = new PeriodicTimer(CheckInterval);
            do
            {
                await RunOnceAsync(stoppingToken);
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Sunucu kapanıyor.
        }
    }

    private async Task RunOnceAsync(CancellationToken ct)
    {
        try
        {
            if (!await backups.IsAutomaticBackupDueAsync(ct))
            {
                return;
            }

            var backup = await backups.CreateAsync(BackupKind.Automatic, null, "Otomatik yedekleme", ct);
            var tested = await backups.VerifyAsync(backup.Id, ct);
            logger.LogInformation("Otomatik yedek alındı ve test edildi: {File} — {Result}", tested.FileName, tested.RestoreTest?.Message);
        }
        catch (BusinessRuleException ex) when (ex.Code == "backup_busy")
        {
            // Başka bir yedekleme işlemi sürüyor; bir sonraki kontrolde yeniden denenir.
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "Otomatik yedekleme başarısız oldu.");
            backups.RecordFailure("Otomatik yedekleme başarısız oldu: " + ex.Message);
        }
    }
}
