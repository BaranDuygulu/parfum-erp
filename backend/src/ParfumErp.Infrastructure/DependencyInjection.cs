using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Features.Assistant;
using ParfumErp.Application.Features.Backups;
using ParfumErp.Infrastructure.Assistant;
using ParfumErp.Infrastructure.Backups;
using ParfumErp.Infrastructure.Integrations;
using ParfumErp.Infrastructure.Persistence;
using ParfumErp.Infrastructure.Persistence.Interceptors;
using ParfumErp.Infrastructure.Reporting;
using ParfumErp.Infrastructure.Services;
using ParfumErp.Application.Features.Reports;

namespace ParfumErp.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration,
        string uploadsRoot)
    {
        var connectionString = configuration.GetConnectionString("Default")
                               ?? throw new InvalidOperationException(
                                   "ConnectionStrings:Default tanımlı değil. .env dosyasını veya ortam değişkenlerini kontrol edin.");
        var strictQueries = configuration.GetValue("Database:StrictQueries", false);

        services.AddScoped<EntityStampInterceptor>();
        services.AddScoped<AuditLogInterceptor>();

        services.AddDbContext<AppDbContext>((sp, options) =>
        {
            options.UseSqlServer(connectionString, sql =>
            {
                sql.EnableRetryOnFailure(3);
                sql.CommandTimeout(60);
                sql.UseQuerySplittingBehavior(QuerySplittingBehavior.SplitQuery);
            });
            options.AddInterceptors(
                sp.GetRequiredService<EntityStampInterceptor>(),
                sp.GetRequiredService<AuditLogInterceptor>());

            // Testlerde (Database:StrictQueries=true) belirsiz sonuç verebilecek sorgular uyarı değil hata olur.
            if (strictQueries)
            {
                options.ConfigureWarnings(w => w.Throw(CoreEventId.FirstWithoutOrderByAndFilterWarning,
                    CoreEventId.RowLimitingOperationWithoutOrderByWarning));
            }
        });
        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<AppDbContext>());

        services.AddScoped<IDocumentNumberService, DocumentNumberService>();
        services.AddSingleton<IPasswordHasher, PasswordHasherService>();
        services.AddScoped<IAuditTrail, AuditTrail>();
        services.AddSingleton<IFileStorage>(_ => new LocalFileStorage(uploadsRoot));

        // Entegrasyonlar. e-Fatura entegratörü seçilmedi → belge göndermeyen varsayılan (yalnız taslak hazırlanır).
        services.AddScoped<IEDocumentProvider, NotConfiguredEDocumentProvider>();
        // e-posta ve kargo: demo (sandbox) sağlayıcılar.
        services.AddScoped<IEmailProvider, DemoEmailProvider>();
        services.AddScoped<IShippingProvider, DemoShippingProvider>();
        // Kart POS: cihaz/banka seçilmedi → çekim yapmayan varsayılan; kasada manuel onay modu kullanılır.
        services.AddScoped<ICardPaymentTerminal, NotConfiguredCardTerminal>();

        services.AddSingleton<IReportExporter, ReportExporter>();
        services.AddSingleton<ITabularFileReader, TabularFileReader>();

        // Yedekleme: güncelleme öncesi zorunlu yedek, elle yedek/geri yükleme, günlük otomatik yedek + geri yükleme testi.
        services.Configure<BackupOptions>(configuration.GetSection(BackupOptions.Section));
        services.AddSingleton<SqlServerBackupService>();
        services.AddSingleton<IDatabaseBackupService>(sp => sp.GetRequiredService<SqlServerBackupService>());
        services.AddHostedService<BackupScheduler>();

        // AI asistanı: dil modeli opsiyoneldir (Ai__Provider=Anthropic). Yoksa kural tabanlı motor çalışır.
        services.AddScoped<IAssistantLanguageModel, ClaudeAssistantModel>();
        return services;
    }
}
