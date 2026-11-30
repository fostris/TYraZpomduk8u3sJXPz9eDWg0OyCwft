# Copies the client config out of the profile and exports its localStorage
# customisation (QuickCSS, themes, plugins) into this repository.
#
#   powershell -ExecutionPolicy Bypass -File scripts\export.ps1
#
# The client does not have to be running beforehand: start it first with
# scripts\launch-debug.cmd.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$profileDir = Join-Path $env:APPDATA 'aviaclient-desktop'

$config = Join-Path $profileDir 'config.json'
if (Test-Path $config) {
    $dest = Join-Path $root 'config'
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item $config (Join-Path $dest 'config.json') -Force
    Write-Host 'config/config.json updated'
}

& node (Join-Path $PSScriptRoot 'export.mjs')
exit $LASTEXITCODE
