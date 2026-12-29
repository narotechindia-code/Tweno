# TWENO BOT - BACKUP UTILITY

$targetDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $targetDir 'docker-compose.yml')) -and (Test-Path 'G:\Twenobot')) {
    $targetDir = 'G:\Twenobot'
}

$timestamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$backupFile = Join-Path "$targetDir\backups" "twenobot_backup_$timestamp.zip"

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - BACKUP UTILITY' -ForegroundColor Cyan
Write-Host "Destination: $backupFile" -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

$itemsToBackup = @()

if (Test-Path "$targetDir\sessions") {
    $itemsToBackup += "$targetDir\sessions"
}
if (Test-Path "$targetDir\activepieces") {
    $itemsToBackup += "$targetDir\activepieces"
}
if (Test-Path "$targetDir\activepieces_data") {
    $itemsToBackup += "$targetDir\activepieces_data"
}
if (Test-Path "$targetDir\.env") {
    $itemsToBackup += "$targetDir\.env"
}
if (Test-Path "$targetDir\docker-compose.yml") {
    $itemsToBackup += "$targetDir\docker-compose.yml"
}

if ($itemsToBackup.Count -eq 0) {
    Write-Host 'No data found to back up.' -ForegroundColor Yellow
    exit 0
}

Write-Host 'Archiving items:' -ForegroundColor Yellow
foreach ($i in $itemsToBackup) {
    Write-Host "  - $i" -ForegroundColor Cyan
}

Compress-Archive -Path $itemsToBackup -DestinationPath $backupFile -CompressionLevel Optimal -Force

Write-Host "`nBackup successfully created: $backupFile" -ForegroundColor Green
