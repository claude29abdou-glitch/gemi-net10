[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 3005,

    [ValidateRange(1, 100)]
    [int]$PortSearchCount = 20,

    [ValidateRange(5, 300)]
    [int]$StartupTimeoutSeconds = 60,

    [switch]$NoBrowser,
    [switch]$ForceBuild
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path $projectRoot '.launcher'
$launcherLog = Join-Path $stateDirectory 'launcher.log'
$serverOutputLog = Join-Path $stateDirectory 'server-output.log'
$serverErrorLog = Join-Path $stateDirectory 'server-error.log'
$buildOutputLog = Join-Path $stateDirectory 'build-output.log'
$buildErrorLog = Join-Path $stateDirectory 'build-error.log'
$serverPortFile = Join-Path $stateDirectory 'server.port'
$serverPidFile = Join-Path $stateDirectory 'server.pid'
$serverTimeFile = Join-Path $stateDirectory 'server.time'

$mutex = $null
$lockHeld = $false

function Write-LauncherLog {
    param([string]$Message)
    try {
        $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
        Add-Content -LiteralPath $launcherLog -Value "[$timestamp] $Message" -Encoding UTF8
    } catch { }
}

function Show-LauncherError {
    param([string]$Message)
    Write-LauncherLog "ERROR: $Message"
    try {
        Add-Type -AssemblyName System.Windows.Forms
        $detailsText = "$Message`r`n`r`nLog: $launcherLog"
        [void][System.Windows.Forms.MessageBox]::Show(
            $detailsText,
            'GEMI - Launcher Error',
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        )
    } catch {
        Write-Error $Message
    }
}

function Test-PortOpen {
    param([int]$TargetPort)
    if ($TargetPort -le 0 -or $TargetPort -gt 65535) { return $false }
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $connection = $client.BeginConnect('127.0.0.1', $TargetPort, $null, $null)
        if (-not $connection.AsyncWaitHandle.WaitOne(100)) {
            return $false
        }
        $client.EndConnect($connection)
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Test-PortAvailable {
    param([int]$TargetPort)
    if ($TargetPort -le 0 -or $TargetPort -gt 65535) { return $false }
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $TargetPort)
        $listener.Start()
        return $true
    } catch {
        return $false
    } finally {
        if ($listener) { $listener.Stop() }
    }
}

function Test-GemiReady {
    param([int]$TargetPort)
    if (-not (Test-PortOpen -TargetPort $TargetPort)) {
        return $false
    }
    try {
        $url = "http://127.0.0.1:$TargetPort/api/organization-profile"
        $response = Invoke-RestMethod -Uri $url -TimeoutSec 2
        return ($null -ne $response.organization)
    } catch {
        return $false
    }
}

function Stop-ServerProcessById {
    param([int]$ProcessId)
    if ($ProcessId -gt 0) {
        $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -match 'node') {
            try {
                Write-LauncherLog "Stopping existing Node process with PID $ProcessId."
                Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 600
            } catch { }
        }
    }
}

function Stop-ServerOnPort {
    param([int]$TargetPort)
    if ($TargetPort -gt 0) {
        $connections = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue
        foreach ($conn in $connections) {
            if ($conn.OwningProcess -gt 0 -and $conn.OwningProcess -ne $PID) {
                try {
                    Write-LauncherLog "Stopping process $($conn.OwningProcess) listening on port $TargetPort."
                    Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
                } catch { }
            }
        }
        Start-Sleep -Milliseconds 600
    }
}

function Open-Browser {
    param([string]$Url)
    if (-not $NoBrowser) {
        Write-LauncherLog "Opening browser at $Url"
        Start-Process $Url
    }
}

function Test-IsSourceNewerThan {
    param([datetime]$ReferenceUtc)

    $sourceDirectories = @('src', 'public') |
        ForEach-Object { Join-Path $projectRoot $_ } |
        Where-Object { Test-Path -LiteralPath $_ }

    $newerSource = Get-ChildItem -LiteralPath $sourceDirectories -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTimeUtc -gt $ReferenceUtc } |
        Select-Object -First 1

    if ($newerSource) {
        Write-LauncherLog "Newer source file detected: $($newerSource.FullName) ($($newerSource.LastWriteTimeUtc)) > $ReferenceUtc"
        return $true
    }

    $configFiles = @('package.json', 'package-lock.json', 'next.config.mjs', 'postcss.config.mjs', 'jsconfig.json')
    foreach ($cfg in $configFiles) {
        $cfgPath = Join-Path $projectRoot $cfg
        if ((Test-Path -LiteralPath $cfgPath) -and
            (Get-Item -LiteralPath $cfgPath).LastWriteTimeUtc -gt $ReferenceUtc) {
            Write-LauncherLog "Newer configuration detected: $cfgPath"
            return $true
        }
    }

    return $false
}

try {
    New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
    Write-LauncherLog "Launcher invoked. Preferred port: $Port"

    # Mutual exclusion to prevent multiple launch clicks racing
    $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $mutexName = "Local\GEMI-Launcher-$currentUser"
    $mutex = [System.Threading.Mutex]::new($false, $mutexName)
    $lockHeld = $mutex.WaitOne(15000)
    if (-not $lockHeld) {
        Write-LauncherLog "Another launch instance is already in progress."
        exit 0
    }

    # Verify project folder integrity
    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'package.json'))) {
        throw "package.json not found in $projectRoot."
    }

    $nodeCmd = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        throw 'Node.js is not installed or not in PATH.'
    }

    $nextCliPath = Join-Path $projectRoot 'node_modules\next\dist\bin\next'
    if (-not (Test-Path -LiteralPath $nextCliPath)) {
        throw 'Next.js dependencies missing in node_modules.'
    }

    # Check if a server is currently running
    $savedPort = 0
    $savedPid = 0
    if (Test-Path -LiteralPath $serverPortFile) {
        [void][int]::TryParse((Get-Content -LiteralPath $serverPortFile -Raw).Trim(), [ref]$savedPort)
    }
    if (Test-Path -LiteralPath $serverPidFile) {
        [void][int]::TryParse((Get-Content -LiteralPath $serverPidFile -Raw).Trim(), [ref]$savedPid)
    }

    $runningServerPort = 0
    if ($savedPort -gt 0 -and (Test-GemiReady -TargetPort $savedPort)) {
        $runningServerPort = $savedPort
    } elseif (Test-GemiReady -TargetPort $Port) {
        $runningServerPort = $Port
    }

    # Detect when the running server was actually started
    $serverStartTimeUtc = [datetime]::MinValue
    if ($savedPid -gt 0) {
        $runningProc = Get-Process -Id $savedPid -ErrorAction SilentlyContinue
        if ($runningProc) {
            $serverStartTimeUtc = $runningProc.StartTime.ToUniversalTime()
        }
    }
    if ($serverStartTimeUtc -eq [datetime]::MinValue -and (Test-Path -LiteralPath $serverTimeFile)) {
        [void][datetime]::TryParse((Get-Content -LiteralPath $serverTimeFile -Raw).Trim(), [ref]$serverStartTimeUtc)
    }

    # Check if build is stale
    $buildMarker = Join-Path $projectRoot '.next\BUILD_ID'
    $buildIsStale = $ForceBuild -or (-not (Test-Path -LiteralPath $buildMarker))
    $markerTime = [datetime]::MinValue

    if (Test-Path -LiteralPath $buildMarker) {
        $markerTime = (Get-Item -LiteralPath $buildMarker).LastWriteTimeUtc
        if (-not $ForceBuild) {
            $buildIsStale = Test-IsSourceNewerThan -ReferenceUtc $markerTime
        }
    }

    # The running server is stale if:
    # 1. The source code needs a rebuild ($buildIsStale)
    # 2. OR the current build marker is newer than when the server process started ($markerTime > $serverStartTimeUtc)
    # 3. OR any source code file is newer than when the server process started
    $serverIsStale = $false
    if ($runningServerPort -gt 0) {
        if ($buildIsStale) {
            $serverIsStale = $true
        } elseif ($serverStartTimeUtc -ne [datetime]::MinValue) {
            if ($markerTime -gt $serverStartTimeUtc) {
                Write-LauncherLog "A newer build exists ($markerTime) than the running server start time ($serverStartTimeUtc)."
                $serverIsStale = $true
            } elseif (Test-IsSourceNewerThan -ReferenceUtc $serverStartTimeUtc) {
                $serverIsStale = $true
            }
        }
    }

    # If running server is already up-to-date and no rebuild needed, simply open browser
    if ($runningServerPort -gt 0 -and -not $buildIsStale -and -not $serverIsStale) {
        Write-LauncherLog "GEMI is already running and up-to-date on port $runningServerPort."
        if ($lockHeld) { $mutex.ReleaseMutex(); $lockHeld = $false }
        Open-Browser -Url "http://localhost:$runningServerPort"
        exit 0
    }

    # If running server is stale, stop it before compiling or restarting
    if ($runningServerPort -gt 0 -and ($serverIsStale -or $buildIsStale)) {
        Write-LauncherLog "Running server (PID $savedPid) is outdated. Stopping it to load latest version..."
        Stop-ServerProcessById -ProcessId $savedPid
        Stop-ServerOnPort -TargetPort $runningServerPort
        Start-Sleep -Seconds 1
        $runningServerPort = 0
    }

    # Compile the latest version if needed
    if ($buildIsStale) {
        Write-LauncherLog "Building latest version of GEMI (next build)..."
        Remove-Item -LiteralPath $buildOutputLog, $buildErrorLog -Force -ErrorAction SilentlyContinue

        $npmCmd = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
        if (-not $npmCmd) {
            throw 'npm.cmd not found for building the project.'
        }

        $buildProcess = Start-Process -FilePath $npmCmd.Source `
            -ArgumentList @('run', 'build') `
            -WorkingDirectory $projectRoot `
            -WindowStyle Hidden `
            -RedirectStandardOutput $buildOutputLog `
            -RedirectStandardError $buildErrorLog `
            -Wait `
            -PassThru

        if ($buildProcess.ExitCode -ne 0) {
            $errContent = if (Test-Path $buildErrorLog) { Get-Content -LiteralPath $buildErrorLog -Raw } else { '' }
            throw "Production build failed (exit code $($buildProcess.ExitCode)).`r`n$errContent"
        }

        Write-LauncherLog "Build completed successfully."
    }

    # Find a free port
    $selectedPort = 0
    if (Test-PortAvailable -TargetPort $Port) {
        $selectedPort = $Port
    } else {
        for ($candidate = ($Port + 1); $candidate -le ($Port + $PortSearchCount); $candidate++) {
            if (Test-PortAvailable -TargetPort $candidate) {
                $selectedPort = $candidate
                break
            }
        }
    }

    if ($selectedPort -eq 0) {
        throw "No free local port found between $Port and $($Port + $PortSearchCount)."
    }

    Write-LauncherLog "Starting GEMI server on port $selectedPort..."
    Remove-Item -LiteralPath $serverOutputLog, $serverErrorLog -Force -ErrorAction SilentlyContinue

    $env:NODE_ENV = 'production'
    $env:PORT = [string]$selectedPort

    $serverProcess = Start-Process -FilePath $nodeCmd.Source `
        -ArgumentList @($nextCliPath, 'start', '-p', [string]$selectedPort, '-H', '127.0.0.1') `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput $serverOutputLog `
        -RedirectStandardError $serverErrorLog `
        -PassThru

    Set-Content -LiteralPath $serverPidFile -Value $serverProcess.Id -Encoding ASCII
    Set-Content -LiteralPath $serverPortFile -Value $selectedPort -Encoding ASCII
    Set-Content -LiteralPath $serverTimeFile -Value ([datetime]::UtcNow.ToString('o')) -Encoding ASCII

    # Wait for the server to be ready
    $deadline = (Get-Date).AddSeconds($StartupTimeoutSeconds)
    $ready = $false

    while ((Get-Date) -lt $deadline) {
        if (Test-GemiReady -TargetPort $selectedPort) {
            $ready = $true
            break
        }
        if ($serverProcess.HasExited) {
            $errDetails = if (Test-Path $serverErrorLog) { Get-Content -LiteralPath $serverErrorLog -Raw } else { '' }
            throw "GEMI server exited prematurely.`r`n$errDetails"
        }
        Start-Sleep -Milliseconds 300
    }

    if (-not $ready) {
        throw "GEMI server startup timed out after $StartupTimeoutSeconds seconds."
    }

    Write-LauncherLog "GEMI server is ready at http://localhost:$selectedPort"

    if ($lockHeld) {
        $mutex.ReleaseMutex()
        $lockHeld = $false
    }

    Open-Browser -Url "http://localhost:$selectedPort"
}
catch {
    Show-LauncherError $_.Exception.Message
    exit 1
}
finally {
    if ($lockHeld) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}