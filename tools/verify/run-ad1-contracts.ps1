# SPDX-License-Identifier: GPL-3.0-only
# AD-1.0: local regression gate; no GUI, real native input, network/model calls.
param([string]$Node = 'node')
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $base = 'a31d266f716d5cd1eab1d3f07ab8224b70f2618e'
    git merge-base --is-ancestor $base HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Wrong AD-1 base' }
    $protected = @(
        'apps/desktop/main.mjs',
        'apps/desktop/computer-control.mjs',
        'apps/desktop/desktop-catalog.mjs',
        'integrations/desktop-actions/service.mjs',
        'integrations/desktop-actions/provision.mjs',
        'integrations/desktop-actions/native/DesktopActions.cs'
    )
    git diff --quiet $base HEAD -- $protected
    if ($LASTEXITCODE -ne 0) { throw 'Legacy production source differs from baseline' }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'AD-1 worktree must be clean' }
    & $Node --version
    if ($LASTEXITCODE -ne 0) { throw 'Node unavailable' }
    $tests = @(
        'tests/observation-backend-contract.test.mjs',
        'tests/computer-control.test.mjs',
        'tests/native-escape-stop.test.mjs',
        'tests/application-access.test.mjs'
    )
    & $Node --test --test-concurrency=1 @tests
    if ($LASTEXITCODE -ne 0) { throw 'Focused legacy contract suite failed' }
    Write-Host 'AD-1.0 FOCUSED REGRESSION PASS (review TODO counts separately; no performance baseline)' -ForegroundColor Green
} finally {
    Pop-Location
}
