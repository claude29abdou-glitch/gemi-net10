<#
    Construit l'installateur SIGMAT pour serveur IIS (Inno Setup 6) a partir d'une publication autonome.
    Usage :  double-clic sur deploy\construire-installateur-iis.cmd
             (ou powershell -ExecutionPolicy Bypass -File deploy\construire-installateur-iis.ps1 [-Version 1.2.0] [-SkipPublish])
    Prerequis : Inno Setup 6 installe sur ce poste (ISCC.exe), gratuit : https://jrsoftware.org/isinfo.php
    Resultat : publish\SIGMAT-IIS-Setup-<version>.exe   ; journal : deploy\construire-installateur-iis.log
    L'installateur ne contient aucune donnee ; il demande les emplacements et une base a reprendre (facultatif).
#>
param(
    [string]$Version = (Get-Date -Format "yyyy.MM.dd.HHmm"),
    [string]$Runtime = "win-x64",
    [switch]$SkipPublish
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root "publish\GEMI-$Runtime"
$output = Join-Path $root "publish"
$log = Join-Path $PSScriptRoot "construire-installateur-iis.log"
Start-Transcript -Path $log -Force | Out-Null

function Step($text) { Write-Host "== $text" -ForegroundColor Cyan }

try {
    Step "Recherche d'Inno Setup 6 (ISCC.exe)"
    $iscc = @(
        (Get-Command ISCC.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"),
        (Join-Path $env:ProgramFiles "Inno Setup 6\ISCC.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $iscc) { throw "ISCC.exe introuvable : installez Inno Setup 6 (https://jrsoftware.org/isinfo.php) puis relancez." }
    Write-Host "   $iscc"

    if (-not $SkipPublish) {
        Step "Publication autonome sans donnees (deploy\publish.ps1 -NoData)"
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "publish.ps1") -Runtime $Runtime -NoData
        if ($LASTEXITCODE -ne 0) { throw "Echec de la publication (voir deploy\publish.log)." }
    }
    if (-not (Test-Path (Join-Path $source "GEMI.exe"))) { throw "$source\GEMI.exe introuvable : lancez la publication." }

    Step "Compilation de l'installateur (version $Version)"
    & $iscc "/DSourceDir=$source" "/DAppVersion=$Version" "/DOutputDir=$output" (Join-Path $PSScriptRoot "installateur\SIGMAT-IIS.iss")
    if ($LASTEXITCODE -ne 0) { throw "Echec de la compilation Inno Setup (code $LASTEXITCODE)." }

    $setup = Join-Path $output "SIGMAT-IIS-Setup-$Version.exe"
    Write-Host ""
    Write-Host "Installateur pret : $setup" -ForegroundColor Green
}
catch {
    Write-Host "=== ECHEC : $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    Stop-Transcript | Out-Null
}
