; Installateur SIGMAT pour un serveur IIS (partagé avec d'autres applications).
; Compilé par deploy\construire-installateur-iis.ps1 (Inno Setup 6) :
;   ISCC.exe /DSourceDir=<publish\GEMI-win-x64> /DAppVersion=<version> /DOutputDir=<publish> SIGMAT-IIS.iss
;
; L'assistant demande les emplacements (application, données, sauvegardes), le port, le nom d'hôte éventuel
; et une base gemi.db à reprendre, puis lance installer-iis.ps1 dans le dossier de l'application :
; pool et site « SIGMAT » dédiés, web.config, droits NTFS, pare-feu et vérification finale.
; Les autres sites et pools d'IIS ne sont jamais modifiés. Les données ne sont jamais supprimées.

#ifndef SourceDir
  #error "SourceDir doit être fourni par construire-installateur-iis.ps1"
#endif
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef OutputDir
  #define OutputDir "."
#endif

#define SiteName "SIGMAT"
#define DefaultPort "37700"

[Setup]
AppId={{B3E1D0A2-5C47-4F2B-9A8E-1D6C2F7B4E90}
AppName=SIGMAT (serveur IIS)
AppVersion={#AppVersion}
AppPublisher=SIGMAT
DefaultDirName={sd}\Sites\SIGMAT\app
DisableProgramGroupPage=yes
OutputDir={#OutputDir}
OutputBaseFilename=SIGMAT-IIS-Setup-{#AppVersion}
SetupIconFile=GEMI.ico
UninstallDisplayIcon={app}\GEMI.ico
UninstallDisplayName=SIGMAT (serveur IIS)
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no
SetupLogging=yes
DirExistsWarning=no
UsePreviousAppDir=yes

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Messages]
SelectDirLabel3=Dossier de l'application SIGMAT (fichiers du programme, remplacés à chaque mise à jour).
SelectDirBrowseLabel=Les données et les sauvegardes sont choisies à l'étape suivante, de préférence hors de ce dossier.

[Files]
Source: "GEMI.ico"; DestDir: "{app}"; Flags: ignoreversion
; Application publiée, sans les données, journaux ni sauvegardes éventuels de la publication.
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "\data\*,\logs\*,\backups\*,*.pdb,installer-iis.log"; \
  Flags: ignoreversion recursesubdirs createallsubdirs

[UninstallDelete]
Type: files; Name: "{app}\installer-iis.log"
Type: files; Name: "{app}\app_offline.htm"
Type: filesandordirs; Name: "{app}\logs"

[Code]
var
  FoldersPage: TInputDirWizardPage;
  NetworkPage: TInputQueryWizardPage;
  BasePage: TInputFileWizardPage;

function AppCmd: String;
begin
  Result := ExpandConstant('{sys}\inetsrv\appcmd.exe');
end;

function DataDir: String;
begin
  Result := Trim(FoldersPage.Values[0]);
end;

function BackupDir: String;
begin
  Result := Trim(FoldersPage.Values[1]);
end;

function SelectedPort: String;
begin
  Result := Trim(NetworkPage.Values[0]);
end;

function HostName: String;
begin
  Result := Trim(NetworkPage.Values[1]);
end;

function ValidPort(Value: String): Boolean;
var
  Port: Integer;
begin
  Port := StrToIntDef(Trim(Value), -1);
  Result := (Port >= 1) and (Port <= 65535) and (IntToStr(Port) = Trim(Value));
end;

function ValidHost(Value: String): Boolean;
var
  I: Integer;
  C: Char;
begin
  Result := True;
  for I := 1 to Length(Value) do
  begin
    C := Value[I];
    if not (((C >= 'a') and (C <= 'z')) or ((C >= 'A') and (C <= 'Z')) or ((C >= '0') and (C <= '9')) or (C = '.') or (C = '-')) then
      Result := False;
  end;
end;

function RunHidden(FileName, Params: String): Integer;
var
  ExitCode: Integer;
begin
  if not Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
    ExitCode := -1;
  Log(FileName + ' ' + Params + ' -> ' + IntToStr(ExitCode));
  Result := ExitCode;
end;

function SiteExists: Boolean;
begin
  // appcmd list site "X" rend 0 si le site existe, un code d'erreur sinon.
  Result := FileExists(AppCmd) and (RunHidden(AppCmd, 'list site "{#SiteName}"') = 0);
end;

function InitializeSetup: Boolean;
var
  Missing: String;
begin
  Result := True;
  Missing := '';
  if not FileExists(ExpandConstant('{sys}\inetsrv\appcmd.exe')) then
    Missing := Missing + #13#10 + '- IIS (rôle Serveur Web)';
  if not FileExists(ExpandConstant('{commonpf64}\IIS\Asp.Net Core Module\V2\aspnetcorev2.dll')) then
    Missing := Missing + #13#10 + '- .NET 10 Hosting Bundle (module ASP.NET Core V2)';
  if not FileExists(ExpandConstant('{sys}\inetsrv\iiswsock.dll')) then
    Missing := Missing + #13#10 + '- Protocole WebSocket d''IIS (Install-WindowsFeature Web-WebSockets)';
  if Missing <> '' then
  begin
    MsgBox('Installez d''abord sur ce serveur :' + Missing + #13#10#13#10 +
      'Attention : l''installation du Hosting Bundle redémarre IIS (courte coupure des autres sites). ' +
      'Relancez ensuite cet installateur.', mbError, MB_OK);
    Result := False;
  end;
end;

procedure InitializeWizard;
begin
  FoldersPage := CreateInputDirPage(wpSelectDir,
    'Emplacement des données', 'Où ranger la base et les sauvegardes de SIGMAT ?',
    'Ces dossiers ne sont jamais remplacés ni supprimés (ni par une mise à jour, ni par la désinstallation). ' +
    'Choisissez de préférence des dossiers hors du dossier de l''application, compris dans la sauvegarde du serveur.',
    False, '');
  FoldersPage.Add('Données (gemi.db, pièces jointes, choix de la base de travail) :');
  FoldersPage.Add('Sauvegardes automatiques :');
  FoldersPage.Values[0] := GetPreviousData('DataDir', ExpandConstant('{sd}\Sites\SIGMAT\data'));
  FoldersPage.Values[1] := GetPreviousData('BackupDir', ExpandConstant('{sd}\Sites\SIGMAT\backups'));

  NetworkPage := CreateInputQueryPage(FoldersPage.ID,
    'Site IIS', 'Adresse de SIGMAT sur le réseau.',
    'SIGMAT a son propre site IIS « {#SiteName} » et son propre pool d''applications ; les autres sites ne sont pas modifiés. ' +
    'Le port doit être libre (les postes ouvriront http://<serveur>:<port>). Le nom d''hôte est facultatif ' +
    '(ex. sigmat.mondomaine.local, à déclarer dans le DNS).');
  NetworkPage.Add('Port :', False);
  NetworkPage.Add('Nom d''hôte (facultatif) :', False);
  NetworkPage.Values[0] := GetPreviousData('Port', '{#DefaultPort}');
  NetworkPage.Values[1] := GetPreviousData('HostName', '');

  BasePage := CreateInputFilePage(NetworkPage.ID,
    'Base existante', 'Reprendre une base SIGMAT existante ? (facultatif)',
    'Choisissez un fichier gemi.db (par exemple une sauvegarde de l''ancien poste, SIGMAT arrêté) et son dossier uploads ' +
    'à côté s''il existe. Il n''est utilisé que si le dossier des données ne contient pas encore de gemi.db : une base ' +
    'en place n''est jamais remplacée. Laissez vide pour démarrer sur une base neuve (compte « admin » sans mot de passe).');
  BasePage.Add('Fichier gemi.db :', 'Base SQLite (*.db)|*.db|Tous les fichiers|*.*', '.db');
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'DataDir', DataDir);
  SetPreviousData(PreviousDataKey, 'BackupDir', BackupDir);
  SetPreviousData(PreviousDataKey, 'Port', SelectedPort);
  SetPreviousData(PreviousDataKey, 'HostName', HostName);
end;

function SamePath(A, B: String): Boolean;
begin
  Result := CompareText(RemoveBackslashUnlessRoot(A), RemoveBackslashUnlessRoot(B)) = 0;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = FoldersPage.ID then
  begin
    if (DataDir = '') or (BackupDir = '') then
    begin
      MsgBox('Indiquez le dossier des données et celui des sauvegardes.', mbError, MB_OK);
      Result := False;
    end
    else if SamePath(DataDir, WizardDirValue) or SamePath(BackupDir, WizardDirValue) then
    begin
      MsgBox('Les données et les sauvegardes doivent être dans des dossiers différents de celui de l''application.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = NetworkPage.ID then
  begin
    if not ValidPort(SelectedPort) then
    begin
      MsgBox('Le port doit être un nombre entre 1 et 65535.', mbError, MB_OK);
      Result := False;
    end
    else if not ValidHost(HostName) then
    begin
      MsgBox('Le nom d''hôte ne peut contenir que des lettres, des chiffres, des points et des tirets.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = BasePage.ID then
  begin
    if (Trim(BasePage.Values[0]) <> '') and not FileExists(Trim(BasePage.Values[0])) then
    begin
      MsgBox('Fichier introuvable : ' + Trim(BasePage.Values[0]), mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo,
  MemoGroupInfo, MemoTasksInfo: String): String;
var
  Base: String;
begin
  Base := Trim(BasePage.Values[0]);
  if Base = '' then Base := 'aucune (base neuve, ou base déjà en place gardée)';
  Result := 'Application :' + NewLine + Space + WizardDirValue + NewLine + NewLine +
    'Données :' + NewLine + Space + DataDir + NewLine + NewLine +
    'Sauvegardes :' + NewLine + Space + BackupDir + NewLine + NewLine +
    'Site IIS « {#SiteName} » :' + NewLine + Space + 'http://' + HostName + ':' + SelectedPort + NewLine + NewLine +
    'Base à reprendre :' + NewLine + Space + Base;
  if HostName = '' then
    StringChangeEx(Result, 'http://:', 'http://<serveur>:', True);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  // Mise à jour : SIGMAT (processus IIS) garde ses fichiers ouverts ; il est arrêté avant la copie.
  if SiteExists then
  begin
    SaveStringToFile(ExpandConstant('{app}\app_offline.htm'),
      '<html><body><h1>SIGMAT est en cours de mise à jour</h1><p>Réessayez dans une minute.</p></body></html>', False);
    RunHidden(AppCmd, 'stop apppool /apppool.name:"{#SiteName}"');
    Sleep(3000);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Params, Base: String;
  ExitCode: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    WizardForm.StatusLabel.Caption := 'Configuration d''IIS et démarrage de SIGMAT...';
    Params := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\installer-iis.ps1') + '"' +
      ' -Application "' + RemoveBackslashUnlessRoot(ExpandConstant('{app}')) + '"' +
      ' -Donnees "' + RemoveBackslashUnlessRoot(DataDir) + '"' +
      ' -Sauvegardes "' + RemoveBackslashUnlessRoot(BackupDir) + '"' +
      ' -Port ' + SelectedPort + ' -NomSite "{#SiteName}" -NomPool "{#SiteName}"';
    if HostName <> '' then Params := Params + ' -NomHote "' + HostName + '"';
    Base := Trim(BasePage.Values[0]);
    if Base <> '' then Params := Params + ' -Base "' + Base + '"';
    if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Params, ExpandConstant('{app}'),
      SW_HIDE, ewWaitUntilTerminated, ExitCode) then
      ExitCode := -1;
    Log('installer-iis.ps1 -> ' + IntToStr(ExitCode));
    if ExitCode <> 0 then
      MsgBox('Les fichiers sont copiés, mais la configuration d''IIS a échoué.' + #13#10 +
        'Détail : ' + ExpandConstant('{app}\installer-iis.log') + #13#10#13#10 +
        'Corrigez la cause (port déjà pris, Hosting Bundle, droits...), puis relancez cet installateur.', mbError, MB_OK)
    else
      MsgBox('SIGMAT est installé et répond.' + #13#10#13#10 +
        'Adresse pour les postes : http://' + GetComputerNameString + ':' + SelectedPort + #13#10 +
        'Ensuite : connectez-vous en administrateur, puis Paramètres > SQL Server pour passer sur SQL Server.',
        mbInformation, MB_OK);
  end;
end;

// ---------------------------------------------------------------- désinstallation

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ExitCode: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    // Site et pool SIGMAT seulement ; les données ne sont jamais supprimées.
    Exec(ExpandConstant('{sys}\inetsrv\appcmd.exe'), 'stop apppool /apppool.name:"{#SiteName}"', '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
    Sleep(3000);
    Exec(ExpandConstant('{sys}\inetsrv\appcmd.exe'), 'delete site "{#SiteName}"', '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
    Exec(ExpandConstant('{sys}\inetsrv\appcmd.exe'), 'delete apppool "{#SiteName}"', '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -Command "Get-NetFirewallRule -DisplayName ''SIGMAT IIS *'' -ErrorAction SilentlyContinue | Remove-NetFirewallRule"',
      '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
  end;
end;
