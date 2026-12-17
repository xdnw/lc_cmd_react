param([switch]$Typecheck, [switch]$Lint, [switch]$Lab)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Typecheck) { npm.cmd run typecheck }
elseif ($Lab) { node.exe lab/data04Walkthrough.mjs }
elseif ($Lint) { & node_modules\.bin\eslint.cmd --quiet src/utils/delimitedExport.ts src/utils/delimitedExport.test.ts src/pages/custom_table/TableWithExports.tsx src/pages/custom_table/TableWithExports.test.tsx src/utils/StringUtil.ts src/pages/records/recordsModel.ts src/pages/records/index.test.tsx }
else { & node_modules\.bin\vitest.cmd run src/utils/delimitedExport.test.ts src/pages/custom_table/TableWithExports.test.tsx src/pages/custom_table/grid/providers/inMemoryProvider.test.ts src/pages/records/index.test.tsx }
exit $LASTEXITCODE
