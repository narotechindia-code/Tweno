# TWENO BOT - PREREQUISITES INSTALLER

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - PREREQUISITES INSTALLER' -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

# 1. Check WSL
Write-Host "`n[1/3] Checking Windows Subsystem for Linux (WSL)..." -ForegroundColor Yellow
$wslInstalled = $false
try {
    $null = wsl --status 2>&1
    if ($LASTEXITCODE -eq 0) {
        $wslInstalled = $true
        Write-Host '  -> WSL is already installed.' -ForegroundColor Green
    }
} catch {
    $wslInstalled = $false
}

if (-not $wslInstalled) {
    Write-Host '  -> Installing WSL via winget...' -ForegroundColor Yellow
    winget install --id Microsoft.WSL --exact --accept-package-agreements --accept-source-agreements --silent
}

# 2. Check Docker Desktop
Write-Host "`n[2/3] Checking Docker Desktop..." -ForegroundColor Yellow
$dockerInstalled = $false
try {
    $dockerVer = docker --version 2>&1
    if ($LASTEXITCODE -eq 0) {
        $dockerInstalled = $true
        Write-Host "  -> Docker is already installed: $dockerVer" -ForegroundColor Green
    }
} catch {
    $dockerInstalled = $false
}

if (-not $dockerInstalled) {
    Write-Host '  -> Installing Docker Desktop via winget...' -ForegroundColor Yellow
    winget install --id Docker.DockerDesktop --exact --accept-package-agreements --accept-source-agreements --silent
    Write-Host '  -> Docker Desktop installation finished.' -ForegroundColor Green
}

# 3. Final instructions
Write-Host "`n[3/3] Checking Docker daemon status..." -ForegroundColor Yellow
try {
    $null = docker info 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host '  -> Docker daemon is running and ready!' -ForegroundColor Green
    } else {
        Write-Host '  -> Docker Desktop is installed. Please start Docker Desktop from Start Menu if it is not yet running.' -ForegroundColor Yellow
    }
} catch {
    Write-Host '  -> Please launch Docker Desktop from the Start Menu to start the daemon.' -ForegroundColor Yellow
}

Write-Host "`nPrerequisites setup check completed." -ForegroundColor Cyan
