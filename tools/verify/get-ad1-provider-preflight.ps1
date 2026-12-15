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
                $markers = @('resources\app\product.json','resources\app\package.json','icudtl.dat','locales')
                $markerResults = @(foreach ($marker in $markers) {
                    [pscustomobject]@{marker=$marker; present=(Test-Path -LiteralPath (Join-Path $dir $marker))}
                })
                $row.markers = $markerResults
                $row.layoutReady = @($markerResults | Where-Object { -not $_.present }).Count -eq 0
            }
        }
        [pscustomobject]$row
    }
    $report = [ordered]@{
        schema=1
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
