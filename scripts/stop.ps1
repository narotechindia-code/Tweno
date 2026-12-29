# TWENO BOT - STOP SERVICES

$targetDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $targetDir 'docker-compose.yml')) -and (Test-Path 'G:\Twenobot')) {
    $targetDir = 'G:\Twenobot'
}

Set-Location $targetDir

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - STOPPING SERVICES' -ForegroundColor Cyan
Write-Host "Directory: $targetDir" -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

docker compose stop

Write-Host "`nAll containers stopped cleanly. Session data in sessions/ and activepieces_data/ is preserved." -ForegroundColor Green
