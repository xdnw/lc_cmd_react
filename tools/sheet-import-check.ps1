param([switch]$Lab, [switch]$Touch, [switch]$Typecheck, [switch]$Lint)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Typecheck) { npm.cmd run typecheck }
elseif ($Lab) { if ($Touch) { node.exe lab/sheetImportWalkthrough.mjs --touch } else { node.exe lab/sheetImportWalkthrough.mjs } }
elseif ($Lint) { & node_modules\.bin\eslint.cmd --quiet src/pages/custom_table/GoogleSheetsAction.tsx src/pages/custom_table/sheetRecipe.ts src/pages/custom_table/sheetRecipe.test.ts }
else { & node_modules\.bin\vitest.cmd run src/pages/custom_table/sheetRecipe.test.ts src/pages/custom_table/AbstractTable.test.tsx }
exit $LASTEXITCODE
