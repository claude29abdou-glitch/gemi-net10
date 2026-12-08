using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.SharedKernel.Application;
using Microsoft.Data.Sqlite;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>« GEMI.exe --backup » et « GEMI.exe --restore » (ex-backup-daily.mjs et restore-backup.mjs).</summary>
public sealed class OfflineDatabaseToolTests
{
    private static async Task<long> UsersAsync(string path)
    {
        await using var connection = new SqliteConnection($"Data Source={path};Pooling=False");
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM users";
        return (long)(await command.ExecuteScalarAsync())!;
    }

    [Fact]
    public async Task Backup_then_restore_brings_back_the_saved_content_and_keeps_a_rollback()
    {
        var database = TestDatabase.New();
        await using (var host = await GemiTestHost.StartAsync(database, ownsDatabase: false)) { }
        try
        {
            var backups = Path.Combine(database.Directory, "backups");
            var saved = await OfflineDatabaseTool.BackupAsync(database.FilePath, backups);
            Assert.StartsWith("logeci-daily-", Path.GetFileName(saved));
            var savedUsers = await UsersAsync(saved);

            await using (var connection = new SqliteConnection($"Data Source={database.FilePath};Pooling=False"))
            {
                await connection.OpenAsync();
                await using var insert = connection.CreateCommand();
                insert.CommandText = "INSERT INTO users (id, username, display_name, role) VALUES ('later', 'later', 'Après la sauvegarde', 'VIEWER')";
                await insert.ExecuteNonQueryAsync();
            }
            Assert.Equal(savedUsers + 1, await UsersAsync(database.FilePath));

            var report = await OfflineDatabaseTool.RestoreAsync(database.FilePath, saved, backups);
            Assert.Equal(savedUsers, await UsersAsync(database.FilePath));
            Assert.True(File.Exists(report.SafetyBackup));
            Assert.Equal(savedUsers + 1, await UsersAsync(report.SafetyBackup!));
            Assert.True(File.Exists(report.RollbackFile));

            // La base restaurée redémarre normalement (migrations et données de départ rejouées sans erreur).
            await using var restarted = await GemiTestHost.StartAsync(database, ownsDatabase: false);
            Assert.Equal(savedUsers, await restarted.ScalarAsync<long>("SELECT COUNT(*) FROM users"));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            database.Dispose();
        }
    }

    [Fact]
    public async Task Restore_refuses_files_that_are_not_GEMI_backups()
    {
        var database = TestDatabase.New();
        await using (var host = await GemiTestHost.StartAsync(database, ownsDatabase: false)) { }
        try
        {
            var backups = Path.Combine(database.Directory, "backups");
            var text = Path.Combine(database.Directory, "notes.txt");
            await File.WriteAllTextAsync(text, "pas une base");
            Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(() => OfflineDatabaseTool.RestoreAsync(database.FilePath, text, backups))).StatusCode);
            Assert.Equal(404, (await Assert.ThrowsAsync<BusinessRuleException>(
                () => OfflineDatabaseTool.RestoreAsync(database.FilePath, Path.Combine(database.Directory, "absente.db"), backups))).StatusCode);
            Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(
                () => OfflineDatabaseTool.RestoreAsync(database.FilePath, database.FilePath, backups))).StatusCode);

            var other = Path.Combine(database.Directory, "autre.db");
            await using (var connection = new SqliteConnection($"Data Source={other};Pooling=False"))
            {
                await connection.OpenAsync();
                await using var create = connection.CreateCommand();
                create.CommandText = "CREATE TABLE t (x INTEGER); INSERT INTO t VALUES (1);" + new string(' ', 10);
                await create.ExecuteNonQueryAsync();
            }
            var before = await UsersAsync(database.FilePath);
            await Assert.ThrowsAsync<BusinessRuleException>(() => OfflineDatabaseTool.RestoreAsync(database.FilePath, other, backups));
            Assert.Equal(before, await UsersAsync(database.FilePath));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            database.Dispose();
        }
    }
}
