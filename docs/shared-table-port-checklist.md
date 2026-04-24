# Shared Table Port Checklist

## Recommendation

Yes. Given the added goal of removing the upfront prepared-row pipeline, the right move is a larger pivot than the first draft assumed.

Do not just replace `react-data-grid` under the current prepared-data contract. That would preserve one of the main latency sources for large tables.

Instead, treat the Svelte grid as a source for a provider-driven table architecture and React-native renderer:

- Replace the eager `WebTable -> createTableInfo -> JSONValue[][] + ConfigColumns[]` preparation path as the long-term table boundary.
- Keep `src/pages/custom_table/TableToolbar.tsx` and `src/pages/custom_table/TableWithExports.tsx` only if their concepts survive the final architecture.
- Do not optimize for keeping the old path alive during the rewrite if that creates migration-only wrappers or dual-state code.
- Replace the `react-data-grid` implementation inside `src/pages/custom_table/DataTable.tsx` with a React-native renderer and React-owned state wiring.
- Account for `src/pages/custom_table/AbstractTable.tsx`, which also calls `DataTable` directly and currently depends on the `react-data-grid` handle type.

That larger pivot makes more of the Svelte grid directly relevant than a shallow renderer swap would:

- The Svelte grid's durable value is in its TypeScript controller/state/provider/query/export/virtualization modules.
- The current React path eagerly sorts rows, applies client-column overlays row-by-row, and stores full prepared `JSONValue[][]` state before render.
- A provider/query-state pivot lets this repo port the Svelte grid's headless contract more directly instead of only borrowing ideas.
- The Svelte UI layer (`DataGrid.svelte`, `GridHeader.svelte`, `GridBody.svelte`, `GridCell.svelte`) is still framework-specific and would still need a rewrite.

## Default Stance

- Prefer a clean cutover over a long migration.
- Do not add compatibility wrappers whose only purpose is to let old and new table stacks coexist.
- Keep only code that still makes sense after the rewrite lands.
- If a shared concept from the old table survives, re-express it in the new provider/cell-view model instead of adapting the new model back into prepared arrays.

## What The Larger Pivot Unlocks

If the repo moves away from prepared rows as a first-class contract, more of the Svelte grid becomes a realistic port target:

- `types.ts` for bootstrap/query/page/export contracts.
- `state.ts`, `controller.ts`, and `selection.ts` for table state ownership.
- `queryState.ts` and `renderState.ts` patterns for stable equality and rerender control.
- `providers/inMemoryProvider.ts` as a bridge for existing in-memory row sources.
- `export.ts` as the basis for provider-backed export instead of whole-table array export.
- Parts of `virtualization.ts` if React-native virtualization primitives still need custom range logic.

What still should not be ported directly:

- `DataGrid.svelte`, `GridBody.svelte`, `GridCell.svelte`, `GridHeader.svelte`, `GridFooter.svelte`, and other `.svelte` UI components.

## 1:1 Port Gap Analysis

These are the actual gaps between the current React table code and a direct port of the Svelte grid internals.

### Addable Gaps

These are missing pieces, but they are not fundamental incompatibilities. They can be added to both sites without harming the core provider-driven design if they are kept out of the hot path.

- Column metadata breadth.
	The React table's `ConfigColumns` supports things the Svelte `GridColumnDefinition` does not currently model directly, including pixel widths, header/cell class hooks, `hideOnMobile`, and some drag/edit/export flags. That is a type-surface gap, not a core incompatibility.

- Toolbar action injection.
	The React table layer carries repo-specific actions such as source-selection copy, selected-row copy, share links, Google Sheets actions, and error affordances. The Svelte toolbar currently only models export and column management. This is addable via toolbar slots, action registries, or explicit optional callbacks.

- Selected-row copy semantics.
	The React `rowSelection.copySelection` contract supports custom serialization of selected ids. The Svelte grid has row selection state, but not this repo-specific copy hook. That is straightforward to add at the controller/toolbar layer.

- Dynamic placeholder-column composition UI.
	The React table toolbar lets users add, remove, reorder, and retitle placeholder expressions directly from the column dialog. The Svelte column manager only toggles and reorders already-known columns. This is a real missing feature, but it can be added if column composition is treated as an explicit rebootstrap operation rather than hacked into visible-column state.

- Imperative handle and table chrome affordances.
	The current React `AbstractTable` path uses a grid handle and some DOM-oriented affordances for error highlighting and similar page-level behavior. That can be replaced with a repo-owned table handle or deleted if it is not worth carrying forward.

- Optional edit support.
	The Svelte grid internals are read-oriented today. If this repo still needs inline editing in some table surfaces, that is an extension point, not a reason the internals cannot be ported.

### Genuine Incompatibilities

These are not just missing fields or buttons. A clean 1:1 internal port is blocked until these are resolved at the contract level.

- Cell rendering contract.
	The Svelte grid internals are built around a closed, serializable `GridCellView` union. The current React table allows `ObjectColumnRender.display` to return arbitrary `ReactNode`, including component trees like sanitized HTML, charts, color widgets, and transaction-note badges. As long as the React side keeps arbitrary framework-node renderers as the table's core cell contract, the Svelte internals cannot be ported 1:1.

- Fixed bootstrap column set versus mutable column universe.
	The Svelte controller/state model assumes a known set of column keys from bootstrap, then manages visibility/order/filter/sort over that stable set. The current React table does more than reorder known columns: placeholder customization can create and remove columns, remap sort indexes, and change the effective query column set. That is not a small gap. It means the shared headless contract must decide whether column composition is part of bootstrap/query definition or merely view customization.

## Resolved Contract Decisions

These are the concrete replacement contracts that resolve the two real blockers above.

### Replacement Cell Contract

Use a closed serializable cell model as the shared table contract. The table state owns cell semantics, not framework nodes.

```ts
type TableCellScalar = string | number | boolean | null;

type TableCellView =
	| { kind: "empty" }
	| { kind: "text"; text: string; tone?: "default" | "muted" | "danger"; monospace?: boolean }
	| { kind: "number"; value: number; text?: string; tone?: "default" | "muted" | "danger" }
	| { kind: "boolean"; value: boolean; trueLabel?: string; falseLabel?: string }
	| { kind: "badge"; text: string; tone?: "default" | "success" | "warning" | "danger" }
	| { kind: "link"; text: string; href: string; external?: boolean }
	| { kind: "html"; html: string }
	| { kind: "stack"; items: TableCellView[] }
	| { kind: "custom"; rendererKey: string; props: Record<string, JSONValue> };

type TableCellModel = {
	view: TableCellView;
	sortValue?: TableCellScalar;
	filterText?: string;
	exportText?: string;
	inspectText?: string;
	copyText?: string;
	align?: "start" | "center" | "end";
};
```

- Every shared-table column definition must produce `TableCellModel`, not `ReactNode`.
- `html` carries sanitized HTML strings only. The shared contract must never carry JSX trees or framework instances.
- `custom` is the only escape hatch for rich React-specific cells. It is still data, not code: a stable `rendererKey` plus JSON props, resolved by a renderer registry at the React UI layer.
- Sort, filter, export, inspect, and copy text must come from explicit fields on the cell model. The new renderer must not scrape DOM text or infer export text from whatever React happened to render.
- The shared table stays read-oriented by default. Generic inline editing is not part of this contract. If a real caller still needs editing after audit, add a separate edit lane on specific columns later, with explicit parse/commit hooks, instead of carrying forward whole-table `onRowsChange` semantics.

This keeps the headless controller portable while still allowing the repo to preserve special cells such as charts, badges, and widgets through a named renderer registry rather than arbitrary callback output.

### Replacement Column-Composition Contract

Separate query-defining column composition from renderer-owned view state. The mutable column universe lives above the renderer, not inside `ConfigColumns[]` reorder state.

```ts
type TableColumnKey = string; // "ph:<normalized expression>" or "client:<id>"

type PlaceholderColumnSpec = {
	kind: "placeholder";
	columnKey: `ph:${string}`;
	expression: string;
	titleOverride?: string | null;
};

type ClientColumnSpec = {
	kind: "client";
	columnKey: `client:${string}`;
	clientColumnId: string;
};

type TableColumnSpec = PlaceholderColumnSpec | ClientColumnSpec;

type TableColumnComposition = {
	columns: TableColumnSpec[];
};

type TableViewState = {
	sort: Array<{ columnKey: TableColumnKey; dir: "asc" | "desc" }>;
	order?: TableColumnKey[];
	hidden?: TableColumnKey[];
	widths?: Record<TableColumnKey, number>;
};
```

- `TableColumnComposition` is query/bootstrap state. It is the source of truth for which logical columns exist.
- Placeholder columns remain uniquely identified by normalized expression, matching the current map-based behavior. Editing a placeholder expression creates a different `columnKey`; retitling it does not.
- Adding or removing a placeholder column is a composition change. That triggers bootstrap/query refresh and may legitimately drop sort state for removed keys.
- Reorder, hide/show, and resize are renderer view-state changes only. They must not mutate the provider query or invent new columns.
- Client columns remain page-owned definitions with stable ids. The shared composer may reorder or hide them, but it does not create them.
- The toolbar composer edits `TableColumnComposition`, not the rendered column definitions. The provider/bootstrap layer then resolves that composition into concrete column definitions that each produce `TableCellModel`.

This makes placeholder composition an explicit query concern instead of an in-place mutation of already-prepared visible columns.

## Current Status

The shared-table port is functionally complete.

Before moving on, nothing remains as a port-completion blocker for this workstream.

- The last blocking regression was route-level `#/view_table` main-thread time. The fresh rerun at `test-results/shared-table-lighthouse-post-port-6.json` restores the route to `Performance 55` with `TBT 40 ms`, which matches or slightly beats the recorded baseline on blocking time.
- `PreparedDataTable` and `preparedTableModel` are gone. Page-owned eager local-row callers now enter the shared table through `InMemoryDataTable`, which names the final in-memory boundary directly instead of preserving the prepared-array migration term.
- Page-owned rich-cell callers in rankings, records, settings validation, tax expenses, temporary conflicts, and the conflicts action overlay now use first-class `TableCellView` data via `ConfigColumns.cell` / `ClientColumnOverlay.cell` plus explicit custom renderer registries.
- Backend-driven and generic renderer inputs now normalize immediately into `cell` factories plus per-column custom renderer registries via `legacyRendererNormalization.ts`; production shared-table column contracts no longer carry `ConfigColumns.render`, and `tableRenderModelFactory` no longer keeps the old legacy-render fallback path alive.
- The old inline-editing audit is no longer a blocker: there are no live shared-table callers using `onRowsChange` or `editable: true` today.

Historical note: many unchecked items below were design prompts during the port, not current acceptance blockers. Use `docs/ACTIVE_FRONTIER.md` for the live finish line.

### Rewrite Versus Delete Decisions

The current React table behaviors should split as follows.

Behaviors to rewrite onto the new contracts:

- Default text, number, boolean, and inspectable string cells rewrite to `TableCellModel` plus renderer-owned inspect/copy UI.
- Sanitized HTML cells rewrite to `view.kind = "html"` with explicit export and inspect text.
- Rich badge, link, chart, color, and widget cells rewrite either to first-class view kinds or to `view.kind = "custom"` with registered renderer keys and JSON props.
- Sorting rewrites to keyed sort state over `columnKey`, not numeric prepared-array indexes.
- Column reorder, column visibility, width persistence, `hideOnMobile`, and the mobile hidden-column fallback rewrite to renderer/controller view state keyed by `columnKey`.
- Placeholder add/remove/retitle rewrites to `TableColumnComposition` edits followed by bootstrap/query refresh, not in-place `ConfigColumns[]` surgery.
- Row highlighting, row numbering, row selection, shift-range selection, and `rowSelection.onVisibleIdsChange` rewrite to controller state over stable row ids.
- CSV/TSV export, source-selection copy, selected-row copy, share links, and Google Sheets actions stay as shared or injected toolbar actions, but they must read from provider/query state and explicit export text rather than full prepared arrays.
- Any imperative page affordance that still matters rewrites behind a repo-owned table handle, not `react-data-grid` types or DOM reach-through.

Behaviors to delete from the shared table contract:

- Delete arbitrary `ReactNode` return values as table-native cell data. Rich cells survive only through serializable view data and registered renderer keys.
- Delete the generic `columnRenderers` string-or-function override map as a core boundary. Column definitions or renderer registries should own renderer choice directly.
- Delete generic inline editing via `renderTextEditor`, `editable`, and whole-table `onRowsChange` from the first replacement contract. If a real audited surface still needs editing, add a separate mutation interface later instead of keeping grid-native editing everywhere.
- Delete prepared-array and numeric-index identities from the shared boundary, including `JSONValue[][]` as the long-term table input, numeric sort indexes, and `visibleColumns: number[]` bookkeeping.
- Delete direct `DataGridHandle` and DOM-shape dependencies such as query-selecting internal cells to apply highlight classes.
- Delete any migration-only adapter that translates the new cell/composition contracts back into eager prepared rows just to keep the old stack alive.

### Likely Addable If Standardized On Both Sites

These are larger than one-off tweaks, but they still look like shared-contract extensions rather than hard blockers.

- Sort identity by column key instead of prepared-array index.
	The React table still carries index-based sort state in places; the Svelte grid is key-based. Converging on keyed sort state should be a cleanup win, not a problem.

- Provider-backed export instead of prepared-array export.
	The Svelte provider contract already has `exportRows`. The React table currently exports from full prepared arrays. Moving both sites to provider-backed export is a contract change, but it aligns with the target architecture.

- Richer row identity requirements.
	The Svelte grid expects row ids for selection and expansion. Some current React table sources are still mostly positional arrays. That is a source-shaping problem, not a deep incompatibility, as long as each table can define stable ids where the features require them.

## Checklist

### 1. Decide the clean-break replacement shape

- [x] Confirm the long-term implementation boundary: move from prepared arrays to a provider/query-state table model, not just a new renderer over `JSONValue[][]`.
- [x] Decide what the final shared React table entry point is and delete the idea of migration-only wrappers. (`DataTable` is the provider/controller/renderer seam; `AbstractTableWithButtons` is the raw `WebTable` fetch/share/customization wrapper; eager local-row callers now use the final `InMemoryDataTable` seam.)
- [x] Decide whether `AbstractTableWithButtons` still exists after the rewrite or whether its responsibilities are folded into the new shared table surface. (It survives as the page-level fetch/share/customization wrapper over the shared seam.)
- [x] Reject a direct Svelte component port up front and document that the port target is the grid's headless logic, not its `.svelte` files.
- [x] Decide on the new raw-row contract: row objects, row ids, cell accessors, sort/filter accessors, and export accessors.
- [x] Decide whether to base row virtualization on `react-virtuoso` (preferred first path in this repo) instead of porting the Svelte DOM-measurement implementation verbatim.

### 2. Resolve the genuine incompatibilities first

- [x] Choose the new shared cell contract: strict `GridCellView`-style data, or a deliberately limited escape hatch for framework-specific cells.
- [x] Choose how dynamic placeholder-column composition works in the new system: part of query/bootstrap definition, or removed from the shared table surface.
- [x] Decide whether arbitrary ReactNode cell renderers are forbidden, translated into cell views, or isolated behind an explicit non-portable extension point.

### 3. Extend the shared contract only where the gaps are genuinely addable

- [ ] Enumerate every behavior currently owned by `PreparedDataTable`, `DataTable`, `TableToolbar`, and `TableWithExports`.
- [ ] Enumerate the extra `AbstractTableWithButtons` behaviors that depend on the current grid handle or DOM shape, including table refs and error/highlight affordances.
- [ ] Treat the following as must-preserve unless explicitly dropped: sorting, column reorder, column visibility/customization, row highlighting, row selection, shift-range selection, visible-row callbacks, source-selection copy, selected-row copy, CSV/TSV export, fill-available-height layout, mobile hidden-column fallback, and cell inspection/copy.
- [x] Audit whether any real callers still rely on cell editing or `onRowsChange`; do not remove edit support based only on the fact that many current columns set `editable: false`. (No live shared-table caller uses either today.)
- [x] Measure or at least identify the largest eager work in the current path: `createTableInfo`, `sortData`, `applyClientColumns`, ranking/table adapters, and any page-local `rows.map(...)` preparation that runs before render. (The remaining route cost was verified to be route-wide JS/React execution and import surface, not table layout or provider query churn.)
- [ ] Decide which addable gaps should become first-class shared features: broader column metadata, toolbar action injection, selected-row copy, placeholder composition, and any needed table handle API.

### 4. Define the provider-driven React table contract

- [x] Introduce a React-owned table contract equivalent in spirit to the Svelte grid's bootstrap/query/export model.
- [x] Split table data into `bootstrap` metadata and `query` results so pages no longer have to materialize every visible cell up front.
- [x] Decide how selection, visible-row callbacks, and export operate when the table only has a visible slice instead of a fully prepared array.
- [x] Decide whether copy/export of all filtered rows requires provider support beyond the currently rendered viewport.
- [x] Decide how placeholder-driven column composition updates bootstrap/query state without reintroducing prepared-array bookkeeping.

### 5. Extract the portable logic from the Svelte grid

- [x] Port or adapt the framework-agnostic modules first: `types.ts`, `state.ts`, `controller.ts`, `selection.ts`, `queryState.ts`, `renderState.ts`, and the parts of `virtualization.ts` the React renderer actually needs.
- [x] Do not port `DataGrid.svelte`, `GridBody.svelte`, `GridCell.svelte`, `GridHeader.svelte`, or `GridFooter.svelte` line-for-line.
- [x] Port or adapt `providers/inMemoryProvider.ts` as the first bridge for existing client-side row sources.
- [x] Port or adapt `export.ts` if export should move to provider-backed row access instead of whole-array export.
- [x] Port only the internals that still make sense after the React-specific gap decisions above are settled.

### 6. Define the React-native renderer contract

- [x] Create a renderer-level interface that clearly separates column metadata, visible row data, selection state, and toolbar/export state.
- [x] If any imperative table ref behavior still matters, replace `DataGridHandle` with a repo-owned handle interface before removing `react-data-grid`.
- [x] Map existing `ConfigColumns` behavior into that interface where possible, then decide what survives versus what should be replaced by provider-native column definitions. (The remaining rich-cell bridge is explicit compatibility code, not implicit renderer-native behavior.)
- [x] Decide whether the new renderer uses semantic table markup, CSS grid, or a hybrid layout. (The renderer uses semantic table markup inside the Virtuoso virtualization shell.)
- [x] Make row identity explicit; do not let row selection depend on array position when stable ids are available.
- [x] Replace `renderTableCellValue` with either a provider-native cell-view contract or a thin compatibility layer that can lazily derive the same result.

### 7. Do the cutover in final-shape code, not migration scaffolding

- [x] Move sorting, filters, pagination/viewport, visible-column order, and selection state into React-owned controller state that does not depend on `react-data-grid` callback shapes.
- [x] Preserve only user-facing behavior that survives the new design; do not preserve old internal state shapes for their own sake.
- [x] Preserve the current `rowSelection.onVisibleIdsChange` behavior when filtering/sorting/virtualization changes the visible slice.
- [x] Replace array-based export/copy actions with provider-backed export/copy where necessary.
- [x] Treat mobile column collapsing as a renderer concern, not page logic.

### 8. Scope the first implementation slice tightly

- [ ] Decide whether to replace the whole shared table stack in one branch-scale change or to first port the internals in isolation and then switch callers in one final cutover commit range.
- [ ] Pick one or two representative heavy table surfaces only as design references, not as permanent pilot/legacy forks.
- [ ] Prefer the first cutover target to be a surface where provider-backed sorting/filtering/virtualization removes obvious eager work.

### 9. Cover the migration with focused tests

- [ ] Keep only the old tests that still describe desired end-state behavior; delete tests that only lock in the prepared-data implementation shape.
- [x] Add controller/provider tests around query-state transitions, row selection, visible-row reporting, and export semantics.
- [ ] Add renderer-level tests for column reorder, selection toggling, shift-range selection, highlighted rows, mobile hidden-column rendering, and toolbar-driven customization. (This slice added focused `DataTable` interaction coverage for initial loading state, equivalent snapshot stability, selection changes without page refetch, keeping the table mounted during follow-up queries, header sort toggling, and row selection, but the broader renderer matrix remains open.)
- [x] Opportunistically migrate page-owned rich-cell callers off `ConfigColumns.render` onto first-class cell models where the page owns the UI semantics.
- [x] Add at least one integration test proving a real page still supports selected-row copy and stable highlighting after reorder.
- [x] If virtualization is introduced or changed, add deterministic unit tests for the windowing math instead of relying only on browser behavior.
- [x] Run Lighthouse against a representative table surface before the cutover to capture a baseline, then rerun it on the finished implementation and fix any materially relevant table-driven latency regressions before calling the port done. (Baseline: `docs/shared-table-port-lighthouse.md`; latest rerun: `test-results/shared-table-lighthouse-post-port-6.json`, which restores `Performance 55` and `TBT 40 ms`.)
	Latest structural cuts split the Google Sheets action and `CommandDialogForm` behind lazy boundaries as well, so the representative route is back in the baseline blocking-time range.

### 10. Remove the old dependency only after parity is real

- [x] Remove `react-data-grid` only after all `DataTable` callers run through the new renderer without fallback.
- [x] Remove `PreparedDataTable`, `createTableInfo`, and other prepared-row infrastructure if they no longer match the final architecture. (`createTableInfo()` is deleted, and the old `PreparedDataTable` / `preparedTableModel` names are gone; eager local-row callers now use the final `InMemoryDataTable` seam.)
- [ ] Re-run shared-table tests plus repo lint/typecheck before deleting compatibility code. (Focused shared-table tests, `npm run typecheck`, and `npm run build-dev` now pass for this slice; repo lint is still blocked by unrelated conflict-page errors.)
- [ ] Do not leave dual-path adapters or temporary flags behind.

## Gaps And Improvements Addressed In This Plan

These were the main underspecified parts of the original idea, and they need to stay explicit during implementation:

- The phrase "copy that over" hides a rewrite. The Svelte UI layer is not portable as-is; only the headless modules are realistic port candidates.
- A shallow renderer swap would leave the eager prepared-row pipeline in place. If large-table latency is the problem, that is the wrong boundary.
- The current React table owns more than rendering. Any plan that only talks about rows and columns is incomplete unless it also accounts for toolbar export/copy, placeholder composition, and page-level selection hooks.
- `PreparedDataTable` is not the only consumer boundary. `AbstractTableWithButtons` currently imports `DataTable` and `DataGridHandle` directly, so the migration must either absorb that path into the shared seam or give it a replacement imperative contract.
- The Svelte grid has a broader query/provider model than the current React table uses today, but once prepared rows are no longer the target contract that broader model becomes much more directly applicable.
- The Svelte grid also has features the React table does not currently depend on, such as provider-managed paging/filtering summaries and detail rows. Treat those as optional follow-up work, not required parity for the first replacement.
- Manual virtualization and DOM measurement should not be the default first port. This repo already uses `react-virtuoso`, so start with the simpler React-native option unless a concrete table requirement rules it out.
- Editing support is currently ambiguous. The first slice can be read-only, but the audit step must explicitly confirm whether any important flows still depend on inline cell edits before the old grid is removed.
- The biggest hard blocker to a true 1:1 internal port is the cell contract. As long as this repo wants arbitrary React component renderers as table-native cells, the Svelte grid's serializable cell-view model will not port cleanly.

## Suggested First Slice

- [ ] Decide the new cell contract and the new column-composition contract first.
- [ ] Port the Svelte headless internals that match those decisions into React.
- [ ] Build the React UI layer directly against that final contract.
- [ ] Switch the shared table callers over in a clean cutover.
- [ ] Delete the prepared-data path instead of preserving it behind adapters.