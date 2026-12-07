namespace GEMI.SharedKernel.Application;

/// <summary>
/// Erreur métier présentée telle quelle à l'utilisateur (équivalent des réponses
/// <c>{ error: '...' }</c> de l'ancienne API GEMI). <see cref="StatusCode"/> garde le code HTTP d'origine.
/// </summary>
public class BusinessRuleException(string message, int statusCode = 400) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}

public sealed class NotFoundException(string message) : BusinessRuleException(message, 404);

public sealed class ForbiddenException(string message = "غير مصرح لك بهذه العملية / Opération non autorisée")
    : BusinessRuleException(message, 403);
