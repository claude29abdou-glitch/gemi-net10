; Installateur Windows de GEMI (.NET 10), reprise de installer/GEMI.nsi de la version Next.js.
; Compilé par deploy\construire-installateur.ps1 (Inno Setup 6) :
;   ISCC.exe /DSourceDir=<publish\GEMI-win-x64> /DAppVersion=<version> /DOutputDir=<publish> GEMI.iss
;
; Deux rôles :
;  - PC administrateur : application autonome (runtime .NET inclus) dans Program Files, base dans
;    C:\ProgramData\GEMI\data (créée au premier démarrage), démarrage avec Windows (tâche planifiée SYSTEM),
;    pare-feu ouvert sur le port choisi (37700 par défaut), raccourci vers http://localhost:<port>.
;  - Poste utilisateur : aucune base ni application installée ; vérifie que le PC administrateur répond, puis crée
;    un raccourci vers http://<PC administrateur>:<port>.
; Réinstallation : la base et les sauvegardes sont conservées par défaut ; « Tout supprimer » demande deux confirmations.

#ifndef SourceDir
  #error "SourceDir doit être fourni par construire-installateur.ps1"
#endif
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef OutputDir
  #define OutputDir "."
#endif

#define DefaultPort "37700"
#define TaskName "GEMI"
#define FirewallRule "GEMI - reseau local"

[Setup]
AppId={{6F0C2B4E-7B4A-4E7B-9C1E-3C8B5C0E6A37}
AppName=GEMI - Gestion des équipements informatiques
AppVersion={#AppVersion}
AppPublisher=GEMI
DefaultDirName={autopf}\GEMI
DefaultGroupName=GEMI
DisableProgramGroupPage=yes
OutputDir={#OutputDir}
OutputBaseFilename=GEMI-Setup-{#AppVersion}
SetupIconFile=GEMI.ico
UninstallDisplayIcon={app}\GEMI.ico
UninstallDisplayName=GEMI - Gestion des équipements informatiques
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no
SetupLogging=yes

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Dirs]
; Journaux du service (compte SYSTEM) à côté de GEMI.exe.
Name: "{app}\logs"; Check: IsAdminRole
Name: "{code:DataRoot}\data"; Check: IsAdminRole
Name: "{code:DataRoot}\backups"; Check: IsAdminRole

[Files]
; Scripts d'installation, extraits dans un dossier temporaire avant la copie des fichiers.
Source: "Verifier-PosteAdmin.ps1"; Flags: dontcopy
Source: "Arreter-GEMI.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "GEMI.ico"; DestDir: "{app}"; Flags: ignoreversion
; Application publiée (PC administrateur seulement), sans les données éventuelles de la publication.
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "\data\*,\logs\*,\backups\*,*.pdb"; \
  Flags: ignoreversion recursesubdirs createallsubdirs; Check: IsAdminRole

[INI]
Filename: "{app}\GEMI.url"; Section: "InternetShortcut"; Key: "URL"; String: "{code:ShortcutUrl}"
Filename: "{app}\GEMI.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\GEMI.ico"
Filename: "{app}\GEMI.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"

[Icons]
Name: "{commondesktop}\GEMI"; Filename: "{app}\GEMI.url"; IconFilename: "{app}\GEMI.ico"
Name: "{group}\GEMI"; Filename: "{app}\GEMI.url"; IconFilename: "{app}\GEMI.ico"
Name: "{group}\Diagnostic GEMI"; Filename: "{app}\diagnostic.cmd"; WorkingDir: "{app}"; Check: IsAdminRole
Name: "{group}\Désinstaller GEMI"; Filename: "{uninstallexe}"

[UninstallDelete]
Type: files; Name: "{app}\GEMI.url"
Type: files; Name: "{app}\gemi-installation.cmd"
Type: filesandordirs; Name: "{app}\logs"

[Code]
var
  RolePage: TInputOptionWizardPage;
  ClientPage: TInputQueryWizardPage;
  PortPage: TInputQueryWizardPage;
  DataPage: TInputOptionWizardPage;
  RemoveDataOnUninstall: Boolean;

function IsAdminRole: Boolean;
begin
  Result := RolePage.SelectedValueIndex = 0;
end;

function DataRoot(Param: String): String;
begin
  Result := ExpandConstant('{commonappdata}\GEMI');
end;

function DataDir: String;
begin
  Result := DataRoot('') + '\data';
end;

function SelectedPort: String;
begin
  if IsAdminRole then
    Result := Trim(PortPage.Values[0])
  else
    Result := Trim(ClientPage.Values[1]);
end;

function ShortcutUrl(Param: String): String;
begin
  if IsAdminRole then
    Result := 'http://localhost:' + SelectedPort
  else
    Result := 'http://' + Trim(ClientPage.Values[0]) + ':' + SelectedPort;
end;

function ValidPort(Value: String): Boolean;
var
  Port: Integer;
begin
  Port := StrToIntDef(Trim(Value), -1);
  Result := (Port >= 1024) and (Port <= 65535) and (IntToStr(Port) = Trim(Value));
end;

function ValidAddress(Value: String): Boolean;
var
  I: Integer;
  C: Char;
begin
  Result := Length(Value) > 0;
  for I := 1 to Length(Value) do
  begin
    C := Value[I];
    if not (((C >= 'a') and (C <= 'z')) or ((C >= 'A') and (C <= 'Z')) or ((C >= '0') and (C <= '9')) or (C = '.') or (C = '-')) then
      Result := False;
  end;
end;

function PowerShell(Arguments: String; var ExitCode: Integer): Boolean;
begin
  Result := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -ExecutionPolicy Bypass ' + Arguments, '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
end;

function CheckAdminPc(Address, Port: String; WaitSeconds: Integer): Integer;
var
  ExitCode: Integer;
begin
  ExtractTemporaryFile('Verifier-PosteAdmin.ps1');
  if not PowerShell('-File "' + ExpandConstant('{tmp}\Verifier-PosteAdmin.ps1') + '" -Address "' + Address +
    '" -Port ' + Port + ' -WaitSeconds ' + IntToStr(WaitSeconds), ExitCode) then
    ExitCode := 1;
  Result := ExitCode;
end;

procedure RunHidden(FileName, Params: String);
var
  ExitCode: Integer;
begin
  if not Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
    Log('Échec du lancement : ' + FileName + ' ' + Params)
  else
    Log(FileName + ' ' + Params + ' -> ' + IntToStr(ExitCode));
end;

procedure InitializeWizard;
begin
  RolePage := CreateInputOptionPage(wpWelcome,
    'Rôle de ce PC', 'Choisissez le rôle de ce PC sur le réseau local.',
    'Le PC administrateur héberge la base GEMI et la partage. Les postes utilisateurs ouvrent GEMI dans le navigateur, ' +
    'sans base locale.', True, False);
  RolePage.Add('PC administrateur : héberge la base et partage GEMI');
  RolePage.Add('Poste utilisateur : se connecte au PC administrateur');
  RolePage.SelectedValueIndex := 0;

  ClientPage := CreateInputQueryPage(RolePage.ID,
    'PC administrateur', 'Où se trouve GEMI sur le réseau local ?',
    'Indiquez l''adresse IP ou le nom du PC administrateur, et le port affiché par GEMI sur ce PC.');
  ClientPage.Add('Adresse du PC administrateur :', False);
  ClientPage.Add('Port :', False);
  ClientPage.Values[1] := '{#DefaultPort}';

  PortPage := CreateInputQueryPage(ClientPage.ID,
    'Configuration réseau', 'Port utilisé par GEMI sur ce PC.',
    'Les postes utilisateurs ouvriront http://<ce PC>:<port>. Gardez 37700 sauf si ce port est déjà utilisé.');
  PortPage.Add('Port :', False);
  PortPage.Values[0] := '{#DefaultPort}';

  DataPage := CreateInputOptionPage(PortPage.ID,
    'Données existantes', 'Des données GEMI sont déjà présentes sur ce PC.',
    'Attention : « Tout supprimer » efface la base, les sauvegardes, les pièces jointes et la configuration GEMI de ce PC. ' +
    'Cette action est irréversible. La nouvelle base ne contiendra que les références initiales et le compte administrateur.',
    True, False);
  DataPage.Add('Conserver la base et les sauvegardes existantes (recommandé)');
  DataPage.Add('Tout supprimer et installer une application neuve');
  DataPage.SelectedValueIndex := 0;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if PageID = ClientPage.ID then Result := IsAdminRole;
  if PageID = PortPage.ID then Result := not IsAdminRole;
  if PageID = DataPage.ID then Result := (not IsAdminRole) or (not DirExists(DataRoot('')));
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Status: Integer;
begin
  Result := True;
  if CurPageID = PortPage.ID then
  begin
    if not ValidPort(PortPage.Values[0]) then
    begin
      MsgBox('Le port réseau doit être un nombre entre 1024 et 65535.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = ClientPage.ID then
  begin
    if not ValidAddress(Trim(ClientPage.Values[0])) then
    begin
      MsgBox('Indiquez l''adresse IP ou le nom du PC administrateur (lettres, chiffres, points et tirets).', mbError, MB_OK);
      Result := False;
    end
    else if not ValidPort(ClientPage.Values[1]) then
    begin
      MsgBox('Le port réseau doit être un nombre entre 1024 et 65535.', mbError, MB_OK);
      Result := False;
    end
    else
    begin
      // Le poste utilisateur n'est installé que si le PC administrateur répond (reprise de Check-ClientReady.ps1).
      Status := CheckAdminPc(Trim(ClientPage.Values[0]), SelectedPort, 0);
      if Status = 1 then
      begin
        MsgBox('Impossible de joindre GEMI sur ' + Trim(ClientPage.Values[0]) + ':' + SelectedPort + '.' + #13#10 +
          'Vérifiez l''adresse, le port, que GEMI est démarré sur le PC administrateur et que son pare-feu autorise ce port.',
          mbError, MB_OK);
        Result := False;
      end
      else if Status = 2 then
        MsgBox('Le PC administrateur répond. Son administrateur doit encore définir son mot de passe et créer les comptes ' +
          'utilisateurs avant que ce poste puisse se connecter.', mbInformation, MB_OK);
    end;
  end
  else if CurPageID = DataPage.ID then
  begin
    if DataPage.SelectedValueIndex = 1 then
    begin
      if MsgBox('Supprimer définitivement toutes les données GEMI de ce PC (base, sauvegardes, pièces jointes) ?',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2) <> IDYES then
        Result := False
      else if MsgBox('Dernière confirmation : cette suppression est irréversible. Continuer ?',
        mbError, MB_YESNO or MB_DEFBUTTON2) <> IDYES then
        Result := False;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExitCode: Integer;
  Params: String;
begin
  Result := '';
  // Les fichiers d'un GEMI en cours d'exécution ne peuvent pas être remplacés : arrêt avant la copie.
  if FileExists(ExpandConstant('{app}\GEMI.exe')) or (IsAdminRole and (DataPage.SelectedValueIndex = 1)) then
  begin
    ExtractTemporaryFile('Arreter-GEMI.ps1');
    Params := '-File "' + ExpandConstant('{tmp}\Arreter-GEMI.ps1') + '" -InstallDir "' + ExpandConstant('{app}') + '"';
    if IsAdminRole and DirExists(DataRoot('')) and (DataPage.SelectedValueIndex = 1) then
      Params := Params + ' -RemoveData -DataRoot "' + DataRoot('') + '"';
    if not PowerShell(Params, ExitCode) or (ExitCode <> 0) then
      Result := 'GEMI n''a pas pu être arrêté ou ses anciennes données n''ont pas pu être supprimées. ' +
        'Fermez GEMI, puis relancez l''installation (au besoin après un redémarrage).';
  end;
end;

procedure WriteServerConfiguration;
var
  Lines: TArrayOfString;
begin
  // Emplacement de la base, des sauvegardes et des pièces jointes (lu par gemi-service.cmd et demarrer.cmd).
  SetArrayLength(Lines, 5);
  Lines[0] := '@echo off';
  Lines[1] := 'REM Ecrit par l''installateur GEMI : donnees dans ' + DataRoot('');
  Lines[2] := 'set "ConnectionStrings__Sqlite=Data Source=' + DataDir + '\gemi.db"';
  Lines[3] := 'set "BackupDirectory=' + DataRoot('') + '\backups"';
  Lines[4] := 'set "AutoOpenBrowser=false"';
  SaveStringsToFile(ExpandConstant('{app}\gemi-installation.cmd'), Lines, False);

  // Mode « server » (écoute sur le réseau local) et port choisi : connection.json à côté de la base.
  SaveStringToFile(DataDir + '\connection.json',
    '{' + #13#10 + '  "mode": "server",' + #13#10 + '  "port": ' + SelectedPort + ',' + #13#10 +
    '  "server_address": ""' + #13#10 + '}', False);
end;

procedure StartServer;
var
  Status: Integer;
begin
  // Démarrage avec Windows, sans session ouverte (comme installer-demarrage-auto.cmd).
  RunHidden(ExpandConstant('{sys}\schtasks.exe'), '/Create /TN "{#TaskName}" /TR "\"' + ExpandConstant('{app}') +
    '\gemi-service.cmd\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F');
  // Pare-feu : GEMI.exe seulement, sur le port choisi, réseaux privés et de domaine (jamais public).
  RunHidden(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall delete rule name="{#FirewallRule}"');
  RunHidden(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall add rule name="{#FirewallRule}" dir=in action=allow ' +
    'program="' + ExpandConstant('{app}\GEMI.exe') + '" protocol=TCP localport=' + SelectedPort + ' profile=private,domain enable=yes');
  RunHidden(ExpandConstant('{sys}\schtasks.exe'), '/Run /TN "{#TaskName}"');

  // Contrôle final (reprise de Check-AdminReady.cjs) : GEMI répond-il, et le compte admin est-il prêt ?
  WizardForm.StatusLabel.Caption := 'Démarrage de GEMI et vérification...';
  Status := CheckAdminPc('localhost', SelectedPort, 90);
  if Status = 1 then
    MsgBox('GEMI est installé mais ne répond pas encore sur le port ' + SelectedPort + '.' + #13#10 +
      'Consultez ' + ExpandConstant('{app}') + '\logs\gemi.log ou lancez « Diagnostic GEMI » depuis le menu Démarrer.',
      mbError, MB_OK)
  else if Status = 2 then
    MsgBox('GEMI est démarré.' + #13#10#13#10 + 'Première utilisation : connectez-vous avec le compte « admin » sans mot de passe, ' +
      'définissez son mot de passe, puis créez les comptes des utilisateurs. Les postes utilisateurs pourront ensuite ' +
      'être installés avec l''adresse http://' + GetComputerNameString + ':' + SelectedPort + '.', mbInformation, MB_OK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    // Un poste utilisateur ne garde ni service ni règle de pare-feu d'une ancienne installation administrateur.
    if not IsAdminRole then
    begin
      RunHidden(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "{#TaskName}" /F');
      RunHidden(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall delete rule name="{#FirewallRule}"');
      Exit;
    end;
    WriteServerConfiguration;
    StartServer;
  end;
end;

// ---------------------------------------------------------------- désinstallation

function InitializeUninstall: Boolean;
begin
  Result := True;
  RemoveDataOnUninstall := False;
  if DirExists(DataRoot('')) then
    if MsgBox('Supprimer aussi les données GEMI de ce PC (base, sauvegardes, pièces jointes) ?' + #13#10 +
      'Choisissez « Non » pour les conserver (recommandé).', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      RemoveDataOnUninstall := MsgBox('Dernière confirmation : la suppression des données est irréversible. Continuer ?',
        mbError, MB_YESNO or MB_DEFBUTTON2) = IDYES;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ExitCode: Integer;
  Params: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    Params := '-File "' + ExpandConstant('{app}\Arreter-GEMI.ps1') + '" -InstallDir "' + ExpandConstant('{app}') + '"';
    if RemoveDataOnUninstall then Params := Params + ' -RemoveData -DataRoot "' + DataRoot('') + '"';
    PowerShell(Params, ExitCode);
    RunHidden(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "{#TaskName}" /F');
    { Sauvegarde quotidienne éventuelle (deploy\serveur\installer-sauvegarde-quotidienne.cmd). }
    RunHidden(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "{#TaskName}-Sauvegarde" /F');
    RunHidden(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall delete rule name="{#FirewallRule}"');
  end;
end;
