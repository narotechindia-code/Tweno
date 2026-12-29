# TWENO BOT - ACTIVEPIECES WEBHOOK TEST

param(
    [string]$WebhookUrl = 'http://localhost:8080/api/v1/webhooks/tweno-whatsapp',
    [string]$Message = 'HELLO TWENO ACTIVEPIECES TEST'
)

Write-Host '======================================================' -ForegroundColor Cyan
Write-Host 'TWENO BOT - ACTIVEPIECES WEBHOOK TEST' -ForegroundColor Cyan
Write-Host "Endpoint: $WebhookUrl" -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan

$mockPayload = @{
    event = 'message'
    session = 'tweno-test'
    payload = @{
        id = "mock_msg_$(Get-Random)"
        timestamp = [int][double]::Parse((Get-Date -UFormat %s))
        from = '919999999999@c.us'
        fromMe = $false
        to = '918888888888@c.us'
        body = $Message
        hasMedia = $false
        _data = @{
            notifyName = 'Test User'
        }
    }
} | ConvertTo-Json -Depth 5

Write-Host "`nSending POST request with mock WhatsApp payload..." -ForegroundColor Yellow
try {
    $response = Invoke-RestMethod -Uri $WebhookUrl -Method Post -Body $mockPayload -ContentType 'application/json' -TimeoutSec 15
    Write-Host '  -> SUCCESS! Activepieces Webhook received payload.' -ForegroundColor Green
    Write-Host "  -> Response: $(ConvertTo-Json $response -Compress)" -ForegroundColor Cyan
} catch {
    Write-Host '  -> FAILED to send payload to Activepieces.' -ForegroundColor Red
    Write-Host "     Error: $_" -ForegroundColor Red
    Write-Host "`nTip: Make sure Activepieces container is running on port 8080 and the 'TWENO BOT WhatsApp AI' flow is published." -ForegroundColor Yellow
}
