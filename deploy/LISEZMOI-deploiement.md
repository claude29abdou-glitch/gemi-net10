# Déploiement de LOGECI / GEMI sur le serveur hors ligne

## 1. Sur le poste de développement

```
deploy\publish.cmd        (double-clic)
```

Produit `publish\GEMI-win-x64\` et une archive `publish\GEMI-win-x64-AAAAMMJJ-HHMM.zip`.
La publication est **autonome** : le runtime .NET est inclus, rien à installer sur le serveur.
Elle embarque la base de travail `data\gemi.db` et les pièces jointes `data\uploads\` (option `-NoData` pour les exclure).
Si la restauration des paquets échoue, lancer une fois `deploy\restore-offline.ps1` sur un poste connecté.

## 2. Sur le serveur (Windows x64, sans Internet)

1. Copier le zip et l'extraire, par ex. dans `D:\GEMI`.
2. Essai : double-clic sur `demarrer.cmd`, puis ouvrir `http://localhost:37700`.
3. Mise en service : clic droit sur `installer-demarrage-auto.cmd` > **Exécuter en tant qu'administrateur**
   (démarrage avec Windows, journal dans `logs\gemi.log`, port 37700 ouvert dans le pare-feu).
4. Les postes du réseau ouvrent `http://<nom-ou-IP-du-serveur>:37700`.

Le port et le mode réseau se règlent dans **Administration > Connexion & réseau** (fichier `data\connection.json`),
ou dans `appsettings.json` (`Urls`). Les sauvegardes automatiques quotidiennes vont dans `backups\`
(ou le dossier choisi dans Administration).

Toujours lancer GEMI par `demarrer.cmd` (ou la tâche de démarrage automatique), pas par un double-clic sur `GEMI.exe` :
ces scripts désactivent la protection W^X de .NET, incompatible avec certains antivirus et pilotes de sécurité
(sinon GEMI s'arrête aussitôt avec l'erreur 0xc0000005 dans coreclr.dll). En cas de souci : `diagnostic.cmd`.

## 3. Mise à jour

1. `arreter.cmd` sur le serveur, puis sauvegarder le dossier `data\`.
2. Remplacer tous les fichiers **sauf** `data\` (et `appsettings.json` si vous l'avez modifié).
3. Relancer : `schtasks /Run /TN GEMI` (ou redémarrer le serveur).

## 4. Hébergement IIS (facultatif)

`web.config` est fourni (module ASP.NET Core V2, WebSockets activés pour les écrans interactifs).
Le module « ASP.NET Core Hosting Bundle » doit alors être installé sur le serveur.
