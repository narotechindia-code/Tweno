# TWENO BOT - NVIDIA API TEST

$baseDir = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $baseDir '.env'
if (-not (Test-Path $envFile) -and (Test-Path 'G:\Twenobot\.env')) {
    $envFile = 'G:\Twenobot\.env'
}

$apiKey = ''
$model = 'meta/llama-3.1-8b-instruct'

if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match '^\s*NVIDIA_API_KEY\s*=\s*(.+)$') {
            $apiKey = $matches[1].Trim()
        }
        if ($_ -match '^\s*NVIDIA_MODEL\s*=\s*(.+)$') {
            $model = $matches[1].Trim()
        }
    }
}

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - NVIDIA API INTEGRATION TEST' -ForegroundColor Cyan
Write-Host "Model: $model" -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

if (-not $apiKey -or $apiKey -like '*your_key_here*' -or $apiKey -like '*your_nvidia_api_key*') {
    Write-Host 'WARNING: NVIDIA_API_KEY is not set or still has default placeholder in .env' -ForegroundColor Yellow
    Write-Host 'Please set your key (nvapi-...) from https://build.nvidia.com in G:\Twenobot\.env' -ForegroundColor Yellow
    exit 1
}

$headers = @{
    'Authorization' = "Bearer $apiKey"
    'Content-Type'  = 'application/json'
}

$requestBody = @{
    model = $model
    messages = @(
        @{
            role = 'user'
            content = 'Reply with exactly: NVIDIA CONNECTION OK'
        }
    )
    temperature = 0.1
    max_tokens = 50
} | ConvertTo-Json -Depth 5

Write-Host "`nSending test prompt to NVIDIA Chat Completions API..." -ForegroundColor Yellow
try {
    $response = Invoke-RestMethod -Uri 'https://integrate.api.nvidia.com/v1/chat/completions' -Headers $headers -Method Post -Body $requestBody -TimeoutSec 30
    $content = $response.choices[0].message.content.Trim()
    Write-Host '  -> SUCCESS! Response received:' -ForegroundColor Green
    Write-Host "     `"$content`"" -ForegroundColor Cyan
} catch {
    Write-Host '  -> NVIDIA API Call FAILED.' -ForegroundColor Red
    Write-Host "     Error: $_" -ForegroundColor Red
    if ($_.Exception.Response) {
        $stream = $_.Exception.Response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $details = $reader.ReadToEnd()
        Write-Host "     API Response Details: $details" -ForegroundColor Red
    }
}
