param([switch]$Tests, [switch]$Touch)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Tests) { npm.cmd exec -- vitest run src/pages/a2/nation/multiCheckModel.test.ts src/pages/a2/nation/nationModel.test.ts src/pages/a2/nation/multiActivityMatches.test.ts src/pages/a2/nation/multiPairActivity.test.ts src/pages/a2/nation/multiPatternsModel.test.ts src/pages/a2/nation/multiRelationships.test.ts src/pages/a2/nation/multiEconomicsModel.test.ts src/appRoutes.test.ts src/pages/home/index.test.tsx }
elseif ($Touch) { node.exe lab/multiCheckWalkthrough.mjs --touch-only }
else { node.exe lab/multiCheckWalkthrough.mjs }
exit $LASTEXITCODE
