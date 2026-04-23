# Active Frontier

## Workstream

- Shared table replacement evaluation and port checklist.

## Current State

- The shared table runtime seam now lives on a provider/controller/renderer boundary: `src/pages/custom_table/DataTable.tsx` renders against `src/pages/custom_table/grid` through a `TableRenderModel`, not `react-data-grid`.
- `PreparedDataTable.tsx` now adapts direct `JSONValue[][] + ConfigColumns[]` callers through `createLegacyPreparedTableAdapter`, so prepared-data callers no longer depend on the old grid runtime.
- `AbstractTable.tsx` now builds metadata with `createWebTableColumnsInfo`, adapts raw `WebTable` rows through `createLegacyWebTableAdapter`, and keeps both load and defer flows on raw rows instead of `createTableInfo` state.
- `PlaceholderTableDialogButton.tsx` now renders preview tables through the same raw `WebTable -> useLoadedWebTableModel -> DataTable` seam, so `table_util.createTableInfo()` has been deleted.
- Shared toolbar export/copy now reads provider/query state through `DataTableStateSnapshot` and `provider.exportRows(queryState)` instead of whole-array export.
- The headless table slice under `src/pages/custom_table/grid` is now consistently `Table*`-named internally; the temporary `Grid*` compatibility aliases have been removed.
- `react-data-grid` has been removed from package metadata and the lockfile.
- Focused validation now covers the cutover seam in `src/pages/custom_table/legacyTableAdapter.test.ts`, `src/pages/custom_table/PreparedDataTable.test.tsx`, `src/pages/custom_table/AbstractTable.test.tsx`, `src/pages/custom_table/DataTable.test.tsx`, and `src/pages/custom_table/grid/providers/inMemoryProvider.test.ts`.
- The representative `#/view_table` route has fresh post-port Lighthouse artifacts at `test-results/shared-table-lighthouse-post-port-2.json` and `test-results/shared-table-lighthouse-post-port-3.json`; the runtime fixes reduced post-port main-thread work from the first failed run, but blocking time still regresses materially against the recorded baseline.

## Remaining Acceptance Gaps

- The new shared seam still uses a legacy adapter bridge for existing `ConfigColumns.render` behavior; rich cells are carried through explicit `custom` cell views, but page definitions still need to move onto first-class/registered `TableCellView` contracts instead of implicit legacy renderer bridging.
- `PreparedDataTable.tsx`, `TableWith2DData.tsx`, rankings, records, tax-expenses, conflicts, and settings validation still route prepared `JSONValue[][]` callers through the legacy prepared adapter; the long-term prepared-row infrastructure is not deleted yet.
- The representative `#/view_table` route still regresses materially against the pre-port Lighthouse baseline on blocking time: the best fresh post-port run reached `TBT` about `1,060 ms` and main-thread work about `2.9 s`, versus the baseline `50 ms` / `3.4 s` late-visibility profile. The remaining bottleneck is route-wide JS/React execution, not server latency or table layout.
- The implementation definition of done still requires fixing that route-level performance regression before the shared-table port can be called complete.

## Next Command Or Slice

- Remove or narrow the remaining prepared-data caller path (`PreparedDataTable` and `createLegacyPreparedTableAdapter` consumers), then tackle route-level `view_table` execution cost with measured evidence instead of more table-local churn.

## Blockers

- Inline editing requirements are still not fully audited; the new shared contract intentionally excludes generic editing, but any product surface that truly needs edits must be identified before old table infrastructure is deleted there.
- Repo-level lint remains red because of pre-existing errors in `src/pages/a2/conflict/ConflictActionsDialogButton.tsx` and `src/pages/a2/conflict/ConflictDetectStartControls.tsx`; they are unrelated to this work slice.