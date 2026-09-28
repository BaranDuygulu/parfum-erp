using System.Reflection;
using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Settings;

namespace ParfumErp.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddSingleton<AppTimeProvider>();
        services.AddSingleton<TimeProvider>(sp => sp.GetRequiredService<AppTimeProvider>());
        services.AddSingleton<BusinessClock>();

        services.AddScoped<SettingsReader>();
        services.AddScoped<WarehouseResolver>();
        services.AddScoped<InventoryEngine>();
        services.AddScoped<AccountLedger>();
        services.AddScoped<CashLedger>();
        services.AddScoped<ReceivableAllocator>();
        services.AddScoped<Features.Sales.SaleComposer>();
        services.AddScoped<Features.Assistant.AssistantTools>();

        // Özellik servisleri: "...Service" ile biten tüm sınıflar kendi tipleriyle scoped kaydedilir.
        var assembly = Assembly.GetExecutingAssembly();
        foreach (var type in assembly.GetTypes().Where(t =>
                     t is { IsClass: true, IsAbstract: false, IsPublic: true } &&
                     t.Name.EndsWith("Service", StringComparison.Ordinal) &&
                     t.Namespace?.StartsWith("ParfumErp.Application.Features", StringComparison.Ordinal) == true))
        {
            services.AddScoped(type);
        }

        // Şifre politikası başka doğrulayıcıların içinde kullanılan yardımcıdır; string parametrelere bağlanmasın diye kaydedilmez.
        services.AddValidatorsFromAssembly(assembly, includeInternalTypes: true,
            filter: r => r.ValidatorType != typeof(Features.Auth.PasswordPolicyValidator));
        return services;
    }
}
