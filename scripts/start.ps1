# TWENO BOT - START SERVICES
$ErrorActionPreference = 'Stop'

$targetDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $targetDir 'docker-compose.yml')) -and (Test-Path 'G:\Twenobot')) {
    $targetDir = 'G:\Twenobot'
}

Set-Location $targetDir

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - STARTING SERVICES' -ForegroundColor Cyan
Write-Host "Directory: $targetDir" -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

# Check Docker
try {
    $null = docker info 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'ERROR: Docker is not running. Please launch Docker Desktop first.' -ForegroundColor Red
        exit 1
    }
} catch {
    Write-Host 'ERROR: Docker command not found. Ensure Docker Desktop is installed.' -ForegroundColor Red
    exit 1
}

# Start containers
Write-Host "`nLaunching containers in detached mode (restart: unless-stopped)..." -ForegroundColor Yellow
docker compose up -d

Write-Host "`nChecking container statuses..." -ForegroundColor Yellow
Start-Sleep -Seconds 5
docker compose ps

Write-Host "`nService Endpoints:" -ForegroundColor Cyan
Write-Host '  - WAHA Dashboard:   http://localhost:3000/dashboard' -ForegroundColor Green
Write-Host '  - WAHA Swagger:     http://localhost:3000' -ForegroundColor Green
Write-Host '  - Activepieces UI:  http://localhost:8080' -ForegroundColor Green
Write-Host "`nServices are running in the background." -ForegroundColor Cyan
