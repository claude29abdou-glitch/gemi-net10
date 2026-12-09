using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Events;
using GEMI.SharedKernel.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace GEMI.SharedKernel;

public static class SharedKernelRegistration
{
    public static IServiceCollection AddSharedKernel(this IServiceCollection services)
    {
        services.AddSingleton<DatabaseEngine>();
        services.AddScoped<DbSession>();
        services.AddScoped<IDbSession>(sp => sp.GetRequiredService<DbSession>());
        services.AddScoped<CurrentUserAccessor>();
        services.AddScoped<ICurrentUser>(sp => sp.GetRequiredService<CurrentUserAccessor>());
        services.AddScoped<IDispatcher, Dispatcher>();
        services.AddSingleton<IDataChangeNotifier, DataChangeNotifier>();
        services.AddSingleton<DatabaseMigrator>();
        return services;
    }

    /// <summary>Enregistre tous les handlers et validateurs CQRS d'un assembly de module.</summary>
    public static IServiceCollection AddHandlersFrom(this IServiceCollection services, System.Reflection.Assembly assembly)
    {
        var openTypes = new[] { typeof(ICommandHandler<,>), typeof(IQueryHandler<,>), typeof(IValidator<>) };
        foreach (var type in assembly.GetTypes().Where(t => t is { IsAbstract: false, IsInterface: false }))
        {
            foreach (var itf in type.GetInterfaces().Where(i => i.IsGenericType && openTypes.Contains(i.GetGenericTypeDefinition())))
            {
                services.AddScoped(itf, type);
            }
        }
        return services;
    }
}
