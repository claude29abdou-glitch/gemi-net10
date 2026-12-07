# Démarre SQL Server Express, arrête l'ancienne version GEMI (Node.js), importe gemi.db (SQLite) dans SQL Server,
# puis lance le test de démarrage (tools\run-check.ps1).
# Usage : PowerShell lancé EN ADMINISTRATEUR, depuis le dossier GEMI_MVC :
#   powershell -ExecutionPolicy Bypass -File tools\import-sqlite.ps1
# Journal : tools\import-sqlite.log
param([string]$Source = 'E:\gestion_equip_info\code\gemi.db')
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $PSScriptRoot 'import-sqlite.log'
Set-Location $root
function Log($text) { $text | Out-File $log -Append -Encoding utf8; Write-Host $text }
"=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File $log -Encoding utf8

Log '=== 1. SQL Server ==='
Get-Service -Name 'MSSQL*', 'SQLBrowser' -ErrorAction SilentlyContinue | Format-Table -AutoSize Name, Status, StartType | Out-String | ForEach-Object { Log $_ }
# Poste de développement : instance par défaut (MSSQLSERVER), voir appsettings.Development.json.
$service = Get-Service -Name 'MSSQLSERVER', 'MSSQL$SQLEXPRESS' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $service) { Log 'Aucune instance SQL Server installée.'; exit 1 }
if ($service.Status -ne 'Running') {
    try { Start-Service $service.Name -ErrorAction Stop; Log "$($service.Name) démarré." }
    catch { Log "Démarrage impossible : $($_.Exception.Message) (PowerShell lancé en administrateur ?)"; exit 1 }
} else { Log "$($service.Name) déjà démarré." }

Log '=== 2. Ancienne version GEMI (Node.js) ==='
$old = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*gestion_equip_info\code*' }
foreach ($process in $old) { Stop-Process -Id $process.ProcessId -Force; Log "arrêté : node.exe $($process.ProcessId)" }
if (-not $old) { Log 'aucune instance en cours.' }
Get-Process GEMI -ErrorAction SilentlyContinue | Stop-Process -Force

Log "=== 3. Import de $Source ==="
if (-not (Test-Path $Source)) { Log 'Fichier introuvable.'; exit 1 }
dotnet run --project src\GEMI.Web -- --import-sqlite $Source --replace 2>&1 | ForEach-Object { Log $_ }
Log "code de sortie : $LASTEXITCODE"

Log '=== 4. Test de démarrage ==='
& (Join-Path $PSScriptRoot 'run-check.ps1')
Log 'Terminé : voir aussi tools\run-check.log'
