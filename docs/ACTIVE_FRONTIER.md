# Active Frontier

## Workstream

- **Blitz planner and simulator recovery — see [WAR-07 A–F](backlog/blitz.md).** The user redirected from narrow frontend cleanup to rule correctness, strategic assignments/attacks, scaling, faithful simulated/historical trace and intuitive officer management.
- **Current priority — WAR-07 B/C strategic architecture redesign:** [active study/workshop](backlog/blitz-strategy/README.md), [comparison diagrams](backlog/blitz-strategy/manual-policy.md). Independent forward comparator and observed-witness conditional campaign repair (retain, interdict, release→deploy, preparation); shared-snapshot replacement bug fixed, indexed incidence. 102 strict offline tests; 76-turn held-out deterioration despite forecast improvements, two fixtures without accepted gains. No quality claim or promotion. Next: joint temporal operations, proactive capabilities, opponent generality, economy, sparse state, production and chronology. Gateway10 reviewed; next adversarial prompt recorded. No Java compile/run, live API/DB or restart.
- **WAR-07 E1b/E3a frontend:** row-local edits/reviewed simulation, URL Replace continuity; exact directional score index replaces materialized directed pair graph, capacity preflight, compact settings and built side names, per-domain readiness and focus directions. 82 focused tests, full frontend/lab typecheck and 360-nation isolated 1440/390 touch walkthrough pass. Wider E1/E3/backend profiling, E0 and actual D/historical trace remain; E open. [Task](backlog/blitz.md#war-07-e).
- D1/D2 and E2: accepted-run ordered events with war instance identity, packed lanes, incremental seek and virtual action grid with linked nation/war state. E2a adds an interactive campaign trend of remaining military, opposing control and cumulative outcomes; E2c compares two captured same-window runs by shared nation ending military/infra (previous, latest, change) in responsive virtual table; summary/opening/nation tabs. E2b makes the two nation rosters the primary replay view, with direct nation/war inspection into the secondary shared virtual turn-action grid and one shared playback/step selector. Roster search remains mounted when inspecting actions. 360-participant 72-turn normal-entry LAB desktop/touch walkthrough and 46 focused tests/typecheck passed; temporary mocks removed. Synthetic seek/transport measurements in task doc; real producer costs, resource movements and lower-fidelity historical adapter (conflict or explicit sides/time) remain.
- E0a–d: exact reviewed opening and TSV share facts, directed opening exclusions and direct pin/release preserve officer constraints, pair allowances do not silently change the current plan. Normal-entry isolated 80-participant fixture pin/exclude/reopt/unpin/allow/restore passed; backend contract verification pending. Two accepted results can now be compared/restored, with directed opening differences and captured outcome totals, and late results can be discarded locally (not server cancellation). E1a paired virtual rosters now show current/proposed slots and coverage, direct focused matchups with touch side switching, and correct local exclusion slot/lock accounting; isolated 360-nation fixture and focused tests passed. E1b direct inline searchable manual assignment/adjustment now delivered; remaining E1 plan information hierarchy/focus, cooperative server cancellation if warranted, E3 broader profiling and F staged sheet import/shared validation/export/distribution still open. See task doc for specifics. Do not use prior visual mockup as design baseline.

Use note: stop using this file as a changelog/history dump.

## Current State

- `/war/blitz` starts with attacker and defender `ArgInput` nation selectors,
  an `Include existing wars` bootstrap toggle, and a single `Build tables`
  action inside a collapsible Stage 1 section. Stage 1 attacker/defender
  selectors now initialize from hash-route search params and keep local draft
  text while the user is actively typing. The committed selector values persist
  to `?attackers=&defenders=&includeExistingWars=` only at explicit commit points
  such as selector blur, `Build tables`, and bootstrap-toggle changes, so query
  state stays after `/war/blitz` without effect-driven router churn during input.
  The route contract now uses the shared search-param helpers for all three
  persisted keys, including boolean handling for `includeExistingWars`.
  Building tables collapses that section, but it remains user-expandable.
- `Build tables` now resolves attacker and defender populations and active-war
  context through one structured `/blitzplan` call with `runAssignment=false`.
  Stage 1 no longer hits `/pnw/table` (DBNation cell scrape) or `/warsInvolving`
  during bootstrap. The frontend therefore no longer redecodes
  `getprojectbitmask` / `getresearchbits` from cell positions, no longer maps
  `WarPolicy` / `WarStatus` / `WarType` / `NationColor` cell text back to
  ordinals, and no longer derives `unitsBoughtToday` from
  `getunitcap - getremainingunitbuy`. `BlitzNationRow` now carries
  `nationName` and `allianceName` populated server-side. Once tables exist,
  planner requests use those exact resolved attacker/defender nation ids rather
  than re-resolving the original selector expressions. Stage 1 remains limited
  to the two selectors, the `Include existing wars` bootstrap toggle, and the
  `Build tables` action; overlap rejection stays tied to the backend-resolved
  population contract rather than a second frontend selector parser. When
  `Include existing wars` is unchecked, the backend planner already clears
  existing-war facts and resets free slots to max offensive / 3 defensive (the
  client-side
  `normalizeBlitzResponseExistingWarMode` pass-through is gone).
  Changing that bootstrap toggle after tables have been built still
  invalidates the built planner state and reopens Stage 1.
- `Build tables` and `Run planner` both call `blitzplan`, but they do so with
  different contracts: Stage 1 uses `runAssignment=false` to resolve the
  structured populations/bootstrap state, while `Run planner` uses the full
  draft request with `runAssignment=true`.
- Attackers and Defenders are the only primary result surfaces and render
  side-by-side as `InMemoryDataTable` instances.
- Planner assignments, existing-war counts, selected-row manual declarations,
  bulk overrides, and trace state all operate on those same two tables from one
  post-build control surface. The control surface is organized as full-width
  operator bands rather than side-by-side cards, with distinct visual priority
  for row selection, overrides, run settings, and declarations. The row
  selection band owns select-visible, clear-selected, select-matches, selected
  count, and expand/collapse rows. The override band keeps one commit action at
  the bottom. The run settings band includes a generated-label war-goal chooser
  when backend `BlitzObjective` exposes multiple real objectives, and a
  one-sided `Allow turn 1 counters` toggle backed by backend
  `Turn1DeclarePolicy`. The execute band labels each clear action with the
  current directed draft-war count.
- Dismissing existing active wars records their war ids in the next planner
  request as excluded-war context, so the backend filters those active pairs
  out of displayed `existingWars`, legality blocking, and live slot accounting.
  Included selected-vs-outsider active wars are now slot-only planner facts:
  they remain visible/dismissable, but are not simulated as projected wars and
  release their held slot after a MAP/resistance-derived heuristic turn.
- The row matcher is now a `Set<DBNation>` `ArgInput` and resolves selected ids
  through the shared `table` endpoint before checking table row checkboxes.
- Row details are context-only and compact: activity/policy/infra/reset state,
  military-relevant project acronyms, research levels, combined buy/unit chips,
  and one directed war-fact row covering existing wars, planner assignments, and
  manual assignments. Existing/manual/planner facts use different styling and
  can be removed while the trace is still at its initial frame. Existing war
  labels include outside opponents loaded through the shared lookup path. When a
  trace frame past Turn 0 is active, the same row now swaps to trace-derived
  active war facts so post-blitz declarations and conclusions are visible in the
  table instead of leaving the replay looking empty. The activity chip is
  labeled, and reset hour displays as `+N UTC` with the full label in hover text.
- The top-level post-build overrides now use typed inputs for selected-row
  activity, war-policy, average-infra double input, reset hour integer,
  `Set<Project>`, `Map<Research,Integer>`, unit MMR, buys-used MMR, exact
  missile/nuke unit counts and buys-used values, max-units for
  backend-declared MMR units only, bulk
  `Clear beige` / `Clear VM` toggles, and reset controls. One visually
  distinct apply action commits filled override fields from the bottom of the
  band. Shared single-select `ArgInput` controls now expose a root clear action,
  so War Policy is clearable without a blitz-only side button. The activity
  override uses the shared default-action dropdown button: `Force active` is the
  primary action, with `Force inactive` / `Unset override` in the menu, and all
  paths respect trace locks. MMR is UI-only convenience that expands into exact
  unit and buy arrays in reducer state before requests are built.
- Route-level override presets can initialize all resolved nations after Stage 1
  build without adding a second edit contract. `parseBlitzPlannerSearchParamState`
  reads `forceActive`, `clearBeige`, `clearVacationMode`/`clearVM`,
  `unitMmr`/`mmr`, `buyMmr`, and `avgInfra`; `index.tsx` applies those values
  once per built preview response through the same reducer edit paths used by
  bulk overrides, and `writeBlitzPlannerSearchParamState` preserves the preset
  keys while committing only the Stage 1 selector/bootstrap fields.
- Backend draft snapshots and legality now honor the same edit contract the UI
  sends. `BlitzDraftEdit.clearBeige` / `clearVacationMode` flow through
  `SimEndpoints.draftSnapshots`, preview row rendering, snapshot-backed
  `buildLegalEdges`, and the planner sim. `vmTurns` is now carried through
  `DBNationSnapshot`, `SimNationArrayStore`, and `SimNation`, and planner
  candidate admission/execution now reject VM declarers, VM targets, and beige
  defenders before assignment.
- Manual declarations are checkbox-driven from selected attacker/defender rows.
  The Declare action is a default-action dropdown button: the primary click
  declares selected attackers offensively against selected defenders, and the
  menu keeps defensive declarations available. It batches accepted drafts
  through one reducer action and rejects all invalid pairs before mutating
  drafts. Errors name the specific pair and reason: empty side selection,
  self/active-war pairs, duplicate or reciprocal draft pairs,
  the exact nation missing an offensive/defensive slot, planner-blocked edges
  when a legal-edge graph exists, score-range misses using the backend war
  range constants (`0.75` to `2.5`), forced-inactive overrides, either side
  being in vacation mode (`VM:N`), beige targets, active same-opponent wars,
  and recent same-opponent wars inside the backend-supplied 12-turn lockout
  window. Local manual validation consumes backend-directed
  `BlitzPairLockout[]` from the latest response instead of deriving pair
  conflicts from visible `existingWars`, so hidden existing-war mode still
  blocks active/recent same-pair declarations while keeping `existingWars[]`
  empty. Edit-sensitive blocked reasons still come from the effective edited
  draft state, so `Force active`, `Clear beige`, and `Clear VM` take effect
  before a planner rerun.
- Compact nation tables expose only nation, cities, color (rendered with the
  shared `Color` renderer using the `{getcolor}` placeholder ordinal so beige
  turns are surfaced inside the swatch), average infra, soldier %, tank %,
  aircraft %, ship %, missiles|nukes, and off|def slot columns. Stage 1 now uses real DBNation placeholders for score and activity
  (`{getscore}`, `{getactive_m}`, `{login_daychange}`,
  `{avg_daily_login_week}`) instead of label strings, so client-side fallback
  range checks have numeric scores and lookup rows no longer receive literal
  `"score"` / `"inactive"` / `"login_chance"` / `"weekly_activity"` text.
  The off|def column now subtracts visible planner/manual draft slot usage from
  the mode-normalized free-slot values, and rows where the underlying nation is
  in vacation mode now display `VM:N` (where N is the remaining VM turns)
  instead of the slot fraction. The off|def cell and color swatch both read the
  effective edited nation state, so clearing VM/beige updates those visuals
  immediately without a planner roundtrip. Unit percentage cells are
  badge-styled, edited values show asterisks, missile/nuke detail chips omit
  uncapped unit caps, and the row background renders as a full-row
  militarization progress bar whose color smoothly interpolates red (0%, weak)
  through yellow to green (100%, strong); the per-cell unit-% badges and the
  expander buy/unit chips use the same red→green scale. Compact table unit
  columns, missile/nuke counts, TSV unit columns, and missile/nuke buy math now
  resolve MilitaryUnit ordinals through generated `COMMANDS.options` metadata
  in `blitzMilitaryUnits.ts` instead of assuming fixed array positions. The
  compact table path now uses tighter shared-table density, narrower fixed
  column widths, and hover titles for emoji headers.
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
  keeps virtualized viewport queries when row details are enabled, gives
  Virtuoso a dynamic-row default height when details are expanded, and loads
  expanded details only for rows currently loaded in the viewport, avoiding the
  old full-table render and expand-all detail-fetch costs. Blitz table sections
  receive only the nation-edit slice rather than the whole planner state, so
  unrelated control edits no longer invalidate table rendering, and the blitz
  page now opts those tables into the virtualized path even for smaller result
  sets to keep hover/expand interactions off the full-table fallback. Expanded
  row ids are scoped per side before they reach each table, so toggling an
  attacker detail row does not replace the defender table's expansion props.
- Trace capture is opt-in after tables exist; trace navigation appears only
  after the planner returns trace frames. The frontend trace now renders a
  relative timeline starting at Turn 0 while preserving the backend absolute
  turn separately, shows cumulative declared/concluded counts, and surfaces a
  single concise header line (frame label + active-war count + cumulative
  declared/concluded). The redundant `Absolute N` and per-turn `Declared none |
  Concluded none` summary spans were removed because they duplicated the
  cumulative counts. Draft-mutation controls remain locked until the slider
  returns to Turn 0. The execute band exposes per-side `Clear ... off` and
  `Clear ... def` actions for the initial planning state; each clears the
  matching manual drafts and current planner-assignment draft facts without
  touching existing wars.
- Warnings/diagnostics render only when non-empty. `Copy TSV` renders only when
  assigned wars exist and now opens a modal rather than copying immediately.
  The modal defaults all attacker alliances to selected, filters assignments by
  attacker alliance before TSV rendering, previews the exact copied text, and
  keeps war type and initial attacks opt-in. The backend `BlitzAssignedWar`
  response now carries `initialAttackTypeOrdinal` from the planner opening
  evaluator; the TSV builder appends `|attack:<AttackType>` only when the user
  enables the option and the ordinal is available, leaving unknown/manual-only
  pairs blank instead of inventing data.
- Removed redundant titles, obsolete prototype/war-finder links, idle lookup
  status, `Assignments 0`, preview/run split wording, and the disabled
  `Keep planner assignment` control. The obsolete reducer action that converted
  planner assignments back into manual planned wars is gone too, so assignments
  no longer have a hidden retention path.

## Recent (2026-04-29 typed placeholder + override parsing pass)

- Closed the production table-column placeholder audit for the frontend pages
  touched by the blitz roadmap. `src/lib/placeholders.ts` now also exposes
  `placeholderWithArgs` for existing positional placeholder calls whose command
  names still need type checking. Blitz row matching, rankings hydration,
  server role entity lookups, and tax expense nation/resource/city/project
  table columns all build their column strings through typed placeholder
  helpers. A focused `src/pages/**` scan now leaves only tests and non-column
  command argument expressions as raw placeholder-looking strings.
- Moved blitz bulk project/research override interpretation out of page
  composition. `index.tsx` dispatches typed input strings, while
  `blitzState.ts` resolves them through the existing typed `ArgInput` parsers
  and stores only ordinal bit deltas in draft edits and requests.
- Verification: focused unit tests passed for blitz state, tax expense state,
  server roles, and rankings tables; focused ESLint passed on touched files;
  full `npm run typecheck` passed.

## Recent (2026-04-29 unit metadata cleanup pass)

- Closed the remaining production hard-coded MilitaryUnit ordinal usage in the
  blitz frontend. `blitzMilitaryUnits.ts` is now the single metadata seam for
  compact table units, exact missile/nuke controls, and missile/nuke lookup;
  table row construction, TSV export, and buy-cap math read generated
  `COMMANDS.options.MilitaryUnit` ordinals through that helper instead of
  indexing `[0]`, `[1]`, `[2]`, `[3]`, `[5]`, or `[6]` directly.
- Updated roadmap §4.1 to reflect that `BlitzMilitaryRules` now ships the
  game-rule constants/coefficient tables needed for local draft-edit math, so
  the frontend can stay responsive without a per-keystroke `/blitzplan` round
  trip.
- Verification: focused blitz tests passed (`blitzApi.test.ts`,
  `blitzState.test.ts`, `blitzLegality.test.ts`), focused ESLint passed,
  `npm run typecheck` passed, and `npm run build` passed. A fallback Chromium
  screenshot smoke loaded the roadmap URL app shell; full interactive
  Playwright smoke was not completed because the temporary npx runner could not
  resolve `@playwright/test` from this repo without installing it locally.

## Recent (2026-04-29 route override + exact override pass)

- Closed the frontend route-preset gap for wartime setup URLs. A URL such as
  `/war/blitz?...&forceActive=true&clearBeige=true&clearVM=true&mmr=5553&avgInfra=2500`
  now initializes every resolved attacker and defender row after `Build tables`
  by creating normal draft edits. Planner run requests therefore serialize the
  same `BlitzDraftEdit` arrays as manual bulk overrides; there is no separate
  backend flag or per-keystroke round trip.
- Narrowed the bulk exact military override controls to missile and nuke only.
  Soldier/tank/aircraft/ship remain driven by unit/buy MMR controls and
  `Max units`, while ordinal-bucket reducer support remains available for the
  request serializer and tests.
- Verification: focused frontend `blitzState.test.ts`, `blitzApi.test.ts`, and
  `index.test.tsx` passed.

## Recent (2026-04-29 control-objective sanity pass)

- Closed roadmap §1.6 in the backend. `OpeningMetricVector` now carries a
  `targetPressure` metric derived by `OpeningMetricSummary` from defender score
  and military pressure relative to the attacker. `ControlObjective` and
  `BalancedBlitzObjective` include it in opening scalarization; net-damage and
  damage-only objectives do not.
- `OpeningEvaluator` seeds target pressure into the no-action metric baseline
  before selecting opening attacks, so target pressure can rank useful admitted
  edges but cannot by itself make a bad first attack look useful.
- Added regression coverage for the reported control-style weak-down-declare
  behavior: a population-shaped `BlitzPlannerTest` now fails on the previous
  scoring because all slots go to easy low-score defenders while a reachable
  high-threat defender is untouched, and passes with target pressure. Added a
  `BlitzObjectiveTest` guard that target pressure affects control/balanced but
  preserves `NET_DAMAGE`.
- Verification: backend focused
  `BlitzPlannerTest` + `BlitzObjectiveTest` + `PlannerConflictExecutorTest`
  passed. No frontend/generated API files changed.

## Recent (2026-04-29 defender-counter replay pass)

- Closed roadmap §1.7 in the backend replay path. `SimEndpoints.replayTrace`
  now passes side-aware counter declarers/targets into `PlannerReplayProjector`:
  defender snapshots counter attacker snapshots for `ATTACKERS_ONLY`, the
  reverse for `DEFENDERS_ONLY`, and no extra autonomous counters for `BOTH`.
- `PlannerLocalConflict.applyReplayTurn` now runs an autonomous counter pass
  after the initial blitz turn. It declares only legal counter-wars: free off
  and def slots, VM exclusion, beige target exclusion, war range, same-team
  rejection, active same-pair/reverse-pair conflicts, and base active-opponent
  conflicts are all checked at the planner-local sim boundary. Newly declared
  counters immediately run their opening attacks and appear in trace deltas.
- Added `PlannerReplayProjectorTest` coverage for an unhit defender-side nation
  countering on a later trace turn and for a hit defender not creating a
  reciprocal counter war. `SimEndpointsContractTest.blitzPlanRunEmitsReplayTraceWhenRequested`
  still passes.
- Roadmap §1.8 was still open after this pass for exposing the
  `Turn1DeclarePolicy` choice through `BlitzPlanRequest` and the frontend run
  settings toggle; the backend actor reads the policy seam.
- Verification: backend focused
  `PlannerReplayProjectorTest`, the replay trace contract test,
  `BlitzPlannerTest`, `BlitzObjectiveTest`, and `PlannerConflictExecutorTest`
  passed.

## Recent (2026-04-29 turn-1 counter toggle pass)

- Closed roadmap §1.8 end to end. `BlitzPlanRequest` now carries nullable
  `turn1DeclarePolicyOrdinal`; `SimEndpoints` validates it and builds
  request-scoped `SimTuning` for assignment and replay trace generation.
- The replay counter actor now uses `SimTuning.turn1DeclarePolicy()` for
  initial-turn eligibility. Default behavior still blocks initial-turn
  autonomous counters; selecting `BOTH_FREE` allows unhit opponent-side nations
  to counter during the initial trace turn. `BOTH` side mode still supplies no
  autonomous counter declarers.
- Frontend generated types were refreshed, `blitzApi` exposes generated enum
  names/ordinals, planner state serializes the selected policy on preview and
  run requests, and the run settings band shows `Allow turn 1 counters` for
  one-sided blitz modes.
- Added backend coverage for default-vs-`BOTH_FREE` initial-turn behavior and
  invalid request ordinals, plus frontend request serialization coverage.
- Roadmap §1.9 was still open after this pass; it is closed by the subsequent
  slot-only existing-war pass.
- Verification: backend focused
  `PlannerReplayProjectorTest`, `SimEndpointsContractTest`,
  `BlitzBothSidesPassTest`, `BlitzPlannerTest`, `BlitzObjectiveTest`, and
  `PlannerConflictExecutorTest` passed; frontend focused blitz tests passed;
  frontend focused ESLint and `npm run typecheck` passed.

## Recent (2026-04-29 slot-only existing-war pass)

- Closed roadmap §1.9. `SimEndpoints` now rebuilds planner snapshot
  current-war counts from the included, non-dismissed backend active-war set
  instead of trusting opaque live `DBNation.getOff()/getDef()` counts.
- Selected-vs-outsider active wars stay visible in `existingWars[]` and retain
  active-opponent context, but they become slot-only facts on
  `DBNationSnapshot`: offensive/defensive release-turn arrays hold the slot
  until a simple MAP/resistance heuristic says it frees.
- `PlannerLocalConflict` consumes only snapshot release turns. As turns
  advance, expired slot-only holds reduce base current war counts; no
  `PlannerProjectedWar` is created for those outsider wars, so they cannot run
  combat or appear as simulated replay wars.
- Dismissed war ids now remove the war from display and slot accounting. Added
  endpoint coverage proving a dismissed set of live wars frees offensive slots
  for a pinned declaration, plus planner-local coverage that a slot-only hold
  releases without creating projected war state.
- Verification: backend focused
  `PlannerReplayProjectorTest`, `SimEndpointsContractTest`,
  `BlitzBothSidesPassTest`, `BlitzPlannerTest`, `BlitzObjectiveTest`, and
  `PlannerConflictExecutorTest` passed.

## Recent (2026-04-28 evening pass 19)

- War-goal selection is now a backend-owned planner contract instead of a UI
  placeholder. `BlitzObjective` registers five generated options:
  `NET_DAMAGE` (the preserved default), `DAMAGE`,
  `MINIMUM_DAMAGE_RECEIVED`, `CONTROL`, and `BALANCED`. `SimEndpoints` validates
  `BlitzPlanRequest.objectiveOrdinal` during preview/run context construction
  and passes the resolved `TeamScoreObjective` into `BlitzPlanner`.
- Added objective implementations for raw damage dealt, damage avoidance,
  control, and balanced scoring. Control/balanced objectives retain the needed
  opening metric components, relax candidate admission for specialist value,
  and can score terminal war-control state through `TeamWarControlView` on
  `PlannerLocalConflict`.
- The frontend run settings band reads `COMMANDS.options.BlitzObjective`,
  renders the `War Goal` segmented control only when at least two generated
  objectives exist, and sends `objectiveOrdinal` on both Stage 1 preview and
  planner-run requests. `build.gradle generateTypeScript` refreshed
  `apitypes.d.ts`, and the checked-in `commands.ts` snapshot now includes the
  objective labels.
- Objective chooser acceptance is closed for this pass. Broader roadmap §1.6
  later added target-pressure scoring for reported control-style weak
  down-declares and regression coverage for reachable high-threat defenders.
- Verification: backend `generateTypeScript` passed; focused backend
  `BlitzPlannerTest`, `BlitzObjectiveTest`, `CommandManager2Test`,
  `SimEndpointsContractTest`, and `BlitzBothSidesPassTest` passed; focused
  frontend `blitzState.test.ts`, `blitzApi.test.ts`, and `index.test.tsx`
  passed (27 tests); frontend `npm run typecheck` passed; focused ESLint on
  touched blitz files passed; editor diagnostics for touched frontend files are
  clean.

## Recent (2026-04-28 evening pass 18)

- Warning detail is now removed from the `/war/blitz` web payload without
  deleting the backend domain detail used by non-web callers. `BlitzPlanResponse`
  and `BlitzReplayTrace` expose detail-free `BlitzPlanWarning[]`; `SimEndpoints`
  maps internal `BlitzWarning[]` to that DTO at the response boundary.
- `build.gradle generateTypeScript` now exports `BlitzPlanWarning` instead of
  the internal `BlitzWarning`, and `src/lib/apitypes.d.ts` reflects
  `warnings: BlitzPlanWarning[]` with no `detail` field. The frontend
  `BlitzWarning` alias points at `ApiTypes.BlitzPlanWarning`, while warning
  labels still come from generated `COMMANDS.options.BlitzWarningCode`.
- Added focused regression coverage for the split:
  `BlitzPlanWarningTest` covers internal-to-web warning mapping and ordinal
  validation, while `blitzWarningFormat.test.ts` covers detail-free frontend
  formatting and unknown ordinal fallback.
- Verification: backend `generateTypeScript` passed and regenerated
  `apitypes.d.ts`; focused frontend blitz API/state/warning-format tests passed
  (27 tests), focused ESLint on touched blitz files passed, full frontend
  `npm run typecheck` passed, focused backend `CommandManager2Test` +
  `BlitzPlanWarningTest` + `BlitzValidatorTest` + `SimEndpointsContractTest`
  passed, and a Playwright CLI smoke loaded the roadmap URL and found the
  Stage 1 `Build tables` control. A direct live-backend Stage 1 `/blitzplan`
  smoke for the roadmap selectors decoded a 200 response with 346 nations,
  0 warnings, 0 diagnostics, and 29,848 legal edges.

## Recent (2026-04-28 evening pass 17)

- Blitz response enum contract cleanup: backend `BlitzWarning` now exposes
  `codeOrdinal` as its record field, and `PlannerDiagnostic` exposes
  `codeOrdinal` / `severityOrdinal` / `nationRoleOrdinal` while preserving
  enum-based constructors and accessors for planner code. This avoids changing
  the shared frontend MessagePack mapper and keeps the `/war/blitz` wire shape
  ordinal-based like the existing request fields.
- The web response no longer exports the backend-only warning detail string:
  `BlitzPlanResponse.warnings` and `BlitzReplayTrace.warnings` now use
  `BlitzPlanWarning` (`codeOrdinal + attackerNationId + defenderNationId +
  warId`). Internal `BlitzWarning.detail()` remains in the backend domain for
  legacy sheet/generator callers such as `BlitzGenerator`.
- `CommandManager2.addManualEnumOptions` now exports `BlitzWarningCode`,
  `PlannerDiagnosticCode`, `PlannerDiagnosticSeverity`, and
  `PlannerDiagnosticNationRole`; the checked-in `COMMANDS.options` snapshot
  carries those arrays, and `BlitzWarningDisclosure` /
  `formatBlitzWarning` label warning and diagnostic ordinals through that
  generated metadata.
- Verification: backend `generateTypeScript` passed and regenerated
  `apitypes.d.ts`; focused frontend blitz API/state tests passed (25 tests),
  focused ESLint on the touched blitz files passed, full frontend
  `npm run typecheck` passed, and focused backend `CommandManager2Test` +
  `BlitzValidatorTest` + `SimEndpointsContractTest` passed.

## Recent (2026-04-28 evening pass 16)

- Placeholder seam cleanup: the blitz row matcher no longer hard-codes a raw
  `"{getid}"` TABLE column. `index.tsx` now builds that DBNation placeholder
  through `src/lib/placeholders.ts`, keeping the lookup tied to the shared
  typed placeholder contract.
- Verification: focused editor diagnostics for `index.tsx` were clean, focused
  ESLint on the touched blitz files passed, and focused `index.test.tsx` +
  `blitzApi.test.ts` still passed (6 tests).

## Recent (2026-04-28 evening pass 15)

- Stage 1 overlap ownership stays backend-side. `SimEndpoints` already rejects
  overlapping resolved attacker/defender populations before any preview/run
  response is built; the backend error now names the overlapping nation(s), and
  the frontend simply surfaces that backend-owned message instead of re-parsing
  `attackerNationIds` / `defenderNationIds` before `apply-response`.
- Added focused regression coverage in backend
  `SimEndpointsContractTest` for the named overlap error and in
  `src/pages/war/blitz/index.test.tsx` for surfacing backend overlap failures
  without rendering tables.
- Verification: backend `SimEndpointsContractTest` passed in `H:\Github\locutus3`;
  focused frontend `index.test.tsx` + `blitzApi.test.ts` passed (2 files, 4
  tests).

## Recent (2026-04-28 evening pass 9)

- Shared-table expansion pass: controlled `DataTable` row expansion is now
  fully owner-driven instead of being mirrored through an internal controller
  update after every parent expansion prop change. The details toggle computes
  the next controlled id set from a ref of the latest controlled rows, so one
  click no longer causes a parent update plus a second table-controller render
  and export snapshot update. The virtualized row wrapper component is also
  stable across expansion/model changes and reads the latest row/container/
  detail render inputs through a runtime ref, so expansion does not replace the
  `react-virtuoso` row component type.
- Regression guard: `DataTable.test.tsx` now asserts that changing only
  controlled expanded ids renders client row details without rerunning the
  provider query or publishing a new table snapshot.
- Browser smoke: `npm run build` passed for `main`, but the main-mode preview
  could not build blitz tables from `http://127.0.0.1:5173` because
  `https://api.locutus.link/api/query` rejects the local origin with CORS. After
  clearing the PWA service worker/cache and using `npm run build-dev` + Vite
  preview against the local backend endpoint, the roadmap URL built 346 rows.
  Repeated row-detail samples mounted 66 table rows and measured expand/collapse
  at ~83/~8ms for the first warm sample, then ~50/~8-10ms. A traced planner run
  produced 130 assignments; trace steps measured ~70ms for Turn 0 -> trace-state,
  then ~97ms, ~99.6ms, and ~57ms returning to Turn 0, with 66 rows mounted.
- Verification: focused `DataTable.test.tsx` passed (16 tests), focused ESLint
  on `DataTable.tsx` / `DataTable.test.tsx` passed, `npm run typecheck` passed,
  `npm run build` passed with the existing sourcemap and chunk-size warnings,
  and `npm run build-dev` passed with existing sourcemap warnings.

## Recent (2026-04-28 evening pass 10)

- Copied TSV initial attacks: backend planner candidate metadata now survives
  from `OpeningEvaluator` / `CandidateEdgeTable` through `BlitzAssignment` and
  into the web `BlitzAssignedWar.initialAttackTypeOrdinal` field. `SimEndpoints`
  fills the field for planner and accepted manual/fixed assignments when the
  pair has candidate metadata, otherwise `-1` explicitly means unavailable.
- Frontend TSV export now exposes an enabled `Initial attacks` checkbox when at
  least one assignment has a non-negative attack ordinal. `buildBlitzSheetTsv`
  keeps war type and initial attacks independently opt-in and renders attacker
  cells like `=HYPERLINK(...)|type:Att|attack:Airstrike Aircraft` only when the
  user asks for those suffixes.
- Verification: backend `./gradlew.bat test --tests
  "link.locutus.discord.web.commands.api.SimEndpointsContractTest"` passed in
  `H:\Github\locutus3`; frontend focused `blitzState.test.ts` passed (22
  tests), focused ESLint on touched blitz/table files passed, and `npm run
  typecheck` passed.

## Recent (2026-04-28 evening pass 12)

- Shared dropdown action primitive: added `DropdownActionButton` under
  `src/components/ui`, backed by the existing `Button` and `DropdownMenu`
  pieces. Blitz uses it for Declare (default offensive declaration, defensive
  declarations in the menu) and Activity (default Force active, Force inactive /
  Unset override in the menu). Activity now respects trace locks just like the
  other override mutations.
- Query-string helper cleanup: `includeExistingWars` no longer has page-local
  parsing/writing in `index.tsx`. Shared `readSearchParamBoolean` /
  `writeSearchParamBoolean` live in `src/lib/searchParams.ts`, and blitz route
  state persists `attackers`, `defenders`, and `includeExistingWars` through
  the blitz state helper at explicit commit points.
- Verification: focused `dropdown-action-button.test.tsx` +
  `blitzState.test.ts` passed (26 tests), focused ESLint on touched UI/blitz
  files passed, `npm run typecheck` passed, and `npm run build` passed with the
  existing sourcemap/chunk-size warnings.

## Recent (2026-04-28 evening pass 13)

- Same-opponent lockout contract: backend `SimEndpoints` now emits directed
  `BlitzPairLockout[]` on `BlitzPlanResponse`, registered in the TypeScript
  generator class list and represented in `src/lib/apitypes.d.ts`. Active wars
  are lockouts regardless of visible existing-war mode; ended wars are lockouts
  only inside `WarSlotRules.sameOpponentLockoutTurns()` (12 turns). The sim
  participation index now reads the same public rule constant.
- Frontend legality now consumes `pairLockouts` in `computeLocalLegalEdges`
  instead of deriving active/recent pair conflicts from `existingWars`. The hook
  filters dismissed war ids before passing pair lockouts into the local graph,
  and manual-declare messages distinguish active same-pair wars from recent
  12-turn lockouts using `rules.sameOpponentLockoutTurns`.
- Verification: focused frontend `blitzLegality.test.ts` +
  `blitzState.test.ts` passed (25 tests), focused ESLint on touched blitz/API
  type files passed, `npm run typecheck` passed, and backend
  `./gradlew.bat test --tests "link.locutus.discord.web.commands.api.SimEndpointsContractTest"`
  passed in `H:\Github\locutus3`.

## Recent (2026-04-28 evening pass 14)

- Generated blitz enum labels: backend command metadata now exports manual
  enum option arrays for `BlitzAssignedWarSource`, `BlitzRebuyMode`,
  `BlitzSideMode`, and `Turn1DeclarePolicy` through `CommandManager2`, so
  `commands.ts` carries the same enum-name source used by other frontend enum
  controls. `Turn1DeclarePolicy` was also added to backend `generateTypeScript`,
  and `src/lib/apitypes.d.ts` now includes its union type.
- Frontend cleanup: `blitzApi.ts` no longer carries page-local blitz mode/source
  arrays or the unused active-override/editable-unit constants. The side-mode
  and rebuy segmented controls read their labels from generated
  `COMMANDS.options[...]` via the shared title-case helper. `blitzApi.test.ts`
  pins both the generated command option arrays and the derived UI labels.
- Verification: focused frontend `blitzApi.test.ts` passed, focused ESLint on
  touched blitz files passed, `npm run typecheck` passed, `npm run build`
  passed with the existing sourcemap/chunk-size warnings, and backend focused
  `CommandManager2Test` + `TsEndpointGeneratorTest` passed in
  `H:\Github\locutus3`.

## Recent (2026-04-28 evening pass 11)

- Exact military overrides: `BlitzBulkOverrideBand` now exposes typed `Integer`
  `ArgInput` controls for per-unit unit count and buys-used overrides for the
  six displayed war units. Soldier/tank/aircraft/ship still have MMR shortcuts,
  but missiles/nukes are explicit exact inputs instead of being implied by MMR
  or max-units behavior. Applying overrides dispatches through the existing
  `set-nation-unit-field-bulk` reducer path, so the request still serializes
  full `unitCountsByMilitaryUnitOrdinal` / `unitsBoughtTodayByMilitaryUnitOrdinal`
  arrays without adding a new DTO shape.
- Unit metadata: the display unit ordinals/emojis and uncapped missile/nuke
  handling now live in `src/pages/war/blitz/blitzMilitaryUnits.ts`, derived from
  generated `COMMANDS.options.MilitaryUnit`. Row details consume the same unit
  metadata instead of carrying a second hard-coded `[0,1,2,3,5,6]` list.
  Regression coverage asserts exact missile/nuke edits persist outside MMR
  shortcuts and `Max units` does not write missile/nuke overrides.
- Verification: focused `blitzState.test.ts` passed (23 tests), focused ESLint
  on touched blitz files passed, `npm run typecheck` passed, and `npm run
  build` passed with existing sourcemap/chunk-size warnings.

## Recent (2026-04-28 evening pass 8)

- Performance/table pass: `DataTable` / `InMemoryDataTable` now expose a
  client-owned row-details mode, explicit virtualization tuning, and an option
  to preserve the current viewport while a replacement client-side model
  resolves. Blitz nation tables opt into those shared hooks, use tighter
  virtual overscan, skip provider-backed detail loading, and keep row detail
  item-height estimates stable. The shared table now memoizes row cells and
  reuses loaded `TablePageRow` objects when a provider swap keeps the same row
  id + raw row tuple reference, so trace/model updates patch changed rows
  instead of replacing every visible row object.
- Trace derived-data pass: fighting-opponent id arrays are now stabilized just
  like legal-opponent arrays, so switching between editable assignment facts and
  trace war facts does not rebuild row tuples when the opponent set is
  unchanged. Trace row-data switching follows the deferred trace frame while
  mutation controls still lock immediately when the slider leaves Turn 0.
- Browser smoke at the roadmap URL in the dev build after `Build tables`: row
  detail toggle mounted 64 row elements instead of the previous 158 and measured
  about ~111ms expand / ~110ms collapse in-page. A traced planner run produced
  130 assignments; moving trace frames kept 64 rows mounted throughout instead
  of emptying the tables. Dev frame-step samples were noisy: first Turn 0 ->
  trace-state transition was ~213-222ms, while ordinary trace frame-to-frame
  samples reached ~86ms in one run and ~147ms in another. Production/React
  profile confirmation is still needed before marking the broader sub-100ms
  performance item complete.
- Verification: focused `DataTable.test.tsx` + `blitzState.test.ts` passed (36
  tests), focused ESLint on touched table/blitz files passed, `npm run
  typecheck` passed, and `npm run build` passed with the existing sourcemap and
  large-chunk warnings.

## Recent (2026-04-28 evening pass 7)

- Copy TSV pass: replaced the direct clipboard action with
  `BlitzCopyTsvDialog`, following the existing dialog/preview/copy pattern.
  `buildBlitzSheetTsv` now accepts export options, filters assignments by
  attacker alliance before defender rows are rendered, and omits war-type
  suffixes unless explicitly requested. The modal defaults to all attacker
  alliances, exposes All/None controls, previews the TSV, and disables the
  initial-attacks option with the backend data gap visible instead of adding a
  fake column.
- Verification: targeted `blitzState.test.ts` passed (21 tests), focused
  ESLint on the touched blitz files was clean, `npm run typecheck` passed, and
  `npm run build` passed with the existing chunk-size/sourcemap warnings.

## Recent (2026-04-28 evening pass 6)

- Frontend UX cleanup: Select rows now owns expand/collapse rows, selected
  counts, select-visible, clear-selected, and select-matches in one grid; Apply
  overrides moved to the bottom of the override band; run settings is labeled
  `Plan run settings`; execute clear buttons now include the current directed
  attacker/defender off/def war count; the blitz page wrapper no longer caps
  width; and the execute band includes the short declaration/planner hint
  requested in the roadmap.
- Compact table pass: `DataTable` / `InMemoryDataTable` gained opt-in compact
  density, blitz nation tables opt into compact + virtualized rendering, column
  widths were tightened, soldier/tank headers now use the roadmap icons, and
  shared column metadata exposes hover titles for emoji headers. Shared table
  hot-path header/detail handlers were also extracted to keep touched-file ESLint
  clean.
- Shared input/root-layer fix: single-select `ListComponent` controls now expose
  a clear button, so the blitz War Policy `ArgInput` is clearable without a
  page-local workaround. `Badge` now passes standard span attributes so compact
  row-detail chips can carry hover labels.
- Browser smoke at
  `http://127.0.0.1:5173/conflict?id=161&layout=nation#/war/blitz?attackers=Singularity%2C%23ismember&defenders=Rose%2C%23ismember&includeExistingWars=false`
  after `Build tables`: 345 rows loaded; main width/scroll width both 1103px;
  first table width/scroll width 634/632px; hover dispatch measured ~3.6ms;
  single-row expand/collapse improved from ~354/359ms before scoped expansion to
  ~186/184ms in the dev build. Trace stepping was not measured because no trace
  frame was generated in this smoke pass.

## Next

- Performance next pass: run a true production/React profile for row-detail
  toggles and trace stepping once the production-origin CORS issue is removed
  or a same-origin/local proxy is available. The local-API preview is now
  sub-100ms for repeated row-detail toggles and sampled trace stepping, but the
  `main` production preview cannot complete table bootstrap from localhost
  because the remote API rejects that origin.
- Backend-required §1 gaps are closed for this family. Live browser verification
  is blocked until the backend is restarted with the new request DTO/sim code.
  Next smoke target:
  `http://localhost:5173/conflict?id=161&layout=nation#/war/blitz?attackers=Singularity%2C%23ismember&defenders=Rose%2C%23ismember&includeExistingWars=false`.

## Recent (2026-04-28 evening pass 5)

- Manual-draft clearing now targets either directed endpoint. The execute band
  has four explicit actions: attacker off, attacker def, defender off, defender
  def. The reducer clears manual wars by `declarer` or `target`, and the page
  applies the same endpoint selection to transient `removedAssignmentKeys` so
  current planner assignments disappear from slot counts/table details on the
  matching side and direction.
- Deleted the dead `keep-run-assignments` reducer action and its merge helpers.
  `buildBlitzPlanRequest` continues to send only explicit `manualWars`, which
  keeps planner assignments display/edit state separate from canonical planned
  wars.
- Blitz-local lint cleanup: `BlitzNationTable` and `useBlitzDerivedData` now
  keep row/legal-opponent caches as stable cache objects instead of reading
  refs during render, `useBlitzRowHover` updates its latest-input ref in an
  effect, and checkbox handlers in `BlitzControlBands` are stable callbacks.
  Targeted ESLint for the touched blitz files is green.

## Recent (2026-04-28 evening pass 4)

- Page split: `index.tsx` no longer renders the dual `NationTableSection`
  block or wires the `WarningDisclosure`; that markup lives in
  `src/pages/war/blitz/BlitzResultTables.tsx`. The derived-data plumbing
  (assignments / existingWars filter, activePairConflictWars, war-fact
  builders, fighting/legal opponent maps, the local-legal-edges cache, and
  the per-nation opponent-id array cache) lives in
  `src/pages/war/blitz/useBlitzDerivedData.ts`. The page now feeds the
  hook (`useBlitzDerivedData`) one input record and consumes a flat output
  shape, so `index.tsx` no longer holds the legal-edges or opponent-id
  refs and no longer threads `buildDirectedWarFacts` /
  `buildTraceDirectedWarFacts` / `computeLocalLegalEdges` directly.
- `formatBlitzWarning` no longer reads `warning.detail` even on the
  unknown-code fallback path. Every defined `BlitzWarningCode` is
  reconstructed from primitives, and an unrecognized code falls back to
  the bare enum name. Removing warning detail from the web payload cannot
  change rendered text; the frontend dependency is fully gone.
- File sizes: `index.tsx` 774 → 686. New: `BlitzResultTables.tsx` (~95),
  `useBlitzDerivedData.ts` (~165).

## Recent (2026-04-28 evening pass 3)

- `BlitzNationTable.tsx` decomposed into focused modules. `index.tsx` /
  `BlitzNationTable.tsx` no longer carry the column defs, expander markup,
  shared style helpers, war-fact builders, or rules context:
  `BlitzNationColumns.tsx` (172) owns `NATION_COLUMNS` plus the cell
  renderers; `BlitzNationRowDetails.tsx` (227) owns
  `NationReadOnlyDetails`; `blitzNationStyles.ts` (34) owns
  `unitPercentStyle` / `buildMilitarizationProgressStyle`;
  `blitzWarFacts.ts` (77) owns `buildDirectedWarFacts` /
  `buildTraceDirectedWarFacts`; `BlitzRulesContext.tsx` (9) owns the rules
  React context. `BlitzNationTable.tsx` is now 402 lines and re-exports
  the rules context plus war-fact builders so existing import sites
  (`index.tsx`, tests) keep working without churn.
- Per-row tuple cache: `buildNationTableData` (in `BlitzNationTable.tsx`)
  now takes a `NationRowCache` and reuses the same row tuple by reference
  when (nation, edit, effective view, trace, fightingIds, legalIds, draft
  slot counts, rules, label map) are all referentially unchanged. Each
  `NationTableSection` owns one stable row cache object. Editing one override
  only rebuilds that one row tuple — the other ~199 keep stable identity,
  which lets the virtualized renderer skip them.
- Stable `legalOpponentIdsByNationId`: `useBlitzDerivedData` owns a stable
  opponent-id cache object that reuses the previous `number[]` for a nation
  when the sorted opponent ids didn't change. Without this, a single-nation
  override edit would recompute every row's `legalIds` array with a fresh ref
  and defeat the per-row tuple cache above.
- `BlitzWarning.detail` is no longer required for human-readable web text.
  `blitzWarningFormat.ts` (`formatBlitzWarning`) reconstructs the message
  per `BlitzWarningCode` from `attackerNationId + defenderNationId +
  warId + nation labels`. `BlitzWarningDisclosure.tsx` calls the formatter
  instead of reading `warning.detail`. The web DTO is now detail-free via
  `BlitzPlanWarning`; the internal backend `BlitzWarning.detail()` remains
  for non-web callers that still emit legacy sheet messages.

## Recent (2026-04-28 evening pass 2)

- Incremental local legality cache: `blitzLegality.ts` exports
  `LocalLegalEdgesCache` / `createLocalLegalEdgesCache()`. The hover/manual-
  declare path in `index.tsx` keeps a `localLegalEdgesCacheRef` and feeds it
  into `computeLocalLegalEdges`. Cache key per directed pair is
  `(declarerView ref, targetView ref, declarerSlotsRemaining,
  targetSlotsRemaining, hasActivePairConflict, sideModeOrdinal, rules)`.
  Editing one nation invalidates only the O(N) pairs touching it; all other
  pairs reuse cached `LegalEdgeBlockReason[]` arrays. The pure function
  signature stays referentially transparent — a missing cache yields the
  same result as a cache hit.
- Manual-declare validation extracted into pure
  `src/pages/war/blitz/blitzManualDeclare.ts` (`validateManualDeclarations`),
  consuming the shared `LocalLegalEdges`, `BlitzNationLabel` map, and slot
  accounting. Returns `{drafts, invalidMessages}` with no React/dialog deps.
- Operator bands extracted into `src/pages/war/blitz/BlitzControlBands.tsx`
  (`BlitzSelectRowsBand`, `BlitzBulkOverrideBand`, `BlitzPlanRunSettingsBand`,
  `BlitzExecuteBand`, `BlitzTraceSlider`). The bulk override band owns its
  own draft state and emits `BulkOverrideValues` to a single
  `applyBulkOverrides` reducer-dispatcher; the parent page no longer holds
  nine bulk draft `useState` hooks or eight per-field setters.
- Stage 1 form extracted into `src/pages/war/blitz/BlitzStage1Form.tsx`
  (selectors + include-existing-wars toggle + Build tables button).
- File sizes: `index.tsx` 1059 → 801. New: `BlitzControlBands.tsx` (312),
  `blitzManualDeclare.ts` (131), `BlitzStage1Form.tsx` (60). Pending:
  `BlitzNationTable.tsx` (784) further decomposition (column defs, row
  details, war-fact builders are co-located but each is independently
  extractable).



- Score recomputation: `BlitzMilitaryRules` gained `researchScoreByOrdinal`,
  `projectScore`, `unitScoreByOrdinal`, and `unitScoreCappedAt50ByOrdinal`
  (populated only for the six score-counted units; INFRASTRUCTURE is
  excluded because its contribution comes from the separate infra/40 term).
  `BlitzNationRow.score` was dropped from the DTO. The frontend gained
  `computeBlitzNationScore` (single source of truth, mirrors
  `PW.computeNonInfraScoreBase` / `PW.scoreBreakdown`) and an
  `effectiveScore` field on `BlitzEffectiveNationMathView` populated by
  `applyBlitzNationEdit`. `isInWarRange` now consumes
  `(declarerScore, targetScore, rules)`; `computeLocalLegalEdges` and
  `formatLocalBlockReason` feed it from the effective view, so editing
  projects, research, military, or infra updates war-range filtering and
  hover overlays without a planner rerun. `getSideRows` sorts with the
  base-score helper so display order stays stable across edits, and
  `buildBlitzSheetTsv` recomputes the score column from rules + base inputs.

## Recent (2026-04-28)

- Decomposition: lifted `NationTableSection`, `NationReadOnlyDetails`,
  `NATION_COLUMNS`, the war-fact builders, the effective-color helper, and
  `BlitzRulesContext` into `src/pages/war/blitz/BlitzNationTable.tsx`
  (~782 lines). Lifted `WarningDisclosure` into
  `src/pages/war/blitz/BlitzWarningDisclosure.tsx`. `index.tsx` is down
  from 1813 → 1047 lines. Each module is testable in isolation.
- Per-nation effective-view cache: editing one override no longer rebuilds
  every other nation's `applyBlitzNationEdit` view. The `effectiveCacheRef`
  in `index.tsx` reuses cached views when (row, edit, rules) refs are
  unchanged. The reducer already keeps unchanged edit refs stable
  (`{ ...state.nationEditsById }`), so per-keystroke cost drops from
  O(N) full edit applications to O(1) for the touched nation.
- Dead `legalEdges` consumers removed: `getLegalManualWarDeclarerIds` and
  `getLegalManualWarTargetIds` in `blitzState.ts` and the corresponding test
  block were the last frontend code reading
  `BlitzPlanResponse.legalEdges`. Hover and manual-declare validation
  already migrated to `computeLocalLegalEdges`. The `BlitzLegalEdge[]`
  field on the DTO is now end-to-end unread by the frontend; backend
  emission is the next thing to drop.

## Recent (2026-04-28 earlier)

- Local legality: hover overlay and manual-declare validation now run
  through `computeLocalLegalEdges` in
  `src/pages/war/blitz/blitzLegality.ts`. Backend `legalEdges` is no longer
  consulted for hover/validation because it goes stale on local edits
  (`clearBeige` / `clearVacationMode` / `forceActive` / project / research /
  military edits). Local computation walks attacker × defender pairs, runs
  `evaluatePairLegality` against effective state plus draft slot accounting,
  and emits structured `LegalEdgeBlockReason[]` per directed edge.
  `formatLocalBlockReason` produces precise per-pair messages for the manual-
  declare error modal. Beige declarers are intentionally NOT blocked
  (only `target-beige` is a reason) per game rules.
- Effective color: `effectiveColorOrdinal` swaps `BEIGE`→`GRAY` on the row
  swatch when `effectiveNation.beigeTurns === 0`. Ordinals come from
  generated `NATION_COLOR_LABELS`; no hand-coded ordinal constants.
- Lag: `runRequestJson` was the worst offender — `JSON.stringify` of the
  full planner request ran on every state change. Replaced with a
  ref-backed `buildRunRequestJson` callback invoked only on Run-planner
  click. `effectiveNationById` is now computed once at the page level and
  passed down to both `NationTableSection` instances (was being recomputed
  three times).
- Imperative hover: `useBlitzRowHover` (in
  `src/pages/war/blitz/useBlitzRowHover.ts`) attaches one delegated
  pointerover/pointerleave handler per section and toggles hover styling
  classes (`blitz-hover-*`) directly on row elements via their
  `data-blitz-row-nation-id` attribute. The relationship maps live in a
  ref so handlers stay current across re-renders without reattaching. CSS
  rules in `src/index.css` colorize the `blitz-hover-*` classes. Net
  effect: hovering a row no longer triggers any React re-render of the
  table section. Removed the page-level `hoveredNationId` /
  `useDeferredValue` plumbing and the cascade of hover-derived `useMemo`s.
- File decoupling: extracted legality (~321 lines) into `blitzLegality.ts`
  and the hover behavior (~160 lines) into `useBlitzRowHover.ts`.
  `index.tsx` is down from 2058 → 1799 lines and the two new modules are
  testable in isolation.

## Remaining Acceptance Gaps

- Backend `BlitzPlanResponse.legalEdges` is now unread by the frontend AND
  the backend no longer fans per-edge `BlitzValidator` rejections /
  `ACTIVE_PAIR_CONFLICT` markers into the global `warnings[]` list — those
  live only on `BlitzLegalEdge.blockedReasonOrdinals` now. The 46899-warning
  explosion at 200×200 is resolved. Remaining (lower priority): drop the
  legal-edge slice of `BlitzPlanResponse` / `apitypes.d.ts` since nothing
  reads it. Warning detail has already been removed from the web payload via
  `BlitzPlanWarning`; the internal backend field remains for non-web callers.
- Effective score is now recomputed when overrides change projects /
  research / military / infra. `BlitzNationRow.score` was dropped from the
  DTO. `BlitzMilitaryRules` ships score coefficients, the frontend's
  `computeBlitzNationScore` mirrors `PW.computeNonInfraScoreBase` /
  `PW.scoreBreakdown`, and `applyBlitzNationEdit` attaches `effectiveScore`
  on `BlitzEffectiveNationMathView`. War-range checks, hover legality
  formatting, side-row sorting, and the sheet-TSV score column all consume
  it.
- ~~Frontend still owns a redundant nation-name/alliance-name lookup loop~~
  Resolved: `BlitzNationRow` now also carries `loginDayChangeBp` and
  `weeklyActivityBp`, and `BlitzPlanResponse.outsiderNations` carries
  nation/alliance labels for non-population participants in `existingWars`.
  The `lookupByNationId` `useEffect` plus `parseBlitzNationLookupTable`,
  `createBlitzNationLookupArgs`, the `BlitzNationLookupRow` type, and
  `BLITZ_NATION_LOOKUP_COLUMNS` have been deleted. `lookupByNationId` is now
  derived synchronously from `activeResponse.nations` plus
  `activeResponse.outsiderNations`.
- `src/pages/war/blitz/blitzNationMath.ts` no longer hard-codes P&W cap
  math, daily-buy math, MMR layout, war-range, defensive slot cap, or
  project ordinal sets. The backend now emits a `BlitzMilitaryRules` record
  alongside `BlitzPlanResponse` (see `BlitzMilitaryRules.java` and
  `apitypes.d.ts`); the frontend math file reads ordinals, bonuses, slot
  caps, war-range bounds, propaganda multiplier, and project ordinals from
  `activeResponse.rules`. `BlitzRulesContext` provides those rules to
  consumer components, and reducer cases pull them from
  `getActiveBlitzResponse(state)?.rules`. Project/Research/MilitaryUnit enum
  labels still come from generated `COMMANDS.options`. There is no per-edit
  `/blitzplan` round-trip.
- The frontend still hand-builds enum label arrays from
  `COMMANDS.options[...]` for `BlitzSideMode`, `BlitzRebuyMode`,
  `BlitzAssignedWarSource`, `Turn1DeclarePolicy`, and
  `PlannerDiagnostic.Reason` (see `BLITZ_SIDE_MODE_LABELS`,
  `BLITZ_REBUY_MODE_LABELS`, `BLITZ_ASSIGNED_SOURCE_LABELS`,
  `ACTIVE_OVERRIDE_OPTION_LABELS`, `EDITABLE_MILITARY_UNIT_ORDINALS` in
  `blitzApi.ts`). Acceptance: register these enums in `build.gradle` so
  `apitypes.d.ts`/`commands.ts` regenerate with the labels and read from
  `COMMANDS.options` directly. If a given enum cannot be generated, keeping
  a small frontend constant for it is acceptable. (`@AutoRegister` is
  irrelevant — these are generated classes.) Low priority.
- ~~VM/Beige toggle override (set a nation to / from VM and to / from beige in
  the bulk-override band) is not yet exposed~~ Resolved: `BlitzDraftEdit`
  now carries `clearBeige` / `clearVacationMode`, the bulk-override band
  exposes both toggles, `vmTurns` is plumbed through
  `DBNationSnapshot`/`SimNationArrayStore`/`SimNation`, snapshot-backed
  `buildLegalEdges` emits the shared `ATTACKER_VM` / `DEFENDER_VM` /
  `BEIGE_DEFENDER` blockers from effective edited state, and planner
  candidate admission/execution also rejects those edges so VM nations never
  re-enter assignments through a later planner path.
- ~~Frontend has no "let opponents counter on turn 1" toggle; `BlitzPlanRequest`
  has no corresponding flag.~~ Resolved: `BlitzPlanRequest` now carries
  nullable `turn1DeclarePolicyOrdinal`, the run settings band exposes
  `Allow turn 1 counters` for one-sided modes, and `SimEndpoints` validates
  the policy before building request-scoped `SimTuning`.
- ~~The sim does not visibly include defender-side post-blitz declarations even
  with side modes that allow them.~~ Resolved in the backend replay path:
  `PlannerLocalConflict.applyReplayTurn` now emits autonomous legal
  counter-declarations for unhit opponent-side nations on later turns by
  default, and on the initial turn when `Turn1DeclarePolicy.BOTH_FREE` is
  selected. Live browser verification is still pending a backend restart.
- ~~Non-participant existing wars are still simulated by the backend planner.~~
  Resolved: selected-vs-outsider active wars now remain visible/dismissable but
  are represented to planner/replay code as slot-only snapshot release turns,
  not projected wars. Dismissed war ids remove both display and slot effects.
- Placeholder vs literal text confusion is reportedly broader than blitz; the
  blitz page already pivoted to real `{getscore}` / `{getactive_m}` /
  `{login_daychange}` / `{avg_daily_login_week}` placeholders, but the
  underlying ambiguity (where label strings round-trip as user-visible text)
  needs an audit at the shared placeholder/lookup layer rather than a per-page
  fix.
- User-reported planner-side behavior around BOTH-mode / Attackers Only
  post-blitz counter declarations still needs live end-to-end verification
  against a restarted backend, but the backend replay now emits autonomous
  post-blitz counters for unhit opponent-side nations.
- Browser-only interaction lag still needs live UI verification after the
  deferred hover/trace updates; this pass improved the React-side fan-out path,
  but no benchmark or browser profiling capture was recorded yet.

## Known Limits

- Stochastic sample count, seed, and current-turn override are not exposed as UI
  knobs.

## Last Verified Commands

- `H:\Github\locutus3> .\gradlew.bat test --tests "link.locutus.discord.sim.planners.PlannerReplayProjectorTest" --tests "link.locutus.discord.web.commands.api.SimEndpointsContractTest" --tests "link.locutus.discord.web.commands.api.BlitzBothSidesPassTest" --tests "link.locutus.discord.sim.BlitzPlannerTest" --tests "link.locutus.discord.sim.BlitzObjectiveTest" --tests "link.locutus.discord.sim.planners.PlannerConflictExecutorTest"` (2026-04-29 slot-only existing-war pass, BUILD SUCCESSFUL)
- `H:\Github\locutus3> .\gradlew.bat -Pts generateTypeScript` (2026-04-29 turn-1 counter toggle pass, BUILD SUCCESSFUL)
- `H:\Github\locutus3> .\gradlew.bat test --tests "link.locutus.discord.sim.planners.PlannerReplayProjectorTest" --tests "link.locutus.discord.web.commands.api.SimEndpointsContractTest" --tests "link.locutus.discord.web.commands.api.BlitzBothSidesPassTest" --tests "link.locutus.discord.sim.BlitzPlannerTest" --tests "link.locutus.discord.sim.BlitzObjectiveTest" --tests "link.locutus.discord.sim.planners.PlannerConflictExecutorTest"` (2026-04-29 turn-1 counter toggle pass, BUILD SUCCESSFUL)
- `H:\Github\lc_cmd_react> npx vitest run src/pages/war/blitz/blitzState.test.ts src/pages/war/blitz/blitzApi.test.ts src/pages/war/blitz/index.test.tsx` (2026-04-29 turn-1 counter toggle pass, 27 pass)
- `H:\Github\lc_cmd_react> npx eslint src/pages/war/blitz/index.tsx src/pages/war/blitz/BlitzControlBands.tsx src/pages/war/blitz/blitzApi.ts src/pages/war/blitz/blitzState.ts src/pages/war/blitz/blitzState.test.ts src/lib/apitypes.d.ts --max-warnings 0 --quiet` (2026-04-29 turn-1 counter toggle pass, exit 0)
- `H:\Github\lc_cmd_react> npm run typecheck` (2026-04-29 turn-1 counter toggle pass, exit 0)
- `H:\Github\locutus3> .\gradlew.bat test --tests "link.locutus.discord.sim.BlitzPlannerTest" --tests "link.locutus.discord.sim.BlitzObjectiveTest" --tests "link.locutus.discord.sim.planners.PlannerConflictExecutorTest"` (2026-04-29 control-objective sanity pass, BUILD SUCCESSFUL)
- `H:\Github\locutus3> .\gradlew.bat test --tests "link.locutus.discord.sim.planners.PlannerReplayProjectorTest" --tests "link.locutus.discord.web.commands.api.SimEndpointsContractTest.blitzPlanRunEmitsReplayTraceWhenRequested" --tests "link.locutus.discord.sim.BlitzPlannerTest" --tests "link.locutus.discord.sim.BlitzObjectiveTest" --tests "link.locutus.discord.sim.planners.PlannerConflictExecutorTest"` (2026-04-29 defender-counter replay pass, BUILD SUCCESSFUL)
- `runTests: src/pages/war/blitz/blitzLegality.test.ts + src/pages/war/blitz/blitzState.test.ts` (2026-04-28 evening pass 13, 25 pass)
- `npx eslint src/pages/war/blitz/blitzLegality.ts src/pages/war/blitz/blitzLegality.test.ts src/pages/war/blitz/useBlitzDerivedData.ts src/pages/war/blitz/index.tsx src/pages/war/blitz/blitzApi.ts src/pages/war/blitz/blitzState.test.ts src/lib/apitypes.d.ts --max-warnings 0 --quiet` (2026-04-28 evening pass 13, exit 0)
- `npm run typecheck` (2026-04-28 evening pass 13, exit 0)
- `H:\Github\locutus3> .\gradlew.bat test --tests "link.locutus.discord.web.commands.api.SimEndpointsContractTest"` (2026-04-28 evening pass 13, BUILD SUCCESSFUL)
- `runTests: src/components/ui/dropdown-action-button.test.tsx + src/pages/war/blitz/blitzState.test.ts` (2026-04-28 evening pass 12, 26 pass)
- `npx eslint src/components/ui/dropdown-action-button.tsx src/components/ui/dropdown-action-button.test.tsx src/lib/searchParams.ts src/pages/war/blitz/BlitzControlBands.tsx src/pages/war/blitz/blitzState.ts src/pages/war/blitz/blitzState.test.ts src/pages/war/blitz/index.tsx --max-warnings 0` (2026-04-28 evening pass 12, exit 0)
- `npm run typecheck` (2026-04-28 evening pass 12, exit 0)
- `npm run build` (2026-04-28 evening pass 12, exit 0 with existing sourcemap/chunk-size warnings)
- `runTests: src/pages/war/blitz/blitzState.test.ts` (2026-04-28 evening pass 4, page split + warning-detail dependency drop, 19 pass)
- `npx tsc --noEmit -p tsconfig.json` (2026-04-28 evening pass 4, exit 0)
- `runTests: src/pages/war/blitz/blitzState.test.ts` (2026-04-28 evening pass 2, decomposition + incremental legality cache, 19 pass)
- `npx tsc --noEmit -p tsconfig.json` (2026-04-28 evening pass 2, exit 0)
- `runTests: src/pages/war/blitz/blitzState.test.ts` (2026-04-28 score-recompute pass, 19 pass)
- `npx tsc --noEmit -p tsconfig.json` (2026-04-28 score-recompute pass, exit 0)
- `H:\Github\locutus3> .\gradlew.bat -Pts generateTypeScript` (2026-04-28, BUILD SUCCESSFUL after BlitzMilitaryRules gained score coefficients and BlitzNationRow lost `score`)
- `H:\Github\locutus3> .\gradlew.bat test --tests link.locutus.discord.web.commands.api.SimEndpointsContractTest --tests link.locutus.discord.sim.BlitzPlannerTest --tests link.locutus.discord.util.battle.BlitzValidatorTest` (2026-04-28, BUILD SUCCESSFUL)
- `runTests: src/pages/war/blitz/blitzState.test.ts` (2026-04-28 local-legality + imperative hover pass, 20 pass)
- `npx tsc --noEmit -p tsconfig.json` (2026-04-28 local-legality + imperative hover pass, exit 0)
- `runTests: src/pages/war/blitz/blitzState.test.ts` (2026-04-27 VM/beige toggle + draft-request pass, 20 pass)
- `npx tsc --noEmit -p tsconfig.json` (2026-04-27 VM/beige toggle pass, exit 0)
- `H:\Github\locutus3> .\gradlew.bat test --tests link.locutus.discord.web.commands.api.SimEndpointsContractTest --tests link.locutus.discord.sim.BlitzPlannerTest.vmNationsAreExcludedFromPlannerAssignments --tests link.locutus.discord.util.battle.BlitzValidatorTest.attackerVmUsesSharedVmCode` (2026-04-27, BUILD SUCCESSFUL)
- `npx tsc -p tsconfig.json --noEmit` (2026-04-29, post-Stage1-blitzplan-cut, exit 0)
- `H:\Github\locutus3> .\gradlew.bat -Pts generateTypeScript` (2026-04-29, BUILD SUCCESSFUL after BlitzNationRow gained `nationName` and `allianceName`)
- `H:\Github\locutus3> .\gradlew.bat test --tests link.locutus.discord.web.commands.api.SimEndpointsContractTest` (2026-04-29, BUILD SUCCESSFUL)
- `runTests: src/pages/custom_table/DataTable.test.tsx` (2026-04-26)
- `H:\Github\locutus3> .\gradlew.bat -Pts generateTypeScript` (2026-04-28 evening pass 17, BUILD SUCCESSFUL after BlitzWarning/PlannerDiagnostic ordinal response fields)
- `runTests: src/pages/war/blitz/blitzApi.test.ts + src/pages/war/blitz/blitzState.test.ts` (2026-04-28 evening pass 17, 25 pass)
- `npx eslint src/pages/war/blitz/blitzApi.ts src/pages/war/blitz/blitzApi.test.ts src/pages/war/blitz/blitzWarningFormat.ts src/pages/war/blitz/BlitzWarningDisclosure.tsx src/lib/apitypes.d.ts --max-warnings 0 --quiet` (2026-04-28 evening pass 17, exit 0)
- `npm run typecheck` (2026-04-28 evening pass 17, exit 0)
- `H:\Github\locutus3> .\gradlew.bat test --tests link.locutus.discord.commands.manager.v2.impl.pw.CommandManager2Test --tests link.locutus.discord.util.battle.BlitzValidatorTest --tests link.locutus.discord.web.commands.api.SimEndpointsContractTest` (2026-04-28 evening pass 17, BUILD SUCCESSFUL)
- `H:\Github\locutus3> .\gradlew.bat -Pts generateTypeScript` (2026-04-28 evening pass 18, BUILD SUCCESSFUL after `BlitzPlanWarning` web DTO split)
- `runTests: src/pages/war/blitz/blitzApi.test.ts + src/pages/war/blitz/blitzWarningFormat.test.ts + src/pages/war/blitz/blitzState.test.ts` (2026-04-28 evening pass 18, 27 pass)
- `npx eslint src/pages/war/blitz/blitzApi.ts src/pages/war/blitz/blitzApi.test.ts src/pages/war/blitz/blitzWarningFormat.ts src/pages/war/blitz/blitzWarningFormat.test.ts src/pages/war/blitz/BlitzWarningDisclosure.tsx src/lib/apitypes.d.ts --max-warnings 0 --quiet` (2026-04-28 evening pass 18, exit 0)
- `npm run typecheck` (2026-04-28 evening pass 18, exit 0)
- `H:\Github\locutus3> .\gradlew.bat test --tests link.locutus.discord.commands.manager.v2.impl.pw.CommandManager2Test --tests link.locutus.discord.web.commands.binding.value_types.BlitzPlanWarningTest --tests link.locutus.discord.util.battle.BlitzValidatorTest --tests link.locutus.discord.web.commands.api.SimEndpointsContractTest` (2026-04-28 evening pass 18, BUILD SUCCESSFUL)
- `npx playwright screenshot --wait-for-selector "text=Build tables" "http://localhost:5173/conflict?id=161&layout=nation#/war/blitz?attackers=Singularity%2C%23ismember&defenders=Rose%2C%23ismember&includeExistingWars=false" test-results/blitz-smoke-stage1.png` (2026-04-28 evening pass 18, loaded Stage 1; temporary screenshot removed)
- `node -e "... fetch('http://localhost:8080/api/blitzplan', Stage 1 request) ... msgpackr.unpack(...)"` (2026-04-28 evening pass 18, status 200; 346 nations, 0 warnings, 0 diagnostics, 29,848 legal edges)

## Recent Structural Dedup

- Spies removed from blitz workflow (§4.7): `BLITZ_SHEET_HEADER` no longer
  carries a `spies` column; `buildBlitzSheetTsv` no longer emits the spy
  cell; `blitzNationMath.ts` no longer indexes a `SPY_UNIT_ORDINAL`,
  no longer branches on it in `unitCapForMmr` / `dailyBuyCapForMmr`, and
  no longer enriches `unitCapsByMilitaryUnitOrdinal[SPY]` inside
  `applyBlitzNationEdit`. Detail chips already filter to
  soldier/tank/aircraft/ship/missile/nuke through `DETAIL_UNIT_ORDINALS`,
  so the row expander never showed a spy chip. The
  `BlitzWarningCode.DEFENDER_SPY_SLOTTED` ordinal label remains in
  `BLITZ_BLOCKED_REASON_LABELS` only because the array is positionally
  aligned with the backend enum and blitz wars do not emit it.
- Stage 1 `Build tables` now bootstraps via a single `/blitzplan` call with
  `runAssignment=false` / `captureTrace=false`. The backend planner runs the
  populate/normalize prefix and returns a `BlitzPlanResponse` with empty
  `assignments`/`legalEdges`/`diagnostics`. The two old webtable side
  channels (`/pnw/table` DBNation cell scrape with 41-column ordinal
  contract, and `/warsInvolving` 6-column war scrape) and their parsers
  (`parseBlitzInitialNationTable`, `parseBlitzExistingWarsTable`,
  `BLITZ_INITIAL_NATION_COLUMNS`, `BLITZ_EXISTING_WAR_COLUMNS`,
  `createBlitzInitialTableResponse`, `createBlitzInitialNationTableArgs`,
  `createBlitzExistingWarsInvolvingArgs`, plus `mergeLookupMaps` /
  `findNationOverlap` / `formatOverlapError` and the
  `normalizeBlitzResponseExistingWarMode` reducer-side normalization) are
  deleted. Backend `BlitzNationRow` gained `nationName` and `allianceName`
  so the structured response carries display strings without a parallel
  lookup, and overlap rejection is now backend-only
  (`IllegalArgumentException("Nations cannot be on both blitz sides ...")`).
- Backend `BlitzNationRow` record gained `double score` and `int colorOrdinal`
  populated from `DBNation.getScore()` / `getColor().ordinal()` in the only
  construction site (`SimEndpoints.nationRow()`). Frontend planner-response
  rows now carry score/color directly, so future Stage 1 rewrites (replacing
  the `parseBlitzInitialNationTable` cell-parsing with a structured endpoint)
  no longer need a parallel ordinal lookup.
- 13 page-local shadow API interfaces in `blitzApi.ts` (`BlitzNationRow`,
  `BlitzExistingWar`, `BlitzPlanRequest`, `BlitzPlanResponse`,
  `BlitzAssignedWar`, `BlitzObjectiveSummary`, `BlitzReplay*`, etc.) were
  deleted in favor of `import type * as ApiTypes from "@/lib/apitypes"` plus
  a re-export block. The three records whose Java fields are boxed nullable
  (`BlitzDraftEdit` / `BlitzPlanRequest` / `BlitzPlanResponse`) use
  `Omit<...> & {...}` to restore null-ability the TS generator collapsed.
- `WAR_TYPE_LABELS`, `WAR_POLICY_LABELS`, `WAR_STATUS_LABELS`,
  `MILITARY_UNIT_LABELS`, and `NATION_COLOR_LABELS` are now derived from
  `COMMANDS.options[<EnumName>].options` (with title-casing for the human
  ones). Renaming or adding an enum value backend-side automatically flows
  through. The TSV defender-row test was updated to expect the canonical
  enum name (`Att` from `WarType.ATT`) since the backend display name
  (`getName()` → "attrition") is not currently exposed via `COMMANDS.options`.
- `BLITZPLAN` is now imported from `src/lib/endpoints.ts` directly instead of
  re-exported through `blitzApi.ts`.
- Generic helpers `formatWholeNumber`, `percentOfCap`,
  `acronymFromIdentifier`, `titleCaseFromIdentifier` moved from page-local
  definitions into `src/lib/utils.ts`. `index.tsx` no longer keeps inline
  `formatProjectName` / `projectAcronym` and uses the shared functions.
- Frontend-local label arrays remain only for backend enums whose
  `Binding`-registered options do not appear in `COMMANDS.options`:
  `BlitzSideMode`, `BlitzRebuyMode`, `BlitzAssignedWarSource`, plus the
  UI-only `ACTIVE_OVERRIDE_OPTION_LABELS`. Each is comment-flagged so a
  later backend `Binding` registration can cut them.

### Remaining Phase B dedup candidates

- `parseBlitzInitialNationTable` still hand-builds `BlitzNationRow` from
  `/pnw/table` cells (score, color, projects, research, slot counts, reset
  hour). Real fix is a structured `/blitz/initial` endpoint that returns
  `BlitzPlanResponse`-shape data so the frontend stops mirroring backend
  placeholder column ordering and the per-cell ordinal lookups disappear.
- Backend should expose `BlitzSideMode` / `BlitzRebuyMode` /
  `BlitzAssignedWarSource` / `Turn1DeclarePolicy` through the standard
  binding registry so `COMMANDS.options` lists them.
- `mmrOverridesForNation` and the daily-buy-cap math in
  `blitzNationMath.ts` are still client-side. They were intentionally
  preserved this turn for UI responsiveness, but the same math runs
  server-side in `SimEndpoints.draftSnapshots`. Either keep the client
  copy with a clear comment or replace with a small `/blitz/preview-edit`
  request that returns the new caps for the affected nations.

- Local shadow wrappers around `parsePositiveInt`/`parseNonNegativeInt`
  (`toPositiveInt`, `toNonNegativeInt`, `toClampedPositiveInt`,
  `toTrimmedOrNull`) are gone from `blitzState.ts` and `blitzNationMath.ts`;
  call sites use the shared utils directly. The 5-alias block at the top of
  `blitzApi.ts` (`toPositiveInt`/`toNumber`/`toInt`/`toText`/`toBasisPoints`)
  was removed and all its usages now reference the shared parsers by their
  real names. Horizon clamping is now an inlined helper rather than a generic
  numeric util pretending to live in the page.
- Generic webtable cell parsers (`parseCellText`, `parseFiniteNumber`,
  `parseInt32`, `parsePositiveInt`, `parseNonNegativeInt`,
  `parseActivityBasisPoints`) plus display formatters (`formatDecimal`,
  `formatInactiveMinutes`, `formatActivityBp`) and the
  `labelFromOrdinal` / `ordinalFromCell` enum-cell helpers now live in
  `src/lib/utils.ts`. Blitz files import from there instead of
  redefining the same helpers two or three times.
- A new `src/lib/placeholders.ts` exposes a typed `placeholder<T, C>()` /
  `placeholderColumns()` helper. Blitz column arrays
  (`BLITZ_NATION_LOOKUP_COLUMNS`, `BLITZ_INITIAL_NATION_COLUMNS`,
  `BLITZ_EXISTING_WAR_COLUMNS`) are built through small `dbn` / `dbwar`
  command-name-checked wrappers around it; the previous raw `"{getX}"`
  string arrays are gone, and command renames will surface a TS error
  instead of silently emitting an unknown placeholder.
- `blitzApi.ts` no longer redeclares `warsbetween` / `warsinvolving`
  endpoints. The page imports the shared `WARSINVOLVING` from
  `src/lib/endpoints.ts`. `createBlitzExistingWarsArgs` (the unused
  side-A/side-B variant) was removed.
- War-mechanics constants used in multiple places
  (`WAR_RANGE_MIN`, `WAR_RANGE_MAX`, `DEFENSIVE_SLOT_CAP`,
  `MILITARY_PROJECT_NAMES`) now live in `blitzNationMath.ts` as the
  single source. `index.tsx` and `blitzApi.ts` import from there.

## Blockers

- Full repo lint remains a non-green verification command because of the
  existing repo-wide strict no-inline-handler/perf lint profile and unrelated
  lint failures documented in earlier frontiers. The touched blitz files pass a
  targeted ESLint command.
