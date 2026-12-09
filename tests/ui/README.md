# Tests d'interface de GEMI

Ces scénarios s'exécutent dans un vrai navigateur, sur un GEMI démarré pour l'occasion. Celui-ci utilise une base neuve dans un dossier temporaire et un port libre. La base réelle (`data\gemi.db`) n'est jamais touchée.

| Scénario | Ce qui est vérifié |
|---|---|
| `01-premiere-connexion` | Le compte `admin` sans mot de passe doit d'abord en définir un. Les autres pages restent fermées jusque-là. Ensuite, le mot de passe vide ne fonctionne plus. |
| `02-pages` | Chaque écran du menu et chacun de ses onglets s'affichent sans erreur. Le passage en arabe met la page de droite à gauche. |
| `03-sqlserver` | Si un SQL Server de test est indiqué : migration avec bascule depuis Paramètres › SQL Server, puis tous les écrans sur SQL Server, puis retour à SQLite. |

Un écran est en erreur dans l'un de ces cas :
- une erreur JavaScript ;
- le bandeau d'erreur Blazor ;
- l'écran « GEMI indisponible » ;
- une erreur dans le journal du serveur. Les erreurs inattendues sont journalisées avec le nom de l'opération, même quand l'écran n'affiche qu'un message.

## Lancer les tests (poste Windows)

```cmd
dotnet build src\GEMI.Web
cd tests\ui
npm install
npm test
```

Sous Windows, les tests utilisent Microsoft Edge, déjà installé : aucun navigateur n'est téléchargé.

## Variables utiles

| Variable | Rôle |
|---|---|
| `GEMI_TEST_SQLSERVER` | Chaîne de connexion d'un SQL Server de **test**, par exemple `Server=localhost,1433;User Id=sa;Password=…;TrustServerCertificate=True`. Elle active le scénario 03. Si `sqlcmd` est disponible, la base créée par l'essai est supprimée à la fin. |
| `GEMI_UI_APP` | Chemin de `GEMI.dll` ou de `GEMI.exe`, pour tester une version publiée. Par défaut : la sortie Debug de `src\GEMI.Web`. |
| `GEMI_UI_BROWSER` | `msedge`, `chrome` ou `chromium`. |
| `GEMI_UI_EXECUTABLE` | Chemin d'un Chrome ou Chromium déjà installé. |
| `GEMI_UI_KEEP=1` | Garde le dossier temporaire : base, `serveur.log` et captures d'écran. Il est toujours gardé en cas d'échec. |
