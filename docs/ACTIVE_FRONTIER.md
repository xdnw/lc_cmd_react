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
- The first headless implementation slice now exists under `src/pages/custom_table/grid`: non-UI controller/state/query/render/provider/export/virtualization modules were copied from the Svelte grid, adapted to local imports, and moved onto a `TableCellModel`-based contract while preserving `Grid*` compatibility aliases for the current port stage.
- That slice is validated by focused vitest coverage in `src/pages/custom_table/grid/*.test.ts` and `src/pages/custom_table/grid/providers/inMemoryProvider.test.ts`, and the repo-level `npm run typecheck` passes with it in place.
- A pre-cutover Lighthouse baseline for the representative `#/view_table` route now lives in `docs/shared-table-port-lighthouse.md`, with the JSON artifact captured at `test-results/shared-table-lighthouse-baseline.json`.

## Remaining Acceptance Gaps

- The React renderer and shared-table entry points still run on the old prepared-row + `react-data-grid` boundary; nothing in `PreparedDataTable.tsx`, `DataTable.tsx`, `TableToolbar.tsx`, or `AbstractTable.tsx` consumes the new headless core yet.
- The current headless folder still carries `Grid*` compatibility naming internally; the remaining work is to wire the renderer and shared callers onto the table-model boundary, then collapse the compatibility layer once the old grid path is gone.
- The implementation definition of done still requires post-port Lighthouse validation on the same representative table surface, plus fixes for any materially relevant table latency regressions against the recorded baseline.

## Next Command Or Slice

- Introduce a React-owned shared table renderer/controller seam that consumes `src/pages/custom_table/grid` bootstrap/query/provider state, then cut `PreparedDataTable.tsx` and `DataTable.tsx` over to that seam without preserving the eager prepared-array contract.

## Blockers

- Inline editing requirements are still not fully audited; the new shared contract intentionally excludes generic editing, but any product surface that truly needs edits must be identified before old grid behavior is removed there.
- Repo-level lint remains red because of pre-existing errors in `src/pages/a2/conflict/ConflictActionsDialogButton.tsx` and `src/pages/a2/conflict/ConflictDetectStartControls.tsx`; they are unrelated to this work slice.