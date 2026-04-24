# Active Frontier

## Workstream

- Shared table replacement evaluation and port checklist.

## Current State

- The shared table runtime seam now lives on a provider/controller/renderer boundary: `src/pages/custom_table/DataTable.tsx` renders against `src/pages/custom_table/grid` through a `TableRenderModel`, not `react-data-grid`.
- `DataTable.tsx` now keeps `react-virtuoso` component identities stable across rerenders, limits provider page queries to semantic page-state changes, separates export/snapshot selection state from viewport row queries, and keeps the initial loading shell distinct from later query refreshes so selection clicks and viewport updates do not tear down the table.
- `AbstractTable.tsx` no longer mirrors non-owned dynamic props like row selection and callback props into local React state, and `useIdSelection()` now returns a memoized helper object. Fresh `#/conflicts` loads no longer hit the previous maximum-update-depth rerender storm.
- `PreparedDataTable.tsx` now builds direct `JSONValue[][] + ConfigColumns[]` callers through `createPreparedTableModel` and the shared `tableRenderModelFactory`, so the prepared-data path no longer depends on `createLegacyPreparedTableAdapter`.
- Shared table wrappers now take row identity as an explicit `getRowId` input separate from `rowSelection`, so checkbox-only selection state changes no longer rebuild the prepared/web-table model provider and momentarily drop the table back to its loading shell.
- `AbstractTable` load-mode queries now opt out of automatic window-focus and remount refetching, so alt-tab or focus return no longer re-enter the shared-table suspense fallback unless the table query was explicitly invalidated.
- `DataTable` now keys provider page queries with a dedicated internal serializer that includes viewport and page state, instead of reusing the route-persistence serializer that intentionally drops those transient fields; virtualized range changes no longer leave rows stuck on `Loading...`.
- `DataTable` now also normalizes `react-virtuoso`'s inclusive `endIndex` to the provider's exclusive viewport window and seeds the initial viewport with the same convention, so the trailing visible row no longer renders a permanent `Loading...` placeholder.
- `DataTable` now treats provider page rows as changed when their cell payload changes, not just when row ids change, so column customization/provider refreshes that keep the same visible ids no longer leave stale cells on screen until the next scroll-driven viewport update.
- `DataTable` now renders fully loaded small result sets inline instead of forcing them through the `70vh` virtualized shell.
- `DataTable` now opens cell inspection dialogs with each cell model's `inspectText`/copy/export text instead of the rendered display label, so compact display formats like truncation or SI notation no longer hide the full underlying value when a user clicks a cell.
- `DataTable` now keeps virtualized table scroll geometry fixed and index-owned, buffers provider viewport requests, and stores loaded provider rows in a sparse absolute-index cache. Fast scrollbar drags no longer depend on one current provider page matching Virtuoso's visible range exactly, and row-id keying has been removed from the Virtuoso boundary because measurements should follow scroll slots, not async row payload swaps.
- `temporaryConflicts.tsx` and `TemporaryConflictActionsDialogButton.tsx` no longer rebuild the temporary-conflicts column definitions on every selection change just to thread selected IDs into the dialog; the dialog reads the current selection lazily when it opens.
- `AbstractTable.tsx` now builds metadata with `createWebTableColumnsInfo`, adapts raw `WebTable` rows through `createLegacyWebTableAdapter`, and keeps both load and defer flows on raw rows instead of `createTableInfo` state.
- `PlaceholderTableDialogButton.tsx` now renders preview tables through the same raw `WebTable -> useLoadedWebTableModel -> DataTable` seam, so `table_util.createTableInfo()` has been deleted.
- Shared toolbar export/copy now reads provider/query state through `DataTableStateSnapshot` and `provider.exportRows(queryState)` instead of whole-array export.
- The `#/view_table` route no longer pulls the heavy table utility module into its initial path for URL parsing and shared table state: lightweight `tableCore` helpers now own that path, the column-customization dialog lazy-loads, and renderer enum lookup reads `COMMANDS` data instead of the full `Command` runtime.
- The headless table slice under `src/pages/custom_table/grid` is now consistently `Table*`-named internally; the temporary `Grid*` compatibility aliases have been removed.
- `react-data-grid` has been removed from package metadata and the lockfile.
- Focused validation now covers the cutover seam in `src/pages/custom_table/legacyTableAdapter.test.ts`, `src/pages/custom_table/PreparedDataTable.test.tsx`, `src/pages/custom_table/AbstractTable.test.tsx`, `src/pages/custom_table/DataTable.test.tsx`, and `src/pages/custom_table/grid/providers/inMemoryProvider.test.ts`.
- `DataTable.test.tsx` now explicitly covers the user-facing runtime regressions from this slice: selection changes do not requery page rows, and follow-up queries keep the table mounted instead of falling back to the initial loading shell.
- `DataTable.test.tsx` now also covers the cell inspect-text regression, buffered viewport requests, and fixed index-owned virtual row geometry at the Virtuoso boundary.
- Repo validation for this slice now includes passing `npm run typecheck`, `npm run build-dev`, and targeted shared-table tests after the prepared-model and import-surface refactors.
- The representative `#/view_table` route now also has fresh post-fix Lighthouse artifacts at `test-results/shared-table-lighthouse-post-port-4.json` and `test-results/shared-table-lighthouse-post-port-5.json`; the latest rerun (`post-port-5`) improved blocking time back down to `1.01 s`, which is far below the catastrophic 5 s run reported during ad hoc use and slightly better than the previous best post-port rerun, though still materially behind baseline.

## Remaining Acceptance Gaps

- The new shared seam still uses a legacy adapter bridge for existing `ConfigColumns.render` behavior; rich cells are carried through explicit `custom` cell views, but page definitions still need to move onto first-class/registered `TableCellView` contracts instead of implicit legacy renderer bridging.
- Prepared-data callers still largely converge on the `PreparedDataTable` convenience wrapper, but the dedicated legacy prepared adapter bridge has been deleted; the remaining architecture question is whether that wrapper stays as a thin shared surface or collapses further into more explicit page-owned seams.
- The representative `#/view_table` route still regresses after the latest runtime fixes, but the newest rerun (`shared-table-lighthouse-post-port-5.json`) lands at `Performance 27` and `TBT 1.01 s`, which is better than the earlier post-port reruns and far below the catastrophic ad hoc run, while still materially behind the recorded baseline (`50 ms`). The remaining bottleneck is still expected to be route-wide JS/React execution, not server latency or table layout.
- The implementation definition of done still requires fixing that route-level performance regression before the shared-table port can be called complete.

## Next Command Or Slice

- Inspect the latest Lighthouse trace from `shared-table-lighthouse-post-port-5.json` against baseline and target the remaining route-wide execution cost, starting with page bootstrap and renderer/runtime imports that still load before the first table paint.

## Blockers

- Inline editing requirements are still not fully audited; the new shared contract intentionally excludes generic editing, but any product surface that truly needs edits must be identified before old table infrastructure is deleted there.
- Repo-level lint remains red because of pre-existing errors in `src/pages/a2/conflict/ConflictActionsDialogButton.tsx` and `src/pages/a2/conflict/ConflictDetectStartControls.tsx`; they are unrelated to this work slice.
