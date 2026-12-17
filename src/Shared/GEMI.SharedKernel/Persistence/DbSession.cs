using System.Data;
using System.Data.Common;
using Dapper;
using GEMI.SharedKernel.Persistence.SqlServer;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Connexion unique d'une opération (base gemi.db, ou base SQL Server après migration), partagée par Dapper dans tous les modules.
/// Une opération qui touche plusieurs modules (exécution d'un C11 qui crée du matériel, C12 qui change
/// le détenteur...) reste ainsi atomique dans une seule transaction.
/// </summary>
public interface IDbSession
{
    DbConnection Connection { get; }
    DbTransaction? Transaction { get; }

    /// <summary>true : l'opération travaille sur SQL Server (le SQL SQLite est traduit à la volée).</summary>
    bool IsSqlServer { get; }

    Task<T> InTransactionAsync<T>(Func<Task<T>> work);
    Task InTransactionAsync(Func<Task> work);

    Task<IReadOnlyList<T>> QueryAsync<T>(string sql, object? param = null);
    Task<T?> QueryFirstOrDefaultAsync<T>(string sql, object? param = null);
    Task<T> QuerySingleAsync<T>(string sql, object? param = null);
    Task<T?> ExecuteScalarAsync<T>(string sql, object? param = null);
    Task<int> ExecuteAsync(string sql, object? param = null);

    /// <summary>Appelé par chaque DbContext de module (modèle de conception, non utilisé à l'exécution).</summary>
    void Enlist(DbContext context);
}

public sealed class DbSession : IDbSession, IAsyncDisposable, IDisposable
{
    private readonly List<DbContext> _contexts = [];
    private DbConnection? _connection;

    static DbSession()
    {
        // Les colonnes snake_case (inventory_number) alimentent les propriétés PascalCase (InventoryNumber).
        DefaultTypeMap.MatchNamesWithUnderscores = true;
        SqliteTypeHandlers.Register();
        SqliteDatabase.EnsureEngine();
    }

    public DbSession(IConfiguration configuration, IHostEnvironment environment, DatabaseEngine engine)
    {
        // Le moteur est fixé pour toute l'opération, même si l'administrateur bascule pendant ce temps.
        // La génération est lue en premier : une bascule entre les deux lectures sera détectée à l'écriture.
        _engine = engine;
        _generation = engine.Generation;
        IsSqlServer = engine.IsSqlServer;
        ConnectionString = engine.SqlServerConnectionString ?? SqliteDatabase.ConnectionString(configuration, environment);
    }

    private readonly DatabaseEngine _engine;
    private readonly int _generation;

    public string ConnectionString { get; }

    public bool IsSqlServer { get; }

    public DbConnection Connection => _connection ??= IsSqlServer ? new SqlConnection(ConnectionString) : new SqliteConnection(ConnectionString);

    public DbTransaction? Transaction { get; private set; }

    private string Sql(string sql)
    {
        if (!IsSqlServer) return sql;
        var translated = SqliteToSqlServer.Translate(sql);
        if (Environment.GetEnvironmentVariable("GEMI_SQL_TRACE") is { Length: > 0 } trace) File.AppendAllText(trace, translated + "\n----\n");
        return translated;
    }

    public void Enlist(DbContext context)
    {
        _contexts.Add(context);
        if (Transaction is not null)
        {
            context.Database.UseTransaction(Transaction);
        }
    }

    public async Task<T> InTransactionAsync<T>(Func<Task<T>> work)
    {
        if (Transaction is not null)
        {
            return await work();
        }

        await EnsureOpenAsync();
        if (IsSqlServer)
        {
            // Comme BEGIN IMMEDIATE de SQLite : une seule opération d'écriture à la fois (verrou d'application
            // tenu jusqu'à la fin de la transaction), pour garder les numérotations MAX()+1 sans doublon.
            Transaction = await Connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await Connection.ExecuteAsync(
                "DECLARE @r INT; EXEC @r = sp_getapplock @Resource = N'gemi-write', @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 30000; " +
                "IF @r < 0 THROW 51000, N'Base occupée : une autre opération d''écriture dure depuis plus de 30 s.', 1;",
                transaction: Transaction);
        }
        else
        {
            // BEGIN IMMEDIATE : l'écriture est réservée dès le début (pas de blocage mutuel entre deux opérations).
            Transaction = ((SqliteConnection)Connection).BeginTransaction(deferred: false);
        }
        foreach (var context in _contexts)
        {
            context.Database.UseTransaction(Transaction);
        }

        try
        {
            // Vérifié une fois le verrou d'écriture obtenu : une bascule de base a pu se terminer pendant l'attente.
            EnsureSameEngine();
            var result = await work();
            await Transaction.CommitAsync();
            return result;
        }
        catch
        {
            await Transaction.RollbackAsync();
            foreach (var context in _contexts)
            {
                context.ChangeTracker.Clear();
            }
            throw;
        }
        finally
        {
            await Transaction.DisposeAsync();
            Transaction = null;
            foreach (var context in _contexts)
            {
                context.Database.UseTransaction(null);
            }
        }
    }

    public Task InTransactionAsync(Func<Task> work) =>
        InTransactionAsync(async () =>
        {
            await work();
            return true;
        });

    public async Task<IReadOnlyList<T>> QueryAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return (await Connection.QueryAsync<T>(Sql(sql), param, Transaction)).AsList();
    }

    public async Task<T?> QueryFirstOrDefaultAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.QueryFirstOrDefaultAsync<T>(Sql(sql), param, Transaction);
    }

    public async Task<T> QuerySingleAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.QuerySingleAsync<T>(Sql(sql), param, Transaction);
    }

    public async Task<T?> ExecuteScalarAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.ExecuteScalarAsync<T>(Sql(sql), param, Transaction);
    }

    public async Task<int> ExecuteAsync(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        if (Transaction is null) EnsureSameEngine();
        return await Connection.ExecuteAsync(Sql(sql), param, Transaction);
    }

    /// <summary>
    /// L'administrateur a changé de base de travail depuis le début de l'opération : elle n'écrit pas dans l'ancienne
    /// base (ses changements y seraient perdus) et doit être relancée.
    /// </summary>
    private void EnsureSameEngine()
    {
        if (_engine.Generation != _generation)
        {
            throw new Application.BusinessRuleException("La base de travail de SIGMAT vient de changer : recommencez l’opération. / تم تغيير قاعدة العمل، أعد المحاولة.", 409);
        }
    }

    private async Task EnsureOpenAsync()
    {
        if (Connection.State == ConnectionState.Open) return;
        await Connection.OpenAsync();
        if (IsSqlServer) return;
        // Mêmes réglages que lib/db.js pour chaque connexion.
        await using var command = Connection.CreateCommand();
        command.CommandText = "PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;";
        await command.ExecuteNonQueryAsync();
    }

    public async ValueTask DisposeAsync()
    {
        if (_connection is not null)
        {
            await _connection.DisposeAsync();
        }
    }

    public void Dispose() => _connection?.Dispose();
}
