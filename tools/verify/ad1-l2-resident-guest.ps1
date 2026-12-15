# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
# One run per disposable guest; do not overwrite or race another fixture.
if (Test-Path -LiteralPath 'C:\AD1-run-lock') {
    Write-Host 'Already started in this guest. Use a fresh Sandbox for a rerun.'
    exit 2
}
New-Item -ItemType Directory -Path 'C:\AD1-run-lock' -ErrorAction Stop | Out-Null
$stage = 'bootstrap-start'
$bootstrapTimer = [System.Diagnostics.Stopwatch]::StartNew()
$timings = @{}
function Write-Bootstrap([string]$Status, [int]$Code = -1, [string]$ErrorType = '') {
    @{ stage = $stage; status = $Status; exitCode = $Code; errorType = $ErrorType
        timingsMs = $timings; elapsedMs = $bootstrapTimer.ElapsedMilliseconds } |
        ConvertTo-Json | Set-Content -LiteralPath 'C:\AD1Output\bootstrap.json' -Encoding UTF8
}
try {
    Write-Bootstrap 'running'
    # Copy once across the read-only mapping; unzip locally with .NET rather
    # than PowerShell's per-entry Expand-Archive overhead.
    Write-Host 'AD1: copying and extracting isolated source archive'
    $stage = 'archive-copy'
    Write-Bootstrap 'running'
    New-Item -ItemType Directory -Path 'C:\AD1' | Out-Null
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    Copy-Item -LiteralPath 'C:\AD1Input\source.zip' -Destination 'C:\AD1\source.zip'
    $timer.Stop()
    $timings.archiveCopy = $timer.ElapsedMilliseconds
    $stage = 'extract'
    Write-Bootstrap 'running'
    $timer.Restart()
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory('C:\AD1\source.zip','C:\AD1\src')
    $timer.Stop()
    $timings.extract = $timer.ElapsedMilliseconds
    Remove-Item -LiteralPath 'C:\AD1\source.zip'
    Write-Host "AD1: archive copy $($timings.archiveCopy) ms; extraction $($timings.extract) ms"
    Set-Location 'C:\AD1\src'
    $env:CAPRI_AD1_SANDBOX = '1'
    $stage = 'node-runner'
    Write-Bootstrap 'running'
    Write-Host 'AD1: starting read-only Node runner'
    & 'C:\AD1Input\node.exe' .\tools\verify\ad1-l2-resident-live.mjs
    $code = $LASTEXITCODE
    $stage = 'finished'
    Write-Bootstrap 'finished' $code
    Write-Host "AD1 Resident L2 qualification exit: $code"
    exit $code
} catch {
    Write-Bootstrap 'failed' 1 $_.Exception.GetType().FullName
    Write-Host "AD1 sandbox bootstrap failed at $stage"
    Write-Host $_.Exception.Message
    exit 1
}
