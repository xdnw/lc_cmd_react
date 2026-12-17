param([switch]$Unit, [switch]$Touch)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Unit) { & node_modules\.bin\vitest.cmd run src/pages/a2/conflict/temporaryConflictActions.test.ts src/pages/a2/conflict/conflictsPageRules.test.ts; exit $LASTEXITCODE }
if ($Touch) { node lab/temporaryConflictWalkthrough.mjs --touch } else { node lab/temporaryConflictWalkthrough.mjs }
exit $LASTEXITCODE
