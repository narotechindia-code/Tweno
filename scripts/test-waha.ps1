# TWENO BOT - WAHA API TEST

$baseDir = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $baseDir '.env'
if (-not (Test-Path $envFile) -and (Test-Path 'G:\Twenobot\.env')) {
    $envFile = 'G:\Twenobot\.env'
}

$apiKey = ''
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match '^\s*WAHA_API_KEY\s*=\s*(.+)$') {
            $apiKey = $matches[1].Trim()
        }
    }
}

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - WAHA API HEALTH CHECK' -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

$headers = @{
    'X-Api-Key' = $apiKey
}

# 1. Server Version Test
Write-Host "`n[1/2] Checking WAHA Server..." -ForegroundColor Yellow
try {
    $ver = Invoke-RestMethod -Uri 'http://localhost:3000/api/server/version' -Headers $headers -Method Get -TimeoutSec 10
    Write-Host '  -> WAHA Server is ONLINE!' -ForegroundColor Green
    Write-Host "  -> Version: $($ver.version)" -ForegroundColor Cyan
    Write-Host "  -> Engine:  $($ver.engine)" -ForegroundColor Cyan
} catch {
    Write-Host '  -> FAILED to reach WAHA on http://localhost:3000' -ForegroundColor Red
    Write-Host "     Error: $_" -ForegroundColor Red
    exit 1
}

# 2. Sessions Check
Write-Host "`n[2/2] Checking WhatsApp Sessions..." -ForegroundColor Yellow

try {
    $sessions = Invoke-RestMethod -Uri 'http://localhost:3000/api/sessions' -Headers $headers -Method Get -TimeoutSec 10
    Write-Host '  -> Successfully authenticated with WAHA API!' -ForegroundColor Green
    if ($sessions.Count -eq 0) {
        Write-Host '  -> No sessions created yet. Open http://localhost:3000/dashboard to scan QR code.' -ForegroundColor Yellow
    } else {
        foreach ($s in $sessions) {
            $statusColor = switch ($s.status) {
                'WORKING' { 'Green' }
                'SCAN_QR_CODE' { 'Yellow' }
                default { 'Red' }
            }
            Write-Host "  -> Session: '$($s.name)' | Engine: $($s.engine) | Status: $($s.status)" -ForegroundColor $statusColor
        }
    }
} catch {
    Write-Host '  -> Failed to list sessions. Check WAHA_API_KEY in .env' -ForegroundColor Red
    Write-Host "     Error: $_" -ForegroundColor Red
}

Write-Host "`nHealth check finished." -ForegroundColor Cyan
