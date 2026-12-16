<#
    Publication de LOGECI / GEMI pour le serveur hors ligne (Windows x64, AUTONOME : aucun runtime .NET a installer).
    Usage :  double-clic sur deploy\publish.cmd   (ou powershell -ExecutionPolicy Bypass -File deploy\publish.ps1)
    Options : -NoData (sans la base data\gemi.db ni les pieces jointes)  -WithTests (lance les tests avant)
    Resultat : publish\GEMI-win-x64\  et  publish\GEMI-win-x64-AAAAMMJJ-HHMM.zip   ; journal : deploy\publish.log
#>
param(
    [string]$Configuration = "Release",
    [string]$Runtime = "win-x64",
    [switch]$NoData,
    [switch]$WithTests
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "publish\GEMI-$Runtime"
$log = Join-Path $PSScriptRoot "publish.log"
Start-Transcript -Path $log -Force | Out-Null

function Step($text) { Write-Host "== $text" -ForegroundColor Cyan }

Push-Location $root
try {
    Step "Feuille de style Tailwind (site.css)"
    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($node -and (Test-Path "tools\css\build-css.mjs") -and (Test-Path "..\code\node_modules")) {
        & node tools\css\build-css.mjs (Resolve-Path "..\code\node_modules").Path
        if ($LASTEXITCODE -ne 0) { throw "Echec de la compilation de site.css." }
    } else {
        Write-Host "   Node ou code\node_modules absent : site.css existant conserve." -ForegroundColor Yellow
    }
    if (-not (Test-Path "src\GEMI.Web\wwwroot\css\site.css")) { throw "src\GEMI.Web\wwwroot\css\site.css est introuvable." }

    Step "Restauration des paquets (source locale packages-offline)"
    dotnet restore GEMI.sln -r $Runtime
    if ($LASTEXITCODE -ne 0) { throw "Echec de la restauration. Lancez deploy\restore-offline.ps1 sur un poste connecte." }

    if ($WithTests) {
        Step "Tests"
        dotnet test GEMI.sln -c $Configuration
        if ($LASTEXITCODE -ne 0) { throw "Des tests ont echoue." }
    }

    # La base est recopiee depuis l'ancienne publication si elle existait (pour ne pas perdre les donnees du serveur).
    if (Test-Path $out) { Remove-Item $out -Recurse -Force }

    Step "Publication autonome vers $out"
    dotnet publish src\GEMI.Web\GEMI.Web.csproj -c $Configuration -r $Runtime --self-contained true `
        -p:PublishSingleFile=false -p:PublishReadyToRun=false -p:DebugType=none -p:GenerateDocumentationFile=false -o $out
    if ($LASTEXITCODE -ne 0) { throw "Echec de la publication." }

    Step "Fichiers du serveur"
    Copy-Item (Join-Path $PSScriptRoot "web.config") $out -Force
    Copy-Item (Join-Path $PSScriptRoot "LISEZMOI-deploiement.md") $out -Force
    Copy-Item (Join-Path $PSScriptRoot "serveur\*") $out -Force
    Copy-Item (Join-Path $PSScriptRoot "iis\*") $out -Force
    foreach ($dir in "logs", "backups", "data") { New-Item -ItemType Directory -Force (Join-Path $out $dir) | Out-Null }

    if (-not $NoData) {
        Step "Base de travail et pieces jointes (data\)"
        $db = Join-Path $root "data\gemi.db"
        if (Test-Path $db) {
            if (Get-Process GEMI -ErrorAction SilentlyContinue) {
                Write-Host "   Attention : GEMI est en cours d'execution, la copie de la base peut etre incoherente." -ForegroundColor Yellow
            }
            Copy-Item $db (Join-Path $out "data\gemi.db") -Force
            # Journal WAL eventuel : sans lui, les dernieres saisies d'une base ouverte seraient perdues.
            foreach ($suffix in "-wal", "-shm") { if (Test-Path "$db$suffix") { Copy-Item "$db$suffix" (Join-Path $out "data") -Force } }
            foreach ($extra in "connection.json") {
                $file = Join-Path $root "data\$extra"
                if (Test-Path $file) { Copy-Item $file (Join-Path $out "data") -Force }
            }
            $uploads = Join-Path $root "data\uploads"
            if (Test-Path $uploads) { Copy-Item $uploads (Join-Path $out "data") -Recurse -Force }
        } else {
            Write-Host "   data\gemi.db introuvable : la base sera creee au premier lancement." -ForegroundColor Yellow
        }
    }

    Step "Archive zip"
    $zip = Join-Path $root ("publish\GEMI-$Runtime-" + (Get-Date -Format "yyyyMMdd-HHmm") + ".zip")
    Compress-Archive -Path (Join-Path $out "*") -DestinationPath $zip -Force

    $size = "{0:N0} Mo" -f ((Get-ChildItem $out -Recurse | Measure-Object Length -Sum).Sum / 1MB)
    Write-Host "== Termine : $out ($size)" -ForegroundColor Green
    Write-Host "   Archive : $zip" -ForegroundColor Green
    Write-Host "=== PUBLICATION OK ==="
}
catch {
    Write-Host "=== ECHEC : $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    Pop-Location
    Stop-Transcript | Out-Null
}
