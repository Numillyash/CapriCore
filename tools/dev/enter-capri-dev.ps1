# SPDX-License-Identifier: GPL-3.0-only
# Dot-source to retain environment variables in the current PowerShell.
param(
    [Parameter(Mandatory=$true)][string]$NodeDirectory,
    [string]$CacheDirectory
)
$capriDevRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$capriDevNodeDir = (Resolve-Path $NodeDirectory -ErrorAction Stop).Path
$capriDevNode = Join-Path $capriDevNodeDir 'node.exe'
$capriDevNpm = Join-Path $capriDevNodeDir 'npm.cmd'
if (!(Test-Path $capriDevNode -PathType Leaf) -or !(Test-Path $capriDevNpm -PathType Leaf)) {
    throw 'Node directory must contain node.exe and npm.cmd'
}
$capriDevRequired = (Get-Content (Join-Path $capriDevRoot '.node-version') -Raw).Trim()
$capriDevActual = (& $capriDevNode --version).Trim()
if ($LASTEXITCODE -ne 0 -or $capriDevActual -ne "v$capriDevRequired") {
    throw "Expected Node v$capriDevRequired; found $capriDevActual"
}
if (!$CacheDirectory) {
    $CacheDirectory = Join-Path $capriDevRoot '.runtime\dev-cache'
}
$capriDevCache = [IO.Path]::GetFullPath($CacheDirectory)
$capriDevNpmCache = Join-Path $capriDevCache 'npm'
$capriDevTemp = Join-Path $capriDevCache 'temp'
New-Item -ItemType Directory -Force $capriDevNpmCache,$capriDevTemp -ErrorAction Stop | Out-Null
$env:PATH = "$capriDevNodeDir;" + (($env:PATH -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ne $capriDevNodeDir.TrimEnd('\') }) -join ';')
$env:CAPRI_NODE_PATH = $capriDevNode
$env:npm_config_cache = $capriDevNpmCache
$env:TEMP = $capriDevTemp
$env:TMP = $capriDevTemp
Set-Location $capriDevRoot
Write-Host "CapriCore development shell: $capriDevRoot"
Write-Host "Node: $capriDevActual; npm: $(& $capriDevNpm --version)"
Write-Host "Cache: $capriDevCache"
