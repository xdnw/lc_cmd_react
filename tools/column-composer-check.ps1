param([switch]$Lint)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Lint) { & node_modules\.bin\eslint.cmd --quiet src/pages/custom_table/ColumnEditor.tsx src/pages/custom_table/TableColumnCustomizationDialog.tsx src/pages/custom_table/ColumnEditor.test.tsx }
else { & node_modules\.bin\vitest.cmd run src/pages/custom_table/ColumnEditor.test.tsx }
exit $LASTEXITCODE
