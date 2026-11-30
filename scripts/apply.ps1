# Restores config.json and the AviaClient customisation (QuickCSS, themes,
# plugins, panel positions) from this repository.
#
#   powershell -ExecutionPolicy Bypass -File scripts\apply.ps1
#
# If the client is not running, it is started with the DevTools port; if it is
# already running, only the localStorage part is restored, and config.json is
# left alone because the client rewrites it on exit.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$profileDir = Join-Path $env:APPDATA 'aviaclient-desktop'
$config = Join-Path $root 'config\config.json'

$running = [bool](Get-Process aviaclient-desktop -ErrorAction SilentlyContinue)
if (-not $running) {
    if (Test-Path $config) {
        Copy-Item $config (Join-Path $profileDir 'config.json') -Force
        Write-Host 'config/config.json restored'
    }
    Write-Host 'starting AviaClient with the DevTools port...'
    & (Join-Path $PSScriptRoot 'launch-debug.cmd')
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $res = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:9222/json/list' -TimeoutSec 2
            if ($res.StatusCode -eq 200) { $ready = $true; break }
        } catch {}
    }
    if (-not $ready) {
        Write-Host 'The DevTools port did not come up; start the client manually.'
        exit 1
    }
} else {
    Write-Host 'AviaClient is already running; config.json is left untouched'
    Write-Host '(close it from the tray to restore config.json as well)'
}

& node (Join-Path $PSScriptRoot 'apply.mjs')
exit $LASTEXITCODE
