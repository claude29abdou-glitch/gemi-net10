[CmdletBinding()]
param(
    [string]$ShortcutName = 'GEMI.lnk'
)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$launcherVbs = Join-Path $projectRoot 'launcher\Start-GEMI.vbs'
$iconPath = Join-Path $projectRoot 'launcher\GEMI.ico'

if (-not (Test-Path -LiteralPath $launcherVbs)) {
    throw "Launcher script not found at $launcherVbs"
}

if (-not (Test-Path -LiteralPath $iconPath)) {
    throw "Icon not found at $iconPath"
}

$desktopPath = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopPath $ShortcutName

$wshShell = New-Object -ComObject WScript.Shell
$shortcut = $wshShell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$shortcut.Arguments = "`"$launcherVbs`""
$shortcut.WorkingDirectory = $projectRoot
$shortcut.IconLocation = "$iconPath,0"
$shortcut.Description = "Start GEMI and open the application in the default browser"
$shortcut.Save()

Write-Output "Shortcut successfully created at: $shortcutPath"
