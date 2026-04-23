# Active Frontier

## Workstream

- Shared table replacement evaluation and port checklist.

## Current State

- The shared table runtime seam now lives on a provider/controller/renderer boundary: `src/pages/custom_table/DataTable.tsx` renders against `src/pages/custom_table/grid` through a `TableRenderModel`, not `react-data-grid`.
- `PreparedDataTable.tsx` now adapts direct `JSONValue[][] + ConfigColumns[]` callers through `createLegacyPreparedTableAdapter`, so prepared-data callers no longer depend on the old grid runtime.
- `AbstractTable.tsx` now builds metadata with `createWebTableColumnsInfo`, adapts raw `WebTable` rows through `createLegacyWebTableAdapter`, and keeps both load and defer flows on raw rows instead of `createTableInfo` state.
- Shared toolbar export/copy now reads provider/query state through `DataTableStateSnapshot` and `provider.exportRows(queryState)` instead of whole-array export.
- The headless grid slice under `src/pages/custom_table/grid` remains the non-UI source of truth for controller/state/query/provider/export/virtualization logic, still carrying temporary `Grid*` compatibility aliases internally.
- Focused validation now covers the cutover seam in `src/pages/custom_table/legacyTableAdapter.test.ts`, `src/pages/custom_table/PreparedDataTable.test.tsx`, and `src/pages/custom_table/AbstractTable.test.tsx`, and repo-level `npm run typecheck` passes.
- The pre-cutover Lighthouse baseline for the representative `#/view_table` route still lives in `docs/shared-table-port-lighthouse.md`, with the JSON artifact captured at `test-results/shared-table-lighthouse-baseline.json`.

## Remaining Acceptance Gaps

- `src/pages/custom_table/PlaceholderTableDialogButton.tsx` and `table_util.createTableInfo()` still use the old eager prepared-array path for placeholder dialog preview/discovery flows.
- The new shared seam still uses a legacy adapter bridge for existing `ConfigColumns.render` behavior; rich cells are carried through explicit `custom` cell views, but page definitions still need to move onto first-class/registered `TableCellView` contracts instead of implicit legacy renderer bridging.
- The current headless folder still carries `Grid*` compatibility naming internally; collapse that compatibility layer now that the shared renderer and callers are on the table-model boundary.
- `react-data-grid` is no longer used from `src`, but package/dependency cleanup and any lockfile update were not done in this slice.
- The implementation definition of done still requires post-port Lighthouse validation on the representative table surface, plus fixes for any materially relevant regressions against the recorded baseline.

## Next Command Or Slice

- Remove the remaining placeholder-dialog prepared-row path (`PlaceholderTableDialogButton.tsx` / `createTableInfo()`), collapse the internal `Grid*` compatibility naming, then run the post-port Lighthouse validation and address measured regressions.

## Blockers

- Inline editing requirements are still not fully audited; the new shared contract intentionally excludes generic editing, but any product surface that truly needs edits must be identified before old table infrastructure is deleted there.
- Repo-level lint remains red because of pre-existing errors in `src/pages/a2/conflict/ConflictActionsDialogButton.tsx` and `src/pages/a2/conflict/ConflictDetectStartControls.tsx`; they are unrelated to this work slice.