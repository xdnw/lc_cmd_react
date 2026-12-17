param([switch]$Walkthrough)
$ErrorActionPreference = 'Stop'
if ($Walkthrough) { node.exe lab/coalitionsWalkthrough.mjs; exit $LASTEXITCODE }
& node_modules/.bin/vitest.cmd run src/pages/coalitions/coalitionsDomain.test.ts
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json
exit $LASTEXITCODE
