# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
try {
    New-Item -ItemType Directory -Path 'C:\AD1\src' -Force | Out-Null
    Expand-Archive -LiteralPath 'C:\AD1Input\source.zip' -DestinationPath 'C:\AD1\src'
    Set-Location 'C:\AD1\src'
    $env:CAPRI_AD1_SANDBOX = '1'
    & 'C:\AD1Input\node.exe' .\tools\verify\ad1-legacy-baseline.mjs
    $code = $LASTEXITCODE
    @{ exitCode = $code } | ConvertTo-Json | Set-Content 'C:\AD1Output\bootstrap.json' -Encoding UTF8
    Write-Host "AD1 baseline exit: $code"
} catch {
    @{ exitCode = 1; stage = 'sandbox-bootstrap' } | ConvertTo-Json | Set-Content 'C:\AD1Output\bootstrap.json' -Encoding UTF8
    Write-Host 'AD1 sandbox bootstrap failed'
}
Read-Host 'Report saved to host output folder. Press Enter to close this console'
