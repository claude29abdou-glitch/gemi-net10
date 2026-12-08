using Dapper;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.Web.Modules;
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
        return new GemiTestHost(database, provider, ownsDatabase);
    }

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
        await using var connection = new SqliteConnection($"Data Source={Database.FilePath};Pooling=False");
        return (await connection.QueryAsync<T>(sql, param)).AsList();
    }

    public async Task<T> ScalarAsync<T>(string sql, object? param = null)
    {
        await using var connection = new SqliteConnection($"Data Source={Database.FilePath};Pooling=False");
        return (await connection.ExecuteScalarAsync<T>(sql, param))!;
    }

    /// <summary>Écriture SQL directe pour préparer les données d'un test.</summary>
    public async Task ExecuteAsync(string sql, object? param = null)
    {
        await using var connection = new SqliteConnection($"Data Source={Database.FilePath};Pooling=False");
        await connection.ExecuteAsync(sql, param);
    }

    public async ValueTask DisposeAsync()
    {
        await _services.DisposeAsync();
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
