# TWENO BOT — MASTER VALIDATION TEST SUITE

$baseDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $baseDir 'docker-compose.yml')) -and (Test-Path 'G:\Twenobot')) {
    $baseDir = 'G:\Twenobot'
}

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT — MASTER VALIDATION TEST SUITE' -ForegroundColor Cyan
Write-Host "Base Directory: $baseDir" -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

$passed = 0
$failed = 0

function Assert-Check([string]$testName, [bool]$condition, [string]$failMsg = '') {
    if ($condition) {
        Write-Host " [PASS] $testName" -ForegroundColor Green
        $global:passed++
    } else {
        Write-Host " [FAIL] $testName - $failMsg" -ForegroundColor Red
        $global:failed++
    }
}

# 1. Directory Structure Tests
Write-Host "`n--- 1. Directory Structure Validation ---" -ForegroundColor Yellow
Assert-Check "Base Directory ($baseDir)" (Test-Path $baseDir) "Missing base directory"
Assert-Check "sessions/ directory" (Test-Path (Join-Path $baseDir 'sessions')) "Missing sessions directory"
Assert-Check "activepieces/ directory" (Test-Path (Join-Path $baseDir 'activepieces')) "Missing activepieces directory"
Assert-Check "docs/ directory" (Test-Path (Join-Path $baseDir 'docs')) "Missing docs directory"
Assert-Check "scripts/ directory" (Test-Path (Join-Path $baseDir 'scripts')) "Missing scripts directory"
Assert-Check "backups/ directory" (Test-Path (Join-Path $baseDir 'backups')) "Missing backups directory"

# 2. Configuration & Security Tests
Write-Host "`n--- 2. Configuration and Security Validation ---" -ForegroundColor Yellow
Assert-Check ".env file exists" (Test-Path (Join-Path $baseDir '.env')) "Missing .env"
Assert-Check ".env.example exists" (Test-Path (Join-Path $baseDir '.env.example')) "Missing .env.example"
Assert-Check ".gitignore exists" (Test-Path (Join-Path $baseDir '.gitignore')) "Missing .gitignore"
Assert-Check "docker-compose.yml exists" (Test-Path (Join-Path $baseDir 'docker-compose.yml')) "Missing docker-compose.yml"

$gitIgnorePath = Join-Path $baseDir '.gitignore'
if (Test-Path $gitIgnorePath) {
    $giContent = Get-Content $gitIgnorePath -Raw
    Assert-Check '.gitignore blocks .env' ($giContent -match '\.env') '.env not protected in .gitignore'
    Assert-Check 'gitignore blocks sessions/' ($giContent -match 'sessions') 'sessions not protected in .gitignore'
}

# 3. Automation Workflow JSON Validation
Write-Host "`n--- 3. Activepieces Workflow JSON Validation ---" -ForegroundColor Yellow
$apWfFile = Join-Path $baseDir 'activepieces\flows\TWENO_BOT_WhatsApp_AI_flow.json'
Assert-Check 'Activepieces Flow JSON file exists' (Test-Path $apWfFile) 'Missing activepieces flow file'
if (Test-Path $apWfFile) {
    try {
        $wfJson = Get-Content $apWfFile -Raw | ConvertFrom-Json
        Assert-Check 'Activepieces Flow JSON parseable' ($wfJson -ne $null) 'Invalid JSON format'
        Assert-Check 'Flow has trigger' ($wfJson.trigger -ne $null) 'Missing flow trigger'
    } catch {
        Assert-Check 'Flow JSON parseable' $false $_.Exception.Message
    }
}

# 4. Documentation & Script Tests
Write-Host "`n--- 4. Scripts and Documentation Validation ---" -ForegroundColor Yellow
Assert-Check 'TROUBLESHOOTING.md exists' (Test-Path (Join-Path $baseDir 'TROUBLESHOOTING.md')) 'Missing TROUBLESHOOTING.md'
Assert-Check 'PROJECT_STATUS.md exists' (Test-Path (Join-Path $baseDir 'PROJECT_STATUS.md')) 'Missing PROJECT_STATUS.md'
Assert-Check 'SYSTEM_DIAGNOSTICS.md exists' (Test-Path (Join-Path $baseDir 'SYSTEM_DIAGNOSTICS.md')) 'Missing SYSTEM_DIAGNOSTICS.md'
Assert-Check 'docs/ARCHITECTURE.md exists' (Test-Path (Join-Path $baseDir 'docs\ARCHITECTURE.md')) 'Missing ARCHITECTURE.md'
Assert-Check 'docs/BUSINESS_CONFIG.md exists' (Test-Path (Join-Path $baseDir 'docs\BUSINESS_CONFIG.md')) 'Missing BUSINESS_CONFIG.md'

# 5. Enterprise CRM Application Tests
Write-Host "`n--- 5. Enterprise CRM Server & Architecture Validation ---" -ForegroundColor Yellow
Assert-Check 'server/ directory exists' (Test-Path (Join-Path $baseDir 'server')) 'Missing server directory'
Assert-Check 'public/ directory exists' (Test-Path (Join-Path $baseDir 'public')) 'Missing public directory'
Assert-Check 'public/index.html exists' (Test-Path (Join-Path $baseDir 'public\index.html')) 'Missing index.html'
Assert-Check 'public/styles/main.css exists' (Test-Path (Join-Path $baseDir 'public\styles\main.css')) 'Missing main.css'
Assert-Check 'public/scripts/app.js exists' (Test-Path (Join-Path $baseDir 'public\scripts\app.js')) 'Missing app.js'

$expectedScripts = @('start.ps1', 'stop.ps1', 'test-waha.ps1', 'test-activepieces.ps1', 'test-nvidia.ps1', 'test-crm.ps1', 'backup.ps1', 'install-prerequisites.ps1')
foreach ($s in $expectedScripts) {
    Assert-Check "Script: $s exists" (Test-Path (Join-Path $baseDir "scripts\$s")) "Missing script $s"
}

# 6. Summary
Write-Host "`n======================================================" -ForegroundColor Cyan
if ($global:failed -eq 0) {
    Write-Host "TEST SUMMARY: All $passed tests PASSED!" -ForegroundColor Green
} else {
    Write-Host "TEST SUMMARY: Passed: $passed | Failed: $failed" -ForegroundColor Red
}
Write-Host '======================================================' -ForegroundColor Cyan
