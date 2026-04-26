# Active Frontier

## Workstream

- Blitz planner frontend workflow cleanup.

## Current State

- `/war/blitz` starts with attacker and defender `ArgInput` nation selectors,
  an `Include existing wars` bootstrap toggle, and a single `Build tables`
  action inside a collapsible Stage 1 section. Building tables collapses that
  section, but it remains user-expandable.
- `Build tables` now resolves attacker and defender populations through the
  shared `table` endpoint and active-war context through the shared
  `warsBetween` webtable endpoint. It rejects attacker/defender overlap before
  populating either table.
- `blitzplan` is not called by Stage 1. It is only called by `Run planner`.
- Attackers and Defenders are the only primary result surfaces and render
  side-by-side as `InMemoryDataTable` instances.
- Planner assignments, existing-war counts, selected-row manual declarations,
  bulk overrides, and trace state all operate on those same two tables from one
  post-build control surface. The existing-war toggle is not duplicated in that
  surface because changing it requires rebuilding the preview rows.
- Dismissing existing active wars records their war ids in the next planner
  request as excluded-war context, so the backend filters those active pairs
  out of both displayed `existingWars` and legality blocking.
- The row matcher is now a `Set<DBNation>` `ArgInput` and resolves selected ids
  through the shared `table` endpoint before checking table row checkboxes.
- Row details are context-only and compact: activity/policy/infra/reset state,
  projects, research levels, derived unit counts, buys used, existing wars,
  planner assignments, and removable war facts while the trace is still at its
  initial frame. The expander no longer re-states the nation header or wraps
  those facts in card sections.
- The top-level post-build overrides now use typed inputs for selected-row
  activity, war-policy, average-infra double input, reset hour integer,
  `Set<Project>`, `Map<Research,Integer>`, unit MMR, buys-used MMR, max-units,
  and reset controls. One visually distinct apply action commits filled
  override fields. MMR is UI-only convenience that expands into exact unit and
  buy arrays in reducer state before requests are built.
- Manual declarations are checkbox-driven from selected attacker/defender rows.
  The Declare action is a dropdown button with offensive/defensive directions,
  and it rejects empty side selection, self/active-war pairs, and duplicate
  manual assignments through the modal dialog before adding any drafts.
- Compact nation tables still expose only nation, cities, average infra,
  soldier %, tank %, aircraft %, ship %, missiles|nukes, and off|def slot
  columns. Unit percentage cells are badge-styled, edited values show
  asterisks, and the row background now renders as a full-row militarization
  progress bar instead of per-cell activity/strength chrome. Hovering a row now
  dims unrelated rows and uses distinct left-border treatments for offensive
  fighting, defensive fighting, both-range, offensive-range, and
  defensive-range rows while keeping matched rows opaque.
- Shared table row details are controlled by the page, so the blitz page can
  expand/collapse all rows without duplicating table state. The shared table
  keeps virtualized viewport queries when row details are enabled, avoiding the
  old full-table render cost while still loading details on demand.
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

- Stochastic sample count, seed, and current-turn override are not exposed as UI
  knobs.

## Last Verified Commands

- `runTests: src/pages/war/blitz/blitzState.test.ts`
- `runTests: src/pages/custom_table/DataTable.test.tsx`

## Blockers

- Full repo lint remains a non-green verification command because of the
  existing repo-wide strict no-inline-handler/perf lint profile and unrelated
  lint failures documented in earlier frontiers.
