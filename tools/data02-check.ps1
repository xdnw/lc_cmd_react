param([switch]$Typecheck, [switch]$Lab, [switch]$Neighbors, [switch]$Lint, [switch]$Semantics)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Typecheck) { npm.cmd run typecheck }
elseif ($Lab) { node.exe lab/browser.mjs --data02-check }
elseif ($Lint) { & node_modules\.bin\eslint.cmd --quiet src/pages/custom_table/AbstractTable.tsx src/pages/custom_table/DataTable.tsx src/pages/custom_table/InMemoryDataTable.tsx src/pages/custom_table/TablePage.tsx src/pages/custom_table/configColumnsState.ts src/pages/custom_table/useLoadedWebTableModel.ts src/pages/custom_table/grid/types.ts src/pages/custom_table/grid/state.ts src/pages/custom_table/grid/controller.ts src/pages/custom_table/grid/queryState.ts src/pages/custom_table/grid/providers/inMemoryProvider.ts src/pages/custom_table/GridCell.tsx src/pages/custom_table/GridCell.test.tsx src/pages/custom_table/legacyRendererNormalization.ts src/pages/custom_table/legacyTableAdapter.ts src/pages/custom_table/grid/renderState.ts src/components/ui/grid-entity-identity.tsx src/components/ui/timestamp.tsx src/components/cmd/EntityReportInspect.tsx }
elseif ($Semantics) { & node_modules\.bin\vitest.cmd run src/pages/custom_table/comparisonPeriod.test.ts src/pages/custom_table/legacyTableAdapter.test.ts src/pages/a2/nations/rosterModel.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & node_modules\.bin\eslint.cmd --quiet src/lib/alliancePosition.ts src/pages/custom_table/placeholderValueSemantics.ts src/pages/custom_table/legacyTableAdapter.ts src/pages/custom_table/legacyTableAdapter.test.ts src/pages/custom_table/useLoadedWebTableModel.ts }
elseif ($Neighbors) { & node_modules\.bin\vitest.cmd run src/pages/rankings src/pages/raid/index.test.tsx src/pages/war_finder src/pages/a2/nations/rosterModel.test.ts }
else { & node_modules\.bin\vitest.cmd run src/pages/custom_table }
exit $LASTEXITCODE
