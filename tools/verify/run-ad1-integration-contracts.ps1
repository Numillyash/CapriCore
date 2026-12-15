# SPDX-License-Identifier: GPL-3.0-only
# AD-1.2m2a regression gate; no GUI, real native input or model.
param([string]$Node = 'node')
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $base = 'a31d266f716d5cd1eab1d3f07ab8224b70f2618e'
    git merge-base --is-ancestor $base HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Wrong AD-1 base' }
    $protected = @(
        'apps/desktop/desktop-catalog.mjs',
        'integrations/desktop-actions/service.mjs',
        'integrations/desktop-actions/provision.mjs',
        'integrations/desktop-actions/native/DesktopActions.cs'
    )
    git diff --quiet $base HEAD -- $protected
    if ($LASTEXITCODE -ne 0) { throw 'Unexpected production source change' }
    $dirty = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'AD-1 worktree must be clean' }
    $tests = @(
        'tests/observation-backend-contract.test.mjs',
        'tests/computer-control.test.mjs',
        'tests/native-escape-stop.test.mjs',
        'tests/application-access.test.mjs',
        'tests/ad1-baseline-stats.test.mjs',
        'tests/ad1-resident-pilot.test.mjs',
        'tests/ad1-payload-parity.test.mjs',
        'tests/ad1-optimized-source.test.mjs',
        'tests/observation-lifecycle.test.mjs',
        'tests/observation-transport.test.mjs',
        'tests/observation-native.test.mjs',
        'tests/observation-backend.test.mjs',
        'tests/observation-opt-in.test.mjs',
        'tests/observation-metadata.test.mjs',
        'tests/observation-event.test.mjs',
        'tests/observation-l2.test.mjs'
    )
    & $Node --test --test-concurrency=1 --test-reporter=tap @tests
    if ($LASTEXITCODE -ne 0) { throw 'AD-1.2m2a regression failed' }
    Write-Host 'AD-1.2m2a FOCUSED REGRESSION PASS (require zero TODO)' -ForegroundColor Green
} finally {
    Pop-Location
}
