using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Hosting;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.Modules.Identite.Core.Features.Connection;

/// <summary>POST /api/settings/connection : mode réseau de ce PC, appliqué au prochain démarrage de GEMI.</summary>
public sealed record SaveConnectionModeCommand(string Mode, int Port, string? ServerAddress, int SyncIntervalMinutes = 5) : ICommand<ConnectionConfig>;

internal sealed class SaveConnectionModeHandler(IConfiguration configuration, IHostEnvironment environment, ICurrentUser currentUser, IAuditLog audit)
    : ICommandHandler<SaveConnectionModeCommand, ConnectionConfig>
{
    public async Task<ConnectionConfig> HandleAsync(SaveConnectionModeCommand command, CancellationToken cancellationToken = default)
    {
        if (!currentUser.IsAuthenticated || !currentUser.IsAdmin())
        {
            throw new BusinessRuleException("Réservé à l’administrateur. / خاص بالمسؤول.", 403);
        }
        var config = ConnectionSettings.Save(configuration, environment, new ConnectionConfig
        {
            Mode = command.Mode, Port = command.Port, ServerAddress = command.ServerAddress ?? "", SyncIntervalMinutes = command.SyncIntervalMinutes,
        });
        await audit.WriteAsync(currentUser.UserId, "CONNECTION_MODE_SAVED", "Settings", null,
            new { mode = config.Mode, port = config.Port, server_address = config.ServerAddress, sync_interval_minutes = config.SyncIntervalMinutes });
        return config;
    }
}
