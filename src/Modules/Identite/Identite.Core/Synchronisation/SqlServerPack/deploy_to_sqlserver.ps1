# =============================================================================
# LOGECI / GEMI - Script de Déploiement Automatisé Microsoft SQL Server
# =============================================================================
[CmdletBinding()]
param(
    [Parameter(Position=0)]
    [string]$Server = "localhost",

    [Parameter(Position=1)]
    [string]$Database = "{{DATABASE}}",

    [Parameter(Position=2)]
    [string]$SqlFile = "GEMI_SQLServer_Full_Snapshot.sql",

    [Parameter()]
    [string]$Username,

    [Parameter()]
    [string]$Password,

    [Parameter()]
    [switch]$UseWindowsAuth
)

$ErrorActionPreference = "Stop"
Write-Host ""
Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host "   LOGECI / GEMI - Déploiement Base de Données Microsoft SQL Server  " -ForegroundColor White
Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host ""

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$resolvedSqlFile = Join-Path $scriptDir $SqlFile

if (-not (Test-Path $resolvedSqlFile)) {
    # Try looking for clean schema if full not found
    $fallbackFile = Join-Path $scriptDir "GEMI_SQLServer_Clean_Schema.sql"
    if (Test-Path $fallbackFile) {
        $resolvedSqlFile = $fallbackFile
    } else {
        Write-Error "Fichier SQL introuvable : $resolvedSqlFile"
        return
    }
}

# If server is default localhost, ask user for confirmation or custom server
if ($PSCmdlet.MyInvocation.BoundParameters.Count -eq 0) {
    $inputServer = Read-Host "Entrez le nom ou l'IP du serveur SQL Server (par défaut: localhost ou .\SQLEXPRESS)"
    if ($inputServer) { $Server = $inputServer }

    $authChoice = Read-Host "Type d'authentification ? [1] Authentification Windows (par défaut)  [2] Identifiant SQL (sa)"
    if ($authChoice -eq "2") {
        $Username = Read-Host "Nom d'utilisateur SQL (ex: sa)"
        $Password = Read-Host -AsSecureString "Mot de passe"
        $BSTR = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Password)
        $Password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR)
        $UseWindowsAuth = $false
    } else {
        $UseWindowsAuth = $true
    }
}

Write-Host "Connexion au serveur : $Server ..." -ForegroundColor Yellow
Write-Host "Base de données cible : $Database" -ForegroundColor Yellow
Write-Host "Fichier script : $resolvedSqlFile" -ForegroundColor Yellow
Write-Host ""

# Check sqlcmd availability
$hasSqlCmd = $null -ne (Get-Command "sqlcmd" -ErrorAction SilentlyContinue)

if ($hasSqlCmd) {
    Write-Host "Utilisation de l'outil sqlcmd officiel..." -ForegroundColor Green
    if ($UseWindowsAuth -or [string]::IsNullOrEmpty($Username)) {
        & sqlcmd -S $Server -i "$resolvedSqlFile" -b
    } else {
        & sqlcmd -S $Server -U "$Username" -P "$Password" -i "$resolvedSqlFile" -b
    }

    if ($LASTEXITCODE -eq 0) {
        Write-Host ""
        Write-Host "=====================================================================" -ForegroundColor Green
        Write-Host "   SUCCÈS : La base SQL Server '$Database' est déployée avec succès !" -ForegroundColor Green
        Write-Host "=====================================================================" -ForegroundColor Green
        Write-Host ""
        Write-Host "Pour connecter GEMI à ce serveur :" -ForegroundColor White
        Write-Host "  1. Ouvrez l'application GEMI" -ForegroundColor White
        Write-Host "  2. Allez dans Paramètres -> Base SQL Server et synchronisation" -ForegroundColor White
        Write-Host "  3. Renseignez :" -ForegroundColor White
        Write-Host "     - Serveur        : $Server" -ForegroundColor Cyan
        Write-Host "     - Base de données: $Database" -ForegroundColor Cyan
        if (-not $UseWindowsAuth) {
            Write-Host "     - Identifiant    : $Username" -ForegroundColor Cyan
        }
        Write-Host "  4. Cliquez sur 'Tester la connexion' puis 'Enregistrer'" -ForegroundColor White
        Write-Host ""
    } else {
        Write-Host "Erreur lors de l'exécution du script SQL (Code de sortie: $LASTEXITCODE)." -ForegroundColor Red
    }
} else {
    Write-Host "sqlcmd non détecté, tentative via le client .NET System.Data.SqlClient..." -ForegroundColor Yellow
    $connString = if ($UseWindowsAuth -or [string]::IsNullOrEmpty($Username)) {
        "Server=$Server;Integrated Security=True;TrustServerCertificate=True;"
    } else {
        "Server=$Server;User Id=$Username;Password=$Password;TrustServerCertificate=True;"
    }

    $connection = New-Object System.Data.SqlClient.SqlConnection($connString)
    try {
        $connection.Open()
        Write-Host "Connexion établie avec succès !" -ForegroundColor Green

        $sqlContent = Get-Content -Path $resolvedSqlFile -Raw -Encoding UTF8
        # Split by GO batches
        $batches = [System.Text.RegularExpressions.Regex]::Split($sqlContent, "^\s*GO\s*$", [System.Text.RegularExpressions.RegexOptions]::Multiline -bor [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)

        $total = $batches.Count
        $current = 0
        foreach ($batch in $batches) {
            $current++
            $trimmed = $batch.Trim()
            if ($trimmed.Length -eq 0) { continue }
            $cmd = $connection.CreateCommand()
            $cmd.CommandText = $trimmed
            $cmd.CommandTimeout = 300
            try {
                [void]$cmd.ExecuteNonQuery()
            } catch {
                Write-Warning "Avertissement sur le lot $current / $total : $($_.Exception.Message)"
            }
        }
        Write-Host ""
        Write-Host "Déploiement .NET terminé avec succès !" -ForegroundColor Green
    } catch {
        Write-Error "Échec de connexion ou d'exécution : $($_.Exception.Message)"
    } finally {
        if ($connection.State -eq [System.Data.ConnectionState]::Open) {
            $connection.Close()
        }
    }
}
