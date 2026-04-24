# Active Frontier

## Workstream

- Blitz planner frontend workflow cleanup.

## Current State

- `/war/blitz` starts with attacker and defender `ArgInput` nation selectors and
  a single `Build tables` action inside a collapsible Stage 1 section. Building
  tables collapses that section, but it remains user-expandable.
- `Build tables` populates the initial attacker/defender tables through the
  generic `table` endpoint. If `Include existing wars` is enabled, it also calls
  the active-war endpoint and overlays those wars onto the same tables.
- `blitzplan` is only called after tables exist, through `Run planner`.
- Attackers and Defenders are the only primary result surfaces and render
  side-by-side as `InMemoryDataTable` instances.
- Planner assignments, existing-war counts, selected-row manual declarations,
  bulk overrides, and trace state all operate on those same two tables from one
  post-build control surface.
- The row matcher is now a `Set<DBNation>` `ArgInput` and resolves selected ids
  through the shared `table` endpoint before checking table row checkboxes.
- Row details are context-only: active wars, planner/manual assignments, and
  removing an assigned manual war. Draft edit controls live in the single
  top-level post-build control set.
- Shared table row details are controlled by the page, so the blitz page can
  expand/collapse all rows without duplicating table state, and expanded tables
  keep the same virtual viewport behavior.
- Trace capture is opt-in after tables exist; trace navigation appears only
  after the planner returns trace frames.
- Warnings/diagnostics render only when non-empty. `Copy TSV` renders only when
  assigned wars exist.
- Removed redundant titles, obsolete prototype/war-finder links, idle lookup
  status, `Assignments 0`, preview/run split wording, and the disabled
  `Keep planner assignment` control.

## Remaining Acceptance Gaps

- None for this cleanup pass.

## Known Limits

- Initial existing-war bootstrap is limited by the active-war table columns:
  war id, attacker, defender, type, status, and turns left. Resistance/map state
  is still richer after a planner response.
- Stochastic sample count, seed, and current-turn override are not exposed as UI
  knobs.

## Last Verified Commands

- `npm run typecheck`
- `npm test -- src/pages/war/blitz/blitzState.test.ts src/pages/custom_table/DataTable.test.tsx src/appRoutes.test.ts`

## Blockers

- Full repo lint remains a non-green verification command because of the
  existing repo-wide strict no-inline-handler/perf lint profile and unrelated
  lint failures documented in earlier frontiers.
