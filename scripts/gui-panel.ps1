# TWENO BOT ENTERPRISE CRM - NATIVE WINDOWS GUI CONTROL PANEL
# CLEAN CORPORATE WINDOWS FORMS DESKTOP INTERFACE

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$rootDir = Split-Path -Parent $PSScriptRoot
Set-Location $rootDir

. "$PSScriptRoot\panel.ps1"

# 1. Main Form Window
$form = New-Object System.Windows.Forms.Form
$form.Text = "TwenoBot Enterprise CRM - Control Panel"
$form.Size = New-Object System.Drawing.Size(480, 480)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#0F172A")
$form.Font = New-Object System.Drawing.Font("Segoe UI", 9)

# 2. Header Banner
$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = "TWENOBOT CRM"
$lblTitle.Font = New-Object System.Drawing.Font("Segoe UI", 14, [System.Drawing.FontStyle]::Bold)
$lblTitle.ForeColor = [System.Drawing.Color]::White
$lblTitle.Location = New-Object System.Drawing.Point(20, 16)
$lblTitle.AutoSize = $true
$form.Controls.Add($lblTitle)

$lblSub = New-Object System.Windows.Forms.Label
$lblSub.Text = "Enterprise Omnichannel Operations and Gateway Manager"
$lblSub.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
$lblSub.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#94A3B8")
$lblSub.Location = New-Object System.Drawing.Point(22, 42)
$lblSub.AutoSize = $true
$form.Controls.Add($lblSub)

# 3. Status Group Box
$grpStatus = New-Object System.Windows.Forms.GroupBox
$grpStatus.Text = " Service Status "
$grpStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#94A3B8")
$grpStatus.Location = New-Object System.Drawing.Point(20, 75)
$grpStatus.Size = New-Object System.Drawing.Size(425, 130)
$grpStatus.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#1E293B")
$form.Controls.Add($grpStatus)

# CRM Label
$lblCrmStatus = New-Object System.Windows.Forms.Label
$lblCrmStatus.Text = "[*] CRM Server (Port 4000): Checking..."
$lblCrmStatus.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$lblCrmStatus.ForeColor = [System.Drawing.Color]::White
$lblCrmStatus.Location = New-Object System.Drawing.Point(16, 26)
$lblCrmStatus.AutoSize = $true
$grpStatus.Controls.Add($lblCrmStatus)

# WAHA Label
$lblWahaStatus = New-Object System.Windows.Forms.Label
$lblWahaStatus.Text = "[*] WAHA WhatsApp Gateway (Port 3000): Checking..."
$lblWahaStatus.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$lblWahaStatus.ForeColor = [System.Drawing.Color]::White
$lblWahaStatus.Location = New-Object System.Drawing.Point(16, 58)
$lblWahaStatus.AutoSize = $true
$grpStatus.Controls.Add($lblWahaStatus)

# Activepieces Label
$lblApStatus = New-Object System.Windows.Forms.Label
$lblApStatus.Text = "[*] Activepieces Engine (Port 8080): Checking..."
$lblApStatus.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$lblApStatus.ForeColor = [System.Drawing.Color]::White
$lblApStatus.Location = New-Object System.Drawing.Point(16, 90)
$lblApStatus.AutoSize = $true
$grpStatus.Controls.Add($lblApStatus)

# 4. Action Buttons
# Start All
$btnStart = New-Object System.Windows.Forms.Button
$btnStart.Text = "START ALL SERVICES"
$btnStart.Location = New-Object System.Drawing.Point(20, 220)
$btnStart.Size = New-Object System.Drawing.Size(205, 42)
$btnStart.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#16A34A")
$btnStart.ForeColor = [System.Drawing.Color]::White
$btnStart.FlatStyle = "Flat"
$btnStart.Font = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnStart)

# Stop All
$btnStop = New-Object System.Windows.Forms.Button
$btnStop.Text = "STOP ALL SERVICES"
$btnStop.Location = New-Object System.Drawing.Point(240, 220)
$btnStop.Size = New-Object System.Drawing.Size(205, 42)
$btnStop.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#DC2626")
$btnStop.ForeColor = [System.Drawing.Color]::White
$btnStop.FlatStyle = "Flat"
$btnStop.Font = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnStop)

# Restart All
$btnRestart = New-Object System.Windows.Forms.Button
$btnRestart.Text = "RESTART SERVICES"
$btnRestart.Location = New-Object System.Drawing.Point(20, 272)
$btnRestart.Size = New-Object System.Drawing.Size(205, 38)
$btnRestart.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#334155")
$btnRestart.ForeColor = [System.Drawing.Color]::White
$btnRestart.FlatStyle = "Flat"
$btnRestart.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnRestart)

# Open CRM Browser
$btnOpen = New-Object System.Windows.Forms.Button
$btnOpen.Text = "OPEN CRM IN BROWSER"
$btnOpen.Location = New-Object System.Drawing.Point(240, 272)
$btnOpen.Size = New-Object System.Drawing.Size(205, 38)
$btnOpen.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#2563EB")
$btnOpen.ForeColor = [System.Drawing.Color]::White
$btnOpen.FlatStyle = "Flat"
$btnOpen.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnOpen)

# Bottom Status Strip
$lblFooter = New-Object System.Windows.Forms.Label
$lblFooter.Text = "Ready - A NaroTech India Entity"
$lblFooter.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#64748B")
$lblFooter.Location = New-Object System.Drawing.Point(20, 410)
$lblFooter.AutoSize = $true
$form.Controls.Add($lblFooter)

# 5. Functions and Timer Refresh
function Update-UIStatus {
    $s = Get-ServiceStatus

    if ($s.CRM_Running) {
        $lblCrmStatus.Text = "[ONLINE] CRM Server (Port 4000): PID $($s.CRM_PID)"
        $lblCrmStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#4ADE80")
    } else {
        $lblCrmStatus.Text = "[STOPPED] CRM Server (Port 4000)"
        $lblCrmStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#F87171")
    }

    if ($s.WAHA_Running) {
        $lblWahaStatus.Text = "[ONLINE] WAHA WhatsApp Gateway (Port 3000)"
        $lblWahaStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#4ADE80")
    } else {
        $lblWahaStatus.Text = "[STOPPED] WAHA WhatsApp Gateway (Port 3000)"
        $lblWahaStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#FBBF24")
    }

    if ($s.Activepieces_Running) {
        $lblApStatus.Text = "[ONLINE] Activepieces Engine (Port 8080)"
        $lblApStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#4ADE80")
    } else {
        $lblApStatus.Text = "[STOPPED] Activepieces Engine (Port 8080)"
        $lblApStatus.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#FBBF24")
    }
}

# Button Click Handlers
$btnStart.Add_Click({
    $lblFooter.Text = "Starting all services..."
    $form.Cursor = [System.Windows.Forms.Cursors]::WaitCursor
    Start-DockerContainers
    Start-CRMServer
    Start-Sleep -Seconds 1
    Update-UIStatus
    $lblFooter.Text = "Services initiated - http://localhost:4000/home"
    $form.Cursor = [System.Windows.Forms.Cursors]::Default
})

$btnStop.Add_Click({
    $lblFooter.Text = "Stopping all services..."
    $form.Cursor = [System.Windows.Forms.Cursors]::WaitCursor
    Stop-CRMServer
    Stop-DockerContainers
    Start-Sleep -Seconds 1
    Update-UIStatus
    $lblFooter.Text = "All services stopped."
    $form.Cursor = [System.Windows.Forms.Cursors]::Default
})

$btnRestart.Add_Click({
    $lblFooter.Text = "Restarting services..."
    $form.Cursor = [System.Windows.Forms.Cursors]::WaitCursor
    Restart-AllServices
    Start-Sleep -Seconds 1
    Update-UIStatus
    $lblFooter.Text = "Restart completed."
    $form.Cursor = [System.Windows.Forms.Cursors]::Default
})

$btnOpen.Add_Click({
    Start-Process "http://localhost:4000/home"
})

# Real-time Background Status Timer (Every 3 seconds)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 3000
$timer.Add_Tick({ Update-UIStatus })
$timer.Start()

# Initial load
Update-UIStatus

# Show Window
[System.Windows.Forms.Application]::Run($form)
