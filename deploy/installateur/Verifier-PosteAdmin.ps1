param(
  [Parameter(Mandatory = $true)][string]$Address,
  [Parameter(Mandatory = $true)][int]$Port,
  # Seconds to wait for GEMI to answer (the admin PC has just started its scheduled task).
  [int]$WaitSeconds = 0
)

# Used by the GEMI installer (reprise de installer/Check-ClientReady.ps1 et Check-AdminReady.cjs) :
#   exit 0 : GEMI answers and is ready for user PCs (admin password set, at least one active account)
#   exit 2 : GEMI answers but its administrator must still set the admin password / create accounts
#   exit 1 : invalid address/port, or no GEMI server at this address
# Messages are plain ASCII on purpose: the installer log decodes them with another code page.

$ErrorActionPreference = 'Stop'
try {
  if ($Address -notmatch '^[A-Za-z0-9.\-]+$' -or $Port -lt 1024 -or $Port -gt 65535) {
    throw 'Adresse ou port du PC administrateur invalide.'
  }
  $uri = "http://$($Address):$Port/api/organization-profile"
  $deadline = (Get-Date).AddSeconds([Math]::Max(0, $WaitSeconds))
  $response = $null
  while ($true) {
    try {
      $response = Invoke-RestMethod -Uri $uri -TimeoutSec 8 -UseBasicParsing
      break
    } catch {
      if ((Get-Date) -ge $deadline) { throw }
      Start-Sleep -Seconds 2
    }
  }
  if ($null -eq $response.organization -or $null -eq $response.client_install_ready) {
    throw 'Cette adresse ne repond pas comme un serveur GEMI.'
  }
  if ($response.client_install_ready -ne $true) {
    Write-Output 'PC administrateur accessible. Son administrateur doit definir son mot de passe et creer les comptes utilisateurs avant leur connexion.'
    exit 2
  }
  Write-Output 'PC administrateur pret pour les postes utilisateurs.'
  exit 0
} catch {
  Write-Output "Connexion au PC administrateur impossible : $($_.Exception.Message)"
  exit 1
}
