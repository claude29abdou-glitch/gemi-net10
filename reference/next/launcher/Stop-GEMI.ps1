[CmdletBinding()]
param()

$projectRoot = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path $projectRoot '.launcher'
$serverPidFile = Join-Path $stateDirectory 'server.pid'
$serverPortFile = Join-Path $stateDirectory 'server.port'

$stopped = $false

if (Test-Path -LiteralPath $serverPidFile) {
    $pidValue = (Get-Content -LiteralPath $serverPidFile -Raw).Trim()
    $pidNum = 0
    if ([int]::TryParse($pidValue, [ref]$pidNum) -and $pidNum -gt 0) {
        $proc = Get-Process -Id $pidNum -ErrorAction SilentlyContinue
        if ($proc) {
            Stop-Process -Id $pidNum -Force -ErrorAction SilentlyContinue
            Write-Output "GEMI server (PID: $pidNum) stopped successfully."
            $stopped = $true
        }
    }
    Remove-Item -LiteralPath $serverPidFile -Force -ErrorAction SilentlyContinue
}

if (Test-Path -LiteralPath $serverPortFile) {
    $portValue = (Get-Content -LiteralPath $serverPortFile -Raw).Trim()
    $portNum = 0
    if ([int]::TryParse($portValue, [ref]$portNum) -and $portNum -gt 0) {
        $connections = Get-NetTCPConnection -LocalPort $portNum -State Listen -ErrorAction SilentlyContinue
        foreach ($conn in $connections) {
            if ($conn.OwningProcess -gt 0) {
                Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
                $stopped = $true
            }
        }
    }
    Remove-Item -LiteralPath $serverPortFile -Force -ErrorAction SilentlyContinue
}

if (-not $stopped) {
    Write-Output "GEMI server is not currently running."
}