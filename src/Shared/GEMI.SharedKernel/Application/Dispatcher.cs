using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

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
/// Une erreur inattendue (autre qu'une règle métier) est écrite dans le journal avec le nom de l'opération : les écrans
/// l'affichent souvent dans un simple message, sans détail.
/// </summary>
public sealed class Dispatcher(IServiceScopeFactory scopeFactory, ICurrentUser currentUser, ILogger<Dispatcher>? logger = null) : IDispatcher
{
    private readonly ILogger _logger = logger ?? NullLogger<Dispatcher>.Instance;

    private async Task<T> LoggedAsync<T>(string operation, Func<Task<T>> work)
    {
        try
        {
            return await work();
        }
        catch (Exception error) when (error is not BusinessRuleException and not OperationCanceledException && Log(operation, error))
        {
            throw; // jamais atteint : Log renvoie false
        }
    }

    /// <summary>Écrit l'erreur sans intercepter l'exception (filtre), la pile d'appels reste intacte.</summary>
    private bool Log(string operation, Exception error)
    {
        _logger.LogError(error, "Échec de {Operation} pour {User}", operation, currentUser.Username ?? "anonyme");
        return false;
    }

    public Task<TResponse> SendAsync<TResponse>(ICommand<TResponse> command, CancellationToken cancellationToken = default) =>
        LoggedAsync(command.GetType().Name, () => SendCoreAsync(command, cancellationToken));

    public Task<TResponse> QueryAsync<TResponse>(IQuery<TResponse> query, CancellationToken cancellationToken = default) =>
        LoggedAsync(query.GetType().Name, () => QueryCoreAsync(query, cancellationToken));

    public Task<T> RunAsync<T>(Func<IServiceProvider, Task<T>> work) =>
        LoggedAsync(nameof(RunAsync), () => RunCoreAsync(work));

    private async Task<TResponse> SendCoreAsync<TResponse>(ICommand<TResponse> command, CancellationToken cancellationToken)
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

    private async Task<TResponse> QueryCoreAsync<TResponse>(IQuery<TResponse> query, CancellationToken cancellationToken)
    {
        await using var scope = CreateScope();
        var handlerType = typeof(IQueryHandler<,>).MakeGenericType(query.GetType(), typeof(TResponse));
        var handler = scope.ServiceProvider.GetRequiredService(handlerType);
        return await Invoke<Task<TResponse>>(handlerType.GetMethod("HandleAsync")!, handler, [query, cancellationToken]);
    }

    private async Task<T> RunCoreAsync<T>(Func<IServiceProvider, Task<T>> work)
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
