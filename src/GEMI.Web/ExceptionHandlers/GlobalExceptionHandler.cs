using GEMI.SharedKernel.Application;
using Microsoft.AspNetCore.Diagnostics;

namespace GEMI.Web.ExceptionHandlers;

/// <summary>Les erreurs métier gardent leur message et leur code (réponses JSON « { error } » pour /api).</summary>
public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        if (exception is BusinessRuleException business)
        {
            httpContext.Response.StatusCode = business.StatusCode;
            await httpContext.Response.WriteAsJsonAsync(new { error = business.Message }, cancellationToken);
            return true;
        }

        logger.LogError(exception, "Erreur non gérée sur {Path}", httpContext.Request.Path);
        if (httpContext.Request.Path.StartsWithSegments("/api"))
        {
            httpContext.Response.StatusCode = StatusCodes.Status500InternalServerError;
            await httpContext.Response.WriteAsJsonAsync(new { error = "حدث خطأ في الخادم / Erreur du serveur" }, cancellationToken);
            return true;
        }
        return false;
    }
}
