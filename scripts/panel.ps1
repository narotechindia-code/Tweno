# TWENO BOT ENTERPRISE CRM - SERVER CONTROL PANEL ENGINE
# POWERSHELL CONTROLLER WITH LIVE PORT INSPECTION AND HEALTH CHECKS

$ErrorActionPreference = 'SilentlyContinue'
$rootDir = Split-Path -Parent $PSScriptRoot
Set-Location $rootDir

function Get-PortProcessId($port) {
    try {
        $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn -and $conn.OwningProcess) {
            return $conn.OwningProcess
        }
    } catch {}
    
    try {
        $netstat = netstat -ano | Select-String ":$port\s+.*LISTENING\s+(\d+)"
        if ($netstat) {
            $match = [regex]::Match($netstat, ":$port\s+.*LISTENING\s+(\d+)")
            if ($match.Success) {
                return [int]$match.Groups[1].Value
            }
        }
    } catch {}
    return $null
}

function Get-TunnelProcessId {
    try {
        $proc = Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($proc) { return $proc.Id }
    } catch {}
    return $null
}

function Get-ServiceStatus {
    $crmPid    = Get-PortProcessId 4000
    $wahaPid   = Get-PortProcessId 3000
    $apPid     = Get-PortProcessId 8080
    $tunnelPid = Get-TunnelProcessId

    return [PSCustomObject]@{
        CRM_Running          = ($crmPid -ne $null)
        CRM_PID              = $crmPid
        WAHA_Running         = ($wahaPid -ne $null)
        WAHA_PID             = $wahaPid
        Activepieces_Running = ($apPid -ne $null)
        Activepieces_PID     = $apPid
        Tunnel_Running       = ($tunnelPid -ne $null)
        Tunnel_PID           = $tunnelPid
    }
}

function Start-CRMServer {
    Write-Host '[1/2] Checking CRM Server (Port 4000)...' -ForegroundColor Cyan
    $status = Get-ServiceStatus
    if ($status.CRM_Running) {
        Write-Host "CRM Server is already running on port 4000 (PID: $($status.CRM_PID))." -ForegroundColor Yellow
        return
    }

    Write-Host 'Starting CRM Node.js Server in background...' -ForegroundColor Green
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = 'node'
    $startInfo.Arguments = 'server/app.js'
    $startInfo.WorkingDirectory = $rootDir
    $startInfo.UseShellExecute = $true
    $startInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Minimized
    [System.Diagnostics.Process]::Start($startInfo) | Out-Null

    Start-Sleep -Seconds 2
    $newStatus = Get-ServiceStatus
    if ($newStatus.CRM_Running) {
        Write-Host "CRM Server successfully started (PID: $($newStatus.CRM_PID)) -> http://localhost:4000/home" -ForegroundColor Green
    } else {
        Write-Host 'Warning: CRM Server process launched, waiting for port 4000 to listen...' -ForegroundColor Yellow
    }
}

function Stop-CRMServer {
    Write-Host 'Stopping CRM Server on Port 4000...' -ForegroundColor Cyan
    $crmPid = Get-PortProcessId 4000
    if ($crmPid) {
        try {
            Stop-Process -Id $crmPid -Force -ErrorAction SilentlyContinue
            Write-Host "Stopped CRM Server process (PID: $crmPid)." -ForegroundColor Green
        } catch {
            taskkill /F /PID $crmPid /T 2>&1 | Out-Null
            Write-Host "Killed CRM Server process (PID: $crmPid)." -ForegroundColor Green
        }
    } else {
        Get-WmiObject Win32_Process -Filter "name = 'node.exe'" | Where-Object { $_.CommandLine -like "*server/app.js*" } | ForEach-Object {
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
        Write-Host 'CRM Server was not running on port 4000.' -ForegroundColor Yellow
    }
}

function Start-DockerContainers {
    Write-Host 'Starting Docker Gateway containers (WAHA + Activepieces)...' -ForegroundColor Cyan
    try {
        $null = docker info 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Host 'Warning: Docker Desktop is not running. Please start Docker Desktop for WAHA/Activepieces.' -ForegroundColor Red
            return
        }
        # Force-remove any leftover containers that would cause name conflicts
        Write-Host 'Cleaning up any conflicting containers...' -ForegroundColor Gray
        docker rm -f waha 2>&1 | Out-Null
        docker rm -f activepieces  2>&1 | Out-Null
        # Also kill any other container holding ports 3000 or 8080
        @('3000','8080') | ForEach-Object {
            $cid = docker ps -q --filter "publish=$_" 2>$null
            if ($cid) { docker rm -f $cid 2>&1 | Out-Null }
        }
        docker compose up -d --remove-orphans
        Write-Host 'Docker containers initiated.' -ForegroundColor Green
    } catch {
        Write-Host "Docker command failed: $($_.Exception.Message)" -ForegroundColor Red
    }
}

function Stop-DockerContainers {
    Write-Host 'Stopping Docker Gateway containers...' -ForegroundColor Cyan
    try {
        docker compose stop
        Write-Host 'Docker containers stopped cleanly.' -ForegroundColor Green
    } catch {
        Write-Host "Docker command failed: $($_.Exception.Message)" -ForegroundColor Red
    }
}

function Start-TunnelService {
    Write-Host 'Starting Cloudflare Tunnel...' -ForegroundColor Cyan
    $tunnelPid = Get-TunnelProcessId
    if ($tunnelPid) {
        Write-Host "Cloudflare Tunnel already running (PID: $tunnelPid)." -ForegroundColor Yellow
        return
    }
    $cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    $cfExe = if ($cfCmd) { $cfCmd.Source } else { $null }
    if (-not $cfExe) {
        # Try common install paths
        $tryPaths = @(
            "C:\Program Files (x86)\cloudflared\cloudflared.exe",
            "$env:ProgramFiles\cloudflared\cloudflared.exe",
            "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
        )
        foreach ($p in $tryPaths) {
            $resolved = Resolve-Path $p -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($resolved) { $cfExe = $resolved.Path; break }
        }
    }
    if (-not $cfExe) {
        Write-Host 'cloudflared not found. Run: winget install Cloudflare.cloudflared' -ForegroundColor Red
        return
    }
    # Use named tunnel if config exists, else use quick tunnel for dev
    $tunnelConfig = Join-Path $rootDir '.cloudflared\config.yml'
    if (Test-Path $tunnelConfig) {
        $proc = Start-Process -FilePath $cfExe -ArgumentList 'tunnel', '--config', $tunnelConfig, 'run' -WindowStyle Minimized -PassThru
    } else {
        # Quick tunnel: exposes port 4000 publicly (generates random URL, use named tunnel for fixed domains)
        $proc = Start-Process -FilePath $cfExe -ArgumentList 'tunnel', '--url', 'http://localhost:4000' -WindowStyle Minimized -PassThru
        Write-Host 'Quick tunnel started. Check the cloudflared window for the public URL.' -ForegroundColor Yellow
        Write-Host 'For fixed domains (example.com), run: cloudflared tunnel login' -ForegroundColor Yellow
    }
    Start-Sleep -Seconds 2
    $newPid = Get-TunnelProcessId
    if ($newPid) {
        Write-Host "Cloudflare Tunnel started (PID: $newPid)." -ForegroundColor Green
    } else {
        Write-Host 'Warning: Tunnel process launched but may still be initialising.' -ForegroundColor Yellow
    }
}

function Stop-TunnelService {
    Write-Host 'Stopping Cloudflare Tunnel...' -ForegroundColor Cyan
    $tunnelPid = Get-TunnelProcessId
    if ($tunnelPid) {
        Stop-Process -Id $tunnelPid -Force -ErrorAction SilentlyContinue
        Write-Host "Cloudflare Tunnel stopped (PID: $tunnelPid)." -ForegroundColor Green
    } else {
        Write-Host 'Cloudflare Tunnel was not running.' -ForegroundColor Yellow
    }
}

function Restart-AllServices {
    Write-Host 'Restarting all TwenoBot CRM services...' -ForegroundColor Cyan
    Stop-TunnelService
    Stop-CRMServer
    Stop-DockerContainers
    Start-Sleep -Seconds 1
    Start-DockerContainers
    Start-CRMServer
    Start-TunnelService
    Write-Host 'All services restarted.' -ForegroundColor Green
}

function Show-Dashboard {
    Clear-Host
    $status = Get-ServiceStatus

    Write-Host '=================================================================' -ForegroundColor DarkCyan
    Write-Host '           TWENO BOT ENTERPRISE CRM - CONTROL PANEL              ' -ForegroundColor White -BackgroundColor DarkBlue
    Write-Host '=================================================================' -ForegroundColor DarkCyan
    Write-Host " Root Directory: $rootDir`n" -ForegroundColor Gray

    # Service 1: Express CRM
    if ($status.CRM_Running) {
        Write-Host " [ONLINE]  TwenoBot CRM Server   : Port 4000 (PID: $($status.CRM_PID)) -> http://localhost:4000/home" -ForegroundColor Green
    } else {
        Write-Host ' [STOPPED] TwenoBot CRM Server   : Port 4000 (Not Running)' -ForegroundColor Red
    }

    # Service 2: WAHA WhatsApp Gateway
    if ($status.WAHA_Running) {
        Write-Host " [ONLINE]  WAHA WhatsApp Gateway : Port 3000 (PID: $($status.WAHA_PID)) -> http://localhost:3000" -ForegroundColor Green
    } else {
        Write-Host ' [STOPPED] WAHA WhatsApp Gateway : Port 3000 (Not Running)' -ForegroundColor Yellow
    }

    # Service 3: Activepieces Automation Engine
    if ($status.Activepieces_Running) {
        Write-Host " [ONLINE]  Activepieces Engine   : Port 8080 (PID: $($status.Activepieces_PID)) -> http://localhost:8080" -ForegroundColor Green
    } else {
        Write-Host ' [STOPPED] Activepieces Engine   : Port 8080 (Not Running)' -ForegroundColor Yellow
    }

    # Service 4: Cloudflare Tunnel
    if ($status.Tunnel_Running) {
        Write-Host " [ONLINE]  Cloudflare Tunnel     : Active (PID: $($status.Tunnel_PID)) -> example.com" -ForegroundColor Green
    } else {
        Write-Host ' [STOPPED] Cloudflare Tunnel     : Not Running (public URLs unavailable)' -ForegroundColor Red
    }

    Write-Host "`n=================================================================" -ForegroundColor DarkCyan
    Write-Host ' 1. Start All Services (CRM + WAHA + Activepieces + Tunnel)' -ForegroundColor White
    Write-Host ' 2. Stop All Services' -ForegroundColor White
    Write-Host ' 3. Restart All Services' -ForegroundColor White
    Write-Host ' -----------------------------------------------------------------' -ForegroundColor Gray
    Write-Host ' 4. Start CRM Server Only (Port 4000)' -ForegroundColor White
    Write-Host ' 5. Stop CRM Server Only' -ForegroundColor White
    Write-Host ' 6. Start Docker Containers (WAHA + Activepieces)' -ForegroundColor White
    Write-Host ' 7. Stop Docker Containers' -ForegroundColor White
    Write-Host ' -----------------------------------------------------------------' -ForegroundColor Gray
    Write-Host ' T. Start Cloudflare Tunnel' -ForegroundColor Cyan
    Write-Host ' K. Stop Cloudflare Tunnel' -ForegroundColor Cyan
    Write-Host ' -----------------------------------------------------------------' -ForegroundColor Gray
    Write-Host ' 8. Run Diagnostics and Health Test' -ForegroundColor White
    Write-Host ' 9. Open CRM Command Center in Browser' -ForegroundColor Cyan
    Write-Host ' 0. Exit Panel' -ForegroundColor Gray
    Write-Host '=================================================================' -ForegroundColor DarkCyan
}

# Main Interactive Loop or CLI Dispatch
$action = $args[0]

if ($action) {
    switch ($action.ToLower()) {
        'start' { Start-CRMServer; Start-DockerContainers; Start-TunnelService }
        'stop' { Stop-CRMServer; Stop-DockerContainers }
        'restart' { Restart-AllServices }
        'start-crm' { Start-CRMServer }
        'stop-crm' { Stop-CRMServer }
        'status' { 
            $s = Get-ServiceStatus
            Write-Host "CRM: $($s.CRM_Running), WAHA: $($s.WAHA_Running), Activepieces: $($s.Activepieces_Running)"
        }
        default { Write-Host 'Unknown command. Options: start, stop, restart, start-crm, stop-crm, status' }
    }
    exit 0
}

# Interactive Menu Loop
do {
    Show-Dashboard
    $choice = Read-Host "`nEnter selection (0-9)"
    switch ($choice) {
        '1' { Start-DockerContainers; Start-CRMServer; Start-TunnelService; Start-Sleep -Seconds 2 }
        '2' { Stop-TunnelService; Stop-CRMServer; Stop-DockerContainers; Start-Sleep -Seconds 2 }
        '3' { Restart-AllServices; Start-Sleep -Seconds 2 }
        '4' { Start-CRMServer; Start-Sleep -Seconds 2 }
        '5' { Stop-CRMServer; Start-Sleep -Seconds 2 }
        '6' { Start-DockerContainers; Start-Sleep -Seconds 2 }
        '7' { Stop-DockerContainers; Start-Sleep -Seconds 2 }
        't' { Start-TunnelService; Start-Sleep -Seconds 2 }
        'k' { Stop-TunnelService; Start-Sleep -Seconds 2 }
        '8' { 
            Write-Host "`nRunning diagnostic tests..." -ForegroundColor Cyan
            node scripts/test-email.js
            Write-Host "`nPress Enter to return to menu..." -ForegroundColor Gray
            Read-Host
        }
        '9' {
            Write-Host "`nOpening http://localhost:4000/home in default browser..." -ForegroundColor Green
            Start-Process 'http://localhost:4000/home'
            Start-Sleep -Seconds 1
        }
        '0' { Write-Host "`nExiting Control Panel." -ForegroundColor Gray; break }
        default { Write-Host "`nInvalid option. Try again." -ForegroundColor Red; Start-Sleep -Seconds 1 }
    }
} while ($true)
