$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$nodePath = (Get-Command node -ErrorAction Stop).Source
$backupScript = Join-Path $PSScriptRoot 'backup-daily.mjs'
$action = New-ScheduledTaskAction -Execute $nodePath -Argument ('"' + $backupScript + '"') -WorkingDirectory $projectRoot
$trigger = New-ScheduledTaskTrigger -Daily -At '18:00'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName 'LOGECI-DailyBackup' -Action $action -Trigger $trigger -Settings $settings -Description 'Daily consistent SQLite backup for LOGECI' -Force | Out-Null
Write-Output 'LOGECI-DailyBackup scheduled daily at 18:00.'
