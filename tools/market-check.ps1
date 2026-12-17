param([switch]$NodeTypecheck)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($NodeTypecheck) { & node_modules\.bin\tsc.cmd --project tsconfig.node.json --noEmit --tsBuildInfoFile node_modules/.cache/market-node.tsbuildinfo }
else { & node_modules\.bin\vitest.cmd run src/pages/view_table/resourcePriceModel.test.ts }
exit $LASTEXITCODE
