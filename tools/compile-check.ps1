# Compilation de controle sans toucher aux dossiers bin utilises par Visual Studio / l'application en cours :
# les assemblages sont produits dans tools\_compile-check\. Resultat dans tools\compile-check.log.
$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $PSScriptRoot 'compile-check.log'
$out = Join-Path $PSScriptRoot '_compile-check\'
Set-Location $root
"=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File $log -Encoding utf8
dotnet build GEMI.sln -nologo -v:q -clp:NoSummary "-p:OutDir=$out" 2>&1 | Out-File $log -Append -Encoding utf8
"=== exit code: $LASTEXITCODE ===" | Out-File $log -Append -Encoding utf8
"=== fin ===" | Out-File $log -Append -Encoding utf8
