param([switch]$Lab, [switch]$Touch, [switch]$Typecheck)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if ($Lab) {
    $arguments = @('lab/data05Walkthrough.mjs')
    if ($Touch) { $arguments += '--touch' }
    & node @arguments
} elseif ($Typecheck) {
    & node node_modules/typescript/bin/tsc --noEmit
} else {
    & node node_modules/vitest/vitest.mjs run src/pages/custom_table/savedTableViews.test.ts src/pages/custom_table/AbstractTable.test.tsx src/pages/custom_table/table_util.test.ts
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & node node_modules/eslint/bin/eslint.js src/pages/custom_table/SavedTableViews.tsx src/pages/custom_table/savedViewDefinition.ts src/pages/custom_table/savedTableViews.test.ts src/pages/custom_table/TablePage.tsx --max-warnings 0
}
exit $LASTEXITCODE
