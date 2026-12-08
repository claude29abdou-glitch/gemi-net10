using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Serialization;
using GEMI.SharedKernel.Persistence;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.SharedKernel.Hosting;

/// <summary>
/// Mode d'utilisation de GEMI sur l'intranet (ex-lib/connection-mode.js et connection.json) : poste autonome,
/// PC administrateur qui partage la base, ou poste client qui ouvre le GEMI du PC administrateur.
/// Enregistré dans connection.json à côté de la base, appliqué au prochain démarrage.
/// </summary>
public sealed class ConnectionConfig
{
    public const int DefaultPort = 37700;

    [JsonPropertyName("mode")] public string Mode { get; set; } = "local";
    [JsonPropertyName("port")] public int Port { get; set; } = DefaultPort;
    [JsonPropertyName("server_address")] public string ServerAddress { get; set; } = "";
    /// <summary>Mode sqlserver : intervalle de la synchronisation automatique (1 à 240 minutes).</summary>
    [JsonPropertyName("sync_interval_minutes")] public int SyncIntervalMinutes { get; set; } = 5;
}

public sealed record LanAddress(string Name, string Address);

public static class ConnectionSettings
{
    /// <summary>sqlserver : PC administrateur qui partage GEMI et synchronise sa base avec SQL Server.</summary>
    public static readonly string[] Modes = ["local", "server", "client", "sqlserver"];

    /// <summary>Modes où ce PC partage GEMI sur le réseau.</summary>
    public static bool SharesOnNetwork(string? mode) => mode is "server" or "sqlserver";

    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public static string FilePath(IConfiguration configuration, IHostEnvironment environment) =>
        Path.Combine(Path.GetDirectoryName(SqliteDatabase.FilePath(configuration, environment)) ?? environment.ContentRootPath, "connection.json");

    /// <summary>Réglage enregistré, ou null s'il n'y en a pas (les Urls d'appsettings.json s'appliquent alors).</summary>
    public static ConnectionConfig? Load(IConfiguration configuration, IHostEnvironment environment)
    {
        try
        {
            var path = FilePath(configuration, environment);
            if (!File.Exists(path)) return null;
            var config = JsonSerializer.Deserialize<ConnectionConfig>(File.ReadAllText(path));
            return config is null ? null : Normalize(config);
        }
        catch (Exception)
        {
            return null;
        }
    }

    /// <summary>Réglage affiché : celui enregistré, sinon celui que le serveur applique en ce moment.</summary>
    public static ConnectionConfig Current(IConfiguration configuration, IHostEnvironment environment) =>
        Load(configuration, environment) ?? new ConnectionConfig
        {
            Mode = ListeningOnNetwork(configuration) ? "server" : "local",
            Port = RuntimePort(configuration),
        };

    public static ConnectionConfig Save(IConfiguration configuration, IHostEnvironment environment, ConnectionConfig config)
    {
        var normalized = Normalize(config);
        if (!Modes.Contains(normalized.Mode)) throw new Application.BusinessRuleException("Mode inconnu. / نمط غير معروف.");
        if (normalized.Port is < 1024 or > 65535) throw new Application.BusinessRuleException("Le port doit être compris entre 1024 et 65535. / المنفذ بين 1024 و65535.");
        if (normalized.Mode == "client" && !ValidHost(normalized.ServerAddress))
        {
            throw new Application.BusinessRuleException("Adresse du PC administrateur invalide. / عنوان جهاز المسؤول غير صالح.");
        }
        File.WriteAllText(FilePath(configuration, environment), JsonSerializer.Serialize(normalized, Json));
        return normalized;
    }

    private static ConnectionConfig Normalize(ConnectionConfig config) => new()
    {
        Mode = (config.Mode ?? "local").Trim().ToLowerInvariant(),
        Port = config.Port == 0 ? ConnectionConfig.DefaultPort : config.Port,
        ServerAddress = (config.ServerAddress ?? "").Trim(),
        SyncIntervalMinutes = Math.Clamp(config.SyncIntervalMinutes <= 0 ? 5 : config.SyncIntervalMinutes, 1, 240),
    };

    private static bool ValidHost(string value) =>
        value.Length is > 0 and <= 253 && Uri.CheckHostName(value) != UriHostNameType.Unknown;

    /// <summary>Adresses auxquelles le serveur écoute (Urls d'appsettings.json ou du réglage).</summary>
    public static IEnumerable<string> ListeningUrls(IConfiguration configuration) =>
        (Environment.GetEnvironmentVariable("ASPNETCORE_URLS") ?? configuration["Urls"] ?? $"http://localhost:{ConnectionConfig.DefaultPort}")
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    public static bool ListeningOnNetwork(IConfiguration configuration) =>
        ListeningUrls(configuration).Any(url => url.Contains("0.0.0.0") || url.Contains("://*") || url.Contains("://+") || url.Contains("[::]"));

    public static int RuntimePort(IConfiguration configuration)
    {
        foreach (var url in ListeningUrls(configuration))
        {
            var normalized = url.Replace("://*", "://localhost").Replace("://+", "://localhost");
            if (Uri.TryCreate(normalized, UriKind.Absolute, out var uri)) return uri.Port;
        }
        return ConnectionConfig.DefaultPort;
    }

    /// <summary>lanAddresses : adresses IPv4 de ce PC sur le réseau local.</summary>
    public static IReadOnlyList<LanAddress> LanAddresses()
    {
        try
        {
            return System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == System.Net.NetworkInformation.OperationalStatus.Up)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses
                    .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address))
                    .Select(a => new LanAddress(n.Name, a.Address.ToString())))
                .DistinctBy(a => a.Address)
                .ToList();
        }
        catch (Exception)
        {
            return [];
        }
    }
}
