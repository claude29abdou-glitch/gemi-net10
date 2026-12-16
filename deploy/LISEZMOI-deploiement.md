# Déploiement de LOGECI / GEMI sur le serveur hors ligne

## 0. Installateur Windows (recommandé)

Sur le poste de développement, avec [Inno Setup 6](https://jrsoftware.org/isinfo.php) installé (gratuit, une seule fois) :

```
deploy\construire-installateur.cmd        (double-clic)
```

Produit `publish\GEMI-Setup-<version>.exe` (publication autonome sans données, runtime .NET inclus). Journal : `deploy\construire-installateur.log`.

L'installateur demande le rôle du PC :

- **PC administrateur** : GEMI dans `C:\Program Files\GEMI`, données dans `C:\ProgramData\GEMI` (`data\gemi.db`, `data\connection.json`, `backups\`),
  base créée au premier démarrage, démarrage avec Windows (tâche planifiée « GEMI »), pare-feu ouvert sur le port choisi
  (37700 par défaut, réseaux privés et de domaine), raccourci « GEMI » vers `http://localhost:37700`.
  À la fin, l'installateur vérifie que GEMI répond. Première utilisation : compte `admin` sans mot de passe, à définir aussitôt,
  puis créer les comptes des utilisateurs.
- **Poste utilisateur** : saisir l'adresse IP ou le nom du PC administrateur et le port. L'installation n'a lieu que si
  GEMI y répond. Seul un raccourci vers `http://<PC administrateur>:37700` est créé, sans base ni application.

Réinstallation : la base et les sauvegardes sont **conservées** par défaut ; « Tout supprimer » demande deux confirmations.
Désinstallation : arrêt de GEMI, retrait de la tâche planifiée et de la règle de pare-feu ; les données sont conservées
sauf si vous confirmez deux fois leur suppression.

Passage d'une copie du zip à l'installateur : arrêter l'ancienne copie (`arreter.cmd`, puis `desinstaller-demarrage-auto.cmd`
en administrateur), installer, arrêter la tâche « GEMI » (`schtasks /End /TN GEMI`), copier l'ancien dossier `data\`
dans `C:\ProgramData\GEMI\data\`, puis relancer la tâche (`schtasks /Run /TN GEMI`).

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

## 2 bis. Sauvegarde et restauration

Dans le dossier de GEMI (`C:\Program Files\GEMI` avec l'installateur) :

- `sauvegarder.cmd` : sauvegarde cohérente et contrôlée de la base, possible même quand GEMI est ouvert
  (`GEMI.exe --backup`). Elle va dans le dossier choisi dans Administration, sinon dans `backups\` à côté de la base.
- `installer-sauvegarde-quotidienne.cmd` (en administrateur) : tâche planifiée « GEMI-Sauvegarde » chaque jour
  à 18:00 (`installer-sauvegarde-quotidienne.cmd 20:30` pour une autre heure), en plus de la sauvegarde automatique de GEMI.
  La désinstallation retire aussi cette tâche.
- `restaurer.cmd chemin\sauvegarde.db` (ou glisser le fichier `.db` sur le script, en administrateur) : GEMI doit être
  arrêté (`arreter.cmd`, ou `schtasks /End /TN GEMI` avec l'installateur). La sauvegarde est vérifiée avant d'être
  utilisée ; une copie de sécurité de la base actuelle (`logeci-before-restore-…`) et un fichier de retour arrière
  (`gemi.db.before-restore-…`) sont gardés. Relancer ensuite GEMI (`schtasks /Run /TN GEMI`).

Si GEMI ne répond plus, chaque page affiche « GEMI est actuellement indisponible » et se rétablit seule
quand GEMI répond de nouveau.

## 3. Mise à jour

1. `arreter.cmd` sur le serveur, puis sauvegarder le dossier `data\`.
2. Remplacer tous les fichiers **sauf** `data\` (et `appsettings.json` si vous l'avez modifié).
3. Relancer : `schtasks /Run /TN GEMI` (ou redémarrer le serveur).

## 4. Hébergement IIS (serveur partagé avec d'autres applications)

Prérequis sur le serveur : rôle IIS avec **Protocole WebSocket**, puis **.NET 10 Hosting Bundle**
(son installation redémarre IIS : prévoir un court arrêt des autres sites).

Depuis le dossier publié, clic droit sur `installer-iis.cmd` > **Exécuter en tant qu'administrateur** :

- crée (ou met à jour) un pool dédié `SIGMAT` (sans code managé, toujours démarré, recyclage à 03:00 sans chevauchement)
  et un site dédié `SIGMAT` sur le port 37700 ; les autres sites et pools ne sont jamais modifiés,
  et le script s'arrête si le port est déjà pris ;
- copie l'application dans `D:\Sites\SIGMAT\app`, les données vivent dans `D:\Sites\SIGMAT\data` (jamais écrasées) ;
- règle `web.config`, les droits NTFS du pool, le pare-feu, puis vérifie que SIGMAT répond.

Options : `-Racine`, `-Port`, `-NomHote`, et `-Base chemin\gemi.db` pour reprendre une base existante à la première installation.
Mise à jour : relancer le même script depuis la nouvelle publication (SIGMAT passe hors ligne le temps de la copie).
SQL Server : se connecter en administrateur, puis Paramètres › SQL Server (migration, bascule, copie locale gemi.db).
