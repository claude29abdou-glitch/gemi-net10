param(
  [Parameter(Mandatory = $true)][string]$InstallDir,
  # Tests only: user profile folders to clean instead of every profile of this PC.
  [string[]]$ProfileRoots = @(),
  # Tests only: report what would be stopped / removed, change nothing.
  [switch]$ListOnly
)

# Run by the installer (elevated) BEFORE a clean installation:
#  - force-stops every GEMI server and EVERY process that keeps a GEMI data file open,
#  - removes the GEMI data of EVERY Windows user of this PC (%LOCALAPPDATA%\GEMI) and old
#    per-user program copies (%LOCALAPPDATA%\Programs\GEMI),
#  - removes the daily backup task created by older versions.
# Messages are plain ASCII on purpose: the installer log decodes this output with another
# code page and would garble accented letters.

$ErrorActionPreference = 'Stop'
$failures = @()

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class GemiFileLocks {
  [StructLayout(LayoutKind.Sequential)]
  struct RM_UNIQUE_PROCESS { public int dwProcessId; public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime; }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct RM_PROCESS_INFO {
    public RM_UNIQUE_PROCESS Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;
    public int ApplicationType;
    public uint AppStatus;
    public uint TSSessionId;
    [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;
  }

  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  static extern int RmStartSession(out uint handle, int flags, StringBuilder key);
  [DllImport("rstrtmgr.dll")]
  static extern int RmEndSession(uint handle);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  static extern int RmRegisterResources(uint handle, uint nFiles, string[] files, uint nApps, RM_UNIQUE_PROCESS[] apps, uint nServices, string[] services);
  [DllImport("rstrtmgr.dll")]
  static extern int RmGetList(uint handle, out uint needed, ref uint count, [In, Out] RM_PROCESS_INFO[] info, ref uint rebootReasons);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool MoveFileEx(string existing, string replacement, int flags);

  // Process ids that currently hold one of these files open (Windows Restart Manager).
  public static int[] Lockers(string[] files) {
    var ids = new List<int>();
    if (files == null || files.Length == 0) return ids.ToArray();
    uint handle;
    if (RmStartSession(out handle, 0, new StringBuilder(64)) != 0) return ids.ToArray();
    try {
      if (RmRegisterResources(handle, (uint)files.Length, files, 0, null, 0, null) != 0) return ids.ToArray();
      for (int attempt = 0; attempt < 3; attempt++) {
        uint needed = 0, count = 0, reasons = 0;
        int rc = RmGetList(handle, out needed, ref count, null, ref reasons);
        if (rc == 0) break;
        if (rc != 234) break; // ERROR_MORE_DATA
        var info = new RM_PROCESS_INFO[needed];
        count = needed;
        rc = RmGetList(handle, out needed, ref count, info, ref reasons);
        if (rc == 0) { for (int i = 0; i < count; i++) ids.Add(info[i].Process.dwProcessId); break; }
      }
    } finally { RmEndSession(handle); }
    return ids.ToArray();
  }

  // Last resort for a file nothing can release: Windows deletes it at the next restart.
  public static bool DeleteAtReboot(string path) { return MoveFileEx(path, null, 4); }
}
'@

# Never killed even if Restart Manager reports them (system processes, the shell, antivirus).
$protectedNames = @('system', 'idle', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass',
  'svchost', 'explorer', 'dwm', 'msmpeng', 'searchindexer', 'searchprotocolhost', 'searchfilterhost')
$selfIds = @($PID)
try {
  $parent = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
  if ($parent) { $selfIds += [int]$parent }  # the installer itself
} catch { }

function Stop-ProcessIds([int[]]$Ids, [string]$Reason) {
  foreach ($id in ($Ids | Sort-Object -Unique)) {
    if ($selfIds -contains $id) { continue }
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
    if (-not $info) { continue }
    $name = [System.IO.Path]::GetFileNameWithoutExtension([string]$info.Name).ToLowerInvariant()
    if ($protectedNames -contains $name) {
      Write-Output "Process ignore (systeme) : $($info.Name) PID $id"
      continue
    }
    if ($ListOnly) { Write-Output "[test] serait arrete : $($info.Name) PID $id ($Reason)"; continue }
    Write-Output "Arret force : $($info.Name) PID $id ($Reason)"
    & "$env:SystemRoot\System32\taskkill.exe" /PID $id /T /F 2>&1 | Out-Null
    try { Wait-Process -Id $id -Timeout 10 -ErrorAction SilentlyContinue } catch { }
  }
}

# GEMI servers and launchers, found by executable path and command line. Win32_Process is
# used on purpose: Get-Process cannot read a 64-bit process path from a 32-bit PowerShell.
function Stop-GemiProcesses {
  # Test runs on fake profiles must not stop the real GEMI of this PC.
  if ($ProfileRoots.Count -gt 0 -and -not $ListOnly) { return }
  $installNode = Join-Path $InstallDir 'node.exe'
  $ids = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $exe = [string]$_.ExecutablePath
    $cmd = [string]$_.CommandLine
    ($exe -and (
      [string]::Equals($exe, $installNode, [System.StringComparison]::OrdinalIgnoreCase) -or
      $exe -like '*\GEMI\node.exe' -or
      $exe -like '*\Programs\GEMI\*'
    )) -or $cmd -match 'Launch-GEMI\.(ps1|vbs)|Start-GEMI\.(ps1|vbs)|\\AppData\\Local\\GEMI\\'
  } | ForEach-Object { [int]$_.ProcessId })
  if ($ids.Count -gt 0) { Stop-ProcessIds $ids 'GEMI' }
}

# Every process (any program, any user session) holding a file of this folder open.
# -TopLevelOnly: only the folder's own files (program folder: node.exe and the launchers,
# not the thousands of files under app\node_modules).
function Stop-FolderLockers([string]$Folder, [switch]$TopLevelOnly) {
  if (-not (Test-Path -LiteralPath $Folder)) { return }
  $files = @(Get-ChildItem -LiteralPath $Folder -Recurse:(-not $TopLevelOnly) -Force -File -ErrorAction SilentlyContinue |
    ForEach-Object { $_.FullName })
  if ($files.Count -eq 0) { return }
  $ids = @()
  # Restart Manager accepts a limited number of files per call.
  for ($i = 0; $i -lt $files.Count; $i += 200) {
    $ids += [GemiFileLocks]::Lockers([string[]]($files[$i..([Math]::Min($i + 199, $files.Count - 1))]))
  }
  if ($ids.Count -gt 0) { Stop-ProcessIds $ids "fichier ouvert dans $Folder" }
}

#   (Its messages go through Out-Default so that only the true/false result is returned.)
function Remove-Folder([string]$Path) {
  for ($attempt = 1; $attempt -le 6; $attempt++) {
    if (-not (Test-Path -LiteralPath $Path)) { return $true }
    if ($ListOnly) { "[test] serait supprime : $Path" | Out-Default; return $true }
    try {
      Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue |
        ForEach-Object { try { $_.Attributes = 'Normal' } catch { } }
      Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction Stop
      return $true
    } catch {
      # Something re-opened a file: stop it again, then retry.
      Stop-GemiProcesses | Out-Default
      Stop-FolderLockers $Path | Out-Default
      Start-Sleep -Milliseconds (500 * $attempt)
    }
  }
  return -not (Test-Path -LiteralPath $Path)
}

Stop-GemiProcesses

$profiles = @($ProfileRoots)
if ($profiles.Count -eq 0) {
  $profiles = @(Get-CimInstance Win32_UserProfile -ErrorAction SilentlyContinue |
    Where-Object { -not $_.Special -and $_.LocalPath -and (Test-Path -LiteralPath $_.LocalPath) } |
    ForEach-Object { $_.LocalPath })
}
if ($profiles.Count -eq 0) {
  $profiles = @(Get-ChildItem -LiteralPath (Split-Path -Parent $env:USERPROFILE) -Directory -ErrorAction SilentlyContinue |
    ForEach-Object { $_.FullName })
}

foreach ($profilePath in $profiles) {
  $gemiRoot = Join-Path $profilePath 'AppData\Local\GEMI'
  $legacyProgram = Join-Path $profilePath 'AppData\Local\Programs\GEMI'

  # Nothing may keep these files open (GEMI server, editor, DB browser, another session...).
  Stop-FolderLockers $gemiRoot
  if (Test-Path -LiteralPath (Join-Path $legacyProgram 'Launch-GEMI.vbs')) { Stop-FolderLockers $legacyProgram -TopLevelOnly }

  if (Test-Path -LiteralPath $gemiRoot) {
    if (Remove-Folder $gemiRoot) {
      Write-Output "Donnees supprimees : $gemiRoot"
    } else {
      # Do not install while any old data remains: a fresh launch must start empty.
      $left = @(Get-ChildItem -LiteralPath $gemiRoot -Recurse -Force -ErrorAction SilentlyContinue |
        Sort-Object { $_.FullName.Length } -Descending)
      foreach ($item in $left) { [void][GemiFileLocks]::DeleteAtReboot($item.FullName) }
      [void][GemiFileLocks]::DeleteAtReboot($gemiRoot)
      $failures += "Anciennes donnees encore presentes : $gemiRoot (suppression programmee au redemarrage)"
    }
  }

  if ((Test-Path -LiteralPath (Join-Path $legacyProgram 'Launch-GEMI.vbs')) -and
      -not [string]::Equals($legacyProgram, $InstallDir, [System.StringComparison]::OrdinalIgnoreCase)) {
    if (Remove-Folder $legacyProgram) { Write-Output "Ancienne installation supprimee : $legacyProgram" }
    else { $failures += "Ancienne installation encore presente : $legacyProgram (redemarrage necessaire)"
      Get-ChildItem -LiteralPath $legacyProgram -Recurse -Force -ErrorAction SilentlyContinue |
        ForEach-Object { [void][GemiFileLocks]::DeleteAtReboot($_.FullName) } }
  }

  if (-not $ListOnly) {
    foreach ($shortcut in @('Desktop\GEMI.lnk', 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs\GEMI\GEMI.lnk')) {
      Remove-Item -LiteralPath (Join-Path $profilePath $shortcut) -Force -ErrorAction SilentlyContinue
    }
    $startMenuFolder = Join-Path $profilePath 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs\GEMI'
    if ((Test-Path -LiteralPath $startMenuFolder) -and -not (Get-ChildItem -LiteralPath $startMenuFolder -Force)) {
      Remove-Item -LiteralPath $startMenuFolder -Force -ErrorAction SilentlyContinue
    }
  }
}

# Program folder: stop anything still running from it (files there are replaced next).
if (Test-Path -LiteralPath $InstallDir) { Stop-FolderLockers $InstallDir -TopLevelOnly }

if (-not $ListOnly -and $ProfileRoots.Count -eq 0) {
  foreach ($taskName in @('LOGECI-DailyBackup', 'GEMI-DailyBackup')) {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
      Write-Output "Tache planifiee supprimee : $taskName"
    }
  }
}

if ($failures.Count -gt 0) {
  $failures | ForEach-Object { Write-Output "ERREUR : $_" }
  exit 1
}
Write-Output 'Ancienne installation de GEMI entierement supprimee.'
exit 0
