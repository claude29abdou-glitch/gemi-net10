<#
    Installation ou mise a jour de SIGMAT sous IIS, sur un serveur qui heberge deja d'autres applications.
    A lancer en administrateur, depuis le dossier publie (celui qui contient GEMI.exe) :
        powershell -ExecutionPolicy Bypass -File installer-iis.ps1
    Options :
        -Racine D:\Sites\SIGMAT   dossier de SIGMAT (app\, data\, backups\)
        -Application / -Donnees / -Sauvegardes   emplacements separes (remplacent ceux tires de -Racine)
        -Port 37700               port du site SIGMAT (doit etre libre : les autres sites ne sont jamais modifies)
        -NomHote ""               nom d'hote de la liaison (ex. sigmat.mondomaine.local) ; vide = toutes les adresses
        -Base chemin\gemi.db      base SQLite a reprendre (premiere installation seulement ; jamais ecrasee ensuite)
    Ce script ne touche a aucun autre site ni pool : il cree (ou met a jour) le pool SIGMAT et le site SIGMAT.
    Journal : installer-iis.log a cote du script.
#>
param(
    [string]$Racine = "D:\Sites\SIGMAT",
    [string]$Application = "",
    [string]$Donnees = "",
    [string]$Sauvegardes = "",
    [int]$Port = 37700,
    [string]$NomHote = "",
    [string]$Base = "",
    [string]$NomSite = "SIGMAT",
    [string]$NomPool = "SIGMAT"
)

$ErrorActionPreference = "Stop"
$source = $PSScriptRoot
$log = Join-Path $source "installer-iis.log"
Start-Transcript -Path $log -Force | Out-Null
function Step($text) { Write-Host "== $text" -ForegroundColor Cyan }
function Warn($text) { Write-Host "   $text" -ForegroundColor Yellow }

try {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw "Lancez ce script en administrateur." }
    if (-not (Test-Path (Join-Path $source "GEMI.exe"))) { throw "GEMI.exe introuvable dans $source : lancez le script depuis le dossier publie." }

    $appcmd = Join-Path $env:windir "system32\inetsrv\appcmd.exe"
    Step "Verification d'IIS et du Hosting Bundle"
    if (-not (Test-Path $appcmd)) { throw "IIS n'est pas installe (appcmd.exe introuvable)." }
    # Le Hosting Bundle installe le module dans Program Files (pas dans inetsrv) et l'inscrit dans globalModules.
    $ancm = Test-Path (Join-Path $env:ProgramFiles "IIS\Asp.Net Core Module\V2\aspnetcorev2.dll")
    if (-not $ancm) { $ancm = [bool]((& $appcmd list config -section:system.webServer/globalModules) -match "AspNetCoreModuleV2") }
    if (-not $ancm) {
        throw "Module ASP.NET Core V2 absent : installez le .NET 10 Hosting Bundle, puis relancez ce script."
    }
    if (-not (Test-Path (Join-Path $env:windir "system32\inetsrv\iiswsock.dll"))) {
        throw "Protocole WebSocket d'IIS absent (requis par les ecrans interactifs). Serveur : Install-WindowsFeature Web-WebSockets ; poste Windows : Fonctionnalites Windows > IIS > Protocole WebSocket."
    }

    $app = if ($Application) { $Application } else { Join-Path $Racine "app" }
    $data = if ($Donnees) { $Donnees } else { Join-Path $Racine "data" }
    $backups = if ($Sauvegardes) { $Sauvegardes } else { Join-Path $Racine "backups" }
    # Lance depuis le dossier de l'application (installateur .exe) : les fichiers y sont deja.
    $inPlace = [IO.Path]::GetFullPath($source).TrimEnd('\') -ieq [IO.Path]::GetFullPath($app).TrimEnd('\')
    $siteExists = (& $appcmd list site /name:$NomSite) -ne $null

    Step "Port $Port"
    if (-not $siteExists) {
        $taken = & $appcmd list site | Where-Object { $_ -match ":$Port`:" }
        if ($taken) { throw "Le port $Port est deja utilise par un autre site IIS : $taken. Choisissez -Port." }
        if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
            throw "Le port $Port est deja ecoute par un autre programme (souvent une version autonome de SIGMAT : arreter.cmd puis desinstaller-demarrage-auto.cmd). Choisissez -Port ou liberez-le."
        }
    }

    Step "Dossiers : application $app ; donnees $data ; sauvegardes $backups"
    foreach ($dir in $app, $data, $backups, (Join-Path $app "logs")) { New-Item -ItemType Directory -Force $dir | Out-Null }

    if ($siteExists -and -not $inPlace) {
        Step "Mise a jour : SIGMAT est mis hors ligne pendant la copie (app_offline.htm)"
        Set-Content -Path (Join-Path $app "app_offline.htm") -Value "<html><body><h1>SIGMAT est en cours de mise a jour</h1><p>Reessayez dans une minute.</p></body></html>" -Encoding UTF8
        Start-Sleep -Seconds 5
    }

    if ($inPlace) {
        Step "Application deja en place dans $app"
    } else {
    Step "Copie de l'application vers $app"
    # data\, logs\, backups\ du dossier publie ne sont jamais copies : les donnees vivent dans $data.
    & robocopy $source $app /E /XD (Join-Path $source "data") (Join-Path $source "logs") (Join-Path $source "backups") /XF installer-iis.log app_offline.htm /R:3 /W:5 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Echec de la copie des fichiers (robocopy, code $LASTEXITCODE)." }
    }

    if ($Base -and -not (Test-Path (Join-Path $data "gemi.db"))) {
        Step "Reprise de la base $Base"
        if (-not (Test-Path $Base)) { throw "Base introuvable : $Base" }
        Copy-Item $Base (Join-Path $data "gemi.db")
        $uploads = Join-Path (Split-Path -Parent $Base) "uploads"
        if (Test-Path $uploads) { Copy-Item $uploads $data -Recurse -Force }
    } elseif ($Base) {
        Warn "$data\gemi.db existe deja : il n'est pas remplace (-Base ignore)."
    }

    Step "web.config (base dans $data)"
    $webConfig = Join-Path $app "web.config"
    [xml]$xml = Get-Content $webConfig
    $core = $xml.configuration.location.'system.webServer'.aspNetCore
    $vars = $core.environmentVariables
    function Set-Var($name, $value) {
        $node = $vars.environmentVariable | Where-Object { $_.name -eq $name }
        if (-not $node) { $node = $xml.CreateElement("environmentVariable"); $node.SetAttribute("name", $name); [void]$vars.AppendChild($node) }
        $node.SetAttribute("value", $value)
    }
    Set-Var "ASPNETCORE_ENVIRONMENT" "Production"
    Set-Var "ConnectionStrings__Sqlite" ("Data Source=" + (Join-Path $data "gemi.db"))
    Set-Var "DOTNET_EnableWriteXorExecute" "0"
    Set-Var "BackupDirectory" $backups
    # Sous IIS, c'est IIS qui ecoute sur le port du site : sans ces deux valeurs, SIGMAT croirait au demarrage
    # que son port 37700 est pris (par IIS lui-meme) et tenterait d'en changer. Port 0 = aucun controle de port.
    Set-Var "ASPNETCORE_URLS" "http://127.0.0.1:0"
    Set-Var "Urls" "http://127.0.0.1:0"
    $xml.Save($webConfig)

    Step "Pool d'applications $NomPool (sans code manage, toujours demarre)"
    if (-not ((& $appcmd list apppool /name:$NomPool) -ne $null)) {
        & $appcmd add apppool /name:$NomPool | Out-Null
    }
    & $appcmd set apppool $NomPool /managedRuntimeVersion:"" /managedPipelineMode:Integrated /startMode:AlwaysRunning `
        /processModel.idleTimeout:00:00:00 /processModel.loadUserProfile:true `
        /recycling.periodicRestart.time:00:00:00 /recycling.disallowOverlappingRotation:true | Out-Null
    $schedule = & $appcmd list apppool $NomPool /text:recycling.periodicRestart.schedule
    if (-not ($schedule -match "03:00:00")) { & $appcmd set apppool $NomPool "/+recycling.periodicRestart.schedule.[value='03:00:00']" | Out-Null }

    Step "Site $NomSite"
    if (-not $siteExists) {
        & $appcmd add site /name:$NomSite /physicalPath:$app "/bindings:http/*:${Port}:$NomHote" | Out-Null
    } else {
        & $appcmd set vdir "$NomSite/" /physicalPath:$app | Out-Null
    }
    & $appcmd set app "$NomSite/" /applicationPool:$NomPool /preloadEnabled:true | Out-Null
    # SIGMAT est publie en 64 bits : un pool en mode 32 bits (reglage par defaut de certains serveurs) l'empeche de demarrer.
    & $appcmd set apppool $NomPool /enable32BitAppOnWin64:false | Out-Null

    Step "Sections IIS utilisees par web.config, deverrouillees pour le site $NomSite seulement"
    # Par defaut, IIS verrouille webSocket et handlers (overrideModeDefault=Deny) : erreur 500.19, code 0x80070021.
    # Le deverrouillage vise le seul site SIGMAT (balise location dans applicationHost.config) : les autres sites ne changent pas.
    foreach ($section in "system.webServer/webSocket", "system.webServer/handlers", "system.webServer/aspNetCore",
                         "system.webServer/security/requestFiltering", "system.webServer/httpProtocol") {
        & $appcmd unlock config "$NomSite/" "-section:$section" | Out-Null
        if ($LASTEXITCODE -ne 0) { Warn "Deverrouillage de $section non applique (code $LASTEXITCODE)." }
    }

    Step "Droits NTFS pour IIS AppPool\$NomPool"
    $identity = "IIS AppPool\$NomPool"
    & icacls $app /grant "${identity}:(OI)(CI)RX" /T /Q | Out-Null
    foreach ($dir in $data, $backups, (Join-Path $app "logs")) { & icacls $dir /grant "${identity}:(OI)(CI)M" /T /Q | Out-Null }

    Step "Pare-feu (port $Port, reseaux prives et de domaine)"
    $rule = "SIGMAT IIS $Port"
    if (-not (Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private | Out-Null
    }

    Step "Demarrage"
    Remove-Item (Join-Path $app "app_offline.htm") -ErrorAction SilentlyContinue
    & $appcmd recycle apppool /apppool.name:$NomPool 2>$null | Out-Null
    & $appcmd start apppool /apppool.name:$NomPool 2>$null | Out-Null
    & $appcmd start site /site.name:$NomSite 2>$null | Out-Null

    $url = if ($NomHote) { "http://${NomHote}:$Port/api/gemi-host" } else { "http://localhost:$Port/api/gemi-host" }
    $ok = $false
    foreach ($i in 1..30) {
        try {
            $answer = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5
            if ($answer.Content -match "GEMI") { $ok = $true; break }
        } catch { Start-Sleep -Seconds 2 }
    }
    if (-not $ok) {
        throw "SIGMAT ne repond pas sur $url. Voir $app\logs\startup.log, et l'Observateur d'evenements (Application, source IIS AspNetCore Module V2)."
    }
    $address = if ($NomHote) { "http://${NomHote}:$Port" } else { "http://<nom-ou-IP-du-serveur>:$Port" }
    Write-Host "== Termine : SIGMAT repond. Adresse pour les postes : $address" -ForegroundColor Green
    Write-Host "=== INSTALLATION IIS OK ==="
}
catch {
    if ($app) { Remove-Item (Join-Path $app "app_offline.htm") -ErrorAction SilentlyContinue }
    Write-Host "=== ECHEC : $($_.Exception.Message)" -ForegroundColor Red
    Stop-Transcript | Out-Null
    exit 1
}
Stop-Transcript | Out-Null
