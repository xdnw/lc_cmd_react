# Active Frontier

## Workstream

- Shared table replacement evaluation and port checklist.

## Current State

- The shared table runtime seam now lives on a provider/controller/renderer boundary: `src/pages/custom_table/DataTable.tsx` renders against `src/pages/custom_table/grid` through a `TableRenderModel`, not `react-data-grid`.
- `PreparedDataTable.tsx` now builds direct `JSONValue[][] + ConfigColumns[]` callers through `createPreparedTableModel` and the shared `tableRenderModelFactory`, so the prepared-data path no longer depends on `createLegacyPreparedTableAdapter`.
- `AbstractTable.tsx` now builds metadata with `createWebTableColumnsInfo`, adapts raw `WebTable` rows through `createLegacyWebTableAdapter`, and keeps both load and defer flows on raw rows instead of `createTableInfo` state.
- `PlaceholderTableDialogButton.tsx` now renders preview tables through the same raw `WebTable -> useLoadedWebTableModel -> DataTable` seam, so `table_util.createTableInfo()` has been deleted.
- Shared toolbar export/copy now reads provider/query state through `DataTableStateSnapshot` and `provider.exportRows(queryState)` instead of whole-array export.
- The `#/view_table` route no longer pulls the heavy table utility module into its initial path for URL parsing and shared table state: lightweight `tableCore` helpers now own that path, the column-customization dialog lazy-loads, and renderer enum lookup reads `COMMANDS` data instead of the full `Command` runtime.
- The headless table slice under `src/pages/custom_table/grid` is now consistently `Table*`-named internally; the temporary `Grid*` compatibility aliases have been removed.
- `react-data-grid` has been removed from package metadata and the lockfile.
- Focused validation now covers the cutover seam in `src/pages/custom_table/legacyTableAdapter.test.ts`, `src/pages/custom_table/PreparedDataTable.test.tsx`, `src/pages/custom_table/AbstractTable.test.tsx`, `src/pages/custom_table/DataTable.test.tsx`, and `src/pages/custom_table/grid/providers/inMemoryProvider.test.ts`.
- Repo validation for this slice now includes passing `npm run typecheck`, `npm run build-dev`, and targeted shared-table tests after the prepared-model and import-surface refactors.
- The representative `#/view_table` route has fresh post-port Lighthouse artifacts at `test-results/shared-table-lighthouse-post-port-2.json` and `test-results/shared-table-lighthouse-post-port-3.json`; the runtime fixes reduced post-port main-thread work from the first failed run, but blocking time still regresses materially against the recorded baseline.

## Remaining Acceptance Gaps

- The new shared seam still uses a legacy adapter bridge for existing `ConfigColumns.render` behavior; rich cells are carried through explicit `custom` cell views, but page definitions still need to move onto first-class/registered `TableCellView` contracts instead of implicit legacy renderer bridging.
- Prepared-data callers still largely converge on the `PreparedDataTable` convenience wrapper, but the dedicated legacy prepared adapter bridge has been deleted; the remaining architecture question is whether that wrapper stays as a thin shared surface or collapses further into more explicit page-owned seams.
- The representative `#/view_table` route still lacks fresh post-refactor Lighthouse evidence. The baseline regression remains open until the route is remeasured after the `tableCore` split, lazy customization dialog chunking, and lighter renderer lookup; the bottleneck is still expected to be route-wide JS/React execution, not server latency or table layout.
- The implementation definition of done still requires fixing that route-level performance regression before the shared-table port can be called complete.

## Next Command Or Slice

- Re-run representative Lighthouse on `#/view_table`, compare the new route chunk/evaluation profile against the existing artifacts, and only then decide whether the next cut belongs in toolbar/action imports, renderer bridging, or page-level command/meta loading.

## Blockers

- Inline editing requirements are still not fully audited; the new shared contract intentionally excludes generic editing, but any product surface that truly needs edits must be identified before old table infrastructure is deleted there.
- Repo-level lint remains red because of pre-existing errors in `src/pages/a2/conflict/ConflictActionsDialogButton.tsx` and `src/pages/a2/conflict/ConflictDetectStartControls.tsx`; they are unrelated to this work slice.