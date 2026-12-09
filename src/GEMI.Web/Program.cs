using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using GEMI.SharedKernel.Persistence;
using GEMI.Web.ExceptionHandlers;
using GEMI.Web.Health;
using GEMI.Web.Modules;
using GEMI.Web.Security;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Components.Server.Circuits;
using Microsoft.AspNetCore.Mvc.Authorization;
using QuestPDF.Infrastructure;

var baseDir = AppContext.BaseDirectory;

// Journal de démarrage (logs\startup.log) : indique où le lancement s'arrête, même sans console visible.
var startupLog = Path.Combine(baseDir, "logs", "startup.log");
void LogStartup(string text)
{
    try
    {
        Directory.CreateDirectory(Path.GetDirectoryName(startupLog)!);
        File.AppendAllText(startupLog, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{Environment.ProcessId}] {text}{Environment.NewLine}");
    }
    catch
    {
        // Dossier non accessible en écriture : le journal est facultatif.
    }
}
AppDomain.CurrentDomain.UnhandledException += (_, e) => LogStartup($"ERREUR FATALE : {e.ExceptionObject}");
LogStartup($"Demarrage de GEMI {typeof(Program).Assembly.GetName().Version} dans {baseDir} ({Environment.OSVersion})");

// Version publiée (serveur hors ligne) : wwwroot est à côté de l'exécutable, quel que soit le dossier courant.
var publishedLayout = File.Exists(Path.Combine(baseDir, "wwwroot", "css", "site.css"));
var builder = WebApplication.CreateBuilder(publishedLayout
    ? new WebApplicationOptions { Args = args, ContentRootPath = baseDir, WebRootPath = Path.Combine(baseDir, "wwwroot") }
    : new WebApplicationOptions { Args = args });

// Outils d'exploitation sans démarrer le serveur : « GEMI.exe --backup » et « GEMI.exe --restore fichier.db ».
if (GEMI.Web.Maintenance.CommandLineTools.Handles(args))
{
    LogStartup($"Ligne de commande : {string.Join(' ', args)}");
    Environment.ExitCode = await GEMI.Web.Maintenance.CommandLineTools.RunAsync(args, builder.Configuration, builder.Environment, PortInUse, IsGemiAsync);
    return;
}

var configuredUrls = builder.Configuration["Urls"];
if (!string.IsNullOrWhiteSpace(configuredUrls) && string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
{
    builder.WebHost.UseUrls(configuredUrls.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
}

// Mode réseau choisi dans Administration › Connexion & réseau (connection.json à côté de la base).
var connectionMode = string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")) && !args.Contains("--import-sqlite")
    ? GEMI.SharedKernel.Hosting.ConnectionSettings.Load(builder.Configuration, builder.Environment)
    : null;
if (connectionMode?.Mode == "client")
{
    // Poste client : ouvre le GEMI du PC administrateur, sans créer ni ouvrir de base locale.
    var remote = $"http://{connectionMode.ServerAddress}:{connectionMode.Port}";
    Console.WriteLine($"GEMI - poste client : ouverture de {remote}");
    LogStartup($"Poste client : ouverture de {remote} puis arret (data\\connection.json)");
    try { Process.Start(new ProcessStartInfo { FileName = remote, UseShellExecute = true }); } catch { /* navigateur indisponible */ }
    return;
}
if (connectionMode is not null)
{
    var host = GEMI.SharedKernel.Hosting.ConnectionSettings.SharesOnNetwork(connectionMode.Mode) ? "0.0.0.0" : "localhost";
    builder.Configuration["Urls"] = $"http://{host}:{connectionMode.Port}";
    builder.Configuration["BrowserUrl"] = $"http://localhost:{connectionMode.Port}";
    builder.WebHost.UseUrls($"http://{host}:{connectionMode.Port}");
}

QuestPDF.Settings.License = LicenseType.Community;

// 1. Modules (DbContext par module, CQRS, API inter-modules) + interface partagée
builder.Services.AddHttpContextAccessor();
builder.Services.AddGemiModules(builder.Configuration);

// 2. Authentification locale par cookie (12 h, hors ligne)
builder.Services.AddSingleton<SessionCookieEvents>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "gemi_session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.ExpireTimeSpan = TimeSpan.FromHours(12);
        options.SlidingExpiration = false;
        options.LoginPath = "/login";
        options.LogoutPath = "/logout";
        options.AccessDeniedPath = "/login";
        options.EventsType = typeof(SessionCookieEvents);
    });
builder.Services.AddAuthorization();
builder.Services.AddCascadingAuthenticationState();

// 3. MVC (host + Areas des modules) et composants Blazor Server pour les écrans interactifs
builder.Services.AddControllersWithViews(options =>
    {
        options.Filters.Add(new AuthorizeFilter(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build()));
    })
    .AddGemiModuleParts();
// Réseau local et onglets en arrière-plan (le navigateur y ralentit les minuteries) : le serveur attend le poste plus
// longtemps avant de couper (2 min au lieu de 30 s) et garde l'écran en mémoire 30 min après une coupure (veille,
// câble, Wi-Fi), pour qu'il reprenne là où il en était au lieu d'afficher « Rejoining the server ».
builder.Services.AddServerSideBlazor(options =>
    {
        options.DetailedErrors = builder.Environment.IsDevelopment();
        options.DisconnectedCircuitRetentionPeriod = TimeSpan.FromMinutes(30);
    })
    .AddHubOptions(options =>
    {
        options.ClientTimeoutInterval = TimeSpan.FromMinutes(2);
        options.HandshakeTimeout = TimeSpan.FromSeconds(30);
        options.KeepAliveInterval = TimeSpan.FromSeconds(15);
    });
builder.Services.AddScoped<CircuitHandler, CircuitContextHandler>();

builder.Services.AddSingleton<GEMI.Web.DataMigration.SqliteImporter>();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();

var app = builder.Build();

// Port déjà occupé (GEMI déjà lancé sur ce PC, ou autre logiciel) : message clair au lieu d'un arrêt « Host[11] ».
var listenUrl = (builder.Configuration["Urls"] ?? "http://localhost:37700").Split(';', StringSplitOptions.RemoveEmptyEntries)[0]
    .Replace("0.0.0.0", "localhost").Replace("://*", "://localhost").Replace("://+", "://localhost");
var listenPort = Uri.TryCreate(listenUrl, UriKind.Absolute, out var listenUri) ? listenUri.Port : 37700;
if (PortInUse(listenPort))
{
    var localUrl = $"http://localhost:{listenPort}";
    if (await IsGemiAsync(localUrl))
    {
        // Ce GEMI tourne déjà (tâche de démarrage, autre fenêtre) : on ouvre simplement le navigateur dessus.
        Console.WriteLine($"GEMI est deja lance sur ce PC : ouverture de {localUrl}");
        LogStartup($"Deja lance sur {localUrl} : arret");
        if (Environment.UserInteractive)
        {
            try { Process.Start(new ProcessStartInfo { FileName = localUrl, UseShellExecute = true }); } catch { /* navigateur indisponible */ }
        }
        return;
    }
    // Port pris par un autre logiciel (ex. l'ancienne version Node.js de GEMI) : premier port libre suivant.
    var freePort = Enumerable.Range(listenPort + 1, 50).FirstOrDefault(port => !PortInUse(port));
    if (freePort == 0)
    {
        Console.WriteLine($"Le port {listenPort} et les 50 suivants sont occupes : choisissez un port dans data\\connection.json.");
        Environment.ExitCode = 2;
        return;
    }
    var bindHost = (builder.Configuration["Urls"] ?? "").Contains("localhost", StringComparison.OrdinalIgnoreCase) ? "localhost" : "0.0.0.0";
    app.Urls.Clear();
    app.Urls.Add($"http://{bindHost}:{freePort}");
    LogStartup($"Port {listenPort} occupe : utilisation du port {freePort}");
    builder.Configuration["BrowserUrl"] = $"http://localhost:{freePort}";
    Console.WriteLine("=================================================================");
    Console.WriteLine($"  ATTENTION : le port {listenPort} est utilise par un autre logiciel");
    Console.WriteLine($"  (souvent l'ancienne version de GEMI). GEMI utilise le port {freePort}.");
    Console.WriteLine("  Pour un port fixe : Administration > Connexion & reseau.");
    Console.WriteLine("=================================================================");
}

// 4. Base de données : création, migrations de chaque module, données de départ.
//    « GEMI.exe --import-sqlite chemin\gemi.db » reprend les données de l'ancienne version puis s'arrête.
var migrator = app.Services.GetRequiredService<DatabaseMigrator>();
var importIndex = Array.IndexOf(args, "--import-sqlite");
if (importIndex >= 0)
{
    var source = args.ElementAtOrDefault(importIndex + 1) ?? throw new ArgumentException("Chemin de gemi.db manquant après --import-sqlite.");
    await migrator.MigrateAsync(seed: false);
    var importer = app.Services.GetRequiredService<GEMI.Web.DataMigration.SqliteImporter>();
    var report = await importer.ImportAsync(source, args.Contains("--replace"));
    Console.WriteLine(report);
    await migrator.SeedAsync();
    return;
}
LogStartup("Base de donnees : migration");
await migrator.MigrateAsync();
LogStartup("Base de donnees : prete");

// 5. Pipeline HTTP
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
}
app.UseStatusCodePagesWithReExecute("/Home/Error", "?code={0}");

app.UseStaticFiles();
app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<RequestContextMiddleware>();

app.MapBlazorHub();
// Identifie cette application (détection d'une instance déjà lancée sur le même port).
app.MapGet("/api/gemi-host", () => "GEMI-MVC").AllowAnonymous();
// Point de santé public (écran de connexion, installateur, postes utilisateurs) : même JSON que Next.js.
app.MapOrganizationProfile();
app.MapControllers();
app.MapControllerRoute("areas", "{area:exists}/{controller=Home}/{action=Index}/{id?}");
app.MapControllerRoute("default", "{controller=Home}/{action=Index}/{id?}");

var autoOpenBrowser = builder.Configuration.GetValue("AutoOpenBrowser", false);
var browserUrl = builder.Configuration["BrowserUrl"] ?? "http://localhost:37700";
app.Lifetime.ApplicationStarted.Register(() =>
{
    LogStartup($"Application demarree : {string.Join(", ", app.Urls)}");
    try
    {
        var port = new Uri(browserUrl).Port;
        var lanUrls = Dns.GetHostAddresses(Dns.GetHostName())
            .Where(ip => ip.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ip))
            .Select(ip => $"http://{ip}:{port}");
        Console.WriteLine("=================================================================");
        Console.WriteLine("  LOGECI / GEMI - ASP.NET Core MVC (hors ligne, reseau local)");
        Console.WriteLine($"  Acces local (ce PC) : {browserUrl}");
        foreach (var url in lanUrls)
        {
            Console.WriteLine($"  Acces reseau local  : {url}");
        }
        Console.WriteLine("  Ne fermez pas cette fenetre tant que l'application est utilisee.");
        Console.WriteLine("=================================================================");
        if (autoOpenBrowser)
        {
            Process.Start(new ProcessStartInfo { FileName = browserUrl, UseShellExecute = true });
        }
    }
    catch
    {
        // L'affichage des adresses est informatif.
    }
});

try
{
    app.Run();
    LogStartup("Arret normal");
}
catch (Exception ex)
{
    LogStartup($"ERREUR : {ex}");
    throw;
}

static bool PortInUse(int port)
{
    // 1. Un programme répond déjà sur ce port (IPv4 ou IPv6, comme node / l'ancienne version de GEMI).
    foreach (var address in new[] { IPAddress.Loopback, IPAddress.IPv6Loopback })
    {
        try
        {
            using var client = new TcpClient(address.AddressFamily);
            if (client.ConnectAsync(address, port).Wait(300) && client.Connected) return true;
        }
        catch
        {
            // Rien n'écoute à cette adresse.
        }
    }
    // 2. Le port est réservé sans répondre : l'ouverture d'écoute échoue.
    foreach (var address in new[] { IPAddress.Any, IPAddress.IPv6Any })
    {
        try
        {
            var probe = new TcpListener(address, port);
            probe.Start();
            probe.Stop();
        }
        catch (SocketException ex) when (ex.SocketErrorCode is SocketError.AddressAlreadyInUse or SocketError.AccessDenied)
        {
            return true;
        }
        catch (SocketException)
        {
            // IPv6 désactivé sur ce poste : sans importance.
        }
    }
    return false;
}

static async Task<bool> IsGemiAsync(string url)
{
    try
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
        return (await http.GetStringAsync($"{url}/api/gemi-host")).Trim() == "GEMI-MVC";
    }
    catch
    {
        return false;
    }
}
