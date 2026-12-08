using Microsoft.Extensions.DependencyInjection;

namespace GEMI.SharedKernel.Application;

public interface IDispatcher
{
    Task<TResponse> SendAsync<TResponse>(ICommand<TResponse> command, CancellationToken cancellationToken = default);

    Task<TResponse> QueryAsync<TResponse>(IQuery<TResponse> query, CancellationToken cancellationToken = default);

    /// <summary>
    /// Exécute un travail de lecture dans une portée neuve (API d'un module, fournisseurs du tableau de bord...).
    /// À utiliser depuis les composants Blazor plutôt que d'injecter directement un service à connexion SQL.
    /// </summary>
    Task<T> RunAsync<T>(Func<IServiceProvider, Task<T>> work);
}

/// <summary>
/// Répartiteur CQRS. Chaque appel s'exécute dans une portée DI neuve : une connexion SQL et des
/// DbContext propres à l'opération, même depuis un composant Blazor dont la portée dure tout le circuit.
/// Les commandes s'exécutent dans une transaction ; l'utilisateur courant est recopié dans la nouvelle portée.
/// </summary>
public sealed class Dispatcher(IServiceScopeFactory scopeFactory, ICurrentUser currentUser) : IDispatcher
{
    public async Task<TResponse> SendAsync<TResponse>(ICommand<TResponse> command, CancellationToken cancellationToken = default)
    {
        await using var scope = CreateScope();
        var handlerType = typeof(ICommandHandler<,>).MakeGenericType(command.GetType(), typeof(TResponse));
        RunValidators(scope.ServiceProvider, command);
        var handler = scope.ServiceProvider.GetRequiredService(handlerType);
        var handle = handlerType.GetMethod("HandleAsync")!;
        var session = scope.ServiceProvider.GetRequiredService<Persistence.IDbSession>();
        var result = await session.InTransactionAsync(() => Invoke<Task<TResponse>>(handle, handler, [command, cancellationToken]));
        scope.ServiceProvider.GetRequiredService<Events.IDataChangeNotifier>().Notify(command.GetType().Name);
        return result;
    }

    public async Task<TResponse> QueryAsync<TResponse>(IQuery<TResponse> query, CancellationToken cancellationToken = default)
    {
        await using var scope = CreateScope();
        var handlerType = typeof(IQueryHandler<,>).MakeGenericType(query.GetType(), typeof(TResponse));
        var handler = scope.ServiceProvider.GetRequiredService(handlerType);
        return await Invoke<Task<TResponse>>(handlerType.GetMethod("HandleAsync")!, handler, [query, cancellationToken]);
    }

    public async Task<T> RunAsync<T>(Func<IServiceProvider, Task<T>> work)
    {
        await using var scope = CreateScope();
        return await work(scope.ServiceProvider);
    }

    private AsyncServiceScope CreateScope()
    {
        var scope = scopeFactory.CreateAsyncScope();
        scope.ServiceProvider.GetRequiredService<CurrentUserAccessor>().CopyFrom(currentUser);
        return scope;
    }

    /// <summary>
    /// Appel par réflexion d'un gestionnaire : une exception levée avant le premier await (gestionnaire non async)
    /// remonte telle quelle (BusinessRuleException 403…) et non enveloppée dans une TargetInvocationException.
    /// </summary>
    private static T Invoke<T>(System.Reflection.MethodInfo method, object handler, object?[] arguments)
    {
        try
        {
            return (T)method.Invoke(handler, arguments)!;
        }
        catch (System.Reflection.TargetInvocationException ex) when (ex.InnerException is not null)
        {
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(ex.InnerException).Throw();
            throw;
        }
    }

    private static void RunValidators(IServiceProvider provider, object request)
    {
        var validatorType = typeof(IValidator<>).MakeGenericType(request.GetType());
        var validate = validatorType.GetMethod("Validate")!;
        foreach (var validator in provider.GetServices(validatorType))
        {
            try
            {
                validate.Invoke(validator, [request]);
            }
            catch (System.Reflection.TargetInvocationException ex) when (ex.InnerException is not null)
            {
                System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(ex.InnerException).Throw();
            }
        }
    }
}
