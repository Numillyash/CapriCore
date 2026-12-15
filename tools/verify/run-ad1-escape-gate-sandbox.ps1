# SPDX-License-Identifier: GPL-3.0-only
# AD-1.3a: candidate-pinned paired L2 benchmark in isolated Windows Sandbox.
param(
    [Parameter(Mandatory=$true)][string]$Node,
    [string]$OutputRoot = 'M:\AI\CapriAD1Escape'
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $sandbox = Get-Command WindowsSandbox.exe -ErrorAction SilentlyContinue
    if (-not $sandbox) { throw 'Windows Sandbox is unavailable. Do not run native baseline on regular desktop.' }
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) { throw 'Node executable missing' }
    $base = '3cd4135005cc2e202abb3fb7594058484e5624db'
    $head = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve source' }
    git merge-base --is-ancestor $base $head
    if ($LASTEXITCODE -ne 0) { throw 'Wrong integration base' }
    $changed = @(git diff --name-only --no-renames $base $head)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect source changes' }
    $allowedChanges = @(
        'docs/computer-control-ad1-contract.md',
        'tools/verify/run-ad1-escape-gate-sandbox.ps1',
        'tools/verify/ad1-escape-gate-guest.ps1',
        'tools/verify/ad1-escape-gate.mjs',
        'tools/verify/publish-ad1-escape-gate-report.mjs',
        'tools/verify/native/AD1EscapeFixture.cs'
    )
    $unexpected = @($changed | Where-Object { $_ -cnotin $allowedChanges })
    if ($unexpected.Count -ne 0) {
        throw 'Unexpected source drift from pinned AD-1.3a implementation'
    }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Worktree must be clean' }
    $run = Join-Path $OutputRoot ('escape-gate-' + [Guid]::NewGuid().ToString('N'))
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
    Copy-Item -LiteralPath .\tools\verify\ad1-escape-gate-guest.ps1 -Destination (Join-Path $in 'guest.ps1')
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
Copy-Item -LiteralPath 'C:\AD1Input\START.cmd' -Destination (Join-Path $desktop 'START AD1 ESCAPE GATE.cmd') -Force
'@ | Set-Content -LiteralPath (Join-Path $in 'prepare-desktop.ps1') -Encoding ASCII
    $inputXml = [System.Security.SecurityElement]::Escape($in)
    $outputXml = [System.Security.SecurityElement]::Escape($out)
    $wsb = Join-Path $run 'AD1-Escape-Gate.wsb'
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
    <Command>powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\AD1Input\prepare-desktop.ps1</Command>
  </LogonCommand>
</Configuration>
"@ | Set-Content -LiteralPath $wsb -Encoding UTF8
    Write-Host "Report directory: $out"
    Write-Host "Host preparation: archive $($archiveTimer.ElapsedMilliseconds) ms; Node copy $($nodeTimer.ElapsedMilliseconds) ms."
    Write-Host "Inside Sandbox: double-click START AD1 ESCAPE GATE.cmd on the desktop (fallback: C:\AD1Input\START.cmd)."
    Write-Host "The actual fixture still requires manual START L2 EDIT."
    Start-Process -FilePath $sandbox.Source -ArgumentList ('"' + $wsb + '"')
    & $Node .\tools\verify\publish-ad1-escape-gate-report.mjs $out $head 900
    if ($LASTEXITCODE -ne 0) { throw 'Report publication failed; local output retained' }
} finally { Pop-Location }
