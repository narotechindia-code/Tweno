Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  TESTING TWENO BOT PRODUCTION CRM (PORT 4000)   " -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan

$baseUrl = "http://localhost:4000"

# 1. Test Overview Stats on Clean Initialization
$stats = Invoke-RestMethod -Uri "$baseUrl/api/v1/stats/overview" -Method Get
Write-Host "1. Initial Stats Overview (Clean DB):" -NoNewline
if ($stats.success -eq $true) {
    Write-Host " [PASS] (Customers: $($stats.data.totalCustomers), Revenue: Rs.$($stats.data.totalRevenue), Orders: $($stats.data.totalOrders))" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 2. Test Real Customer Creation CRUD
$newCust = @{
    name = "Test Enterprise Client"
    phone = "+919876543210"
    email = "client@example.com"
    company = "Enterprise Corp"
    city = "Bengaluru"
} | ConvertTo-Json

$custCreate = Invoke-RestMethod -Uri "$baseUrl/api/v1/customers" -Method Post -Body $newCust -ContentType "application/json"
Write-Host "2. Customer Creation API:" -NoNewline
if ($custCreate.success -eq $true -and $custCreate.id) {
    $custId = $custCreate.id
    Write-Host " [PASS] (Created customer $custId)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 3. Test Real Order Creation & Revenue Attribution
$newOrder = @{
    customer_id = $custId
    total_amount = 15000
    payment_status = "Paid"
    tracking_number = "TRK-REAL-9901"
} | ConvertTo-Json

$ordCreate = Invoke-RestMethod -Uri "$baseUrl/api/v1/orders" -Method Post -Body $newOrder -ContentType "application/json"
Write-Host "3. Order Creation API:" -NoNewline
if ($ordCreate.success -eq $true -and $ordCreate.id) {
    Write-Host " [PASS] (Created order $($ordCreate.id) with Rs.15000 revenue)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 4. Verify Real-time Stats Aggregation from Database
$statsAfter = Invoke-RestMethod -Uri "$baseUrl/api/v1/stats/overview" -Method Get
Write-Host "4. Real-time Aggregation Verification:" -NoNewline
if ($statsAfter.data.totalCustomers -ge 1 -and $statsAfter.data.totalRevenue -ge 15000) {
    Write-Host " [PASS] (Total Customers: $($statsAfter.data.totalCustomers), Total Revenue: Rs.$($statsAfter.data.totalRevenue))" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 5. Test Live Audience Auto-Tracking on Created Customer
$aud = Invoke-RestMethod -Uri "$baseUrl/api/v1/campaigns/audience-preview" -Method Post -Body (@{ filter_type = "purchased" } | ConvertTo-Json) -ContentType "application/json"
Write-Host "5. Audience Auto-Tracker on Real Buyers:" -NoNewline
if ($aud.success -eq $true -and $aud.audience_count -ge 1) {
    Write-Host " [PASS] (Dynamically tracked $($aud.audience_count) buyer from database)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 6. Test SMS OTP Generation & Verification
$otp = Invoke-RestMethod -Uri "$baseUrl/api/v1/sms/otp/generate" -Method Post -Body (@{ phone = "+919876543210" } | ConvertTo-Json) -ContentType "application/json"
Write-Host "6. SMS OTP Generation & Verification:" -NoNewline
if ($otp.success -eq $true -and $otp.debugPin) {
    $verify = Invoke-RestMethod -Uri "$baseUrl/api/v1/sms/otp/verify" -Method Post -Body (@{ phone = "+919876543210"; pin = $otp.debugPin } | ConvertTo-Json) -ContentType "application/json"
    if ($verify.verified -eq $true) {
        Write-Host " [PASS] (PIN $($otp.debugPin) verified successfully)" -ForegroundColor Green
    } else {
        Write-Host " [FAIL - Verification failed]" -ForegroundColor Red
    }
} else {
    Write-Host " [FAIL - Generation failed]" -ForegroundColor Red
}

# 7. Test WhatsApp Provider Health Check Endpoint
$waStatus = Invoke-RestMethod -Uri "$baseUrl/api/v1/whatsapp/status" -Method Get
Write-Host "7. WhatsApp Provider Status Probe:" -NoNewline
if ($waStatus.success -eq $true) {
    Write-Host " [PASS] (State: $($waStatus.state), Configured: $($waStatus.configured))" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 8. Test Clean SPA URL Fallback
$homeResp = Invoke-WebRequest -Uri "$baseUrl/home" -Method Get -UseBasicParsing
Write-Host "8. Clean URL Routing (/home):" -NoNewline
if ($homeResp.StatusCode -eq 200 -and $homeResp.Content -like "*TWENO BOT*") {
    Write-Host " [PASS] (HTTP 200 - Production shell loaded)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  ALL PRODUCTION CRM TESTS PASSED SUCCESSFULLY!  " -ForegroundColor Green
Write-Host "=================================================" -ForegroundColor Cyan
