# Checks the latest AviaClient release and updates the unpacked client in
# place before it starts. Called by the launcher on every start:
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File update.ps1 -ExePath "...\aviaclient-desktop.exe"
#
# The updater never blocks startup: without the network, with a running
# client, or on any error it prints a warning and lets the launcher start the
# version that is already there. Set AVIACLIENT_NO_UPDATE=1 to skip the check.
#
# What it compares: client-version.txt next to the executable (written by the
# CI job and by every successful update) against the tag of the latest GitHub
# release. The release is applied only when it is newer and its SHA-256
# matches the .sha256 asset published next to the zip.

param(
    [Parameter(Mandatory = $true)][string]$ExePath,
    [string]$Repo = 'fostris/TYraZpomduk8u3sJXPz9eDWg0OyCwft',
    [string]$AssetName = 'AviaClient-win32-x64.zip',
    [int]$TimeoutSec = 15,
    [int]$DownloadTimeoutSec = 600,
    [switch]$Check
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Write-Info([string]$Message) {
    Write-Host "[update] $Message"
}

# "v1.8.4" -> @(1, 8, 4); anything unparsable ("dev-abc123") counts as 0.0.0.
function ConvertTo-VersionParts([string]$Version) {
    $clean = ($Version.Trim() -replace '^[vV]', '').Split('-')[0].Split('+')[0]
    $parts = @()
    foreach ($part in $clean.Split('.')) {
        $number = 0
        if ([int]::TryParse($part, [ref]$number)) { $parts += $number } else { $parts += 0 }
    }
    while ($parts.Count -lt 3) { $parts += 0 }
    return @($parts[0], $parts[1], $parts[2])
}

function Compare-VersionParts($Left, $Right) {
    for ($i = 0; $i -lt 3; $i++) {
        if ([int]$Left[$i] -gt [int]$Right[$i]) { return 1 }
        if ([int]$Left[$i] -lt [int]$Right[$i]) { return -1 }
    }
    return 0
}

# Copies the extracted release over the installed client. Directories are
# merged file by file so an existing client folder keeps unrelated files.
function Merge-Tree([string]$From, [string]$To) {
    foreach ($item in Get-ChildItem -LiteralPath $From -Force) {
        $target = Join-Path $To $item.Name
        if ($item.PSIsContainer) {
            if (-not (Test-Path -LiteralPath $target)) {
                New-Item -ItemType Directory -Path $target | Out-Null
            }
            Merge-Tree (Join-Path $From $item.Name) $target
        }
        else {
            Copy-Item -LiteralPath $item.FullName -Destination $target -Force
        }
    }
}

$tempDir = $null

try {
    if (-not (Test-Path -LiteralPath $ExePath)) {
        throw "client executable not found: $ExePath"
    }
    if ($env:AVIACLIENT_NO_UPDATE -eq '1') {
        Write-Info 'disabled by AVIACLIENT_NO_UPDATE'
        return
    }

    $appDir = Split-Path -Parent (Resolve-Path -LiteralPath $ExePath).Path
    $versionFile = Join-Path $appDir 'client-version.txt'
    $localVersion = '0.0.0'
    if (Test-Path -LiteralPath $versionFile) {
        $localVersion = (Get-Content -LiteralPath $versionFile -Raw).Trim()
    }

    if (Get-Process -Name 'aviaclient-desktop' -ErrorAction SilentlyContinue) {
        Write-Info 'the client is already running, skipping the update'
        return
    }

    $headers = @{
        'User-Agent' = 'AviaClient-updater'
        'Accept'     = 'application/vnd.github+json'
    }
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" `
        -Headers $headers -TimeoutSec $TimeoutSec

    $latestTag = [string]$release.tag_name
    if (-not $latestTag) { throw 'the latest release has no tag' }

    if ($Check) {
        Write-Info "installed=$localVersion latest=$latestTag"
        return
    }

    if ((Compare-VersionParts (ConvertTo-VersionParts $latestTag) (ConvertTo-VersionParts $localVersion)) -le 0) {
        Write-Info "up to date ($localVersion)"
        return
    }

    $zipAsset = $release.assets | Where-Object { $_.name -eq $AssetName } | Select-Object -First 1
    if (-not $zipAsset) { throw "release $latestTag has no $AssetName" }
    $shaAsset = $release.assets | Where-Object { $_.name -eq "$AssetName.sha256" } | Select-Object -First 1

    $tempDir = Join-Path $env:TEMP ('AviaClient-update-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tempDir | Out-Null

    $zipFile = Join-Path $tempDir $AssetName
    $sizeMb = [math]::Round($zipAsset.size / 1MB)
    Write-Info "downloading $latestTag ($sizeMb MB)..."
    Invoke-WebRequest -Uri $zipAsset.browser_download_url -OutFile $zipFile `
        -UseBasicParsing -TimeoutSec $DownloadTimeoutSec

    if ($shaAsset) {
        $shaFile = Join-Path $tempDir "$AssetName.sha256"
        Invoke-WebRequest -Uri $shaAsset.browser_download_url -OutFile $shaFile `
            -UseBasicParsing -TimeoutSec $TimeoutSec
        $expected = ((Get-Content -LiteralPath $shaFile -Raw) -split '\s+')[0].ToLower()
        $actual = (Get-FileHash -LiteralPath $zipFile -Algorithm SHA256).Hash.ToLower()
        if ($expected -ne $actual) {
            throw "SHA-256 mismatch: expected $expected, got $actual"
        }
        Write-Info 'checksum ok'
    }
    else {
        Write-Info 'release has no .sha256 asset, skipping the checksum check'
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $extractDir = Join-Path $tempDir 'files'
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zipFile, $extractDir)

    $packedExe = Get-ChildItem -LiteralPath $extractDir -Recurse -Filter 'aviaclient-desktop.exe' -File |
        Select-Object -First 1
    if (-not $packedExe) { throw 'the archive has no aviaclient-desktop.exe' }
    $releaseDir = $packedExe.Directory.FullName

    # Everything except the executable first, the executable last: if a file
    # refuses to be replaced, the launcher still starts a consistent old build.
    # LICENSE is kept as-is: when the client is unpacked inside the config
    # repository, that file is the repository's own AGPL text, not the build's.
    $keepLocal = @('LICENSE')
    foreach ($item in Get-ChildItem -LiteralPath $releaseDir -Force) {
        if (-not $item.PSIsContainer -and $keepLocal -contains $item.Name) {
            Write-Info "keeping local $($item.Name)"
            continue
        }
        if (-not $item.PSIsContainer -and $item.Name -ieq 'aviaclient-desktop.exe') { continue }
        $target = Join-Path $appDir $item.Name
        if ($item.PSIsContainer) {
            if (-not (Test-Path -LiteralPath $target)) {
                New-Item -ItemType Directory -Path $target | Out-Null
            }
            Merge-Tree $item.FullName $target
        }
        else {
            Copy-Item -LiteralPath $item.FullName -Destination $target -Force
        }
    }
    Copy-Item -LiteralPath $packedExe.FullName -Destination (Join-Path $appDir 'aviaclient-desktop.exe') -Force

    Set-Content -LiteralPath $versionFile -Value $latestTag -Encoding ascii
    Write-Info "updated $localVersion -> $latestTag"
}
catch {
    Write-Host "[update] warning: $($_.Exception.Message)"
}
finally {
    if ($tempDir -and (Test-Path -LiteralPath $tempDir)) {
        Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
