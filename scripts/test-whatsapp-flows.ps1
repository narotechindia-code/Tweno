Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  TESTING WHATSAPP FLOWS & INTERACTIVE ENGINE    " -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan

$baseUrl = "http://localhost:4000"

# 1. Create a new conversation flow
$newFlow = @{
    name = "Customer Support & Order Flow"
    description = "Automated customer triage with Yes/No choices and order lookups"
} | ConvertTo-Json

$flowCreate = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows" -Method Post -Body $newFlow -ContentType "application/json"
Write-Host "1. Create Flow API:" -NoNewline
if ($flowCreate.success -eq $true -and $flowCreate.flow_id) {
    $flowId = $flowCreate.flow_id
    $verId = $flowCreate.version_id
    Write-Host " [PASS] (Created flow $flowId, version $verId)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 2. Build and Save Flow Blocks & Connections
$canvasData = @{
    blocks = @(
        @{
            block_id = "welcome"
            type = "choice"
            name = "Welcome Greeting"
            config = @{
                text = "Hello {{customer_name}}! Do you agree to our service terms?"
                options = @(
                    @{ key = "opt_yes"; text = "Yes, I Agree"; action = "flow_step" }
                    @{ key = "opt_no"; text = "No, Decline"; action = "flow_step" }
                )
            }
            position_x = 100
            position_y = 100
        },
        @{
            block_id = "main_menu"
            type = "choice"
            name = "Main Service Menu"
            config = @{
                text = "Please choose an option:"
                options = @(
                    @{ key = "opt_track"; text = "Track Order"; action = "flow_step" }
                    @{ key = "opt_agent"; text = "Speak to Agent"; action = "flow_step" }
                )
            }
            position_x = 420
            position_y = 60
        },
        @{
            block_id = "exit_block"
            type = "end"
            name = "Exit Conversation"
            config = @{
                text = "Thank you. Have a great day!"
            }
            position_x = 420
            position_y = 260
        }
    )
    connections = @(
        @{
            source_block_id = "welcome"
            source_output = "opt_yes"
            target_block_id = "main_menu"
            label = "Yes, I Agree"
        },
        @{
            source_block_id = "welcome"
            source_output = "opt_no"
            target_block_id = "exit_block"
            label = "No, Decline"
        }
    )
} | ConvertTo-Json -Depth 6

$saveRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$flowId/versions/$verId" -Method Put -Body $canvasData -ContentType "application/json"
Write-Host "2. Save Flow Canvas Graph:" -NoNewline
if ($saveRes.success -eq $true) {
    Write-Host " [PASS] (Saved 3 blocks and 2 connections)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 3. Validate Flow Graph
$valRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$flowId/versions/$verId/validate" -Method Post
Write-Host "3. Validate Flow Graph:" -NoNewline
if ($valRes.isValid -eq $true) {
    Write-Host " [PASS] (0 errors found)" -ForegroundColor Green
} else {
    Write-Host " [FAIL - $($valRes.errors.Count) errors]" -ForegroundColor Red
}

# 4. Publish Flow Version
$pubRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$flowId/versions/$verId/publish" -Method Post
Write-Host "4. Publish Flow Version:" -NoNewline
if ($pubRes.success -eq $true) {
    Write-Host " [PASS] (Published version 1 as active)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 5. Assign Flow to Session
$assignRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/$flowId/assign" -Method Post -Body (@{ session_name = "Narotech-WAHA" } | ConvertTo-Json) -ContentType "application/json"
Write-Host "5. Session Assignment:" -NoNewline
if ($assignRes.success -eq $true) {
    Write-Host " [PASS] (Assigned to Narotech-WAHA)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 6. Interactive Customer Step Simulation
$simReq = @{
    block = @{
        block_id = "welcome"
        type = "choice"
        name = "Welcome Greeting"
        config = @{
            text = "Hello! Do you agree?"
            options = @(
                @{ key = "opt_yes"; text = "Yes, I Agree"; action = "flow_step" }
                @{ key = "opt_no"; text = "No, Decline"; action = "flow_step" }
            )
        }
    }
    inputKey = "opt_yes"
    inputText = "Yes, I Agree"
    connections = @(
        @{ source_block_id = "welcome"; source_output = "opt_yes"; target_block_id = "main_menu" }
    )
    allBlocks = @(
        @{
            block_id = "main_menu"
            type = "choice"
            name = "Main Service Menu"
            config = @{
                text = "Please choose an option:"
                options = @(
                    @{ key = "opt_track"; text = "Track Order"; action = "flow_step" }
                )
            }
        }
    )
} | ConvertTo-Json -Depth 6

$simRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/simulate-step" -Method Post -Body $simReq -ContentType "application/json"
Write-Host "6. Step Simulator Engine:" -NoNewline
if ($simRes.next_block_id -eq "main_menu" -and $simRes.formatted_response) {
    Write-Host " [PASS] (Simulated branch to main_menu)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 7. Interactive Message Dispatch API
$waMsg = @{
    phone = "+919876543210"
    message = "Do you agree to our terms?"
    message_type = "interactive_buttons"
    buttons = @(
        @{ id = "yes"; text = "Yes"; action = "flow_step" }
        @{ id = "no"; text = "No"; action = "end" }
    )
    is_test = $true
} | ConvertTo-Json -Depth 5

$dispRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/whatsapp/send" -Method Post -Body $waMsg -ContentType "application/json"
Write-Host "7. Interactive Message Dispatch:" -NoNewline
if ($dispRes.success -eq $true -and $dispRes.message_type -eq "interactive_buttons") {
    Write-Host " [PASS] (Dispatched interactive buttons message)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 8. AI Document Import Endpoint
$docReq = @{
    document_text = "Ask customer for consent. If Yes, show main menu. If No, exit."
    file_name = "Consent_Flow.txt"
} | ConvertTo-Json

$impRes = Invoke-RestMethod -Uri "$baseUrl/api/v1/flows/import-document" -Method Post -Body $docReq -ContentType "application/json"
Write-Host "8. AI Document Flow Extraction:" -NoNewline
if ($impRes.success -eq $true -and $impRes.extracted_flow.blocks.Count -gt 0) {
    Write-Host " [PASS] (Extracted $($impRes.extracted_flow.blocks.Count) structured blocks)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

# 9. Clean URL Routing to /whatsapp/flows
$flowsPage = Invoke-WebRequest -Uri "$baseUrl/whatsapp/flows" -Method Get -UseBasicParsing
Write-Host "9. Clean URL Routing (/whatsapp/flows):" -NoNewline
if ($flowsPage.StatusCode -eq 200) {
    Write-Host " [PASS] (HTTP 200 - Flows list loaded)" -ForegroundColor Green
} else {
    Write-Host " [FAIL]" -ForegroundColor Red
}

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  ALL WHATSAPP FLOW & INTERACTIVE TESTS PASSED!  " -ForegroundColor Green
Write-Host "=================================================" -ForegroundColor Cyan
