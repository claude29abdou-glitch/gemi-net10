param(
  [Parameter(Mandatory = $true)][string]$InstallDir,
  # Also delete the data folder (database, backups, attachments, connection.json). Asked twice by the installer.
  [string]$DataRoot = '',
  [switch]$RemoveData
)

# Used by the GEMI installer and uninstaller (reprise de installer/Remove-GEMI-Data.ps1) :
#  - stops the scheduled task "GEMI" and every GEMI.exe started from the installation folder,
#  - with -RemoveData, deletes the GEMI data folder (C:\ProgramData\GEMI by default).
# Messages are plain ASCII on purpose: the installer log decodes them with another code page.

$ErrorActionPreference = 'Continue'
$failures = @()

& schtasks.exe /End /TN GEMI 2>$null | Out-Null

$exe = [IO.Path]::GetFullPath((Join-Path $InstallDir 'GEMI.exe'))
Get-CimInstance Win32_Process -Filter "Name = 'GEMI.exe'" | Where-Object {
  $_.ExecutablePath -and ([IO.Path]::GetFullPath($_.ExecutablePath) -ieq $exe)
} | ForEach-Object {
  Write-Output "Arret de GEMI (PID $($_.ProcessId))"
  & taskkill.exe /PID $_.ProcessId /T /F | Out-Null
}

# Let Windows release the database files.
for ($i = 0; $i -lt 10; $i++) {
  if (-not (Get-CimInstance Win32_Process -Filter "Name = 'GEMI.exe'" | Where-Object { $_.ExecutablePath -ieq $exe })) { break }
  Start-Sleep -Milliseconds 500
}

if ($RemoveData) {
  if ([string]::IsNullOrWhiteSpace($DataRoot)) { $DataRoot = Join-Path $env:ProgramData 'GEMI' }
  $full = [IO.Path]::GetFullPath($DataRoot).TrimEnd('\')
  # Safety: never delete a drive root, the Windows folder or a folder that is not named GEMI.
  if ((Split-Path $full -Leaf) -ne 'GEMI' -or $full.Length -le 3) {
    Write-Output "Dossier de donnees refuse : $full"
    exit 1
  }
  if (Test-Path -LiteralPath $full) {
    foreach ($attempt in 1..3) {
      try {
        Remove-Item -LiteralPath $full -Recurse -Force -ErrorAction Stop
        break
      } catch {
        if ($attempt -eq 3) { $failures += $_.Exception.Message } else { Start-Sleep -Seconds 2 }
      }
    }
  }
  if ($failures.Count -gt 0) {
    Write-Output "Suppression incomplete des donnees GEMI : $($failures -join ' | ')"
    exit 1
  }
  Write-Output "Donnees GEMI supprimees : $full"
}
exit 0
