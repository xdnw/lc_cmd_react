# Rankings

## Scope

- [x] Classification: `route`
- [x] Status: `Evolve`
- [x] Primary routes: `/edit_ranking`, `/edit_ranking/:type`, `/view_ranking/:type`
- [x] Nav group: `Reports`
- [x] Primary actor: `everyone`
- [x] Scope: `guild + alliance`
- [x] Current frontend contract is [src/lib/apitypes.d.ts](src/lib/apitypes.d.ts#L448) plus [src/lib/apitypes.d.ts](src/lib/apitypes.d.ts#L744) and [src/lib/apitypes.d.ts](src/lib/apitypes.d.ts#L750): `RankingResult` exposes `kind`, `keyType`, `keyIds`, `valueColumns`, `sectionRanges`, `highlightedIds`, and `asOfMs`, with no second key axis in the shipped type.
- [x] Ranking endpoints already exist in [src/lib/endpoints.ts](src/lib/endpoints.ts#L1086) through [src/lib/endpoints.ts](src/lib/endpoints.ts#L1374) and already return `RankingResult` directly.
- [x] The input-side route pattern to mirror is the existing graph flow in [src/pages/graphs/edit_graph.tsx](src/pages/graphs/edit_graph.tsx#L9), [src/pages/graphs/view_graph.tsx](src/pages/graphs/view_graph.tsx#L10), and [src/utils/GraphUtil.ts](src/utils/GraphUtil.ts#L1).
- [x] The output-side surface to reuse is the existing in-memory shared-table stack in [src/pages/custom_table/InMemoryDataTable.tsx](src/pages/custom_table/InMemoryDataTable.tsx), [src/pages/custom_table/DataTable.tsx](src/pages/custom_table/DataTable.tsx#L133), and [src/pages/custom_table/TableToolbar.tsx](src/pages/custom_table/TableToolbar.tsx#L29).
- [x] Name hydration should use the existing `TABLE` endpoint in [src/lib/endpoints.ts](src/lib/endpoints.ts#L619), not a ranking-specific endpoint.
- [x] Batched table hydration already exists elsewhere and is the correct pattern to reuse from [src/pages/server/roles/index.tsx](src/pages/server/roles/index.tsx#L183).
- [x] Shared display helpers already exist in [src/components/ui/renderers.tsx](src/components/ui/renderers.tsx#L1) and related shared formatting utilities; ranking code should use those instead of defining ranking-local number formatters.
- [x] Backend references are for semantics only: `H:\Github\locutus3\docs\FRONTEND_RANKING_PORT_PLAN.md` confirms the shared result is intentionally flat and single-key today, and `H:\Github\locutus3\src\main\java\link\locutus\discord\commands\manager\v2\impl\pw\ranking\DiscordRankingAdapter.java` is a presentation adapter reference, not a parity target for the web page.
- [x] Deliver a thin ranking editor/viewer that behaves like the graph pages on input, behaves like the shared in-memory table stack on output, and does not introduce any new backend or table abstraction.

## Hard Requirements

- [x] Do not add endpoints.
- [x] Do not add fields to `RankingResult` or change [src/lib/apitypes.d.ts](src/lib/apitypes.d.ts#L448).
- [x] Do not add a ranking-specific table object, grid component, toolbar, export path, or selection system.
- [x] Do not duplicate Discord adapter behavior or port Discord-specific embed/file logic into the web UI.
- [x] Do not add frontend-only semantic filters beyond the endpoint arguments already declared in [src/lib/endpoints.ts](src/lib/endpoints.ts#L1086).
- [x] Do not combine multiple `RankingValueColumn` entries into one display string column.
- [x] Do not combine multiple key axes into one display string column.
- [x] Current shipped `RankingResult` only exposes one key axis, so the first implementation renders one key column and does not invent a second key.
- [x] If a future existing shared transport shape exposes multiple key axes without adding a ranking-local DTO, render one visible table column per key axis and never serialize a fake combined key label.
- [x] Nation and alliance rankings must inherit the same selection, copy-selection, export, sorting, and column customization behavior already owned by `InMemoryDataTable`, `TableToolbar`, and `TableRowSelection`.
- [x] Keep the page simpler than the backend Discord adapter: hydrate ids to readable labels, render the flat result in one table, and stop there.

## Existing Frontend Surfaces To Reuse Or Extend

- [x] Reuse [src/pages/graphs/edit_graph.tsx](src/pages/graphs/edit_graph.tsx#L9) as the template for endpoint picking, argument rendering, and preview-after-submit.
- [x] Reuse [src/pages/graphs/view_graph.tsx](src/pages/graphs/view_graph.tsx#L10) as the template for query-string-driven execution and a page-owned `Edit` link.
- [x] Reuse `ApiFormInputs` from [src/components/api/apiform.tsx](src/components/api/apiform.tsx#L321) for argument rendering and endpoint execution in the editor route.
- [x] Reuse `EndpointWrapper` from [src/components/api/bulkwrapper.tsx](src/components/api/bulkwrapper.tsx#L50) for the shareable view route.
- [x] Reuse `InMemoryDataTable` from [src/pages/custom_table/InMemoryDataTable.tsx](src/pages/custom_table/InMemoryDataTable.tsx) as the ranking table surface for page-owned eager rows.
- [x] Reuse `TableRowSelection` from [src/pages/custom_table/DataTable.tsx](src/pages/custom_table/DataTable.tsx#L135) for nation/alliance row selection.
- [x] Reuse `TableSourceSelectionCopy` from [src/pages/custom_table/TableToolbar.tsx](src/pages/custom_table/TableToolbar.tsx#L29) so the toolbar can copy the full ranking entity set without ranking-specific export code.
- [x] Reuse the existing nation-selection serialization pattern from [src/pages/tax_expenses/taxExpensesState.ts](src/pages/tax_expenses/taxExpensesState.ts#L453) and the alliance-selection prefix pattern from [src/pages/server/roles/index.tsx](src/pages/server/roles/index.tsx#L1636).
- [x] Reuse the route placement near the graph routes in [src/appRoutes.ts](src/appRoutes.ts#L734).
- [x] Extend the graph-style endpoint registry pattern with a ranking registry.
- [x] Extract one shared endpoint-title humanizer instead of repeating the current inline camel-case split used in [src/pages/graphs/edit_graph.tsx](src/pages/graphs/edit_graph.tsx#L18).
- [x] If registry code is shared, sort a copied `ENDPOINTS` array instead of mutating the global array in place as [src/utils/GraphUtil.ts](src/utils/GraphUtil.ts#L11) currently does.

## Final Architecture

- [x] Add `src/utils/RankingUtil.ts` with `getRankingEndpoints()` and a small shared endpoint-label helper that graph and ranking routes can both call.
- [x] Add `src/pages/rankings/edit_ranking.tsx` as the thin preview route.
- [x] Add `src/pages/rankings/view_ranking.tsx` as the canonical shareable route.
- [x] Add `src/pages/rankings/rankingHydration.ts` for the `TABLE` lookup and result parsing.
- [x] Add `src/pages/rankings/rankingTableAdapter.ts` as the pure transformation layer from `RankingResult` plus hydration lookup to in-memory table inputs.
- [x] Keep routing/orchestration code in the route files, network hydration code in `rankingHydration.ts`, and row/column shaping code in `rankingTableAdapter.ts`.
- [x] Keep `InMemoryDataTable` generic. Ranking-specific semantics stop at page-owned columns, rows, stable row ids, and page-owned actions.

## Endpoint Discovery

- [x] Filter `ENDPOINTS` to `endpoint.typeName === "RankingResult"` and cache by lowercase endpoint name, parallel to graph discovery.
- [x] Sort a copied array before reducing into the cache so discovery does not mutate the shared `ENDPOINTS` list.
- [x] Default to automatic discovery so newly-added ranking endpoints appear without page-local registry edits.
- [x] Keep any metadata overlay presentation-only. It may improve labels or grouping, but it must not become a second source of ranking semantics.
- [x] Use one shared humanizer for picker labels, page titles, and fallback column titles so graph and ranking pages do not drift.

## Route Structure

- [x] Add `/edit_ranking` and `/edit_ranking/:type` next to the graph routes in [src/appRoutes.ts](src/appRoutes.ts#L734).
- [x] Add `/view_ranking/:type` as the canonical shareable route.
- [x] Add `/view_ranking` as the same picker/fallback surface used by `/edit_ranking`, matching the current graph routing pattern in [src/appRoutes.ts](src/appRoutes.ts#L760).
- [x] Keep the routes under the same shell section as graph routes unless there is a separate product navigation decision outside this task.

## Editor Route

- [x] Mirror the structure of [src/pages/graphs/edit_graph.tsx](src/pages/graphs/edit_graph.tsx#L9): read `type` from `useParams()`, resolve the endpoint from `getRankingEndpoints()`, and fall back to a picker when the key is invalid.
- [x] Render the endpoint description directly from endpoint metadata.
- [x] Use `ApiFormInputs` to render endpoint arguments from `endpoint.endpoint.args` without adding ranking-family-specific controls.
- [x] Store the latest successful `RankingResult` plus the exact args used for that result.
- [x] Render the shared in-memory ranking table preview below the form.
- [x] Add a page-owned link or button that opens `/view_ranking/:type` with the exact last-used args. Do not reuse the generic `/view_table` share path.
- [x] Keep the editor route thin. It picks an endpoint, submits args, holds the latest successful result, and renders the shared table preview. It does not own ranking semantics.

## View Route

- [x] Mirror the structure of [src/pages/graphs/view_graph.tsx](src/pages/graphs/view_graph.tsx#L10): resolve the endpoint from params, parse query params once, filter out unknown args, and execute through `EndpointWrapper`.
- [x] Render a page-owned `Edit` action that preserves the current args when linking back to `/edit_ranking/:type`.
- [x] Render the same summary strip and in-memory table surface as the editor preview.
- [x] Make `/view_ranking/:type?...` the canonical share URL for rankings. The page must not pretend the result is a generic `TABLE` share.

## Hydration Layer

- [x] Hydrate names only when `keyType` is `NATION` or `ALLIANCE`, which are the only shipped `RankingEntityType` values in [src/lib/apitypes.d.ts](src/lib/apitypes.d.ts#L812).
- [x] Build one sorted, unique id list from `RankingResult.keyIds`.
- [x] Skip the hydration query entirely when the result is empty.
- [x] Use one `TABLE` request per entity type, never one request per row.
- [x] For nation hydration, query `TABLE` with `type: "DBNation"`, `selection_str: "1,2,3"`, and columns for `getid`, `getname`, `getalliance_id`, and `getalliancename`.
- [x] For alliance hydration, query `TABLE` with `type: "DBAlliance"`, `selection_str: "AA:1,AA:2,AA:3"`, and columns for `getid` and `getname`.
- [x] Normalize the hydration query key by sorted ids so the same id set reuses cache regardless of source order.
- [x] Parse the resulting `WebTable` once into lookup maps keyed by numeric id.
- [x] Treat hydration as optional. If it fails or returns partial data, continue rendering the ranking with deterministic fallback labels such as `Nation #12345` or `Alliance #7413`.
- [x] Do not refetch the ranking result when hydration fails.

## Ranking-To-Table Adapter

- [x] Keep the adapter pure and testable. It must not fetch, mutate React state, or know about route params.
- [x] Validate the incoming `RankingResult` before adapting it.
- [x] Reject or surface an inline invalid-payload state when any `valueColumns[i].values.length` does not match `keyIds.length`.
- [x] Reject or surface an inline invalid-payload state when `sectionRanges` are non-contiguous, overlap, or point outside the row count.
- [x] Intersect `highlightedIds` with the known row ids once and keep the highlight set keyed by stable ids, not by row indexes.
- [x] Carry stable raw ids through the prepared row model so selection and highlighting stay correct after sorting, column renaming, or hydration fallback.
- [x] Make the first visible data column the hydrated key label for the current key axis.
- [x] For nation rankings, add a separate `Alliance` column when hydration data is available.
- [x] For multi-section rankings, add one `Section` column with a humanized `RankingSectionKind` label.
- [x] For every `RankingValueColumn`, add one numeric column in backend order.
- [x] For `RankingValueKind.PRIMARY`, use the endpoint-specific title override if one exists; otherwise use a neutral numeric title derived from the endpoint name or ranking kind.
- [x] For `RankingValueKind.AMOUNT` and `RankingValueKind.PRICE_PER_UNIT`, use explicit titles such as `Amount` and `Price Per Unit` instead of positional guesses.
- [x] Map `RankingValueFormat` to existing shared display helpers and renderers. Do not hand-format ranking-local numeric strings.
- [x] Preserve backend row order as the initial table order.

## Highlighting, Selection, And Source Copy

- [x] Do not rely on `highlightedRowIndexes` for ranking highlights because `DataTable` sorts by rewriting row order in [src/pages/custom_table/DataTable.tsx](src/pages/custom_table/DataTable.tsx#L500), which makes index-based highlights drift after sorting.
- [x] Drive highlight styling from a stable highlighted-id set through `rowClassName`, keyed by the raw id carried in each row.
- [x] Enable `TableRowSelection` only for entity-backed nation/alliance rankings.
- [x] Set `getRowId` from the stable raw key id in the adapted row, not from hydrated text.
- [x] For nation rankings, serialize selected ids as the existing comma-separated nation selection string.
- [x] For alliance rankings, serialize selected ids using the existing `AA:` prefix convention.
- [x] Use `TableSourceSelectionCopy` so the toolbar can copy the full ranking entity set without custom export code.
- [x] Keep selection semantics inherited. Ranking code configures `getRowId`, `selectedIds`, `copySelection`, and `sourceSelection`; it does not replace the shared selection UI.
- [x] If a future existing transport shape exposes multiple key axes, only enable row selection when one axis maps unambiguously to the existing nation/alliance selection syntax. Do not serialize invented composite tuples.

## Summary Strip And Page Chrome

- [x] Render one lightweight summary strip above the table showing ranking kind, key type, row count, section count when greater than one, and `asOfMs` when present.
- [x] Keep `asOfMs` in page chrome only. Do not repeat it in every row.
- [x] Keep the main content as one flat table, not one table per section.
- [x] Keep ranking-specific page actions minimal: `Edit` on the view route and one page-owned share-link action when needed.

## Performance, Overhead, And Latency

- [x] Common path budget: one ranking endpoint request plus one batched hydration `TABLE` request.
- [x] Never perform per-row hydration requests.
- [x] Never rerun hydration because the user changed visible columns, sort order, or other client-only table state.
- [x] Memoize the sorted unique id list, hydration lookup map, prepared columns, prepared rows, highlighted-id set, summary data, and source-selection string.
- [x] Keep the adapter linear in row count plus value-column count plus section-count. Do not add browser-side derived aggregations.
- [x] Reuse shared renderers by reference instead of allocating ranking-local inline display lambdas per cell.
- [x] Avoid rebuilding the prepared row array when only toolbar state changes.
- [x] Keep the table flat and sortable even for large results. Pagination and virtualization remain owned by the existing table stack, not by ranking code.
- [x] Degrade cleanly on hydration failure without blocking ranking display or causing retry storms.

## Validation And Tests

- [x] Add adapter tests for single-key single-value rankings.
- [x] Add adapter tests for single-key multi-value rankings.
- [x] Add adapter tests for multi-section rankings.
- [x] Add adapter tests for highlight handling keyed by stable ids.
- [x] Add adapter tests for payload validation failures: mismatched column lengths and invalid section ranges.
- [x] Add adapter tests for partial hydration fallback.
- [x] Add route tests for invalid endpoint keys falling back to the picker.
- [x] Add route tests for `/view_ranking/:type` loading from the query string.
- [x] Add route tests for the editor preview rendering after submit.
- [x] Add interaction tests proving selection copy emits raw nation ids for nation rankings and `AA:`-prefixed ids for alliance rankings.
- [x] Add interaction tests proving multi-value rankings remain separate columns after customization and rerender.
- [x] Add interaction tests proving highlighted rows remain highlighted after resorting.

## Concrete File Plan

- [x] Add `src/utils/RankingUtil.ts` with ranking endpoint discovery and the shared endpoint-label helper.
- [x] Update `src/utils/GraphUtil.ts` to reuse the shared endpoint-label helper and avoid in-place sorting if that refactor is clean.
- [x] Add `src/pages/rankings/rankingHydration.ts` with `TABLE` query construction and lookup parsing.
- [x] Add `src/pages/rankings/rankingTableAdapter.ts` with result validation and prepared-table shaping.
- [x] Add `src/pages/rankings/edit_ranking.tsx`.
- [x] Add `src/pages/rankings/view_ranking.tsx`.
- [x] Wire the new routes in [src/appRoutes.ts](src/appRoutes.ts#L734) beside the graph routes.

## Review Corrections Applied

- [x] Removed vague parity language. The page now has one explicit job: run ranking endpoints and render the flat result through the existing table stack.
- [x] Tightened the contract boundary. The plan now says exactly what the shipped `RankingResult` exposes today and refuses frontend-invented second keys.
- [x] Made table ownership explicit. Ranking code prepares rows and columns; `InMemoryDataTable` still owns sorting, export, copy, and customization.
- [x] Made selection ownership explicit by naming `TableRowSelection` and `TableSourceSelectionCopy` directly.
- [x] Replaced soft hydration wording with exact `TABLE` query shapes and cache rules.
- [x] Added payload validation requirements so malformed ranking data fails clearly instead of being silently truncated.
- [x] Corrected highlight handling to be stable across sorting by keying highlights off ids instead of row indexes.
- [x] Replaced generic share behavior with a ranking-owned `/view_ranking/:type?...` share URL.
