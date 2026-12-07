# Démarre GEMI 40 secondes sans Visual Studio pour relever les erreurs de démarrage et de la page /documents.
# Usage (depuis le dossier GEMI_MVC, Visual Studio arrêté) : powershell -ExecutionPolicy Bypass -File tools\run-check.ps1
# Le résultat est écrit dans tools\run-check.log (lisible aussi par l'assistant).
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $PSScriptRoot 'run-check.log'
$out = Join-Path $env:TEMP 'gemi-run-out.txt'
$err = Join-Path $env:TEMP 'gemi-run-err.txt'
Set-Location $root
Get-Process GEMI -ErrorAction SilentlyContinue | Stop-Process -Force
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$process = Start-Process dotnet -ArgumentList 'run --project src\GEMI.Web --no-launch-profile --urls http://localhost:5095' `
    -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
"=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') démarrage ===" | Out-File $log -Encoding utf8
'=== services SQL Server ===' | Out-File $log -Append -Encoding utf8
Get-Service -Name 'MSSQL*', 'SQLBrowser' -ErrorAction SilentlyContinue | Format-Table -AutoSize Name, Status, StartType | Out-String | Out-File $log -Append -Encoding utf8
$ready = $false
for ($i = 0; $i -lt 60 -and -not $process.HasExited; $i++) {
    Start-Sleep -Seconds 2
    try { Invoke-WebRequest 'http://localhost:5095/' -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0 -ErrorAction Stop | Out-Null; $ready = $true; break }
    catch { if ($_.Exception.Response) { $ready = $true; break } }
}
"prêt : $ready ; arrêté : $($process.HasExited)" | Out-File $log -Append -Encoding utf8
if ($ready) {
    foreach ($url in @('http://localhost:5095/', 'http://localhost:5095/documents', 'http://localhost:5095/equipment')) {
        try {
            $response = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 30 -MaximumRedirection 0 -ErrorAction Stop
            "$url -> $($response.StatusCode)" | Out-File $log -Append -Encoding utf8
        } catch {
            $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { $_.Exception.Message }
            "$url -> $code" | Out-File $log -Append -Encoding utf8
        }
    }
    Start-Sleep -Seconds 3
}
if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
Get-Process GEMI -ErrorAction SilentlyContinue | Stop-Process -Force
'=== sortie ===' | Out-File $log -Append -Encoding utf8
Get-Content $out -ErrorAction SilentlyContinue | Select-Object -Last 200 | Out-File $log -Append -Encoding utf8
'=== erreurs ===' | Out-File $log -Append -Encoding utf8
Get-Content $err -ErrorAction SilentlyContinue | Select-Object -Last 200 | Out-File $log -Append -Encoding utf8
Write-Host "Terminé : $log"
