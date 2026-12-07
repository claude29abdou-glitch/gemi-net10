namespace GEMI.SharedKernel.Application;

/// <summary>Marqueurs CQRS : une commande modifie l'état, une requête le lit.</summary>
public interface ICommand<out TResponse>;

public interface IQuery<out TResponse>;

public interface ICommandHandler<in TCommand, TResponse> where TCommand : ICommand<TResponse>
{
    Task<TResponse> HandleAsync(TCommand command, CancellationToken cancellationToken = default);
}

public interface IQueryHandler<in TQuery, TResponse> where TQuery : IQuery<TResponse>
{
    Task<TResponse> HandleAsync(TQuery query, CancellationToken cancellationToken = default);
}

/// <summary>Valide une commande avant son exécution. Lève <see cref="BusinessRuleException"/> en cas d'erreur.</summary>
public interface IValidator<in TRequest>
{
    void Validate(TRequest request);
}

/// <summary>Résultat sans valeur.</summary>
public readonly record struct Unit
{
    public static readonly Unit Value = new();
}
