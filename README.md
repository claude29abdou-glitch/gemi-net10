# LOGECI / GEMI — ASP.NET Core MVC (modulaire, SQLite, hors ligne)

Réécriture de l'application GEMI (Next.js + SQLite, `gestion_equip_info`) en **ASP.NET Core MVC .NET 10**
sur la **même base SQLite `gemi.db`** que la version Next.js, selon l'architecture modulaire de `architecture_net_mvc_modulaire.txt`.
Les écrans interactifs sont des **composants Blazor Server** hébergés dans les vues MVC ; les classes
Tailwind, les icônes Lucide et les textes FR/AR sont repris tels quels pour garder les mêmes vues.

## Structure

```
GEMI.sln · nuget.config (flux local packages-offline) · Directory.Build.props · Directory.Packages.props
src/
  GEMI.Web/                     HOST : Program.cs, mise en page, barre latérale, tableau de bord, import SQLite
  Shared/GEMI.SharedKernel/     CQRS, session SQL partagée entre modules, DbContext de base, rôles, audit
  Shared/GEMI.SharedUI/         Traductions FR/AR, icônes Lucide, badges d'état, confirmation, formats de date
  Modules/<Module>/
    <Module>.Contracts/         API publique (I<Module>Api, DTO)
    <Module>.Core/              Domain/, Features/, Persistence/ (DbContext, Configurations, Migrations), Dashboard/
    <Module>.Web/               RCL : Areas/<Module>/Controllers + Views, composants Blazor
tests/Identite.Tests            Compatibilité scrypt avec les mots de passe de l'ancienne base
tests/Organisation.Tests        Relecture du modèle Excel des structures, exports
tests/GEMI.IntegrationTests     Tests d'intégration : tous les modules sur une base SQLite jetable (voir « Tests »)
tools/css/build-css.mjs         Compilation Tailwind → wwwroot/css/site.css (poste de développement)
deploy/                         restore-offline.ps1, publish.ps1, web.config, LISEZMOI-deploiement.md
```

Un module n'écrit jamais dans les tables d'un autre module. Organisation publie des points d'extension
(`Organisation.Contracts/Extensibility`) : compteurs et dossiers fournis par Equipements, Documents et Consommables,
transfert de responsabilité du matériel (Equipements), instantanés des documents émis (Documents, Acquisitions).
Seuls les écrans de consultation (tableau de bord, registre du matériel) joignent en lecture seule les schémas de
référence (catégories, structures, emplacements, documents C11/C12) pour filtrer et trier en SQL.

Les référentiels de lib/metadata-fields.js, comprehensive-categories.js et equipment-components.js (gabarits techniques,
familles, libellés de catégories, types de composants) sont dans `GEMI.SharedKernel/Resources/catalog.json` et
`GEMI.SharedKernel/Catalog/EquipmentCatalog.cs` ; l'export Excel simple (ex-downloadExcel) est `GEMI.SharedKernel/Export/ExcelTable.cs`.

## Base de données : SQLite (gemi.db de la version Next.js)

L'application travaille directement sur le fichier SQLite `gemi.db` de la version Next.js : mêmes tables, mêmes colonnes,
mêmes formats de date (`CURRENT_TIMESTAMP`). La version .NET est **autonome** : si `gemi.db` n'existe pas, elle le crée.
Au démarrage, `GEMI.SharedKernel/Persistence/SqliteSchema.cs` rejoue le schéma de `lib/db.js` (scripts `Persistence/Schema/*.sql`,
repris tels quels, et ajouts de colonnes `ensureColumn`, dans le même ordre) : une base neuve obtient exactement le schéma
d'une installation neuve Next.js, une base Next.js existante est ouverte sans rien recréer ni effacer, une base plus ancienne
reçoit les colonnes manquantes. Les données de départ (compte `admin`, structure, magasins, grades, paramètres, catalogue
des catégories) sont ensuite complétées sans rien écraser. Les évolutions propres à .NET s'ajoutent dans
`SqliteSchema.Migrations` (version gardée dans `PRAGMA user_version`, que la version Next.js n'utilise pas).

Non repris de `lib/db.js` : les réparations ponctuelles d'anciennes données (affectations des C12 annulés, fusion de
catégories, compléments des composants, numéros de série des anciens C12, ancien code de première connexion
`gemi-setup-code.txt`). Elles ont déjà été appliquées aux bases existantes par la version Next.js et ne concernent pas
une base neuve.

- Chaîne `ConnectionStrings:Sqlite` (chemin relatif = dossier de l'application) :
  - développement (`appsettings.Development.json`) : `..\..\data\gemi.db`, soit `GEMI_MVC\data\gemi.db` ;
  - serveur (`appsettings.json`) : `data\gemi.db` à côté de `GEMI.exe`.
- Pendant le développement, `data\gemi.db` est une **copie** de `E:\gestion_equip_info\code\gemi.db` : l'original n'est jamais modifié.
  Pour repartir des données à jour : arrêter l'application puis recopier `code\gemi.db` dans `GEMI_MVC\data\`.
- Réglages de connexion identiques à `lib/db.js` : journal WAL, clés étrangères actives, attente de 5 s si la base est occupée.
- Accès aux données : Dapper sur `Microsoft.Data.Sqlite` (`GEMI.SharedKernel/Persistence/DbSession.cs`) ; les conversions
  SQLite → C# (entiers → bool/int, textes → DateTime, réels → decimal) sont dans `SqliteTypeHandlers.cs`.
- Les DbContext et migrations EF Core des modules (SQL Server, un schéma par module) restent dans le code pour la future
  liaison SQL Server (comme la synchronisation de la version Next.js) ; ils ne sont pas utilisés à l'exécution.

## Démarrer (développement)

```powershell
dotnet build GEMI.sln
dotnet run --project src\GEMI.Web          # http://localhost:5095
```

Au démarrage, l'application ouvre `data\gemi.db`, ou le crée s'il n'existe pas, puis complète le schéma et les données de départ.

## Plus tard : copier gemi.db vers SQL Server (non utilisé pour l'instant)

```powershell
dotnet run --project src\GEMI.Web -- --import-sqlite "C:\chemin\gemi.db"            # base SQL Server vide
dotnet run --project src\GEMI.Web -- --import-sqlite "C:\chemin\gemi.db" --replace  # vide puis réimporte
```

Toutes les tables sont copiées avec leurs identifiants ; les mots de passe restent valables (scrypt compatible Node.js).

## Tests

```powershell
dotnet test GEMI.sln
```

`tests/GEMI.IntegrationTests` démarre les mêmes modules que l'application (`ModuleCatalog`) sur une base **jetable**
créée dans le dossier temporaire, jamais sur `data\gemi.db` :

- `GemiTestHost.StartAsync()` : base vide au schéma de la version Next.js (`Fixtures/schema_next.sql`, structure seule)
  puis données de départ des modules, comme au démarrage ;
- `GemiTestHost.StartAsync(TestDatabase.CopyOf(chemin))` : copie d'une base existante ;
- `host.As(Roles.Storekeeper)` : Dispatcher au nom d'un rôle (mêmes transactions et contrôles de droits que l'interface) ;
- `host.QueryAsync` / `host.ScalarAsync` : lecture SQL directe pour vérifier le résultat.

## CSS

Après modification des classes dans une vue ou un composant : `node tools\css\build-css.mjs <dossier node_modules>`
(`npm install` dans `tools\css` la première fois). Le fichier `site.css` produit est livré : le serveur n'a pas besoin de Node.

## Paquets hors ligne

`packages-offline` contient tous les paquets NuGet. Codes QR des étiquettes : QRCoder 1.7.0 (avec ses dépendances
System.Drawing.Common 6.0.0 et Microsoft.Win32.SystemEvents 6.0.0, non utilisées à l'exécution : l'image est un SVG).

## Avancement du portage

| Écran GEMI | État |
|---|---|
| Connexion, verrouillage anti-force brute, session 12 h, FR/AR | Porté |
| Barre latérale (accordéons, compteurs en direct) | Porté |
| Tableau de bord `/` | Porté |
| Administration `/administration` : mot de passe obligatoire / personnel, comptes (création, modification, suppression), journal d'audit, sauvegardes (instantanée, téléchargement .db, restauration, automatique quotidienne), réinitialisation protégée, connexion & réseau (connection.json, appliqué au démarrage) | Porté |
| Schéma SQL Server de tous les modules + import SQLite | Porté |
| Paramètres `/settings` : structures (arbre, import/export Excel, Word), personnel et dossiers, identité, magasins (transfert de responsabilité), catégories, grades | Porté (l'onglet « SQL Server & synchronisation » est supprimé : SQL Server est la base de travail) |
| Équipements `/equipment` (étape 1) : registre filtré/trié/paginé, vues cartes et tableau, export Excel, fiche C1 (composition, mouvements, maintenance), modification et composants | Porté |
| Équipements (étape 2) : saisie C11 groupée et duplication, import Word/Excel (avec ou sans O.M/C11, confirmation du magasin), modèles d'import, étiquettes QR, fiche U1 | Porté |
| Équipements (étape 3) : bordereau C12 depuis le registre (matériel complet ou partiel, consommables, détenteur), opérations sur composants de la fiche C1 (modifier, ajouter depuis le stock magasin, supprimer, détacher, transférer, convertir, réintégrer) | Porté (écritures inter-modules via `IDocumentsApi` et `IConsommablesApi`) |
| Documents C11/C12/C7/C8 + journal C13 `/documents` | Porté |
| Consommables `/consumables` : articles et cumuls, catégories (CRUD, C12 par catégorie), réception sur bon de commande, affectation des réceptions sans bon, registre des réceptions, mouvements et rapport Excel, import Word/Excel (ajout ou alignement du stock, confirmation du magasin) | Porté |
| Maintenance `/maintenance` : bon de dépôt, réparation interne, C7 externe, retour réparé, irréparable (C12 de réintégration exécuté), correction des documents, suppression en cascade, impression des bons de dépôt / d'enlèvement | Porté (à compiler ; écritures inter-modules via `IEquipementsApi` et `IDocumentsApi`) |
| Inventaire `/inventory` : magasin et distribué, équipements et consommables, familles de matériel (autonomes + composants de lots), vue « Détail des pièces », filtres de situation, impression de la situation, export Excel, synthèse du parc | Porté |
| États de sortie `/reports` : dix états (entrées, réformes, distribués, maintenance interne/externe, magasin, tout le parc, consommables), filtres et période, colonnes au choix mémorisées sur le poste, tri, aperçu paginé, PDF serveur (Edge/Chrome headless, repli sur l'impression), impression, Excel avec en-tête officiel | Porté |
| Importation `/import` : sept modèles (Équipement + O.M & C11, O.M, bon de sortie, bon de commande, C11, C12, stock de consommables), modèles Excel / Word, détection du type de fichier, aperçu et options, import groupé (un fichier = un C11), confirmation du magasin | Porté |
| Acquisitions `/acquisitions` : ordre de mouvement (quantitatif ou matériel déjà enregistré, import Word/Excel), C11 établi depuis l'O.M, bon de sortie (matériel avec composants et N° de série collés ou importés, accessoires en stock), modification du C11 / de l'O.M / du bon de sortie synchronisée avec le C11, suppression en cascade, bons de commande de consommables (TVA, remise, caractéristiques par catégorie, rattachement de reçus déjà importés), pièces jointes scannées (`data/uploads/acquisitions`) | Porté (à compiler ; écritures inter-modules via `IEquipementsApi`, `IDocumentsApi` et `IConsommablesApi`) |
