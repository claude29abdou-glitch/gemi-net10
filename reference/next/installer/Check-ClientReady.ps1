param([Parameter(Mandatory = $true)][string]$ConfigPath)

$ErrorActionPreference = 'Stop'
try {
  $config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
  $serverAddress = [string]$config.server_address
  $port = [int]$config.port
  if ($serverAddress -notmatch '^[A-Za-z0-9.\-]+$' -or $port -lt 1024 -or $port -gt 65535) {
    throw 'Adresse ou port du PC administrateur invalide.'
  }
  $response = Invoke-RestMethod -Uri "http://$($serverAddress):$port/api/organization-profile" -TimeoutSec 8
  if ($null -eq $response.organization -or $null -eq $response.client_install_ready) {
    throw 'Cette adresse ne repond pas comme un serveur GEMI.'
  }
  if ($response.client_install_ready -ne $true) {
    Write-Output 'PC administrateur accessible. Son administrateur doit definir son mot de passe et creer les comptes utilisateurs avant leur connexion.'
  } else {
    Write-Output 'PC administrateur pret pour les postes utilisateurs.'
  }
  exit 0
} catch {
  Write-Output "Connexion au PC administrateur impossible : $($_.Exception.Message)"
  exit 1
}
