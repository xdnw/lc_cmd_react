# Active Frontier

## Workstream

- Blitz planner frontend workflow cleanup.

## Current State

- `/war/blitz` starts with attacker and defender `ArgInput` nation selectors,
  an `Include existing wars` bootstrap toggle, and a single `Build tables`
  action inside a collapsible Stage 1 section. Stage 1 attacker/defender
  selectors now initialize from and persist to hash-route `?attackers=&defenders=`
  via React Router search params, so query state stays after `/war/blitz` instead
  of being written before the hash route. Building tables collapses that section,
  but it remains user-expandable.
- `Build tables` now resolves attacker and defender populations through the
  shared `table` endpoint and active-war context through the shared
  `warsInvolving` webtable endpoint for all selected nations. It rejects
  attacker/defender overlap before populating either table. When `Include
  existing wars` is unchecked, the initial response clears existing-war facts and
  resets free slots to max offensive / 3 defensive instead of inheriting live
  war usage from the DBNation table; planner runs also force free offensive and
  defensive slot overrides in the backend while still using active/recent pair
  facts to reject same-opponent declarations.
- `blitzplan` is not called by Stage 1. It is only called by `Run planner`.
- Attackers and Defenders are the only primary result surfaces and render
  side-by-side as `InMemoryDataTable` instances.
- Planner assignments, existing-war counts, selected-row manual declarations,
  bulk overrides, and trace state all operate on those same two tables from one
  post-build control surface. The control surface is organized as full-width
  operator bands rather than side-by-side cards, with distinct visual priority
  for row selection, overrides, run settings, and declarations.
- Dismissing existing active wars records their war ids in the next planner
  request as excluded-war context, so the backend filters those active pairs
  out of both displayed `existingWars` and legality blocking.
- The row matcher is now a `Set<DBNation>` `ArgInput` and resolves selected ids
  through the shared `table` endpoint before checking table row checkboxes.
- Row details are context-only and compact: activity/policy/infra/reset state,
  military-relevant project acronyms, research levels, combined buy/unit chips,
  and one directed war-fact row covering existing wars, planner assignments, and
  manual assignments. Existing/manual/planner facts use different styling and
  can be removed while the trace is still at its initial frame. Existing war
  labels include outside opponents loaded through the shared lookup path.
- The top-level post-build overrides now use typed inputs for selected-row
  activity, war-policy, average-infra double input, reset hour integer,
  `Set<Project>`, `Map<Research,Integer>`, unit MMR, buys-used MMR, max-units,
  and reset controls. One visually distinct apply action commits filled
  override fields. MMR is UI-only convenience that expands into exact unit and
  buy arrays in reducer state before requests are built.
- Manual declarations are checkbox-driven from selected attacker/defender rows.
  The Declare action is a dropdown button with offensive/defensive directions,
  batches accepted drafts through one reducer action, and rejects all invalid
  pairs before mutating drafts. Errors name the specific pair and reason: empty
  side selection, self/active-war pairs, duplicate or reciprocal draft pairs,
  the exact nation missing an offensive/defensive slot, planner-blocked edges
  when a legal-edge graph exists, and score-range misses using the backend war
  range constants (`0.75` to `2.5`). Backend legal edges now keep same-opponent
  active/recent lockout separate from existing-war slot/display mode, so
  `includeExistingWars=false` does not make impossible same-pair declarations
  legal during planner runs.
- Compact nation tables still expose only nation, cities, average infra,
  soldier %, tank %, aircraft %, ship %, missiles|nukes, and off|def slot
  columns. The off|def column now subtracts visible planner/manual draft slot
  usage from the live free-slot values. Unit percentage cells are badge-styled,
  edited values show asterisks, missile/nuke detail chips omit uncapped unit
  caps, and the row background renders as a full-row militarization progress bar.
  Hovering a row dims unrelated rows and uses
  distinct left-border treatments for offensive fighting, defensive fighting,
  both fighting, both-range, offensive-range, and defensive-range rows while
  keeping matched rows opaque. Hover detection is row-owned pointer
  enter/leave/cancel handling with a section-level escape clear, so leaving a row
  or unmounting a virtual row clears stale hover state; one compact legend
  documents the left-border meanings.
- Shared table row details are controlled by the page, so the blitz page can
  expand/collapse all rows without duplicating table state. Expansion state no
  longer participates in shared table bootstrap, so expanding/collapsing rows
  does not briefly reset both tables to their loading state. The shared table
  keeps virtualized viewport queries when row details are enabled and loads
  expanded details only for rows currently loaded in the viewport, avoiding the
  old full-table render and expand-all detail-fetch costs.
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
- `npm run typecheck`
- `H:\Github\locutus3> .\gradlew.bat test --tests link.locutus.discord.web.commands.api.SimEndpointsContractTest`

## Blockers

- Full repo lint remains a non-green verification command because of the
  existing repo-wide strict no-inline-handler/perf lint profile and unrelated
  lint failures documented in earlier frontiers.
