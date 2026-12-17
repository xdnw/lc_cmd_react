param([switch]$Touch, [switch]$Unit)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Unit) { & node_modules\.bin\vitest.cmd run src/pages/a2/conflict/conflictsPageRules.test.ts src/pages/a2/conflict/temporaryConflictActions.test.ts; exit $LASTEXITCODE }
if ($Touch) { node lab/featuredConflictWalkthrough.mjs --touch } else { node lab/featuredConflictWalkthrough.mjs }
exit $LASTEXITCODE
