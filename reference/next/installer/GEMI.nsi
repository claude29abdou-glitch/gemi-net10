Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "nsDialogs.nsh"

!ifndef STAGING
  !error "STAGING must be supplied by build-offline-installer.ps1"
!endif
!ifndef OUTPUT
  !error "OUTPUT must be supplied by build-offline-installer.ps1"
!endif
!ifndef APP_VERSION
  !error "APP_VERSION must be supplied by build-offline-installer.ps1"
!endif

!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\GEMI"

Name "GEMI - Gestion des équipements informatiques"
OutFile "${OUTPUT}"
; Machine-wide installation in Program Files, with administrator rights (UAC prompt).
; Each user's data in %LOCALAPPDATA%\GEMI\data is preserved during upgrades.
; A fresh database is copied from the seed only for a new user on first launch.
InstallDir "$PROGRAMFILES64\GEMI"
InstallDirRegKey HKLM "Software\GEMI" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show
Icon "${STAGING}\GEMI.ico"
UninstallIcon "${STAGING}\GEMI.ico"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
Page custom ConnectionPageCreate ConnectionPageLeave
Page custom DataPageCreate DataPageLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchAsUser
!define MUI_FINISHPAGE_RUN_TEXT "Lancer GEMI et ouvrir le navigateur"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

Var RoleAdminControl
Var RoleClientControl
Var ClientHostControl
Var NetworkPortControl
Var ClientHost
Var NetworkPort
Var InstallRole
Var KeepDataControl
Var ResetDataControl
Var DataAction

Function ConnectionPageCreate
  !insertmacro MUI_HEADER_TEXT "Configuration réseau" "Choisissez le rôle de ce PC, puis vérifiez le port réseau."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 12u "Rôle de ce PC sur le réseau local :"
  Pop $0
  ${NSD_CreateRadioButton} 0 17u 100% 16u "PC administrateur — héberge la base et partage GEMI"
  Pop $RoleAdminControl
  ${NSD_CreateRadioButton} 0 37u 100% 16u "Poste utilisateur — se connecte au PC administrateur"
  Pop $RoleClientControl
  ${If} $InstallRole == "client"
    ${NSD_Check} $RoleClientControl
  ${Else}
    ${NSD_Check} $RoleAdminControl
  ${EndIf}
  ; Keep both inputs on the same row so the port is visible even with display scaling.
  ${NSD_CreateLabel} 0 60u 72% 14u "Adresse du PC administrateur :"
  Pop $0
  ${NSD_CreateLabel} 77% 60u 23% 14u "Port :"
  Pop $0
  ${NSD_CreateText} 0 78u 72% 14u "$ClientHost"
  Pop $ClientHostControl
  ${NSD_CreateText} 77% 78u 23% 14u "$NetworkPort"
  Pop $NetworkPortControl
  nsDialogs::Show
FunctionEnd

Function DataPageCreate
  ${If} $InstallRole == "client"
    StrCpy $DataAction "keep"
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Données existantes" "Choisissez ce qu'il faut conserver lors de l'installation."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 14u "Que faire des données GEMI présentes sur ce PC ?"
  Pop $0
  ${NSD_CreateRadioButton} 0 22u 100% 18u "Conserver la base et les sauvegardes existantes (recommandé)"
  Pop $KeepDataControl
  ${NSD_CreateRadioButton} 0 46u 100% 18u "Tout supprimer et installer une application neuve"
  Pop $ResetDataControl
  ${If} $DataAction == "reset"
    ${NSD_Check} $ResetDataControl
  ${Else}
    ${NSD_Check} $KeepDataControl
  ${EndIf}
  ${NSD_CreateLabel} 0 75u 100% 54u "Attention : Tout supprimer efface la base, les sauvegardes, les pièces jointes et la configuration GEMI de tous les profils Windows. Cette action est irréversible. La nouvelle base ne contient que les références initiales et le compte administrateur."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function DataPageLeave
  ${NSD_GetState} $ResetDataControl $0
  ${If} $0 == ${BST_CHECKED}
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "Supprimer définitivement toutes les données GEMI de tous les utilisateurs de ce PC et recommencer avec une base neuve ?" IDYES +2
    Abort
    StrCpy $DataAction "reset"
  ${Else}
    StrCpy $DataAction "keep"
  ${EndIf}
FunctionEnd

Function ConnectionPageLeave
  ${NSD_GetText} $NetworkPortControl $NetworkPort
  IntFmt $1 "%d" $NetworkPort
  ${If} $NetworkPort != $1
  ${OrIf} $NetworkPort < 1024
  ${OrIf} $NetworkPort > 65535
    MessageBox MB_ICONSTOP "Le port réseau doit être un nombre entre 1024 et 65535."
    Abort
  ${EndIf}
  ${NSD_GetState} $RoleClientControl $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $InstallRole "client"
    StrCpy $DataAction "keep"
    ${NSD_GetText} $ClientHostControl $ClientHost
    ${If} $ClientHost == ""
      MessageBox MB_ICONSTOP "Indiquez l'adresse IP ou le nom du PC administrateur."
      Abort
    ${EndIf}
  ${Else}
    StrCpy $InstallRole "server"
    StrCpy $ClientHost ""
  ${EndIf}
FunctionEnd

!macro RequireAdmin
  UserInfo::GetAccountType
  Pop $0
  ${If} $0 != "admin"
    MessageBox MB_ICONSTOP "L'installation de GEMI nécessite les droits administrateur."
    SetErrorLevel 740
    Quit
  ${EndIf}
!macroend

; Stop a GEMI server started from the given folder (files in use cannot be replaced)
; The installer is a 32-bit program: "$SYSDIR\...\powershell.exe" would start the 32-bit
; PowerShell, which cannot see the path of the 64-bit node.exe (Get-Process returns no Path).
; Sysnative reaches the real 64-bit System32, and Win32_Process works from either bitness.
!define PS64 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"

!macro StopGemiServer DIR
  nsExec::ExecToLog `"${PS64}" -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -eq '${DIR}\node.exe' } | ForEach-Object { taskkill.exe /PID $$_.ProcessId /T /F }"`
  Pop $0
!macroend

Function .onInit
  !insertmacro RequireAdmin
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "GEMI nécessite Windows 64 bits."
    Quit
  ${EndIf}
  SetRegView 64
  SetShellVarContext all
  StrCpy $InstallRole "server"
  StrCpy $ClientHost ""
  StrCpy $NetworkPort "37653"
  StrCpy $DataAction "keep"
FunctionEnd

Function un.onInit
  !insertmacro RequireAdmin
  SetRegView 64
  SetShellVarContext all
FunctionEnd

; The finish page runs elevated: open GEMI through Explorer so the server and its data
; belong to the logged-in user, not to the elevated installer.
Function LaunchAsUser
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\Launch-GEMI.vbs"'
FunctionEnd

; Remove a previous per-user installation (older installers used %LOCALAPPDATA%\Programs\GEMI).
; Keep existing user data while removing only obsolete program files.
Function RemoveLegacyPerUserInstall
  SetShellVarContext current
  ReadRegStr $1 HKCU "Software\GEMI" "InstallDir"
  ${If} $1 == ""
    StrCpy $1 "$LOCALAPPDATA\Programs\GEMI"
  ${EndIf}
  ${If} ${FileExists} "$1\Launch-GEMI.vbs"
  ${AndIf} $1 != $INSTDIR
    DetailPrint "Suppression de l'ancienne installation : $1"
    !insertmacro StopGemiServer "$1"
    RMDir /r "$1\app"
    Delete "$1\Launch-GEMI.ps1"
    Delete "$1\Launch-GEMI.vbs"
    Delete "$1\GEMI.ico"
    Delete "$1\node.exe"
    Delete "$1\Uninstall.exe"
    RMDir "$1"
  ${EndIf}
  Delete "$DESKTOP\GEMI.lnk"
  Delete "$SMPROGRAMS\GEMI\GEMI.lnk"
  RMDir "$SMPROGRAMS\GEMI"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\GEMI"
  SetShellVarContext all
FunctionEnd

Section "Application GEMI" SecGEMI
  InitPluginsDir
  ; Check the selected address and port before replacing program files. Account setup
  ; on the admin PC can be completed after this client is installed.
  ${If} $InstallRole == "client"
    File /oname=$PLUGINSDIR\Check-ClientReady.ps1 "${STAGING}\Check-ClientReady.ps1"
    FileOpen $0 "$PLUGINSDIR\gemi-client.json" w
    FileWrite $0 '{"server_address":"$ClientHost","port":$NetworkPort}'
    FileClose $0
    nsExec::ExecToLog `"${PS64}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\Check-ClientReady.ps1" -ConfigPath "$PLUGINSDIR\gemi-client.json"`
    Pop $0
    ${If} $0 != "0"
      MessageBox MB_ICONSTOP "Impossible de joindre GEMI sur $ClientHost:$NetworkPort. Vérifiez l'adresse, le port et que GEMI est ouvert sur le PC administrateur. Consultez le journal d'installation."
      Abort
    ${EndIf}
  ${EndIf}

  ${If} $InstallRole == "server"
  ${AndIf} $DataAction == "reset"
    DetailPrint "Suppression demandée des anciennes données GEMI de tous les profils..."
    File /oname=$PLUGINSDIR\Remove-GEMI-Data.ps1 "${STAGING}\Remove-GEMI-Data.ps1"
    nsExec::ExecToLog `"${PS64}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\Remove-GEMI-Data.ps1" -InstallDir "$INSTDIR"`
    Pop $0
    ${If} $0 != "0"
      MessageBox MB_ICONSTOP "Les anciennes données GEMI n'ont pas pu être entièrement supprimées. Consultez le journal d'installation et réessayez après un redémarrage."
      Abort
    ${EndIf}
  ${EndIf}

  Call RemoveLegacyPerUserInstall
  !insertmacro StopGemiServer "$INSTDIR"

  ; Replace program files. Keep local data and backups unless the user chose a reset.
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\seed"
  ${If} $InstallRole == "server"
  ${AndIf} $DataAction == "reset"
    RMDir /r "$INSTDIR\data"
    RMDir /r "$INSTDIR\backups"
    Delete "$INSTDIR\gemi.db"
    Delete "$INSTDIR\gemi.db-wal"
    Delete "$INSTDIR\gemi.db-shm"
    Delete "$INSTDIR\gemi.db-journal"
  ${EndIf}
  Delete "$INSTDIR\connection-default.json"
  Delete "$INSTDIR\Launch-GEMI.ps1"
  Delete "$INSTDIR\Launch-GEMI.vbs"
  Delete "$INSTDIR\GEMI.ico"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\Check-AdminReady.cjs"
  Delete "$INSTDIR\Uninstall.exe"

  SetOutPath "$INSTDIR"
  File "${STAGING}\node.exe"
  File "${STAGING}\Check-AdminReady.cjs"
  File "${STAGING}\GEMI.ico"
  File "${STAGING}\Launch-GEMI.ps1"
  File "${STAGING}\Launch-GEMI.vbs"
  FileOpen $0 "$INSTDIR\connection-default.json" w
  ${If} $InstallRole == "client"
    FileWrite $0 '{"mode":"client","port":$NetworkPort,"server_address":"$ClientHost"}'
  ${Else}
    FileWrite $0 '{"mode":"server","port":$NetworkPort,"server_address":""}'
  ${EndIf}
  FileClose $0

  SetOutPath "$INSTDIR\app"
  File /r "${STAGING}\app\*"

  ; Only the administrator PC receives the fresh starter database. Client PCs never
  ; store a local database; they open the administrator PC in the browser.
  ${If} $InstallRole == "server"
    SetOutPath "$INSTDIR\seed"
    File "${STAGING}\seed\gemi-seed.db"
    SetOutPath "$INSTDIR"
  ${EndIf}

  ; Shortcuts for all users
  CreateDirectory "$SMPROGRAMS\GEMI"
  CreateShortCut "$DESKTOP\GEMI.lnk" "$SYSDIR\wscript.exe" "$\"$INSTDIR\Launch-GEMI.vbs$\"" "$INSTDIR\GEMI.ico" 0
  CreateShortCut "$SMPROGRAMS\GEMI\GEMI.lnk" "$SYSDIR\wscript.exe" "$\"$INSTDIR\Launch-GEMI.vbs$\"" "$INSTDIR\GEMI.ico" 0
  CreateShortCut "$SMPROGRAMS\GEMI\Désinstaller GEMI.lnk" "$INSTDIR\Uninstall.exe"

  ; Windows Firewall: let other PCs of the local network reach GEMI when this PC is in
  ; "server" mode. Limited to GEMI's own node.exe and to private/domain networks (never public).
  nsExec::ExecToLog `"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="GEMI - reseau local"`
  Pop $0
  ${If} $InstallRole == "server"
    nsExec::ExecToLog `"$SYSDIR\netsh.exe" advfirewall firewall add rule name="GEMI - reseau local" dir=in action=allow program="$INSTDIR\node.exe" protocol=TCP profile=private,domain enable=yes`
    Pop $0
  ${EndIf}

  WriteRegStr HKLM "Software\GEMI" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "GEMI - Gestion des équipements informatiques"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "Publisher" "GEMI"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\GEMI.ico"
  WriteRegStr HKLM "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINST_KEY}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoRepair" 1
  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  !insertmacro StopGemiServer "$INSTDIR"
  nsExec::ExecToLog `"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="GEMI - reseau local"`
  Pop $0

  Delete "$DESKTOP\GEMI.lnk"
  Delete "$SMPROGRAMS\GEMI\GEMI.lnk"
  Delete "$SMPROGRAMS\GEMI\Désinstaller GEMI.lnk"
  RMDir "$SMPROGRAMS\GEMI"
  DeleteRegKey HKLM "${UNINST_KEY}"
  DeleteRegKey HKLM "Software\GEMI"

  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\seed"
  Delete "$INSTDIR\Launch-GEMI.ps1"
  Delete "$INSTDIR\Launch-GEMI.vbs"
  Delete "$INSTDIR\GEMI.ico"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\Check-AdminReady.cjs"
  Delete "$INSTDIR\connection-default.json"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  ; Each user's database and backups in %LOCALAPPDATA%\GEMI\data are deliberately preserved.
SectionEnd
