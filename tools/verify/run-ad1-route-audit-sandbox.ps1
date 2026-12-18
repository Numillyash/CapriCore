# SPDX-License-Identifier: GPL-3.0-only
# AD-1.3d0: isolated synthetic routing audit, no native fixture or input.
param(
    [Parameter(Mandatory=$true)][string]$Node,
    [string]$OutputRoot = 'M:\AI\CapriAD1RouteAudit'
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $sandbox = Get-Command WindowsSandbox.exe -ErrorAction SilentlyContinue
    if (-not $sandbox) { throw 'Windows Sandbox is unavailable. Do not run native baseline on regular desktop.' }
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) { throw 'Node executable missing' }
    $base = '6a6fba81f20ec7eebe05b0b29a34dbed30459925'
    $head = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve source' }
    git merge-base --is-ancestor $base $head
    if ($LASTEXITCODE -ne 0) { throw 'Wrong integration base' }
    $changed = @(git diff --name-only --no-renames $base $head)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect source changes' }
    $allowedChanges = @(
        'docs/computer-control-ad1-contract.md',
        'tools/verify/run-ad1-route-audit-sandbox.ps1',
        'tools/verify/ad1-route-audit-guest.ps1',
        'tools/verify/ad1-route-audit.mjs',
        'tools/verify/publish-ad1-route-audit-report.mjs'
    )
    $unexpected = @($changed | Where-Object { $_ -cnotin $allowedChanges })
    if ($unexpected.Count -ne 0) {
        throw 'Unexpected source drift from pinned AD-1.3d0 implementation'
    }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Worktree must be clean' }
    $run = Join-Path $OutputRoot ('route-audit-' + [Guid]::NewGuid().ToString('N'))
    $in = Join-Path $run 'input'
    $out = Join-Path $run 'output'
    New-Item -ItemType Directory -Path $in,$out | Out-Null
    $archive = Join-Path $in 'source.zip'
    $archiveTimer = [System.Diagnostics.Stopwatch]::StartNew()
    git archive --format=zip -1 --output=$archive $head
    if ($LASTEXITCODE -ne 0) { throw 'Source archive failed' }
    $archiveTimer.Stop()
    $nodeTimer = [System.Diagnostics.Stopwatch]::StartNew()
    Copy-Item -LiteralPath $Node -Destination (Join-Path $in 'node.exe')
    $nodeTimer.Stop()
    @{ sourceCommit = $head; archiveMs = $archiveTimer.ElapsedMilliseconds
        archiveBytes = (Get-Item -LiteralPath $archive).Length
        nodeCopyMs = $nodeTimer.ElapsedMilliseconds; publicationProtocol = 2 } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $out 'host-setup.json') -Encoding UTF8
    Copy-Item -LiteralPath .\tools\verify\ad1-route-audit-guest.ps1 -Destination (Join-Path $in 'guest.ps1')
    Set-Content -LiteralPath (Join-Path $in 'commit.txt') -Value $head -Encoding ASCII
    @'
@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\AD1Input\guest.ps1
echo.
pause
'@ | Set-Content -LiteralPath (Join-Path $in 'START.cmd') -Encoding ASCII
    @'
$ErrorActionPreference = 'Stop'
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
if (-not $desktop -or -not (Test-Path -LiteralPath $desktop -PathType Container)) {
    throw 'Sandbox desktop directory unavailable'
}
Copy-Item -LiteralPath 'C:\AD1Input\START.cmd' -Destination (Join-Path $desktop 'START AD1 ROUTE AUDIT.cmd') -Force
'@ | Set-Content -LiteralPath (Join-Path $in 'prepare-desktop.ps1') -Encoding ASCII
    $inputXml = [System.Security.SecurityElement]::Escape($in)
    $outputXml = [System.Security.SecurityElement]::Escape($out)
    $wsb = Join-Path $run 'AD1-Route-Audit.wsb'
    @"
<Configuration>
  <vGPU>Disable</vGPU>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <PrinterRedirection>Disable</PrinterRedirection>
  <AudioInput>Disable</AudioInput>
  <VideoInput>Disable</VideoInput>
  <MappedFolders>
    <MappedFolder><HostFolder>$inputXml</HostFolder><SandboxFolder>C:\AD1Input</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>
    <MappedFolder><HostFolder>$outputXml</HostFolder><SandboxFolder>C:\AD1Output</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\AD1Input\guest.ps1</Command>
  </LogonCommand>
</Configuration>
"@ | Set-Content -LiteralPath $wsb -Encoding UTF8
    Write-Host "Report directory: $out"
    Write-Host "Host preparation: archive $($archiveTimer.ElapsedMilliseconds) ms; Node copy $($nodeTimer.ElapsedMilliseconds) ms."
    Write-Host "Route audit runs automatically inside Sandbox; no clicks or keypresses required."
    Start-Process -FilePath $sandbox.Source -ArgumentList ('"' + $wsb + '"')
    & $Node .\tools\verify\publish-ad1-route-audit-report.mjs $out $head 900
    if ($LASTEXITCODE -ne 0) { throw 'Report publication failed; local output retained' }
} finally { Pop-Location }
