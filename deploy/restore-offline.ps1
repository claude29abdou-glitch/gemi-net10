<#
    A lancer sur un poste CONNECTE a Internet : remplit packages-offline\ avec tous les paquets NuGet
    necessaires, pour compiler ensuite la solution sur une machine sans Internet.
    Usage :  powershell -ExecutionPolicy Bypass -File deploy\restore-offline.ps1
#>
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$feed = Join-Path $root "packages-offline"
$tmp = Join-Path $env:TEMP "gemi-nuget-cache"

New-Item -ItemType Directory -Force $feed | Out-Null
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }

Push-Location $root
try {
    # Restauration depuis nuget.org dans un cache isole (le nuget.config du depot est ignore ici)
    dotnet restore GEMI.sln --packages $tmp --source https://api.nuget.org/v3/index.json -r win-x64
    if ($LASTEXITCODE -ne 0) { throw "Echec de la restauration depuis nuget.org." }
    dotnet restore GEMI.sln --packages $tmp --source https://api.nuget.org/v3/index.json
    if ($LASTEXITCODE -ne 0) { throw "Echec de la restauration depuis nuget.org." }

    Get-ChildItem $tmp -Recurse -Filter *.nupkg | ForEach-Object { Copy-Item $_.FullName $feed -Force }
    Write-Host "Paquets copies dans $feed : $((Get-ChildItem $feed -Filter *.nupkg).Count)" -ForegroundColor Green
}
finally {
    Pop-Location
}
