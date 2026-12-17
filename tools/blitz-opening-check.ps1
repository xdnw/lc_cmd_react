param([switch]$TestsOnly)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($TestsOnly) {
  npm.cmd exec -- vitest run src/pages/war/blitz src/components/layout/RecentPageKeepAlive.integration.test.tsx src/components/layout/RecentPageKeepAlive.test.ts src/appRoutes.test.ts
} else {
  node.exe lab/blitzOpeningWalkthrough.mjs
}
exit $LASTEXITCODE
