# SPDX-License-Identifier: GPL-3.0-only
# Launch only a disposable isolated Windows desktop. Never enable Windows features.
param(
    [Parameter(Mandatory=$true)][string]$Node,
    [string]$OutputRoot = 'M:\AI\CapriAD1Baseline',
    [ValidateSet('legacy','resident','parity','optimized-parity')][string]$Mode = 'legacy'
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $sandbox = Get-Command WindowsSandbox.exe -ErrorAction SilentlyContinue
    if (-not $sandbox) { throw 'Windows Sandbox is unavailable. Do not run native baseline on regular desktop.' }
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) { throw 'Node executable missing' }
    $base = 'a31d266f716d5cd1eab1d3f07ab8224b70f2618e'
    $head = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve source' }
    git merge-base --is-ancestor $base $head
    if ($LASTEXITCODE -ne 0) { throw 'Wrong integration base' }
    $changed = @(git diff --name-only $base $head)
    if ($LASTEXITCODE -ne 0 -or ($changed | Where-Object { $_ -notmatch '^(docs/|tests/|tools/verify/)' })) {
        throw 'Production source changed; this is not Legacy baseline'
    }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Worktree must be clean' }
    $run = Join-Path $OutputRoot ($Mode + '-' + [Guid]::NewGuid().ToString('N'))
    $in = Join-Path $run 'input'
    $out = Join-Path $run 'output'
    New-Item -ItemType Directory -Path $in,$out | Out-Null
    $archive = Join-Path $in 'source.zip'
    git archive --format=zip --output=$archive $head
    if ($LASTEXITCODE -ne 0) { throw 'Source archive failed' }
    Copy-Item -LiteralPath $Node -Destination (Join-Path $in 'node.exe')
    Copy-Item -LiteralPath .\tools\verify\ad1-sandbox-guest.ps1 -Destination (Join-Path $in 'guest.ps1')
    Set-Content -LiteralPath (Join-Path $in 'commit.txt') -Value $head -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'mode.txt') -Value $Mode -Encoding ASCII
    @'
@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\AD1Input\guest.ps1
echo.
pause
'@ | Set-Content -LiteralPath (Join-Path $in 'START.cmd') -Encoding ASCII
    $inputXml = [System.Security.SecurityElement]::Escape($in)
    $outputXml = [System.Security.SecurityElement]::Escape($out)
    $wsb = Join-Path $run 'AD1-Legacy.wsb'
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
</Configuration>
"@ | Set-Content -LiteralPath $wsb -Encoding UTF8
    Write-Host "Report directory: $out"
    Write-Host "Inside Sandbox: Explorer > This PC > C: > AD1Input > START.cmd (double-click)."
    Start-Process -FilePath $sandbox.Source -ArgumentList ('"' + $wsb + '"')
} finally { Pop-Location }
