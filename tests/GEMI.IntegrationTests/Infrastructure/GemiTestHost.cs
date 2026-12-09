using Dapper;
using GEMI.Modules.Identite.Core.MigrationSqlServer;
using GEMI.Modules.Identite.Core.Synchronisation;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.Web.Modules;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace GEMI.IntegrationTests.Infrastructure;

/// <summary>
/// Hôte de test : les mêmes modules que GEMI.Web (ModuleCatalog), branchés sur une <see cref="TestDatabase"/>,
/// avec les données de départ appliquées comme au démarrage de l'application.
/// Les commandes et requêtes passent par le Dispatcher, donc par les mêmes transactions et contrôles de droits.
/// </summary>
public sealed class GemiTestHost : IAsyncDisposable
{
    private readonly ServiceProvider _services;
    private readonly bool _ownsDatabase;

    private GemiTestHost(TestDatabase database, ServiceProvider services, bool ownsDatabase)
    {
        Database = database;
        _services = services;
        _ownsDatabase = ownsDatabase;
    }

    public TestDatabase Database { get; }

    /// <summary>Installation neuve : la base est créée par l'application, puis les données de départ des modules.</summary>
    public static Task<GemiTestHost> StartAsync() => StartAsync(TestDatabase.New());

    /// <param name="ownsDatabase">false : la base survit à l'arrêt de l'hôte (simulation d'un redémarrage).</param>
    public static async Task<GemiTestHost> StartAsync(TestDatabase database, bool ownsDatabase = true)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Sqlite"] = $"Data Source={database.FilePath}",
                ["BackupDirectory"] = Path.Combine(database.Directory, "backups"),
                ["UploadsDirectory"] = Path.Combine(database.Directory, "uploads"),
            })
            .Build();

        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(configuration);
        services.AddSingleton<IHostEnvironment>(new TestEnvironment(database.Directory));
        services.AddLogging();
        services.AddHttpContextAccessor();
        services.AddGemiModules(configuration);

        var provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await provider.GetRequiredService<DatabaseMigrator>().MigrateAsync();
        if (RunOnSqlServer && !provider.GetRequiredService<DatabaseEngine>().IsSqlServer)
        {
            // GEMI_TEST_ENGINE=sqlserver : la base de départ est migrée vers une base SQL Server jetable, puis GEMI
            // bascule dessus exactement comme après le bouton de l'administrateur (redémarrage compris).
            var target = SqlServerTarget("gemi_t_" + Guid.NewGuid().ToString("N")[..12]);
            await SqlServerMigrator.RunAsync($"Data Source={database.FilePath}", target);
            provider.GetRequiredService<DatabaseEngineStore>().UseSqlServer(target);
            database.SqlServerDatabase = target.DatabaseName;
            await provider.GetRequiredService<DatabaseMigrator>().MigrateAsync(seed: false);
        }
        return new GemiTestHost(database, provider, ownsDatabase);
    }

    /// <summary>GEMI_TEST_ENGINE=sqlserver (avec GEMI_TEST_SQLSERVER) : toute la suite tourne sur SQL Server.</summary>
    public static bool RunOnSqlServer => Environment.GetEnvironmentVariable("GEMI_TEST_ENGINE") == "sqlserver";

    public static SqlServerSettings SqlServerTarget(string database)
    {
        var builder = new SqlConnectionStringBuilder(Environment.GetEnvironmentVariable("GEMI_TEST_SQLSERVER")
            ?? throw new InvalidOperationException("GEMI_TEST_SQLSERVER non défini."));
        var parts = builder.DataSource.Split(',');
        return new SqlServerSettings(parts[0], parts.Length > 1 ? int.Parse(parts[1]) : 1433, "", database, "dbo",
            builder.UserID, builder.Password, Encrypt: false, TrustServerCertificate: true);
    }

    private DatabaseEngine Engine => _services.GetRequiredService<DatabaseEngine>();

    private System.Data.Common.DbConnection OpenDirect() => Engine.IsSqlServer
        ? new SqlConnection(Engine.SqlServerConnectionString)
        : new SqliteConnection($"Data Source={Database.FilePath};Pooling=False");

    private string Sql(string sql) => Engine.IsSqlServer ? GEMI.SharedKernel.Persistence.SqlServer.SqliteToSqlServer.Translate(sql) : sql;

    /// <summary>Dispatcher agissant au nom d'un utilisateur du rôle donné (ADMIN par défaut).</summary>
    public UserContext As(string role = Roles.Admin, string userId = "admin-user-id", string username = "admin")
    {
        var scope = _services.CreateAsyncScope();
        scope.ServiceProvider.GetRequiredService<CurrentUserAccessor>().Set(userId, username, username, role, "127.0.0.1");
        return new UserContext(scope);
    }

    /// <summary>Dispatcher sans utilisateur connecté (écran de connexion).</summary>
    public UserContext Anonymous() => new(_services.CreateAsyncScope());

    /// <summary>Lecture SQL directe pour vérifier l'état de la base après une opération.</summary>
    public async Task<IReadOnlyList<T>> QueryAsync<T>(string sql, object? param = null)
    {
        await using var connection = OpenDirect();
        return (await connection.QueryAsync<T>(Sql(sql), param)).AsList();
    }

    public async Task<T> ScalarAsync<T>(string sql, object? param = null)
    {
        await using var connection = OpenDirect();
        return (await connection.ExecuteScalarAsync<T>(Sql(sql), param))!;
    }

    /// <summary>Écriture SQL directe pour préparer les données d'un test.</summary>
    public async Task ExecuteAsync(string sql, object? param = null)
    {
        await using var connection = OpenDirect();
        await connection.ExecuteAsync(Sql(sql), param);
    }

    public async ValueTask DisposeAsync()
    {
        await _services.DisposeAsync();
        // La base SQL Server de l'essai est retirée avec la base de test (TestDatabase.Dispose), même partagée entre deux hôtes.
        if (_ownsDatabase) Database.Dispose();
    }

    private sealed class TestEnvironment(string contentRoot) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";
        public string ApplicationName { get; set; } = "GEMI";
        public string ContentRootPath { get; set; } = contentRoot;
        public IFileProvider ContentRootFileProvider { get; set; } = new PhysicalFileProvider(contentRoot);
    }
}

/// <summary>Portée d'un utilisateur de test : son Dispatcher recopie l'utilisateur dans chaque opération.</summary>
public sealed class UserContext(AsyncServiceScope scope) : IAsyncDisposable
{
    public IDispatcher Dispatcher { get; } = scope.ServiceProvider.GetRequiredService<IDispatcher>();

    public Task<T> SendAsync<T>(ICommand<T> command) => Dispatcher.SendAsync(command);

    public Task<T> QueryAsync<T>(IQuery<T> query) => Dispatcher.QueryAsync(query);

    /// <summary>Service d'un module (ex. DatabaseAdministration) dans une portée neuve, au nom de cet utilisateur.</summary>
    public Task<T> RunAsync<T>(Func<IServiceProvider, Task<T>> work) => Dispatcher.RunAsync(work);

    public ValueTask DisposeAsync() => scope.DisposeAsync();
}
