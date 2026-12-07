# Vérification du poste de développement : paquets hors ligne, compilation de la solution et CSS Tailwind.
# Usage (depuis le dossier GEMI_MVC) : powershell -ExecutionPolicy Bypass -File tools\build-check.ps1
# Le résultat est écrit dans tools\build-check.log (lisible aussi par l'assistant).
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $PSScriptRoot 'build-check.log'
$feed = Join-Path $root 'packages-offline'
Set-Location $root
function Log($text) { $text | Out-File $log -Append -Encoding utf8 }
"=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File $log -Encoding utf8

Log '=== SDK .NET ==='
dotnet --list-sdks 2>&1 | Out-File $log -Append -Encoding utf8

# Le SDK installé peut demander une version plus récente de Microsoft.AspNetCore.App.Internal.Assets
# (scripts Blazor) que celle du dossier packages-offline : on la reprend du SDK ou du cache NuGet local.
Log '=== Paquet Microsoft.AspNetCore.App.Internal.Assets ==='
$candidates = @()
$dotnetRoot = Split-Path -Parent (Get-Command dotnet).Source
$candidates += Get-ChildItem (Join-Path $dotnetRoot 'library-packs') -Filter 'microsoft.aspnetcore.app.internal.assets.*.nupkg' -ErrorAction SilentlyContinue
$candidates += Get-ChildItem (Join-Path $env:USERPROFILE '.nuget\packages\microsoft.aspnetcore.app.internal.assets') -Recurse -Filter '*.nupkg' -ErrorAction SilentlyContinue
foreach ($package in $candidates) {
    Copy-Item $package.FullName $feed -Force
    Log "copié : $($package.FullName)"
}
Get-ChildItem $feed -Filter 'microsoft.aspnetcore.app.internal.assets.*' | ForEach-Object { Log "dans packages-offline : $($_.Name)" }

Log '=== dotnet build ==='
dotnet build GEMI.sln -nologo -v:q -clp:NoSummary 2>&1 | Out-File $log -Append -Encoding utf8
$buildExit = $LASTEXITCODE
if ($buildExit -ne 0 -and (Select-String -Path $log -Pattern 'NU1102' -Quiet)) {
    Log '=== Paquets manquants : deploy\restore-offline.ps1 (nuget.org) puis nouvelle compilation ==='
    powershell -ExecutionPolicy Bypass -File (Join-Path $root 'deploy\restore-offline.ps1') 2>&1 | Select-Object -Last 15 | Out-File $log -Append -Encoding utf8
    dotnet build GEMI.sln -nologo -v:q -clp:NoSummary 2>&1 | Out-File $log -Append -Encoding utf8
    $buildExit = $LASTEXITCODE
}
Log "=== exit code: $buildExit ==="

# Node.js : celui du PATH, sinon les emplacements d'installation habituels.
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
    $node = @(
        (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'),
        (Join-Path $env:CONDA_PREFIX 'node.exe')
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $node) {
    $node = @('C:\Program Files\Microsoft Visual Studio', 'C:\Program Files (x86)\Microsoft Visual Studio') |
        Where-Object { Test-Path $_ } |
        ForEach-Object { Get-ChildItem $_ -Recurse -Filter node.exe -ErrorAction SilentlyContinue } |
        Select-Object -First 1 -ExpandProperty FullName
}
if (-not $node) {
    $node = Get-ChildItem (Join-Path $env:APPDATA 'nvm') -Recurse -Filter node.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}
$modules = Join-Path (Split-Path -Parent $root) 'code\node_modules'
Log "=== CSS (node : $node ; modules : $modules) ==="
if ($node) { & $node tools\css\build-css.mjs $modules 2>&1 | Out-File $log -Append -Encoding utf8 }
else { Log 'node.exe introuvable : CSS non recompilé' }
Log '=== fin ==='
Write-Host "Terminé : $log"
