using System.Data;
using Dapper;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Connexion SQLite unique d'une opération (base gemi.db), partagée par Dapper dans tous les modules.
/// Une opération qui touche plusieurs modules (exécution d'un C11 qui crée du matériel, C12 qui change
/// le détenteur...) reste ainsi atomique dans une seule transaction.
/// </summary>
public interface IDbSession
{
    SqliteConnection Connection { get; }
    SqliteTransaction? Transaction { get; }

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
    private SqliteConnection? _connection;

    static DbSession()
    {
        // Les colonnes snake_case (inventory_number) alimentent les propriétés PascalCase (InventoryNumber).
        DefaultTypeMap.MatchNamesWithUnderscores = true;
        SqliteTypeHandlers.Register();
        SqliteDatabase.EnsureEngine();
    }

    public DbSession(IConfiguration configuration, IHostEnvironment environment)
    {
        ConnectionString = SqliteDatabase.ConnectionString(configuration, environment);
    }

    public string ConnectionString { get; }

    public SqliteConnection Connection => _connection ??= new SqliteConnection(ConnectionString);

    public SqliteTransaction? Transaction { get; private set; }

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
        // BEGIN IMMEDIATE : l'écriture est réservée dès le début (pas de blocage mutuel entre deux opérations).
        Transaction = Connection.BeginTransaction(deferred: false);
        foreach (var context in _contexts)
        {
            context.Database.UseTransaction(Transaction);
        }

        try
        {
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
        return (await Connection.QueryAsync<T>(sql, param, Transaction)).AsList();
    }

    public async Task<T?> QueryFirstOrDefaultAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.QueryFirstOrDefaultAsync<T>(sql, param, Transaction);
    }

    public async Task<T> QuerySingleAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.QuerySingleAsync<T>(sql, param, Transaction);
    }

    public async Task<T?> ExecuteScalarAsync<T>(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.ExecuteScalarAsync<T>(sql, param, Transaction);
    }

    public async Task<int> ExecuteAsync(string sql, object? param = null)
    {
        await EnsureOpenAsync();
        return await Connection.ExecuteAsync(sql, param, Transaction);
    }

    private async Task EnsureOpenAsync()
    {
        if (Connection.State == ConnectionState.Open) return;
        await Connection.OpenAsync();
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
