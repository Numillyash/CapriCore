# SPDX-License-Identifier: GPL-3.0-only
# AD-1.2m3a: host-only inventory of known application binary layouts.
# No app launch, installation, network, profile/extension enumeration or copies.
param(
    [string]$EdgeExe,
    [string]$CodeExe,
    [string]$OutputRoot = 'M:\AI\CapriAD1Providers'
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $head = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $head -notmatch '^[a-f0-9]{40}$') { throw 'Cannot resolve source' }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Worktree must be clean' }

    $candidates = New-Object 'System.Collections.Generic.List[object]'
    function Add-Candidate([string]$App,[string]$Location,[string]$Root,[string]$Relative) {
        if (-not [string]::IsNullOrWhiteSpace($Root)) {
            $candidates.Add([pscustomobject]@{app=$App; location=$Location; exe=(Join-Path $Root $Relative)})
        }
    }
    Add-Candidate 'edge' 'program-files-x86' ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
    Add-Candidate 'edge' 'program-files' $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'
    Add-Candidate 'code' 'program-files' $env:ProgramFiles 'Microsoft VS Code\Code.exe'
    Add-Candidate 'code' 'program-files-x86' ${env:ProgramFiles(x86)} 'Microsoft VS Code\Code.exe'
    Add-Candidate 'code' 'local-programs' $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
    if ($EdgeExe) { $candidates.Add([pscustomobject]@{app='edge'; location='explicit'; exe=$EdgeExe}) }
    if ($CodeExe) { $candidates.Add([pscustomobject]@{app='code'; location='explicit'; exe=$CodeExe}) }

    $rows = foreach ($c in $candidates) {
        $row = [ordered]@{ app=$c.app; location=$c.location; present=$false; layoutReady=$false }
        # Only known executable metadata and exact adjacent binary markers.
        # Do not execute a discovered path or search a user's home directory.
        if (Test-Path -LiteralPath $c.exe -PathType Leaf) {
            $f = Get-Item -LiteralPath $c.exe
            $expected = if ($c.app -eq 'edge') { 'msedge.exe' } else { 'Code.exe' }
            if ($f.Name -ine $expected) { throw 'Unexpected application executable name' }
            $row.present = $true
            $row.fileVersion = $f.VersionInfo.FileVersion
            $row.productVersion = $f.VersionInfo.ProductVersion
            $row.executableBytes = $f.Length
            $row.sha256 = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            $dir = $f.DirectoryName
            if ($c.app -eq 'edge') {
                $versions = @(Get-ChildItem -LiteralPath $dir -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' } |
                    Sort-Object -Property @{Expression={[version]$_.Name};Descending=$true})
                $layouts = @(
                    foreach ($v in $versions) {
                        $hasDll = Test-Path -LiteralPath (Join-Path $v.FullName 'msedge.dll') -PathType Leaf
                        $hasLocales = Test-Path -LiteralPath (Join-Path $v.FullName 'Locales') -PathType Container
                        [pscustomobject]@{version=$v.Name; mainDll=$hasDll; locales=$hasLocales}
                    }
                )
                $row.versionDirectories = $layouts
                $row.layoutReady = @($layouts | Where-Object { $_.mainDll -and $_.locales }).Count -gt 0
            } else {
                # Current Windows builds may keep resources beneath a 10-hex
                # commit prefix. Inspect only known binary-layout directories.
                $roots = @([pscustomobject]@{layout='flat'; prefix=''; root=$dir})
                $roots += @(Get-ChildItem -LiteralPath $dir -Directory | Where-Object {
                    $_.Name -cmatch '^[0-9a-f]{10}$' -and
                    -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
                } | ForEach-Object {
                    [pscustomobject]@{layout='versioned'; prefix=$_.Name; root=$_.FullName}
                })
                $layouts = @(foreach ($candidate in $roots) {
                    $markers = @(
                        @{name='resources\app\product.json'; type='Leaf'},
                        @{name='resources\app\package.json'; type='Leaf'},
                        @{name='icudtl.dat'; type='Leaf'},
                        @{name='locales'; type='Container'}
                    )
                    $markerResults = @(foreach ($marker in $markers) {
                        $target = $candidate.root
                        $plain = $true
                        foreach ($part in $marker.name.Split('\')) {
                            $target = Join-Path $target $part
                            $item = Get-Item -LiteralPath $target -ErrorAction SilentlyContinue
                            if (-not $item -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                                $plain = $false
                                break
                            }
                        }
                        [pscustomobject]@{marker=$marker.name; present=($plain -and (Test-Path -LiteralPath $target -PathType $marker.type))}
                    })
                    $layout = [ordered]@{
                        layout=$candidate.layout; prefix=$candidate.prefix
                        markers=$markerResults; commit=$null; packageVersion=$null
                        metadataMatches=$false; ready=$false
                    }
                    if (@($markerResults | Where-Object { -not $_.present }).Count -eq 0) {
                        try {
                            $product = Get-Content -LiteralPath (Join-Path $candidate.root 'resources\app\product.json') -Raw | ConvertFrom-Json
                            $package = Get-Content -LiteralPath (Join-Path $candidate.root 'resources\app\package.json') -Raw | ConvertFrom-Json
                            $commit = [string]$product.commit
                            $version = [string]$package.version
                            if ($commit -cmatch '^[0-9a-f]{40}$') { $layout.commit = $commit }
                            if ($version -match '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$') { $layout.packageVersion = $version }
                            $layout.metadataMatches = (
                                $null -ne $layout.commit -and $null -ne $layout.packageVersion -and
                                $version -eq $row.productVersion -and
                                ($candidate.layout -eq 'flat' -or $commit.StartsWith($candidate.prefix,[StringComparison]::Ordinal))
                            )
                            $layout.ready = $layout.metadataMatches
                        } catch { $layout.metadataMatches = $false; $layout.ready = $false }
                    }
                    [pscustomobject]$layout
                })
                $row.layouts = $layouts
                $ready = @($layouts | Where-Object { $_.ready })
                $row.layoutReady = $ready.Count -eq 1
                $row.selectedLayout = $null
                $row.selectedPrefix = $null
                $row.layoutStatus = if ($ready.Count -eq 1) { 'unique-match' } elseif ($ready.Count -gt 1) { 'ambiguous' } else { 'no-matching-layout' }
                if ($row.layoutReady) {
                    $row.selectedLayout = $ready[0].layout
                    $row.selectedPrefix = $ready[0].prefix
                }
            }
        }
        [pscustomobject]$row
    }
    $report = [ordered]@{
        schema=2
        sourceCommit=$head
        scope='host binary inventory only; no application launch or profile access'
        candidates=@($rows)
        edgeLayoutFound=(@($rows | Where-Object { $_.app -eq 'edge' -and $_.layoutReady }).Count -gt 0)
        codeLayoutFound=(@($rows | Where-Object { $_.app -eq 'code' -and $_.layoutReady }).Count -gt 0)
    }
    New-Item -ItemType Directory -Force -Path $OutputRoot | Out-Null
    $out = Join-Path $OutputRoot ('provider-preflight-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N') + '.json')
    $json = $report | ConvertTo-Json -Depth 8
    $json | Set-Content -LiteralPath $out -Encoding UTF8
    Write-Output $json
    Write-Host "Provider preflight report: $out"
} finally { Pop-Location }
