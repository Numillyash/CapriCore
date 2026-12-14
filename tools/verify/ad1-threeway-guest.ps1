# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
# One run per disposable guest; do not overwrite or race another fixture.
if (Test-Path -LiteralPath 'C:\AD1-run-lock') {
    Write-Host 'Already started in this guest. Use a fresh Sandbox for a rerun.'
    exit 2
}
New-Item -ItemType Directory -Path 'C:\AD1-run-lock' -ErrorAction Stop | Out-Null
$stage = 'bootstrap-start'
function Write-Bootstrap([string]$Status, [int]$Code = -1, [string]$ErrorType = '') {
    @{ stage = $stage; status = $Status; exitCode = $Code; errorType = $ErrorType } |
        ConvertTo-Json | Set-Content -LiteralPath 'C:\AD1Output\bootstrap.json' -Encoding UTF8
}
try {
    Write-Bootstrap 'running'
    Write-Host 'AD1: extracting isolated source archive'
    $stage = 'extract'
    Write-Bootstrap 'running'
    New-Item -ItemType Directory -Path 'C:\AD1\src' -Force | Out-Null
    Expand-Archive -LiteralPath 'C:\AD1Input\source.zip' -DestinationPath 'C:\AD1\src'
    Set-Location 'C:\AD1\src'
    $env:CAPRI_AD1_SANDBOX = '1'
    $stage = 'node-runner'
    Write-Bootstrap 'running'
    Write-Host 'AD1: starting read-only Node runner'
    & 'C:\AD1Input\node.exe' .\tools\verify\ad1-threeway-benchmark.mjs
    $code = $LASTEXITCODE
    $stage = 'finished'
    Write-Bootstrap 'finished' $code
    Write-Host "AD1 three-way benchmark exit: $code"
    exit $code
} catch {
    Write-Bootstrap 'failed' 1 $_.Exception.GetType().FullName
    Write-Host "AD1 sandbox bootstrap failed at $stage"
    Write-Host $_.Exception.Message
    exit 1
}
