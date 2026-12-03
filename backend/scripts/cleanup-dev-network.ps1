<#
.SYNOPSIS
    JesFi V2.0 — Local Development Network & Windows Firewall Cleanup Script
.DESCRIPTION
    Safely removes development firewall rules and resets ADB reverse port forwards.
#>

[CmdletBinding()]
param(
    [string]$RuleName = "JesFi-Backend-Dev-Port5000",
    [int]$Port = 5000
)

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "       JESFI V2.0 — LOCAL NETWORK & FIREWALL CLEANUP             " -ForegroundColor Yellow
Write-Host "================================================================" -ForegroundColor Cyan

# 1. REMOVE FIREWALL RULE
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if ($isAdmin) {
    Write-Host "[1/2] Removing firewall rule '$RuleName'..." -ForegroundColor Gray
    $rules = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    if ($rules) {
        Remove-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
        Write-Host "   [OK] Removed firewall rule '$RuleName'." -ForegroundColor Green
    } else {
        Write-Host "   [INFO] No firewall rule named '$RuleName' was found." -ForegroundColor Gray
    }
} else {
    Write-Host "[1/2] [SKIP] Administrator privileges required to delete Windows Firewall rules." -ForegroundColor Yellow
}

# 2. CLEANUP ADB REVERSE FORWARDS
Write-Host "`n[2/2] Resetting ADB reverse port forwardings..." -ForegroundColor Gray
try {
    $adbCmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($adbCmd) {
        & adb reverse --remove "tcp:$Port" 2>$null
        Write-Host "   [OK] ADB reverse port forwarding for tcp:$Port removed." -ForegroundColor Green
    } else {
        Write-Host "   [INFO] ADB command not found in PATH." -ForegroundColor Gray
    }
} catch {
    Write-Host "   [INFO] ADB reverse cleanup bypassed." -ForegroundColor Gray
}

Write-Host "`n[OK] Cleanup completed.`n" -ForegroundColor Green
