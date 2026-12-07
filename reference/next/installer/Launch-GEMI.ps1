param(
  [switch]$NoBrowser,
  [switch]$NoDialog,
  [string]$DataDirectory = ''
)

$ErrorActionPreference = 'Stop'
$installerRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$nodeExecutable = Join-Path $installerRoot 'node.exe'
$applicationRoot = Join-Path $installerRoot 'app'
$serverFile = Join-Path $applicationRoot 'server.js'
$dataRoot = if ($DataDirectory) {
  [System.IO.Path]::GetFullPath($DataDirectory)
} else {
  Join-Path $env:LOCALAPPDATA 'GEMI\data'
}
$mutex = $null
$lockHeld = $false

function Test-GemiServer([int]$Port, [string]$HostName = '127.0.0.1') {
  try {
    $response = Invoke-RestMethod -Uri "http://$($HostName):$Port/api/organization-profile" -TimeoutSec 3
    return $null -ne $response.organization
  } catch {
    return $false
  }
}

function Test-PortAvailable([int]$Port, [bool]$AllInterfaces = $false) {
  $listener = $null
  $address = if ($AllInterfaces) { [System.Net.IPAddress]::Any } else { [System.Net.IPAddress]::Loopback }
  try {
    $listener = [System.Net.Sockets.TcpListener]::new($address, $Port)
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($listener) { $listener.Stop() }
  }
}

try {
  if (-not (Test-Path -LiteralPath $nodeExecutable -PathType Leaf)) {
    throw 'Le moteur Node.js intégré est introuvable. Réinstallez GEMI.'
  }
  if (-not (Test-Path -LiteralPath $serverFile -PathType Leaf)) {
    throw 'Les fichiers de GEMI sont introuvables. Réinstallez GEMI.'
  }

  New-Item -ItemType Directory -Path $dataRoot -Force | Out-Null
  $mutexName = 'Local\GEMI-Launcher-' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $mutex = [System.Threading.Mutex]::new($false, $mutexName)
  $lockHeld = $mutex.WaitOne(15000)
  if (-not $lockHeld) { throw 'Le démarrage de GEMI est déjà en cours.' }

  $connectionFile = Join-Path $dataRoot 'connection.json'
  $installationConfig = Join-Path $installerRoot 'connection-default.json'
  if ((Test-Path -LiteralPath $installationConfig -PathType Leaf) -and
      ((-not (Test-Path -LiteralPath $connectionFile -PathType Leaf)) -or
       ((Get-Item -LiteralPath $installationConfig).LastWriteTimeUtc -gt (Get-Item -LiteralPath $connectionFile).LastWriteTimeUtc))) {
    Copy-Item -LiteralPath $installationConfig -Destination $connectionFile -Force
  }

  $connectionMode = 'local'
  $networkPort = 37653
  $serverAddress = ''
  if (Test-Path -LiteralPath $connectionFile) {
    try {
      $connectionConfig = Get-Content -LiteralPath $connectionFile -Raw | ConvertFrom-Json
      if (@('local', 'server', 'client', 'sqlserver') -contains $connectionConfig.mode) { $connectionMode = [string]$connectionConfig.mode }
      if ([int]$connectionConfig.port -ge 1024 -and [int]$connectionConfig.port -le 65535) { $networkPort = [int]$connectionConfig.port }
      $serverAddress = [string]$connectionConfig.server_address
    } catch { throw 'Configuration réseau illisible. Corrigez connection.json dans le dossier de données GEMI.' }
  }
  if ($connectionMode -eq 'client') {
    if ($serverAddress -notmatch '^[A-Za-z0-9.\-]+$') { throw 'Adresse du PC administrateur invalide dans connection.json.' }
    $remoteUrl = "http://$($serverAddress):$networkPort"
    if (-not (Test-GemiServer $networkPort $serverAddress)) {
      throw "GEMI n'est pas disponible sur ce poste : le PC administrateur ne répond pas ($remoteUrl). Allumez le PC administrateur et démarrez GEMI dessus, puis relancez GEMI sur ce poste. S'il est déjà allumé, vérifiez le réseau, l'adresse et le port."
    }
    if ($lockHeld) { $mutex.ReleaseMutex(); $lockHeld = $false }
    if (-not $NoBrowser) { Start-Process -FilePath $remoteUrl }
    Write-Output $remoteUrl
    exit 0
  }

  # First start for this Windows user: begin from the starter database shipped with the
  # installer (services, families, grades, stores... no equipment, no documents, admin
  # with an empty password to be replaced at the first login).
  $databaseFile = Join-Path $dataRoot 'gemi.db'
  $seedDatabase = Join-Path $installerRoot 'seed\gemi-seed.db'
  if (-not (Test-Path -LiteralPath $databaseFile) -and (Test-Path -LiteralPath $seedDatabase -PathType Leaf)) {
    foreach ($suffix in @('-wal', '-shm', '-journal')) {
      Remove-Item -LiteralPath ($databaseFile + $suffix) -Force -ErrorAction SilentlyContinue
    }
    Copy-Item -LiteralPath $seedDatabase -Destination $databaseFile
    Set-ItemProperty -LiteralPath $databaseFile -Name IsReadOnly -Value $false
  }

  $portFile = Join-Path $dataRoot 'server.port'
  $pidFile = Join-Path $dataRoot 'server.pid'
  $secretFile = Join-Path $dataRoot 'session.secret'
  $modeFile = Join-Path $dataRoot 'server.mode'

  # Connection mode (set from Administration > Connexion & réseau, saved in connection.json):
  #   local     : server for this PC only
  #   server    : server listens on the local network on a fixed port (shared SQLite database)
  #   client    : no local server needed, the browser opens the admin PC's GEMI
  #   sqlserver : this admin PC shares GEMI and synchronises with SQL Server
  $networkEnabled = @('server', 'sqlserver') -contains $connectionMode
  if ($networkEnabled) {
    $adminCheck = Join-Path $installerRoot 'Check-AdminReady.cjs'
    if (-not (Test-Path -LiteralPath $adminCheck -PathType Leaf)) { throw 'Vérification du compte administrateur introuvable. Réinstallez GEMI.' }
    & $nodeExecutable $adminCheck $databaseFile | Out-Null
    if ($LASTEXITCODE -eq 2) {
      # Initial admin has no password: bind locally until it is set, then restart GEMI.
      $networkEnabled = $false
    } elseif ($LASTEXITCODE -ne 0) {
      throw 'Impossible de vérifier le mot de passe administrateur avant le partage réseau.'
    }
  }
  $wantedMode = if ($networkEnabled) { "network:$networkPort" } else { 'local' }
  $savedMode = if (Test-Path -LiteralPath $modeFile) { (Get-Content -LiteralPath $modeFile -Raw).Trim() } else { 'local' }
  $savedPort = 0
  $savedPid = 0
  if (Test-Path -LiteralPath $portFile) {
    [void][int]::TryParse((Get-Content -LiteralPath $portFile -Raw).Trim(), [ref]$savedPort)
  }
  if (Test-Path -LiteralPath $pidFile) {
    [void][int]::TryParse((Get-Content -LiteralPath $pidFile -Raw).Trim(), [ref]$savedPid)
  }

  $runningProcess = if ($savedPid -gt 0) { Get-Process -Id $savedPid -ErrorAction SilentlyContinue } else { $null }
  $sameExecutable = $runningProcess -and $runningProcess.Path -and
    [string]::Equals($runningProcess.Path, $nodeExecutable, [System.StringComparison]::OrdinalIgnoreCase)

  # The access mode changed since the server started: stop it so it restarts in the new mode.
  if ($sameExecutable -and $savedMode -ne $wantedMode) {
    Stop-Process -Id $savedPid -Force -ErrorAction SilentlyContinue
    try { $runningProcess.WaitForExit(10000) | Out-Null } catch { }
    $sameExecutable = $false
  }

  if ($sameExecutable -and $savedPort -gt 0 -and (Test-GemiServer $savedPort)) {
    $port = $savedPort
  } else {
    if ($sameExecutable) {
      throw 'Le serveur GEMI existe mais ne répond pas. Consultez le journal dans le dossier de données.'
    }

    $port = 0
    if ($networkEnabled) {
      if (-not (Test-PortAvailable $networkPort $true)) {
        throw "Le port réseau $networkPort est déjà utilisé sur ce PC. Choisissez un autre port dans Administration > Accès réseau."
      }
      $port = $networkPort
    } else {
      foreach ($candidate in 37653..37673) {
        if (Test-PortAvailable $candidate) { $port = $candidate; break }
      }
    }
    if ($port -eq 0) { throw 'Aucun port local disponible pour GEMI.' }

    if (-not (Test-Path -LiteralPath $secretFile)) {
      $randomBytes = New-Object byte[] 48
      $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
      try { $generator.GetBytes($randomBytes) } finally { $generator.Dispose() }
      [System.IO.File]::WriteAllText($secretFile, [Convert]::ToBase64String($randomBytes))
    }

    $env:NODE_ENV = 'production'
    $env:HOSTNAME = if ($networkEnabled) { '0.0.0.0' } else { '127.0.0.1' }
    $env:PORT = [string]$port
    $env:DATABASE_PATH = Join-Path $dataRoot 'gemi.db'
    $env:ADMIN_SESSION_SECRET = [System.IO.File]::ReadAllText($secretFile).Trim()

    $logStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $server = Start-Process -FilePath $nodeExecutable -ArgumentList 'server.js' `
      -WorkingDirectory $applicationRoot -WindowStyle Hidden -PassThru `
      -RedirectStandardOutput (Join-Path $dataRoot "server-$logStamp.log") `
      -RedirectStandardError (Join-Path $dataRoot "server-$logStamp-error.log")
    [System.IO.File]::WriteAllText($pidFile, [string]$server.Id)
    [System.IO.File]::WriteAllText($portFile, [string]$port)
    [System.IO.File]::WriteAllText($modeFile, $wantedMode)

    $ready = $false
    for ($attempt = 0; $attempt -lt 120; $attempt++) {
      if (Test-GemiServer $port) { $ready = $true; break }
      if ($server.HasExited) { break }
      Start-Sleep -Milliseconds 250
    }
    if (-not $ready) {
      throw "Le serveur GEMI n'a pas démarré. Consultez les journaux dans $dataRoot."
    }
  }

  $url = "http://127.0.0.1:$port"
  if ($lockHeld) { $mutex.ReleaseMutex(); $lockHeld = $false }
  if (-not $NoBrowser) { Start-Process -FilePath $url }
  Write-Output $url
} catch {
  $message = "GEMI : $($_.Exception.Message)"
  try {
    New-Item -ItemType Directory -Path $dataRoot -Force | Out-Null
    Add-Content -LiteralPath (Join-Path $dataRoot 'launcher-error.log') -Value "$(Get-Date -Format s) $message"
  } catch { }
  if (-not $NoDialog) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($message, 'GEMI', 'OK', 'Error')
  }
  Write-Error $message
  exit 1
} finally {
  if ($lockHeld) { $mutex.ReleaseMutex() }
  if ($mutex) { $mutex.Dispose() }
}
