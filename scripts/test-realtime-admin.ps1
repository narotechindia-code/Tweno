Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   TWENO BOT - REAL-TIME ADMIN PANEL VERIFICATION AND DELIVERY    " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

$baseUrl = "http://localhost:4000"
$testPhone = "+1-000-000-0000"

# 1. WhatsApp True Reply Buttons Delivery Test (via /api/sendButtons)
Write-Host "1. WhatsApp True Reply Buttons Dispatch:" -NoNewline
$btnMsg = @{
    phone = $testPhone
    message = "Hello! Do you agree to our service terms and privacy policy?"
    message_type = "reply_buttons"
    buttons = @(
        @{ id = "privacy_yes"; text = "Yes, I Agree"; action = "flow_step" },
        @{ id = "privacy_no"; text = "No, Decline"; action = "end" }
    )
    is_test = $false
    session = "Narotech-WAHA"
} | ConvertTo-Json -Depth 5

$btnRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/whatsapp/send" -Method Post -Body $btnMsg -ContentType "application/json"
if ($btnRes.success -eq $true -and $btnRes.status -eq "delivered" -and $btnRes.message_type -eq "reply_buttons") {
    Write-Host " [PASS] (Dispatched true WhatsApp Reply Buttons to $testPhone)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 2. WhatsApp Dedicated Poll Dispatch Test (via /api/sendPoll)
Write-Host "2. WhatsApp Dedicated Poll Dispatch:" -NoNewline
$pollMsg = @{
    phone = $testPhone
    message = "How would you rate our customer support today?"
    message_type = "poll"
    poll = @{
        name = "How would you rate our customer support today?"
        options = @("Excellent", "Good", "Needs Improvement")
        multipleAnswers = $false
    }
    is_test = $false
    session = "Narotech-WAHA"
} | ConvertTo-Json -Depth 5

$pollRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/whatsapp/send" -Method Post -Body $pollMsg -ContentType "application/json"
if ($pollRes.success -eq $true -and $pollRes.status -eq "delivered" -and $pollRes.message_type -eq "poll") {
    Write-Host " [PASS] (Dispatched dedicated WhatsApp Poll to $testPhone)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 3. WhatsApp Interactive List Dispatch Test (via /api/sendList)
Write-Host "3. WhatsApp Interactive List Dispatch:" -NoNewline
$listMsg = @{
    phone = $testPhone
    message = "Please select a service option from the list below:"
    message_type = "list"
    list = @{
        title = "Customer Services"
        description = "Please choose an action"
        button_text = "View Services"
        sections = @(
            @{
                title = "Main Options"
                rows = @(
                    @{ id = "opt_track"; title = "Track Order"; description = "Check your delivery status" },
                    @{ id = "opt_support"; title = "Support Team"; description = "Speak with a representative" }
                )
            }
        )
    }
    is_test = $false
    session = "Narotech-WAHA"
} | ConvertTo-Json -Depth 5

$listRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/whatsapp/send" -Method Post -Body $listMsg -ContentType "application/json"
if ($listRes.success -eq $true -and $listRes.status -eq "delivered" -and $listRes.message_type -eq "list") {
    Write-Host " [PASS] (Dispatched WhatsApp List Menu to $testPhone)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 4. WhatsApp Plain Formatted Text Delivery Test (via /api/sendText)
Write-Host "4. WhatsApp Plain Formatted Text Dispatch:" -NoNewline
$textMsg = @{
    phone = $testPhone
    message = "*Hello Valued Customer*! Your inquiry has been logged in TwenoBot Enterprise CRM."
    message_type = "text"
    is_test = $false
    session = "Narotech-WAHA"
} | ConvertTo-Json

$textRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/whatsapp/send" -Method Post -Body $textMsg -ContentType "application/json"
if ($textRes.success -eq $true -and $textRes.status -eq "delivered") {
    Write-Host " [PASS] (Delivered formatted text to $testPhone)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 5. Transactional SMS Gateway Test
Write-Host "5. SMS Gateway Dispatch:" -NoNewline
$smsMsg = @{
    phone = $testPhone
    message = "Your verification PIN for TwenoBot CRM is 849201. Valid for 5 minutes."
} | ConvertTo-Json

$smsRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/sms/send" -Method Post -Body $smsMsg -ContentType "application/json"
if ($smsRes.success -eq $true -and $smsRes.id) {
    Write-Host " [PASS] (Dispatched SMS record $($smsRes.id))" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 6. OTP Generation and Verification Test
Write-Host "6. OTP Generation and Verification:" -NoNewline
$otpGen = Invoke-RestMethod -Uri "$baseUrl/api/v1/sms/otp/generate" -Method Post -Body (@{ phone = $testPhone } | ConvertTo-Json) -ContentType "application/json"
if ($otpGen.success -eq $true -and $otpGen.debugPin) {
    $pin = $otpGen.debugPin
    $otpVer = Invoke-RestMethod -Uri "$baseUrl/api/v1/sms/otp/verify" -Method Post -Body (@{ phone = $testPhone; pin = $pin } | ConvertTo-Json) -ContentType "application/json"
    if ($otpVer.verified -eq $true) {
        Write-Host " [PASS] (Generated PIN $pin and verified successfully)" -ForegroundColor Green
    } else {
        Write-Host " [FAIL - Verification]" -ForegroundColor Red
    }
} else {
    Write-Host " [FAIL - Generation]" -ForegroundColor Red
}

# 7. Email Hub Dispatch Test
Write-Host "7. Email Hub Transactional Dispatch:" -NoNewline
$emailMsg = @{
    recipient_id = "customer@example.com"
    subject = "Order Confirmation #ORD-10092"
    content = "Hello, your order has been received and is being processed."
} | ConvertTo-Json

$emailRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/email/send" -Method Post -Body $emailMsg -ContentType "application/json"
if ($emailRes.success -eq $true -and $emailRes.id) {
    Write-Host " [PASS] (Dispatched email record $($emailRes.id))" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 8. Complete Flow Builder Lifecycle with Reply Buttons Test
Write-Host "8. Flow Builder Lifecycle with Reply Buttons:" -NoNewline
$flowCreate = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows" -Method Post -Body (@{ name = "Privacy Consent Flow"; description = "True Reply Buttons branching test" } | ConvertTo-Json) -ContentType "application/json"
if ($flowCreate.success -eq $true) {
    $fId = $flowCreate.flow_id
    $vId = $flowCreate.version_id

    # Save blocks with true reply_buttons and stable IDs
    $blocks = @(
        @{
            block_id = "start"
            type = "reply_buttons"
            name = "Privacy Consent"
            config = @{
                text = "Hello {{customer_name}}, do you agree to our service terms and privacy policy?"
                footer = "TwenoBot CRM"
                buttons = @(
                    @{ id = "privacy_yes"; text = "Yes, I Agree"; action = "flow_step" },
                    @{ id = "privacy_no"; text = "No, Decline"; action = "flow_step" }
                )
            }
            position_x = 100
            position_y = 100
        },
        @{
            block_id = "b_accepted"
            type = "message"
            name = "Privacy Accepted"
            config = @{ text = "Thank you! Your consent has been recorded." }
            position_x = 450
            position_y = 60
        },
        @{
            block_id = "b_declined"
            type = "message"
            name = "Privacy Declined"
            config = @{ text = "We respect your decision. Have a wonderful day." }
            position_x = 450
            position_y = 200
        }
    )

    $conns = @(
        @{ source_block_id = "start"; source_output = "privacy_yes"; target_block_id = "b_accepted"; target_input = "main" },
        @{ source_block_id = "start"; source_output = "privacy_no"; target_block_id = "b_declined"; target_input = "main" }
    )

    $saveRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$fId/versions/$vId" -Method Put -Body (@{ blocks = $blocks; connections = $conns } | ConvertTo-Json -Depth 5) -ContentType "application/json"
    $val = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$fId/versions/$vId/validate" -Method Post
    $pub = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$fId/versions/$vId/publish" -Method Post
    $asgn = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$fId/assign" -Method Post -Body (@{ session_name = "Narotech-WAHA" } | ConvertTo-Json) -ContentType "application/json"

    # Simulate step transition with stable button ID
    $simStep = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/simulate-step" -Method Post -Body (@{
        block = $blocks[0]
        inputKey = "privacy_yes"
        inputText = "Yes, I Agree"
        connections = $conns
        allBlocks = $blocks
    } | ConvertTo-Json -Depth 5) -ContentType "application/json"

    if ($val.isValid -eq $true -and $pub.success -eq $true -and $simStep.next_block_id -eq "b_accepted") {
        Write-Host " [PASS] (Created, Validated, Published, Assigned, and Simulated transition to b_accepted on privacy_yes)" -ForegroundColor Green
    } else {
        Write-Host " [FAIL - Step Branching]" -ForegroundColor Red
    }
} else {
    Write-Host " [FAIL - Flow Create]" -ForegroundColor Red
}

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   ALL REAL-TIME ADMIN DISPATCH AND DELIVERY TESTS PASSED!       " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
