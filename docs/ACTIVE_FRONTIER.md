# Active Frontier

## Workstream

- Shared table replacement evaluation and port checklist.

## Current State

- The current shared table seam is `src/pages/custom_table/PreparedDataTable.tsx` over `src/pages/custom_table/DataTable.tsx`, with toolbar/export behavior in `src/pages/custom_table/TableToolbar.tsx` and `src/pages/custom_table/TableWithExports.tsx`.
- `src/pages/custom_table/AbstractTable.tsx` also calls `DataTable` directly and currently imports the `react-data-grid` handle type, so any replacement needs to cover that path too.
- `src/pages/custom_table/DataTable.tsx` is the only place that directly depends on `react-data-grid`.
- The current `AbstractTable` path eagerly runs `createTableInfo`, sorting, and client-column overlay work into full prepared `JSONValue[][]` state before render, which is now considered part of the problem statement for large tables.
- `H:/Github/lc_stats_svelte/src/lib/grid` contains a richer custom grid, but its `.svelte` components are framework-specific while several supporting modules are plain TypeScript.
- The concrete port blockers are now identified more narrowly: the React table's arbitrary `ReactNode` cell-render contract versus the Svelte grid's serializable `GridCellView` contract, and the React placeholder system's ability to create/remove query columns versus the Svelte grid's stable bootstrap column set.
- The planning doc now resolves those blockers concretely: cells move to a serializable `TableCellModel` with a registry-keyed `custom` escape hatch, and placeholder/client column composition moves into explicit query/bootstrap state keyed by stable column ids.
- The rewrite/delete boundary is also explicit now: keyed sort/selection/export/composition behavior survives, while arbitrary `ReactNode` cell output, generic grid-wide inline editing, and prepared-array/index-based identities do not survive as shared-table contracts.
- The shared recommendation and implementation checklist now live in `docs/shared-table-port-checklist.md`.

## Remaining Acceptance Gaps

- None for the planning slice itself. Implementation has not started.

## Next Command Or Slice

- If implementation begins, port the Svelte headless types/controller/state against the new `TableCellModel` and `TableColumnComposition` contracts first, then cut the React renderer over to those contracts without building migration wrappers.

## Blockers

- Inline editing requirements are still not fully audited; the new shared contract intentionally excludes generic editing, but any product surface that truly needs edits must be identified before old grid behavior is removed there.