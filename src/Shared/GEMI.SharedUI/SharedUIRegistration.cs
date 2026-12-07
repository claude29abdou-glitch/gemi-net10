using GEMI.SharedUI.Components;
using GEMI.SharedUI.Localization;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.SharedUI;

public static class SharedUIRegistration
{
    public static IServiceCollection AddSharedUI(this IServiceCollection services)
    {
        services.AddSingleton<Translator>();
        services.AddScoped<LanguageState>();
        services.AddScoped<ConfirmService>();
        return services;
    }
}
