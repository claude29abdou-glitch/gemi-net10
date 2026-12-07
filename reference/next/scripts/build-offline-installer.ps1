param([switch]$KeepStaging, [switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputRoot = Join-Path $projectRoot 'dist'
$stagingRoot = Join-Path $outputRoot 'offline-staging'
$packageVersion = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
$installerPath = Join-Path $outputRoot "GEMI-Setup-Offline-$packageVersion-win64.exe"
$iconPath = Join-Path $outputRoot 'GEMI.ico'
$nsisPath = Join-Path $projectRoot 'installer\GEMI.nsi'
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$compiler = 'C:\Program Files (x86)\NSIS\makensis.exe'

if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
  throw 'NSIS is required to build the Windows offline installer.'
}
if (-not [System.IO.Path]::GetFullPath($stagingRoot).StartsWith(
  $projectRoot + [System.IO.Path]::DirectorySeparatorChar,
  [System.StringComparison]::OrdinalIgnoreCase
)) {
  throw 'The staging directory is outside the project workspace.'
}

New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
if (Test-Path -LiteralPath $stagingRoot) {
  $existingStaging = (Resolve-Path -LiteralPath $stagingRoot).Path
  if (-not $existingStaging.StartsWith(
    [System.IO.Path]::GetFullPath($outputRoot) + [System.IO.Path]::DirectorySeparatorChar,
    [System.StringComparison]::OrdinalIgnoreCase
  )) { throw 'Unsafe staging cleanup path.' }
  Remove-Item -LiteralPath $existingStaging -Recurse -Force
}
New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null

Push-Location $projectRoot
try {
  & $nodePath (Join-Path $projectRoot 'scripts\generate-desktop-icon.mjs') $iconPath
  if ($LASTEXITCODE -ne 0) { throw "App icon generation failed with exit code $LASTEXITCODE" }

  if (-not $SkipBuild) {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Production build failed with exit code $LASTEXITCODE" }
  } elseif (-not (Test-Path -LiteralPath (Join-Path $projectRoot '.next\standalone\server.js') -PathType Leaf)) {
    throw 'Production build is missing. Run npm run build before -SkipBuild.'
  }

  & $nodePath (Join-Path $projectRoot 'scripts\prepare-offline-runtime.mjs') $stagingRoot
  if ($LASTEXITCODE -ne 0) { throw "Runtime staging failed with exit code $LASTEXITCODE" }

  Copy-Item -LiteralPath $nodePath -Destination (Join-Path $stagingRoot 'node.exe') -Force
  Copy-Item -LiteralPath $iconPath -Destination (Join-Path $stagingRoot 'GEMI.ico') -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\Launch-GEMI.ps1') -Destination $stagingRoot -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\Check-AdminReady.cjs') -Destination $stagingRoot -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\Check-ClientReady.ps1') -Destination $stagingRoot -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\Launch-GEMI.vbs') -Destination $stagingRoot -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\Remove-GEMI-Data.ps1') -Destination $stagingRoot -Force

  # Starter database: fresh schema and built-in defaults, without any data copied from gemi.db.
  & $nodePath (Join-Path $projectRoot 'scripts\build-seed-db.mjs') (Join-Path $stagingRoot 'seed\gemi-seed.db')
  if ($LASTEXITCODE -ne 0) { throw "Starter database build failed with exit code $LASTEXITCODE" }

  & $compiler '/V2' "/DSTAGING=$stagingRoot" "/DOUTPUT=$installerPath" "/DAPP_VERSION=$packageVersion" $nsisPath
  if ($LASTEXITCODE -ne 0) { throw "NSIS compilation failed with exit code $LASTEXITCODE" }

  $installer = Get-Item -LiteralPath $installerPath
  $hash = Get-FileHash -LiteralPath $installerPath -Algorithm SHA256
  Write-Output "Installer: $($installer.FullName)"
  Write-Output "Size: $([math]::Round($installer.Length / 1MB, 1)) MB"
  Write-Output "SHA256: $($hash.Hash)"
  Write-Output "Desktop icon: $iconPath"
} finally {
  Pop-Location
  if (-not $KeepStaging -and (Test-Path -LiteralPath $stagingRoot)) {
    $existingStaging = (Resolve-Path -LiteralPath $stagingRoot).Path
    if ($existingStaging.StartsWith(
      [System.IO.Path]::GetFullPath($outputRoot) + [System.IO.Path]::DirectorySeparatorChar,
      [System.StringComparison]::OrdinalIgnoreCase
    )) {
      Remove-Item -LiteralPath $existingStaging -Recurse -Force
    }
  }
}
