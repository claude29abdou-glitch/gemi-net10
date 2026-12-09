using System.Text;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.Modules.Identite.Core.MigrationSqlServer;
using GEMI.SharedKernel.Hosting;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Web.Maintenance;

/// <summary>
/// Outils d'exploitation de GEMI.exe, sans démarrer le serveur (ex-scripts/backup-daily.mjs et restore-backup.mjs) :
///   GEMI.exe --backup                    sauvegarde cohérente (même GEMI ouvert), contrôlée, dans le dossier des sauvegardes
///   GEMI.exe --restore chemin\fichier.db  restauration (GEMI doit être arrêté), avec copie de sécurité et retour arrière
/// Code de sortie : 0 succès, 1 échec.
/// </summary>
public static class CommandLineTools
{
    public static bool Handles(string[] args) => args.Contains("--backup") || args.Contains("--restore");

    public static async Task<int> RunAsync(string[] args, IConfiguration configuration, IHostEnvironment environment,
        Func<int, bool> portInUse, Func<string, Task<bool>> isGemiAsync)
    {
        try
        {
            Console.OutputEncoding = Encoding.UTF8;
        }
        catch (IOException)
        {
            // Sortie redirigée sans console : sans importance.
        }

        try
        {
            SqliteDatabase.EnsureEngine();
            var database = SqliteDatabase.FilePath(configuration, environment);
            var backups = await OfflineDatabaseTool.ResolveBackupDirectoryAsync(database, configuration["BackupDirectory"]);
            // Base de travail SQL Server (bascule faite par l'administrateur) : gemi.db n'est plus à jour.
            var sqlServer = new DatabaseEngineStore(configuration, environment).Read();

            if (args.Contains("--backup"))
            {
                if (sqlServer is not null)
                {
                    var exported = await OfflineDatabaseTool.BackupFromSqlServerAsync(DatabaseEngineSource.SqlServerConnectionString(sqlServer), backups);
                    Console.WriteLine($"Sauvegarde de la base SQL Server {sqlServer.DatabaseName} terminée : {exported}");
                    return 0;
                }
                var file = await OfflineDatabaseTool.BackupAsync(database, backups);
                Console.WriteLine($"Sauvegarde terminée : {file}");
                return 0;
            }

            var index = Array.IndexOf(args, "--restore");
            var source = args.ElementAtOrDefault(index + 1);
            if (string.IsNullOrWhiteSpace(source) || source.StartsWith("--", StringComparison.Ordinal))
            {
                Console.WriteLine("Usage : GEMI.exe --restore chemin\\sauvegarde.db");
                return 1;
            }
            if (sqlServer is not null)
            {
                Console.WriteLine($"GEMI travaille sur la base SQL Server {sqlServer.DatabaseName} : revenez d'abord à SQLite (Paramètres › SQL Server) pour restaurer une sauvegarde .db.");
                return 1;
            }
            var port = ConnectionSettings.Load(configuration, environment)?.Port ?? UrlPort(configuration["Urls"]);
            if (portInUse(port) && await isGemiAsync($"http://localhost:{port}"))
            {
                Console.WriteLine($"GEMI est en cours d'exécution sur le port {port} : arrêtez-le (arreter.cmd ou schtasks /End /TN GEMI) avant de restaurer.");
                return 1;
            }
            var report = await OfflineDatabaseTool.RestoreAsync(database, source, backups);
            Console.WriteLine($"Sauvegarde restaurée dans {report.DatabasePath}.");
            if (report.SafetyBackup is not null) Console.WriteLine($"Copie de sécurité de l'ancienne base : {report.SafetyBackup}");
            if (report.RollbackFile is not null) Console.WriteLine($"Retour arrière possible avec : {report.RollbackFile}");
            Console.WriteLine("Relancez GEMI : la base sera mise à jour au démarrage si nécessaire.");
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine($"ECHEC : {error.Message}");
            return 1;
        }
    }

    private static int UrlPort(string? urls)
    {
        var first = (urls ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
        first = first.Replace("0.0.0.0", "localhost").Replace("://*", "://localhost").Replace("://+", "://localhost");
        return Uri.TryCreate(first, UriKind.Absolute, out var uri) ? uri.Port : ConnectionConfig.DefaultPort;
    }
}
