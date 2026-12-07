# Diagnostic de demarrage de GEMI (poste hors ligne). Resultat : logs\diagnostic.txt
$dir = $PSScriptRoot
$logs = Join-Path $dir "logs"
New-Item -ItemType Directory -Force $logs | Out-Null
$report = Join-Path $logs "diagnostic.txt"
$lines = New-Object System.Collections.Generic.List[string]
function Add($text) { $lines.Add($text); Write-Host $text }

Add "=== Diagnostic GEMI $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ==="
$os = Get-CimInstance Win32_OperatingSystem
Add "Windows      : $($os.Caption) $($os.Version) build $($os.BuildNumber) ($($os.OSArchitecture))"
if (-not [Environment]::Is64BitOperatingSystem) { Add "PROBLEME     : Windows 32 bits. GEMI exige Windows 64 bits (x64)." }
if ([int]$os.BuildNumber -lt 14393) { Add "PROBLEME     : Windows trop ancien. GEMI (.NET 10) exige Windows 10 / Server 2016 ou plus recent." }
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
Add "Processeur   : $($cpu.Name)"
Add "Dossier      : $dir"
Add "GEMI.exe     : $(if (Test-Path (Join-Path $dir 'GEMI.exe')) { 'present' } else { 'ABSENT (archive mal extraite ?)' })"

try {
    $test = Join-Path $dir "data\_ecriture.tmp"
    New-Item -ItemType Directory -Force (Join-Path $dir "data") | Out-Null
    Set-Content $test "ok"; Remove-Item $test
    Add "Ecriture     : OK (data\)"
} catch { Add "PROBLEME     : impossible d'ecrire dans data\ ($($_.Exception.Message)). Copiez GEMI hors de 'Program Files' (ex. D:\GEMI)." }

$blocked = Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { Get-Item -LiteralPath $_.FullName -Stream Zone.Identifier -ErrorAction SilentlyContinue } | Measure-Object
Add "Fichiers bloques (telecharges) : $($blocked.Count)"
if ($blocked.Count -gt 0) { Get-ChildItem -LiteralPath $dir -Recurse -File | Unblock-File; Add "             -> debloques." }

$port = 37700
$settings = Join-Path $dir "data\connection.json"
if (Test-Path $settings) { try { $port = [int]((Get-Content $settings -Raw | ConvertFrom-Json).port) } catch { } }
if ($port -le 0) { $port = 37700 }
$listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
    $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
    Add "Port $port    : DEJA UTILISE par $($owner.ProcessName) (PID $($listener.OwningProcess))"
} else { Add "Port $port    : libre" }
Add "Processus GEMI en cours : $((Get-Process GEMI -ErrorAction SilentlyContinue | Measure-Object).Count)"

if (-not $listener -and (Test-Path (Join-Path $dir 'GEMI.exe'))) {
    # Reglages de compatibilite du moteur .NET essayes dans l'ordre (le premier qui demarre est retenu dans gemi-env.cmd).
    # Certains processeurs serveur (Xeon recents, AVX-512 / AMX) ou machines virtuelles font planter coreclr.dll (0xc0000005).
    $wx = @{ DOTNET_EnableWriteXorExecute = "0" }
    $noAvx512 = $wx + @{ DOTNET_EnableAVX512F = "0"; DOTNET_EnableAVX512 = "0"; DOTNET_EnableAVX10v1 = "0"; DOTNET_EnableAVX10v2 = "0"; DOTNET_EnableAPX = "0" }
    $noAvx = $noAvx512 + @{ DOTNET_EnableAVX2 = "0"; DOTNET_EnableAVX = "0" }
    $noSimd = $wx + @{ DOTNET_EnableHWIntrinsic = "0" }
    $minimal = $noSimd + @{ DOTNET_ReadyToRun = "0"; DOTNET_TieredCompilation = "0"; DOTNET_gcServer = "0" }
    $profiles = [ordered]@{ "standard" = @{}; "W^X desactive" = $wx; "sans AVX-512" = $noAvx512; "sans AVX" = $noAvx; "sans instructions SIMD" = $noSimd; "mode minimal" = $minimal }
    $knobs = @("DOTNET_EnableWriteXorExecute","DOTNET_EnableAVX512F","DOTNET_EnableAVX512","DOTNET_EnableAVX10v1","DOTNET_EnableAVX10v2","DOTNET_EnableAPX","DOTNET_EnableAVX2","DOTNET_EnableAVX","DOTNET_EnableHWIntrinsic","DOTNET_ReadyToRun","DOTNET_TieredCompilation","DOTNET_gcServer")
    $out = Join-Path $logs "diagnostic-sortie.txt"
    $since = Get-Date
    $env:ASPNETCORE_ENVIRONMENT = "Production"
    $working = $null
    foreach ($name in $profiles.Keys) {
        foreach ($k in $knobs) { Remove-Item "Env:$k" -ErrorAction SilentlyContinue }
        foreach ($kv in $profiles[$name].GetEnumerator()) { Set-Item "Env:$($kv.Key)" $kv.Value }
        $p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c `"`"$dir\GEMI.exe`" > `"$out`" 2>&1`"" -WorkingDirectory $dir -PassThru -WindowStyle Hidden
        $null = $p.Handle
        $p.WaitForExit(15000) | Out-Null
        if ($p.HasExited) {
            Add "Essai '$name' : arret (code $($p.ExitCode))"
            continue
        }
        Add "Essai '$name' : GEMI DEMARRE"
        Get-Process GEMI -ErrorAction SilentlyContinue | Stop-Process -Force
        Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        $working = $profiles[$name]
        break
    }
    $envFile = Join-Path $dir "gemi-env.cmd"
    if ($null -ne $working) {
        $content = @("@echo off", "REM Reglages de compatibilite du moteur .NET trouves par diagnostic.cmd pour ce poste.")
        foreach ($kv in $working.GetEnumerator()) { $content += "set $($kv.Key)=$($kv.Value)" }
        $content | Set-Content -Path $envFile -Encoding ASCII
        Add "SOLUTION     : reglages enregistres dans gemi-env.cmd (utilises par demarrer.cmd et le demarrage automatique)."
    } else {
        Add "RESULTAT     : aucun reglage ne permet de demarrer GEMI sur ce poste."
    }
    Add "--- Sortie de GEMI (dernier essai) ---"
    if (Test-Path $out) { Get-Content $out -Tail 40 | ForEach-Object { Add $_ } }
    Add "--- Journal de demarrage (logs\startup.log) ---"
    $startup = Join-Path $logs "startup.log"
    if (Test-Path $startup) { Get-Content $startup -Tail 20 | ForEach-Object { Add $_ } } else { Add "(absent : GEMI n'a pas atteint son code)" }
    Add "--- Journal Windows (erreurs d'application depuis le lancement) ---"
    try {
        Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2; StartTime = $since.AddSeconds(-5) } -MaxEvents 3 -ErrorAction Stop |
            ForEach-Object { Add "$($_.TimeCreated) $($_.ProviderName) : $(($_.Message -split "`n" | Select-Object -First 6) -join ' | ')" }
    } catch { Add "(aucune erreur)" }
}
$lines | Set-Content -Path $report -Encoding UTF8
Write-Host ""
Write-Host "Rapport : $report" -ForegroundColor Green
