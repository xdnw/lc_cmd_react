$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
& .\node_modules\.bin\vitest.cmd run src/pages/graphs/AnalysisQueryActions.test.ts
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& node lab/data03Walkthrough.mjs --chart-only
exit $LASTEXITCODE
