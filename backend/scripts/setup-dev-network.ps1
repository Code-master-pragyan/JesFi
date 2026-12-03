<#
.SYNOPSIS
    JesFi V2.0 — Local Development Network & Windows Firewall Setup Script
.DESCRIPTION
    Safely configures local Windows networking for physical Android device testing.
    Detects the active LAN IPv4 address, tests port 5000 availability, and creates/updates
    a scoped inbound TCP firewall rule allowing mobile devices on the local network to access
    the JesFi backend API and Socket.IO server.
#>

[CmdletBinding()]
param(
    [int]$Port = 5000,
    [string]$RuleName = "JesFi-Backend-Dev-Port5000",
    [switch]$Force
)

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "       JESFI V2.0 — LOCAL NETWORK & FIREWALL CONFIGURATION       " -ForegroundColor Yellow
Write-Host "================================================================" -ForegroundColor Cyan

# 1. VERIFY OPERATING SYSTEM
if ($env:OS -ne "Windows_NT") {
    Write-Error "This script is intended to run on Windows systems only."
    exit 1
}

# 2. CHECK ADMINISTRATOR PRIVILEGES
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "`n[!] Notice: This script requires Administrator privileges to create/modify Windows Firewall rules." -ForegroundColor Yellow
    Write-Host "    If running as standard user, firewall rule creation will be skipped," -ForegroundColor Yellow
    Write-Host "    and ADB Reverse mode instructions will be provided as a zero-privilege alternative.`n" -ForegroundColor Yellow
}

# 3. DETECT ACTIVE LAN IP ADDRESS
Write-Host "[1/4] Detecting active network adapters..." -ForegroundColor Gray
$activeProfiles = Get-NetConnectionProfile -ErrorAction SilentlyContinue
if ($activeProfiles) {
    foreach ($profile in $activeProfiles) {
        Write-Host "   - Adapter: '$($profile.InterfaceAlias)' | Profile: $($profile.NetworkCategory) | IPv4: $($profile.IPv4Connectivity)" -ForegroundColor Gray
    }
}

# Find primary Wi-Fi or Ethernet IPv4 address (excluding virtual/loopback)
$lanIp = $null
$allIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {
    $_.InterfaceAlias -notmatch "Loopback|vEthernet|WSL|VirtualBox|VMware|Local Area Connection\*" -and
    $_.IPAddress -notlike "127.*" -and
    $_.IPAddress -notlike "169.254.*"
}

$wifiIp = $allIps | Where-Object { $_.InterfaceAlias -match "Wi-Fi|WiFi|Wireless|WLAN" } | Select-Object -First 1
$ethIp = $allIps | Where-Object { $_.InterfaceAlias -match "Ethernet|Eth" } | Select-Object -First 1

if ($wifiIp) {
    $lanIp = $wifiIp.IPAddress
    Write-Host "   [OK] Active Wi-Fi LAN IP Detected: $lanIp" -ForegroundColor Green
} elseif ($ethIp) {
    $lanIp = $ethIp.IPAddress
    Write-Host "   [OK] Active Ethernet LAN IP Detected: $lanIp" -ForegroundColor Green
} elseif ($allIps) {
    $lanIp = $allIps[0].IPAddress
    Write-Host "   [OK] Primary Network IP Detected: $lanIp" -ForegroundColor Green
} else {
    $lanIp = "127.0.0.1"
    Write-Host "   [WARN] Could not detect LAN IP; falling back to 127.0.0.1" -ForegroundColor Yellow
}

# 4. CHECK PORT OCCUPANCY
Write-Host "`n[2/4] Checking availability of TCP port $Port..." -ForegroundColor Gray
$portListener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1

if ($portListener) {
    $processId = $portListener.OwningProcess
    $processName = (Get-Process -Id $processId -ErrorAction SilentlyContinue).ProcessName
    Write-Host "   [INFO] Port $Port is currently listening (PID: $processId, Process: $processName)" -ForegroundColor Cyan
} else {
    Write-Host "   [OK] Port $Port is available for JesFi backend." -ForegroundColor Green
}

# 5. CONFIGURE WINDOWS DEFENDER FIREWALL (IF ADMIN)
Write-Host "`n[3/4] Configuring Windows Defender Firewall rule for Port $Port..." -ForegroundColor Gray

if ($isAdmin) {
    # Remove any existing rules with the same name to prevent duplicates
    $existingRules = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    if ($existingRules) {
        Write-Host "   - Removing existing rule '$RuleName'..." -ForegroundColor Gray
        Remove-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    }

    try {
        # Determine target network profiles
        # Allow on Private and Domain profiles by default.
        # If active network is currently Public (common in some home Wi-Fi), include it safely.
        $targetProfiles = @("Private", "Domain")
        $hasPublicProfile = $activeProfiles | Where-Object { $_.NetworkCategory -eq "Public" }
        if ($hasPublicProfile) {
            Write-Host "   [!] Active connection is set to 'Public'. Adding Public profile to development rule." -ForegroundColor Yellow
            $targetProfiles += "Public"
        }

        New-NetFirewallRule `
            -DisplayName $RuleName `
            -Direction Inbound `
            -Action Allow `
            -Protocol TCP `
            -LocalPort $Port `
            -Profile $targetProfiles `
            -Description "Allows inbound TCP traffic on port $Port for JesFi local development backend." | Out-Null

        Write-Host "   [OK] Firewall rule '$RuleName' created successfully for port $Port (Profiles: $($targetProfiles -join ', '))." -ForegroundColor Green
    } catch {
        Write-Host "   [FAIL] Could not create firewall rule: $($_.Exception.Message)" -ForegroundColor Red
    }
} else {
    Write-Host "   [SKIP] Administrator elevation is required to modify firewall rules." -ForegroundColor Yellow
    Write-Host "          To create the rule, run PowerShell as Administrator:" -ForegroundColor Yellow
    Write-Host "          powershell -ExecutionPolicy Bypass -File backend\scripts\setup-dev-network.ps1" -ForegroundColor Cyan
}

# 6. SUMMARY & NEXT STEPS
Write-Host "`n[4/4] Connection Configuration Summary:" -ForegroundColor Gray
Write-Host "----------------------------------------------------------------" -ForegroundColor Cyan
Write-Host "  MODE A (Wi-Fi LAN) : http://${lanIp}:$Port" -ForegroundColor White
Write-Host "  MODE B (USB Cable) : http://127.0.0.1:$Port  (run: adb reverse tcp:$Port tcp:$Port)" -ForegroundColor White
Write-Host "  MODE C (Emulator)  : http://10.0.2.2:$Port" -ForegroundColor White
Write-Host "----------------------------------------------------------------" -ForegroundColor Cyan
Write-Host "[OK] Setup inspection completed successfully!`n" -ForegroundColor Green
