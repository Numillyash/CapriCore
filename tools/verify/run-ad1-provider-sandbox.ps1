# SPDX-License-Identifier: GPL-3.0-only
# AD-1.2m3b: candidate-pinned isolated real provider inventory in isolated Windows Sandbox.
param(
    [Parameter(Mandatory=$true)][string]$Node,
    [string]$OutputRoot = 'M:\AI\CapriAD1Providers',
    [ValidateSet('all','edge','code')][string]$Provider = 'all',
    [switch]$IdentityStudy,
    [switch]$L3Diagnostics,
    [switch]$ReliabilityStudy,
    [switch]$StartupStudy,
    [switch]$OriginalStartupStudy,
    [switch]$DynamicStudy,
    [switch]$NoPublish,
    [ValidateRange(60,3600)][int]$PublishTimeoutSeconds = 900
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    if ($DynamicStudy -and ($Provider -ne 'edge' -or -not $IdentityStudy -or $ReliabilityStudy -or $L3Diagnostics)) { throw 'DynamicStudy requires Edge IdentityStudy only' }
    if ($OriginalStartupStudy -and -not $StartupStudy) { throw 'OriginalStartupStudy requires StartupStudy' }
    if ($StartupStudy -and (-not $ReliabilityStudy -or $Provider -ne 'code')) { throw 'StartupStudy requires Code ReliabilityStudy' }
    if ($ReliabilityStudy -and ($Provider -ne 'code' -or -not $IdentityStudy -or $L3Diagnostics)) { throw 'ReliabilityStudy requires -Provider code -IdentityStudy without -L3Diagnostics' }
    $sandbox = Get-Command WindowsSandbox.exe -ErrorAction SilentlyContinue
    if (-not $sandbox) { throw 'Windows Sandbox is unavailable. Do not run native baseline on regular desktop.' }
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) { throw 'Node executable missing' }
    $base = '8dd12c3260d9591e0df8b149dd53aa4f341dc447'
    $head = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve source' }
    git merge-base --is-ancestor $base $head
    if ($LASTEXITCODE -ne 0) { throw 'Wrong integration base' }
    $changed = @(git diff --name-only --no-renames $base $head)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect source changes' }
    $allowedChanges = @(
        'docs/computer-control-ad1-contract.md',
        'tools/verify/run-ad1-provider-sandbox.ps1',
        'tools/verify/ad1-provider-guest.ps1',
        'tools/verify/ad1-provider-live.mjs',
        'tools/verify/native/AD1ProviderGuard.cs',
        'tools/verify/publish-ad1-provider-report.mjs',
        'tools/verify/ad1-virtual-identity.mjs',
        'tests/ad1-virtual-identity.test.mjs'
    )
    $unexpected = @($changed | Where-Object { $_ -cnotin $allowedChanges })
    if ($unexpected.Count -ne 0) {
        throw 'Unexpected source drift from pinned AD-1.2m3b implementation'
    }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Worktree must be clean' }
    $run = Join-Path $OutputRoot ('provider-' + [Guid]::NewGuid().ToString('N'))
    $in = Join-Path $run 'input'
    $out = Join-Path $run 'output'
    New-Item -ItemType Directory -Path $in,$out | Out-Null
    # Exact versions and executable hashes from the accepted schema-2 inventory.
    $apps = @(
        @{name='edge'; exe=(Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'); version='159.0.4402.55'; sub='159.0.4402.55'; sha='16a60fd58dc3af1437acd28130f0b14e5bdeffb270ab2bebf2be5b40cdf7ff43'},
        @{name='code'; exe=(Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'); version='1.150.0'; sub='c1c08d4bc3'; sha='5e7b5ef5514e5cbfe6011e374bc897f5f9afa7a6f4f05fadad9fc74036fc07f1'}
    )
    $apps = @($apps | Where-Object { $Provider -eq 'all' -or $_.name -eq $Provider })
    function Assert-PlainTree([string]$Path) {
        # Reject reparse points before traversing; no user-profile directories.
        $stack = New-Object 'System.Collections.Generic.Stack[string]'
        $stack.Push($Path)
        while ($stack.Count -gt 0) {
            $item = Get-Item -LiteralPath ($stack.Pop()) -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point in application distribution' }
            if ($item.PSIsContainer) {
                foreach ($child in (Get-ChildItem -LiteralPath $item.FullName -Force)) {
                    if ($child.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point in application distribution' }
                    if ($child.PSIsContainer) {
                        if ($child.Name -iin @('User Data','user-data','UserData','profiles')) { throw 'Profile-like directory in distribution' }
                        $stack.Push($child.FullName)
                    }
                }
            }
        }
    }
    $stageTimer = [Diagnostics.Stopwatch]::StartNew()
    $appReport = @(foreach ($app in $apps) {
        $f = Get-Item -LiteralPath $app.exe
        if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Executable is a reparse point' }
        if ($f.VersionInfo.ProductVersion -ne $app.version -or
            (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -ne $app.sha) { throw 'Application changed since preflight' }
        $dir = $f.DirectoryName
        # Reject reparse points in the source ancestry as well.
        for ($parent = $f.Directory; $null -ne $parent; $parent = $parent.Parent) {
            if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Application ancestor is a reparse point' }
        }
        $sub = Join-Path $dir $app.sub
        Assert-PlainTree $sub
        if ($app.name -eq 'code') {
            $product = Get-Content -LiteralPath (Join-Path $sub 'resources\app\product.json') -Raw | ConvertFrom-Json
            $package = Get-Content -LiteralPath (Join-Path $sub 'resources\app\package.json') -Raw | ConvertFrom-Json
            if ($product.commit -cne 'c1c08d4bc39acf595a956a93846b9cd257d466af' -or $package.version -ne $app.version) { throw 'Code resource metadata changed' }
        }
        $dest = Join-Path (Join-Path $in 'apps') $app.name
        New-Item -ItemType Directory -Path $dest -Force | Out-Null
        Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $dest $f.Name)
        & robocopy.exe $sub (Join-Path $dest $app.sub) /E /XJ /R:0 /W:0 /MT:8 /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw 'Application staging copy failed' }
        Assert-PlainTree (Join-Path $dest $app.sub)
        if ((Get-FileHash -LiteralPath (Join-Path $dest $f.Name) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $app.sha -or
            (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -ne $app.sha) { throw 'Executable changed during staging' }
        [pscustomobject]@{name=$app.name; executable=$f.Name; version=$app.version; sub=$app.sub; sha256=$app.sha}
    })
    $stageTimer.Stop()
    ConvertTo-Json -InputObject @($appReport) -Depth 4 | Set-Content -LiteralPath (Join-Path $in 'apps.json') -Encoding UTF8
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
        nodeCopyMs = $nodeTimer.ElapsedMilliseconds; appStageMs = $stageTimer.ElapsedMilliseconds; apps = $appReport; requestedProvider = $Provider; identityStudy = [bool]$IdentityStudy; l3Diagnostics = [bool]$L3Diagnostics; reliabilityStudy = [bool]$ReliabilityStudy; publicationProtocol = 2; startupStudy = [bool]$StartupStudy; originalStartupStudy = [bool]$OriginalStartupStudy; dynamicStudy = [bool]$DynamicStudy; dynamicMethodology = $(if ($DynamicStudy) {2} else {0}) } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $out 'host-setup.json') -Encoding UTF8
    Copy-Item -LiteralPath .\tools\verify\ad1-provider-guest.ps1 -Destination (Join-Path $in 'guest.ps1')
    Set-Content -LiteralPath (Join-Path $in 'commit.txt') -Value $head -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'provider.txt') -Value $Provider -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'identity-study.txt') -Value $(if ($IdentityStudy) {'yes'} else {'no'}) -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'l3-diagnostics.txt') -Value $(if ($L3Diagnostics) {'yes'} else {'no'}) -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'reliability-study.txt') -Value $(if ($ReliabilityStudy) {'yes'} else {'no'}) -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'startup-study.txt') -Value $(if ($StartupStudy) {'yes'} else {'no'}) -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'original-startup-study.txt') -Value $(if ($OriginalStartupStudy) {'yes'} else {'no'}) -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $in 'dynamic-study.txt') -Value $(if ($DynamicStudy) {'yes'} else {'no'}) -Encoding ASCII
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
Copy-Item -LiteralPath 'C:\AD1Input\START.cmd' -Destination (Join-Path $desktop 'START AD1 PROVIDERS.cmd') -Force
'@ | Set-Content -LiteralPath (Join-Path $in 'prepare-desktop.ps1') -Encoding ASCII
    $inputXml = [System.Security.SecurityElement]::Escape($in)
    $outputXml = [System.Security.SecurityElement]::Escape($out)
    $wsb = Join-Path $run 'AD1-Providers.wsb'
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
    Write-Host "Inside Sandbox: double-click START AD1 PROVIDERS.cmd on the desktop (fallback: C:\AD1Input\START.cmd)."
    Write-Host "Provider scope: $Provider. Press Enter in the guest console before each selected application."
    if ($OriginalStartupStudy) { Write-Host "Original startup study: four fresh VS Code launches; wait 1000 / 3000 / 3000 / 1000 ms; original artifact." }
    elseif ($StartupStudy) { Write-Host "Startup study: four fresh VS Code launches; wait 0 / 3000 / 3000 / 0 ms; diagnostic artifact." }
    elseif ($ReliabilityStudy) { Write-Host "Reliability study: four fresh VS Code launches; original / diagnostic / diagnostic / original." }
    Start-Process -FilePath $sandbox.Source -ArgumentList ('"' + $wsb + '"')
    if (-not $NoPublish) {
        Write-Host 'Host publisher: waiting for guest publication-ready marker; keep this PowerShell open.'
        & $Node .\tools\verify\publish-ad1-provider-report.mjs $out $head $PublishTimeoutSeconds
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Automatic publication failed. Local results retained: $out"
            throw 'Provider report publication failed; retry publisher without rerunning Sandbox'
        }
    }
} finally { Pop-Location }
