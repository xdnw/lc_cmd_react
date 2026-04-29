# Blitz Planner Cleanup Roadmap

Live workstream for `/war/blitz` (frontend at `lc_cmd_react`, backend at
`H:\Github\locutus3`). Companion to `docs/ACTIVE_FRONTIER.md` and
`H:/Github/locutus3/docs/BLITZ_PLANNER_REPLAY_PLAN.md`. The page is reachable
at e.g.
`http://localhost:5173/conflict?id=161&layout=nation#/war/blitz?attackers=Singularity%2C%23ismember&defenders=The+Knights+Radiant%2C%23ismember&includeExistingWars=false`.
`http://localhost:5173/conflict?id=161&layout=nation#/war/blitz?attackers=Singularity%2C%23ismember&defenders=The+Knights+Radiant%2C%23ismember&includeExistingWars=false&forceActive=true&clearBeige=true&clearVM=true&unitMmr=5553&avgInfra=2500`


This roadmap intentionally retains specifics. Do not collapse items into vague
direction; each item names the seam, constant, component, or contract it
touches.

User noted issues:
- [x] even if i change `simulate turns` in the frontend, the trace is only a few turns long. Done: backend `blitzPlan` accepts `horizonTurns` in `1..720`; the React request helper defaults to `72`, clamps invalid input to `72`, and clamps high input to `720` before submit.
- [x] Allow turn 1 counters doesn't assign any counters it seems?, and the sim trace often has the defending side not declare any wars (even past turn 1) (though sometimes it does). Done: backend replay now treats active wars as the per-turn attack owner, lets free opponent-side nations counter on turn 1 under `ATTACKERS_OPEN_THEN_FREE_DEFENDERS_COUNTER`, lets `BOTH_FREE` bypass that gate, and keeps autonomous counter wars attacking on later turns.
- [x] if I set the war goal to control, max military, force active etc. a lot of nations for a blitz don't declare any wars, and then some declare max wars (e.g. 7/7) (which is a sign they over extend, especially if they get countered (which they don't because the defending side doesn't seem to counter properly?)). It makes no sense. Blitzing is the best time to declare, and control goal I would expect to see (when force active/mmr etc) a more even distribution of say some reasonable number of war declares rather than 0 declares and sporadic max declares, and the opponent not countering. Done for the identified opening/terminal mismatch: `TeamWarControlView` now exposes active-war target pressure and future-war leverage from planner-local baseline/current primitive state, and `ControlObjective` / `BalancedBlitzObjective` terminal scoring consume those metrics so local search no longer drops strategic probing wars as pure unit-loss noise. A fixed-time 200v200 x 720-turn planner remains a separate architecture item.
- [ ] Broader issue. Do not just patch the narrowest issue whilst leaving frontend declare mechanics not fully correct. The frontend needs to properly determine legal declares  (to avoid roundtrip with backend for interactions) and not have an incorrect model that diverges from the game mechanics. It should ideally avoid duplicating constants (i.e. have the backend generate constants for the frontend or some other way to avoid a maintenance burden)
- [ ] The page is still laggy (interaction, hovering etc.). It is better but still far laggier than needed.
  Per-nation effective-view cache (`effectiveCacheRef` in `index.tsx`) now
  reuses cached `applyBlitzNationEdit` views when row/edit/rules refs are
  unchanged. Editing one override no longer rebuilds 200 effective views.
  The reducer already keeps unchanged edit refs stable. The pair-scan in
  `computeLocalLegalEdges` is now also incremental: a
  `LocalLegalEdgesCache` (`createLocalLegalEdgesCache()` in
  `blitzLegality.ts`) is held by `index.tsx` via
  `localLegalEdgesCacheRef` and reuses cached `LegalEdgeBlockReason[]` per
  directed pair when (declarerView ref, targetView ref, slotsRemaining,
  hasActivePairConflict, sideModeOrdinal, rules) are all unchanged. Editing
  one nation now only invalidates the O(N) pairs touching that nation
  instead of the full O(N²) attacker×defender grid. Pure-function semantics
  preserved (no cache yields the same result as a hit). The row-tuple
  cache landed too: `buildNationTableData` (in `BlitzNationTable.tsx`)
  now keeps a per-section `NationRowCache` and reuses the same row tuple
  by reference when (nation, edit, effective view, trace, fighting/legal
  opponent id arrays, draft slot counts, rules, label map) are all
  unchanged. `legalOpponentIdsByNationId` is also held in a page-level
  ref-stable cache so a one-nation edit doesn't replace every row's
  `legalIds` array with a fresh reference and defeat the row tuple
  cache. Net effect: editing one override now only rebuilds that one
  row tuple, not all ~200. The compact table pass now opts blitz tables
  into shared compact density + virtualization and scopes expanded row ids
  per side before they reach `NationTableSection`, so toggling an attacker
  detail row does not replace defender table expansion props. Browser smoke
  at the roadmap URL after `Build tables` loaded 345 rows with no main
  horizontal overflow, measured hover dispatch at ~3.6ms, and measured
  single-row expand/collapse at ~186/~184ms in the dev build. The next
  shared-table performance pass added client-owned row details, tighter blitz
  virtualization, stable dynamic item-height estimates, memoized row cells,
  viewport preservation across client model swaps, page-row reuse by row id +
  raw tuple reference, and stable fighting-opponent id arrays. Dev smoke after
  those changes mounted 64 row elements, measured about ~111ms expand / ~110ms
  collapse in-page, and kept 64 rows mounted through trace slider steps instead
  of emptying both tables. Ordinary trace frame-to-frame samples reached ~86ms
  in one run but remained noisy (~147ms in another); the first Turn 0 ->
  trace-state transition still sampled around ~213-222ms in dev. The next
  shared-table pass made controlled row expansion owner-driven instead of
  mirroring every expansion prop change through the table controller/export
  snapshot, and stabilized the virtualized row wrapper component across
  expansion/model updates. `DataTable.test.tsx` now guards that controlled
  expansion renders client details without rerunning the provider query or
  publishing a new table snapshot. Browser smoke against a local-API preview
  after `Build tables` loaded 346 rows, mounted 66 table rows, measured repeated
  row-detail expand/collapse at ~83/~8ms for the first warm sample and then
  ~50/~8-10ms, and measured traced planner steps at ~70ms for Turn 0 ->
  trace-state, then ~97ms, ~99.6ms, and ~57ms returning to Turn 0. `npm run
  build` passed for `main`, but true main-mode production profiling at
  localhost is blocked because `https://api.locutus.link/api/query` rejects the
  local origin with CORS; a same-origin/proxy setup is still needed before
  closing the broader production-profile acceptance item.
- [ ] Stop producing extremely coupled, gigantic files. The blitz page is
  decomposed: legality (`computeLocalLegalEdges`,
  `evaluatePairLegality`, `formatLocalBlockReason`,
  `LocalLegalEdgesCache`) lives in
  `src/pages/war/blitz/blitzLegality.ts`; manual-declare validation
  (`validateManualDeclarations`) is a pure function in
  `src/pages/war/blitz/blitzManualDeclare.ts`; the four operator bands
  plus the trace slider live in
  `src/pages/war/blitz/BlitzControlBands.tsx`
  (`BlitzSelectRowsBand`, `BlitzBulkOverrideBand`,
  `BlitzPlanRunSettingsBand`, `BlitzExecuteBand`, `BlitzTraceSlider` —
  the bulk band owns its own draft state and emits a single
  `BulkOverrideValues` payload, replacing nine parent-held draft
  `useState` hooks); the Stage 1 selectors form lives in
  `src/pages/war/blitz/BlitzStage1Form.tsx`; the nation table column
  defs and cell renderers live in
  `src/pages/war/blitz/BlitzNationColumns.tsx` (172); the read-only
  expander lives in `src/pages/war/blitz/BlitzNationRowDetails.tsx`
  (227); the militarization/unit-percent style helpers live in
  `src/pages/war/blitz/blitzNationStyles.ts` (34); the rules React
  context lives in `src/pages/war/blitz/BlitzRulesContext.tsx` (9);
  war-fact builders (`buildDirectedWarFacts`,
  `buildTraceDirectedWarFacts`) live in
  `src/pages/war/blitz/blitzWarFacts.ts` (77); the shared
  `BlitzWarning` formatter (`formatBlitzWarning`) lives in
  `src/pages/war/blitz/blitzWarningFormat.ts`. The dual-table render
  block (both `NationTableSection`s + `WarningDisclosure`) lives in
  `src/pages/war/blitz/BlitzResultTables.tsx`. The derived-data
  plumbing (assignments / existingWars filter, war-fact builders,
  fighting/legal opponent maps, local-legal-edges cache, per-nation
  opponent-id cache) lives in
  `src/pages/war/blitz/useBlitzDerivedData.ts`. The warnings disclosure
  component itself stays in
  `src/pages/war/blitz/BlitzWarningDisclosure.tsx`. `index.tsx` is
  down from 1813 → 1059 → 801 → 686 lines (page composition + reducer
  wiring + manual-declare orchestration only). `BlitzNationTable.tsx`
  is down from 784 → 402 lines and now contains only
  `NationTableSection`, `buildNationTableData`, and small pure helpers
  (effective color, slot accounting). Each module is testable in
  isolation.
- [ ] Switch typescript generator in backend (build.gradle) to output number based enums if that helps e.g. <mapEnum>
Specifies how enums will be mapped. Supported values are:
asUnion - creates type alias to union of string enum values
asInlineUnion - creates union of enum values on places where the enum is used
asEnum - creates string enum. Requires TypeScript 2.4
asNumberBasedEnum - creates enum of named number values
Default value is asUnion.
See also nonConstEnums parameter.
Type: cz.habarta.typescript.generator.EnumMapping
Required: No


## 0. Working Principles (non-negotiable)

- [ ] No bespoke blitz reimplementation of types, labels, constants,
  endpoints, or generic UI components. The blitz page must use existing
  frontend primitives (e.g. `ArgInput`, `RenderResponse`, shared table stack
  under `src/pages/custom_table`, `src/components/cmd/*`,
  `src/lib/placeholders.ts`, `src/lib/endpoints.ts`, `src/lib/utils.ts`,
  `src/lib/commands.ts`) or extend them in shared code, not in the blitz
  folder.
- [ ] No frontend reimplementation of game mechanics (unless it avoids a roundtrip, and if so, do it in a way that best avoids a maintenance burden) or P&W constants
  (war range, unit caps, daily buy caps, MMR ordinals, project bits,
  research bits, slot caps, color/beige semantics). Generated constants
  alongside `apitypes.d.ts` / `commands.ts`, or pre-computed `BlitzNationRow`
  fields, are the source of truth.
- [ ] No silent backend round-trip per keystroke. Tradeoff favors
  pre-computed snapshot fields and generated constants over latency-adding
  edit roundtrips.
- [ ] DTOs MUST NOT use strings for project names or research keys;
  ordinals only. `@Command` signatures stay strongly typed
  (`Set<Project>`, `Map<Research, Integer>`, `WarPolicy`, `MMRDouble`, etc.).
- [ ] Placeholder access stays typed via `src/lib/placeholders.ts`. Bare
  label strings like `"score"`, `"inactive"`, `"login_chance"`,
  `"weekly_activity"` MUST NOT round-trip as data.
- [ ] If the backend genuinely does not support something needed for an
  item below, the agent must surface that as a backend gap rather than
  hallucinate UI for a missing capability.

## 1. Critical Correctness / Strategy

### 1.1 VM enforcement

- [x] Declares involving a VM nation (either side) must be illegal,
  regardless of `includeExistingWars`. Today VM nations are still
  assignable.
- [x] Plumb `vmTurns` through `DBNationSnapshot` / `SimNationArrayStore` /
  `SimNation` (currently absent).
- [x] Filter VM declarers and VM targets in
  `SimEndpoints.buildLegalEdges(...)`.
- [x] Add `BlitzWarningCode` coverage so manual declares against VM nations
  reject with the existing `ATTACKER_VM` / `DEFENDER_VM` codes (validator
  already defines them — wire them through `legalEdges[]`).
- [x] Pin in `BlitzValidatorTest` and a planner-level VM-direction test.

### 1.2 12-turn / active-war lockout

- [x] Manual decls must reject any nation that had a war in the past 12
  turns or has any active war involving the proposed pair. Done: backend
  `SimEndpoints` now emits directed `BlitzPairLockout[]` entries on every
  `BlitzPlanResponse`, independent of `includeExistingWars`; active wars are
  lockouts regardless of age, and recent ended wars are lockouts only inside
  `WarSlotRules.sameOpponentLockoutTurns()` (12 turns). The same response field
  feeds backend legal edges and frontend local legality.
- [x] Reuse the existing same-opponent active/recent lockout that already
  runs independently of `includeExistingWars`; do not invent a parallel
  client-side check. Done: frontend `computeLocalLegalEdges` consumes backend
  `pairLockouts` directly, filters dismissed war ids in `useBlitzDerivedData`,
  and produces distinct active vs recent block reasons for hover/manual-declare
  validation without reading stale `legalEdges` or deriving timing from visible
  `existingWars`.

### 1.3 Beige enforcement and toggle

- [x] Beige defenders remain illegal targets (already enforced in
  `SimWorld`); confirm the reject path surfaces `BEIGE_DEFENDER` in
  `legalEdges[]` and in manual-declare error modals.
- [x] Add a per-nation Beige toggle (clear beige) in the bulk-override
  band. `DBNationSnapshot` already has `Builder.beigeTurns(int)` —
  `BlitzDraftEdit.clearBeige` flips it to `0` inside
  `SimEndpoints.draftSnapshots`.
- [x] Color choice when forcing "not beige" is out of scope for the sim;
  pick whichever (alliance color / prior color / gray) is simplest.

### 1.4 VM toggle override

- [x] Add a per-nation VM toggle (clear VM) in the bulk-override band.
  Exact remaining VM turn count is irrelevant; only "in VM" vs "not in VM"
  matters.
- [x] Requires the VM plumbing from §1.1 plus a `clearVacationMode` field
  on `BlitzDraftEdit` honored in `buildLegalEdges` and snapshot
  construction.

### 1.5 War-goal selection (objective)

- [x] Add a war-goal chooser to the run controls with options: damage,
  net damage, minimum damage received, control, balanced. Done: the frontend
  reads generated `COMMANDS.options.BlitzObjective` labels, renders the chooser
  only when multiple backend objectives are present, and sends
  `objectiveOrdinal` on preview/run requests.
- [x] Backend gap: `TeamScoreObjective` only has `DamageObjective` today
  (`SimEndpoints` hard-codes it at lines ~525, ~624, ~1026). Done:
  `BlitzObjective` owns `NET_DAMAGE` (existing default), `DAMAGE`,
  `MINIMUM_DAMAGE_RECEIVED`, `CONTROL`, and `BALANCED`; each maps to a real
  `TeamScoreObjective` with explicit opening/terminal scoring plus component
  retention/admission policy where needed. `SimEndpoints` resolves
  `BlitzPlanRequest.objectiveOrdinal` before planner execution.
- [x] "Control" requires a new metric (GC/AS owners) which
  `OpeningMetricVector` does not currently carry. Done: opening control and
  future-war leverage metrics are consumed by `ControlObjective`, and terminal
  control reads active-war GC/AS/blockade ownership plus resistance through
  `TeamWarControlView` implemented by `PlannerLocalConflict`.
- [x] "Balanced" likely composes existing score deltas; spec the weight
  vector explicitly, not as a profile name. Done: `BalancedBlitzObjective`
  explicitly blends immediate harm, self-exposure, control leverage,
  future-war leverage, and resource swing.
- [x] Wire as `int objectiveOrdinal` (or `BlitzObjectiveWeights`) on
  `BlitzPlanRequest`; do not ship a UI chooser without real
  implementations. Done as nullable `objectiveOrdinal` on the request DTO,
  with `null` preserving the existing net-damage default.

### 1.6 Strategic sanity for control objective

- [x] Investigate reported behavior where the planner assigns weak
  down-declares and leaves strong opponents untouched under control-style
  goals. Audit candidate-edge scoring and admission policies for the new
  goals with live/population-shaped data. Done: backend opening metrics now
  carry explicit `targetPressure` computed from defender score and military
  pressure relative to the attacker. `ControlObjective` and
  `BalancedBlitzObjective` consume it, while `NET_DAMAGE` remains unchanged.
  The opening evaluator seeds target pressure into the no-action baseline, so
  target pressure ranks useful admitted edges but does not make a bad first
  attack useful by itself.
- [x] Add at least one assertion-level test that, for a population where
  the strongest defender is in war range, the strongest defender is not
  systematically excluded. Done: `BlitzPlannerTest` now asserts the control
  objective assigns the strongest in-range defender in a mixed synthetic pool,
  plus a regression where the old scoring spent every slot on easy
  down-declares while a high-threat in-range defender was reachable.

### 1.7 Defender-side post-blitz declarations

- [x] The sim must let the defender side declare counter-wars after the
  initial blitz (when not disabled), and those declarations must appear in
  the trace. Done: replay capture now passes side-aware counter declarers and
  targets into `PlannerLocalConflict`; unhit opponent-side nations can
  autonomously declare legal counter-wars on later trace turns.
- [x] Today `PlannerLocalConflict.applyReplayTurn` only plays back the
  planner-fixed assignment and never autonomously emits defender
  counter-declarations. Done: `applyReplayTurn` now invokes an autonomous
  counter declaration pass that checks free offensive/defensive slots, VM,
  beige target state, score range, same-team, active same-pair conflicts, and
  base active-opponent conflicts before declaring and simulating the opening.
- [x] `Attackers Only` means defenders cannot declare in the initial
  blitz turn but CAN counter on later turns. Done: `SimEndpoints` supplies
  defender-side snapshots as counter declarers and attacker-side snapshots as
  counter targets for `ATTACKERS_ONLY` replay, with the reverse direction for
  `DEFENDERS_ONLY`; `BOTH` does not add autonomous counters.

### 1.8 Turn-1 counter toggle

- [x] Add a UI toggle "let opponents we did not declare on counter on
  turn 1" exposed as a `BlitzPlanRequest` field. Done: the run settings band
  now shows `Allow turn 1 counters` for one-sided blitz modes, driven by the
  generated `Turn1DeclarePolicy` enum names. The frontend serializes
  nullable `turn1DeclarePolicyOrdinal` on preview and run requests, and the
  generated `apitypes.d.ts` includes the backend field.
- [x] Backend: `Turn1DeclarePolicy` enum exists at
  `src/main/java/link/locutus/discord/sim/Turn1DeclarePolicy.java` and
  `SimTuning.turn1DeclarePolicy()` reserves a slot. Done: `BlitzPlanRequest`
  accepts `turn1DeclarePolicyOrdinal`, `SimEndpoints` validates it and builds
  request-scoped `SimTuning`, and `PlannerLocalConflict` uses that policy to
  allow or block initial-turn autonomous counter declarations. Tests cover the
  default no-initial-counter behavior, the `BOTH_FREE` initial-counter path,
  and invalid ordinal rejection.

### 1.9 Non-participant existing wars

- [x] Wars that don't have BOTH sides among the selected populations
  must be visible in the planner and dismissable, but MUST NOT be
  simulated. Done: endpoint context construction converts included active
  wars into snapshot-owned slot facts. Selected-vs-outsider wars remain in
  `existingWars[]` for display/dismissal and active-opponent context, but are
  not seeded as projected wars in the local replay/sim state.
- [x] MVP heuristic: assume the slot frees up after `N` turns derived
  from current MAP and resistance. Picking a winner / beige time is out
  of scope. Done: slot-only wars get release turns from a simple
  MAP/resistance heuristic, clamped to the active-war horizon, without trying
  to choose a winner or calculate beige outcome.
- [x] Implementation seam: attach to slot accounting in
  `buildLegalEdges` / `PlannerLocalConflict` and skip the war's
  resolution loop while still decrementing the slot for `turnsLeft` (or
  the heuristic estimate). Done: `SimEndpoints` rebuilds snapshot current-war
  counts from the non-dismissed backend war set and annotates non-participant
  wars with slot-only release turns; `PlannerLocalConflict` decrements those
  held slots as turns advance and never creates a `PlannerProjectedWar` for
  them.
- [x] Decoupled so the heuristic can be improved later without rewriting
  callers. Done: the heuristic is endpoint-local, while planner/replay code
  only consumes release-turn arrays already present on `DBNationSnapshot`.

## 2. UI / UX (Stage 1, Layout, Inputs)

### 2.1 Stage 1 contract (already enforced — keep regression-proof)

- [x] Stage 1 only resolves selectors via the structured
  `/blitzplan?runAssignment=false` call and never re-uses
  `/pnw/table` cell scrapes or `/warsInvolving` for bootstrap.
- [x] Stage 1 collapses after `Build tables`.
- [x] Stage 1 must not contain controls that belong to the post-build
  surface (no duplication of overrides, declarations, run settings).
  Done: `BlitzStage1Form` remains bootstrap-only: attacker selector,
  defender selector, `Include existing wars`, and `Build tables`.
- [x] `Build tables` must reject overlapping nations between sides
  before tables populate (overlap rejection lives backend-side).
  Done: `SimEndpoints.buildBlitzPlanContext(...)` rejects overlapping resolved
  attacker/defender populations before a preview or run response is built, the
  backend error names the shared nation(s), and the page simply surfaces that
  backend-owned error instead of re-parsing preview ids client-side.

### 2.2 Post-build control surface organization

- [x] Replace uniform card layout with grouped operator bands of distinct
  visual priority. Buttons must look like buttons.
- [x] Group titles must be intent-named, not category-named: e.g.
  `Select rows`, `Plan run settings`, `Override selected rows`,
  `Execute declarations` (or better wording). Each band is one job.
- [x] No side-by-side cards stacked into a card sea. Use spacing,
  dividers, or band background separation instead of nested padding /
  rounding.
- [x] Consolidate `Apply` to a single button that commits all pending
  override fields, visually distinct from non-commit controls.
- [x] Remove redundant controls; do not duplicate the same toggle in
  Stage 1 and the post-build band.

### 2.3 Compact nation tables

Visible columns only (use emoji where listed, alt text on hover for full
name):

- [x] Nation (web URL link)
- [x] 🏙 Cities
- [x] Color (existing `Color` renderer — do NOT reimplement; render via
  `{getcolor}` placeholder ordinal so beige turns surface in the swatch)
- [x] 🏗 Avg infra
- [x] 💂 Soldier %
- [x] 🛡 Tank %
- [x] ✈ Aircraft %
- [x] 🚢 Ship %
- [x] 🚀 Missiles | ☢ Nukes
- [x] ⚔ Off | 🛡 Def

Styling rules:

- [x] Flat row background (no weird cell dividers).
- [x] Row background acts as a militarization progress bar: smooth
  blue-free red→yellow→green scale (red = weak / 0%, green = strong /
  100%), bar width = ground+air militarization %. 0% must NOT render as
  blue.
- [x] Cell unit % chips are colored badges using the same red→green
  scale. Text uses the same hue but different contrast for readability.
- [x] If a nation is modified, mark the nation name with `*` and put the
  original value in the alt text. Same for MMR / missile / nuke /
  avg_infra cells when modified.
- [x] Off|Def column: `slotsUsed/maxSlots` semantics. 5/5 means 5 used
  out of 5; 0/5 means 0 used.
- [x] When the nation is in VM, show `VM:N` in the off|def cell instead
  of the slot fraction.
- [x] Assigning wars must update the off|def column immediately, before
  any planner re-run.
- [x] When `Include existing wars` is unchecked: off|def column must
  read `0/N` style (slots free), and the row expander must list zero
  existing wars.
- [x] When `Include existing wars` is checked: off|def matches existing
  wars; all existing wars (including those with non-participant
  opponents) appear in the row expander, dismissable. Row must NOT say
  "Wars: None" when there are existing wars.

### 2.4 Row hover behavior

For the hovered row, mark related rows with distinct left-border
treatments. Matched rows stay opaque; unrelated rows dim:

- [x] Solid border — nations fighting offensively against the hovered
  nation.
- [x] Solid border (different style) — nations fighting defensively
  against the hovered nation.
- [x] Both-fighting style — nations fighting both offensively and
  defensively.
- [x] Solid border — nations in BOTH offensive and defensive war range.
- [x] Solid border — nations only in offensive war range.
- [x] Solid border — nations only in defensive war range.
- [x] Dashed border — in war range but not currently fighting.
- [x] One compact legend documents the meanings.
- [x] Hover detection must clear cleanly on row leave / unmount /
  section escape; no stale hover state.

### 2.5 Row expander (no controls inside)

- [x] No cards inside the expander.
- [x] No re-mention of nation name or info already in the row.
- [x] One compact `info` line for activity, war policy, avg infra,
  reset hour, projects, research. Use distinct styling per item so they
  remain differentiable; only infra needs the emoji to be self-explanatory.
- [x] Projects: only military-relevant projects, shown as acronyms with
  full-name alt text. Non-military projects must NOT be displayed in the
  expander.
- [x] Combine units and buys into one `Buy|Units` row using emoji per
  unit. Each chip is split: one half buy/buy-cap, other half
  units/unit-cap. Each side color-coded with the same red→green % scale.
- [x] Missile and nuke chips MUST omit the unit cap (no "2147483647").
- [x] Active wars / planner assignments / manual drafts go directly into
  the expander as compact entries (NOT card sections). Use distinct styles
  per source. Each is removable via an `x` button while the trace is at
  Turn 0.
- [x] Existing wars are listed inline with the same compact treatment,
  not as their own section.
- [x] No controls (toggles, inputs, dropdowns) in the expander other than
  the per-war remove `x`.

### 2.6 Inputs — reuse, do not reinvent

- [x] Use existing `ArgInput` for every typed input. The blitz page must
  NOT carry bespoke number / select / multi-select widgets.
- [x] `Set<Project>` input — existing.
- [x] `Map<Research, Integer>` input — existing.
- [x] MMR input — prefer the double MMR input; do NOT use raw int.
- [x] War policy input — must be clearable (this is a root-level fix in
  the shared War Policy input, not a blitz-only patch).
- [x] Avg infra input — double input, NOT cents at the UI layer.
  Snapshot translation already converts to cents server-side.
- [x] Per-unit unit-count and buys-used inputs — existing typed inputs, exposed
  in the bulk UI only for missile/nuke because ordinary war-unit counts and
  buys are covered by MMR controls.
- [x] Missile and nuke counts must have explicit inputs since they are
  not part of MMR.
- [x] Max-units input must NOT apply to missiles or nukes (no cap on
  those). Setting them to `Integer.MAX_VALUE` is not a valid placeholder.
  Done: `BlitzBulkOverrideBand` uses typed `Integer` `ArgInput` controls for
  exact missile/nuke counts and buys-used values only. The controls dispatch
  through the existing ordinal-bucket reducer path and request arrays. `Max units` remains restricted to
  `rules.mmrUnitOrdinals`; tests assert it does not set missile/nuke overrides.

### 2.7 Manual declaration UX

- [x] Replace the dropdown+button pair with a single dropdown-button
  whose default action is Declare (offensive / defensive submenu).
  Done: `DropdownActionButton` is a shared `src/components/ui` primitive built
  over the existing `Button` + `DropdownMenu` stack. The blitz Declare control
  defaults to offensive declarations and keeps defensive declarations in the
  secondary menu.
- [x] Same pattern for the activity action (single dropdown-button, not
  dropdown + button). The default action is `Force active`; the menu retains
  `Force inactive` and `Unset override`, and the action respects trace locks.
- [x] Selection: checkboxes on attacker and defender rows. Allow
  selecting one nation on one side and many on the other.
- [x] Pre-flight validation: if invalid, raise an error modal listing
  ALL invalid pairs with the exact reason per pair. Do NOT stop at the
  first invalid one.
- [x] Reasons must be precise (name the nation missing the slot, the
  exact war range bound missed, etc.). Avoid wordy vague phrasing like
  "Invalid Declaration".
- [x] Reject reasons MUST cover: outside war range
  (`0.75`–`2.5`), updeclare, no free off / def slot for the named side,
  active or recent (12-turn) war on the same opponent pair, VM, beige,
  duplicate or reciprocal manual draft, planner-blocked edges from the
  legal-edge graph.
  Done: active/recent same-opponent reasons now come from backend
  `pairLockouts` and format as either active-war or last-12-turn lockout
  messages using `rules.sameOpponentLockoutTurns`; the other reasons remain in
  the shared local legality/manual-declare validator path.
- [x] Per-side `Clear all offensive wars` and `Clear all defensive
  wars` buttons must be enabled in the initial planning state and clear
  the corresponding manual + assigned drafts. Today they appear always
  disabled and unusable.

### 2.8 Drop "Use planner assignment as draft"

- [x] Remove the `Use planner assignments as draft` button entirely.
  Editing assignments must be allowed at all times.
- [x] Trace gating: only a progressed trace (frame past Turn 0) locks
  draft mutation. Returning the slider to Turn 0 re-enables editing.
- [x] Trace must start at Turn 0 (initial planning state) and only lock
  draft controls when the user advances past it.

### 2.9 Trace summary

- [x] Single concise one-line summary per frame, not the multi-line
  block.
- [x] Remove the `Absolute N` field entirely (preserve absolute turn as
  internal metadata only if needed).
- [x] Remove the trailing `Initial state. Active wars X.` and
  `Declared none | Concluded none` lines that duplicate counts already in
  the header.
- [x] Declared / concluded counts must be CUMULATIVE, not per-turn-only.
- [x] Header line shape: `Turn N · active W · declared D · concluded C`
  (or equivalent), consistent at every frame.
- [ ] Trace navigation MUST be fast — no full-table re-render per frame
  step. The table no longer resets/empties during slider movement and unchanged
  page rows keep identity across trace model swaps; production profiling still
  needs to confirm every frame step is sub-frame from a true main-mode origin.
  Local-API preview smoke after the controlled-expansion/shared-table pass kept
  66 rows mounted and sampled Turn 0 -> trace-state at ~70ms, ordinary frame
  steps at ~97ms and ~99.6ms, and return to Turn 0 at ~57ms.

## 3. Performance

- [ ] Hover, expand/collapse, frame navigation, override apply, and
  manual-declare validation must all feel sub-100ms in real interaction.
  Virtualization alone is not sufficient — visual lag still leaves the
  UX unusable.
- [ ] Profile under React DevTools / browser performance tab and record
  baseline + post-fix numbers in `docs/ACTIVE_FRONTIER.md`.
  Latest recorded local-API preview smoke is in `docs/ACTIVE_FRONTIER.md`
  (2026-04-28 evening pass 9). True main-mode production profiling from
  localhost is currently blocked by remote API CORS.
- [x] Confirm blitz table sections continue to receive only the
  nation-edit slice (not the whole planner state). Unrelated control
  edits must not invalidate table rendering.
- [x] Confirm shared table keeps virtualized viewport queries when row
  details are enabled, gives Virtuoso a dynamic-row default height when
  details are expanded, and loads expanded details only for rows
  currently in the viewport.
- [x] Keep hover style updates out of React render; delegated row hover
  handlers apply classes imperatively so pointer movement does not trigger
  a sync re-render of the whole row set.
- [x] Memoize per-row derivations (war fact index lookup, militarization
  bar width, edited-marker decoration) so row rerenders stay cheap.
- [x] Avoid re-computing the directed war-fact index on unrelated state
  changes; key the memo by existing-wars + assignments + manual-drafts
  identity.
- [x] Ensure trace frame application reuses a stable row-key model and
  patches changed rows only — no full table reset. `DataTable` can preserve the
  current viewport during client model swaps and reuses loaded page rows when
  row id + raw tuple reference are unchanged; blitz tables opt in, and browser
  smoke confirmed trace slider movement kept 64 mounted rows instead of
  emptying the table body.

## 4. Backend / Contract Cleanup

### 4.1 Generated constants instead of frontend math

- [x] Generate, alongside `apitypes.d.ts`, the following so the
  frontend reads values instead of hard-coding them:
  Done: the `/blitzplan` response carries `BlitzMilitaryRules`, and the
  frontend generated type includes war range, slot caps, MMR unit ordinals,
  per-unit cap/buy coefficients, project ordinals, research bit layout,
  military project ordinals, and score coefficients. Military unit display
  ordinals come from generated `COMMANDS.options.MilitaryUnit` through
  `blitzMilitaryUnits.ts`; compact table rows, TSV export, and missile/nuke
  buy math no longer index hard-coded unit positions.
  - [x] Unit caps per city tier.
  - [x] Daily rebuy-cap formula coefficients (per-unit).
  - [x] MMR ordinal layout.
  - [x] Project bit ordinals.
  - [x] Research bit ordinals.
  - [x] War range constants (`WAR_RANGE_MIN = 0.75`,
    `WAR_RANGE_MAX = 2.5`).
- [x] Replace every callsite in
  `applyBlitzNationEdit`, `dailyBuyCapForMmr`, `decodeProjectBits`,
  `formatResearchBits`, `parseProjectBitsInput`, `parseResearchBitsInput`,
  `MILITARY_PROJECT_NAMES`, `BlitzEffectiveNationMathView`,
  `BlitzNationEditMathView`, `BlitzNationRowMathView`, `diffBits`,
  `mmrOverridesForNation` with thin wrappers over the generated
  constants. Done as `BlitzMilitaryRules`/`COMMANDS.options` driven helpers;
  the remaining frontend math exists only to apply local draft edits
  immediately from backend-provided coefficients and ordinals.
- [x] No per-keystroke `/blitzplan` round-trip. Latency regression is
  unacceptable.

### 4.2 Generated enum labels

- [x] Register the following backend enums in `build.gradle` so
  `apitypes.d.ts` / `commands.ts` regenerate with their option metadata
  and the frontend reads `COMMANDS.options[...]` directly:
  Done: `BlitzSideMode`, `BlitzRebuyMode`, and `BlitzAssignedWarSource`
  were already in backend `generateTypeScript`; `Turn1DeclarePolicy` and
  `BlitzObjective` are now registered there too.
  `CommandManager2.addManualEnumOptions` exports all five blitz control enum
  option arrays into `commands.ts` even though they are not ordinary command
  argument parsers.
  - [x] `BlitzSideMode`
  - [x] `BlitzRebuyMode`
  - [x] `BlitzAssignedWarSource`
  - [x] `Turn1DeclarePolicy`
  - [x] `BlitzObjective`
  - [x] `PlannerDiagnostic.Code` / `PlannerDiagnostic.Severity` /
    `PlannerDiagnostic.NationRole` label metadata, plus `BlitzWarningCode`,
    are exported through `CommandManager2.addManualEnumOptions`; the blitz UI
    reads the option arrays as ordinal labels for warnings and diagnostics.
- [x] Then delete the page-local `BLITZ_SIDE_MODE_LABELS`,
  `BLITZ_REBUY_MODE_LABELS`, `BLITZ_ASSIGNED_SOURCE_LABELS`,
  `ACTIVE_OVERRIDE_OPTION_LABELS`, and
  `EDITABLE_MILITARY_UNIT_ORDINALS` constants in `blitzApi.ts`.
- [x] If a given enum cannot be generated, leave a small frontend
  constant with a comment naming the backend reason. (`@AutoRegister`
  is irrelevant — these are generated classes.) No blitz enum fallback remains;
  the page label helpers now title-case `COMMANDS.options[...]` values.

### 4.3 DTO typing

- [ ] DTOs MUST NOT carry strings for project names or research keys.
  Use ordinals.
- [ ] `@Command` signatures MUST use real types: `Set<Project>`,
  `Map<Research, Integer>`, `WarPolicy`, `MMRDouble`, etc. — not raw
  strings or untyped maps.
- [ ] Wire shape can stay numeric (msgpack) for transport; the typing
  contract is at the `@Command` boundary, not at the JSON.
- [ ] Optional: backend may parse numeric strings for project/research
  inputs. Not required.

### 4.4 Snapshot-provided buy/cap state

- [ ] `BlitzNationRow` must continue to expose unit counts, unit caps,
  units bought today, and effective rebuy cap so the frontend never
  recomputes those.
- [ ] Confirm that buy capacity correctly accounts for cities, projects
  (e.g. propaganda bureau), research, and `assume5553Buildings=true` —
  do NOT invent these numbers in the frontend.
- [ ] Where the frontend still needs responsiveness for one-off edits,
  prefer adding the precomputed field on the row over a roundtrip.

### 4.5 Placeholders typed end-to-end

- [x] All production placeholder column lists audited in this frontend now go
  through `src/lib/placeholders.ts` typed builders. Done: blitz row-matcher
  TABLE lookup uses `placeholderColumns("DBNation", ["getid"])`; rankings
  hydration uses typed `DBNation` / `DBAlliance` hydration columns; server role
  entity-name lookups use separate typed nation/alliance column lists; tax
  expense nation/resource/city/project table columns use `placeholder`,
  `placeholderColumns`, or `placeholderWithArgs` for positional project
  checks. A focused `src/pages/**` scan now finds only tests or non-column
  command argument expressions such as attribute-ranking inputs, not raw
  production TABLE column lists.
- [ ] Audit shared lookup / table layers to fix the broader
  "placeholder text rendered as literal text" issue. Bare label strings
  must not round-trip as user-visible cell contents.

### 4.6 Query string handling

- [x] Stage 1 query-string persistence MUST use the shared search-params
  helpers (`src/lib/searchParams.ts` or equivalent). No bespoke
  blitz-only query-string serialization. Done: boolean query handling lives in
  `readSearchParamBoolean` / `writeSearchParamBoolean`, and blitz route state
  goes through `parseBlitzPlannerSearchParamState` /
  `writeBlitzPlannerSearchParamState`.
- [x] Persisted keys: `attackers`, `defenders`, `includeExistingWars`.
  Persist only at explicit commit points (selector blur, Build tables,
  bootstrap-toggle change).
- [x] Route-only override preset keys initialize all resolved nations after
  Stage 1 build without becoming UI-managed persisted fields: `forceActive`,
  `clearBeige`, `clearVacationMode`/`clearVM`, `unitMmr`/`mmr`, `buyMmr`, and
  `avgInfra`.

### 4.7 Spies out of scope

- [x] Removed every spy field, input, column, chip, and TSV cell from the
  blitz UI in this codebase. Specifically: `BLITZ_SHEET_HEADER` no longer
  carries the `spies` column and `buildBlitzSheetTsv` no longer emits the
  spy unit cell; `blitzNationMath.ts` no longer indexes the spy ordinal,
  no longer branches on it in `unitCapForMmr` / `dailyBuyCapForMmr`, and
  no longer enriches `unitCapsByMilitaryUnitOrdinal[SPY]` inside
  `applyBlitzNationEdit`. Detail chips already filtered to
  soldier/tank/aircraft/ship/missile/nuke (`DETAIL_UNIT_ORDINALS`) so the
  expander never showed a spy chip. The
  `BlitzWarningCode.DEFENDER_SPY_SLOTTED` ordinal label remains in
  `BLITZ_BLOCKED_REASON_LABELS` only because the array is positionally
  aligned with the backend enum; blitz wars do not emit it. The
  `BlitzMilitaryRules.spy*` fields and the `unitsByMilitaryUnitOrdinal[7]`
  slot are still present on the wire because the rules record and the
  unit array are general-purpose backend types.

## 5. Item-by-item tracking against `BLITZ_PLANNER_REPLAY_PLAN.md`

Items below need correction in the existing spec because they were
either marked done prematurely, regressed, or were design decisions the
user explicitly rejected.

- [x] §1.1 "MVP does not expose an objective chooser because only one
  implemented objective exists" — supersede with §1.5 above. War-goal
  is required; backend objective expansion is the prerequisite.
- [x] §1.1 "MVP objective is `DamageObjective` only" — supersede with
  §1.5 above for end state.
- [x] §9.5 "Show alliance, VM state, beige state, and reset hour via
  row styling or compact badges" — must specifically:
  - [x] Render VM state as `VM:N` in the off|def cell.
  - [x] Render beige state via the `Color` renderer's swatch (already
    surfaces beige turns).
  - [x] Reset hour stays in the expander info line, not the table.
- [x] §9.5 expander details — supersede card-styled assignment /
  existing-war sections with the inline compact entries described in
  §2.5.
- [x] §9.6 `Use planner assignments as draft` — remove (see §2.8).
- [ ] §11 / §1.5 — `BlitzObjectiveWeights` becomes MVP scope, not
  post-MVP, once at least two `TeamScoreObjective` impls exist.

## 6. Acceptance / Stop Conditions

- [x] Manual declares between VM nations are rejected with precise
  per-pair reasons and never appear in `assignments[]`.
- [x] Per-side `Clear off wars` and `Clear def wars` buttons are
  enabled in the initial state and actually clear drafts.
- [x] Trace summary is one concise line, no `Absolute`, no
  `Declared none | Concluded none`, cumulative counts.
- [x] War-goal chooser renders only when at least two
  `TeamScoreObjective` impls exist, and all rendered options have real
  solver coverage.
- [x] Initial attacks can be included in copied TSV only after the backend
  response carries initial-attack data per assignment; the current frontend
  modal surfaces the missing field instead of generating placeholders. (user note: editing the backend is within scope.)
  Done: `BlitzAssignedWar.initialAttackTypeOrdinal` is filled from planner
  `OpeningEvaluator` candidate metadata via `BlitzAssignment`; the TSV modal
  enables `Initial attacks` when real ordinals are present and appends
  `|attack:<AttackType>` only on opt-in.
- [x] Defender post-blitz declarations appear in the trace under
  Attackers Only when configured, sourced from a real autonomous actor,
  not from manual edges. Done: replay capture supplies side-aware counter
  declarers/targets, `PlannerLocalConflict` emits autonomous counter wars,
  and `Turn1DeclarePolicy` controls whether unhit opponents can counter on
  the initial turn.
- [x] Non-participant existing wars appear in the planner, are
  dismissable, and are NOT simulated; their slot is held for `N`
  heuristic turns then released. Done: selected-vs-outsider active wars are
  emitted as visible `existingWars[]` rows and represented to planner/replay
  code as slot-only snapshot release turns. Excluded war ids remove both
  display and slot effects.
- [ ] No file under `src/pages/war/blitz/` reimplements P&W constants,
  game-rule math, generic UI primitives, query-string parsing, or
  placeholder column strings.
  Progress: production blitz code no longer hard-codes military-unit array
  positions for compact tables, TSV export, exact missile/nuke overrides, or
  missile/nuke buy math; those paths all go through generated
  `COMMANDS.options.MilitaryUnit` metadata in `blitzMilitaryUnits.ts`.
  Blitz TABLE lookup columns now go through `src/lib/placeholders.ts`, and
  bulk project/research override parsing is owned by the planner reducer
  before request serialization so page composition no longer imports the
  typed input parsers.
- [ ] Compact tables show exactly the columns listed in §2.3 with the
  styling rules above.
- [ ] Hover, expand, frame-step interaction lag is sub-frame in
  recorded profiles.
- [ ] Browser smoke check at the example URL above shows: no
  cell-divider styling, no card sea in the post-build band, no nation
  re-mention in expanders, no spy fields anywhere, no bespoke War
  Policy input without clear, no `Use planner assignment as draft`
  button.

## Resolved
- [x] Warning and edge explosion. The frontend already migrated off
  `BlitzPlanResponse.legalEdges`. The backend now also stops fanning per-edge
  `BlitzValidator` rejections and `ACTIVE_PAIR_CONFLICT` markers into the
  global `warnings[]` list — `buildLegalEdgesOneWay` only writes them onto
  `BlitzLegalEdge.blockedReasonOrdinals`. Global warnings are reserved for
  user-supplied actions (rejected manual `BlitzPlannedWar`, planner
  diagnostics, fixed-edge violations). Regression guard:
  `SimEndpointsContractTest` now asserts that an impossible UPDECLARE edge
  marks the edge as illegal but does NOT appear in `response.warnings()`.
  Frontend now reconstructs human-readable warning text from
  `code + nation ids + warId` via
  `src/pages/war/blitz/blitzWarningFormat.ts`
  (`formatBlitzWarning`); the formatter no longer reads `warning.detail`
  on any path (every defined `BlitzWarningCode` reconstructs from
  primitives, and unknown codes fall back to the bare enum name).
  The web payload now uses detail-free `BlitzPlanWarning` DTOs for
  `BlitzPlanResponse.warnings` and `BlitzReplayTrace.warnings`; the internal
  backend `BlitzWarning.detail()` remains only for non-web callers such as
  legacy sheet/generator output. Remaining followup (lower priority,
  backend-only): drop `legalEdges` from the DTO + `apitypes.d.ts` +
  `BlitzPlanResponse.java` since the frontend no longer reads it.
- [x] nations in beige can declare, they just cant be declared on. The new
  `computeLocalLegalEdges` helper records `target-beige` only; declarer beige
  is never a block reason.
- [x] clearing beige still excluded from war range / hover. Hover overlay and
  manual-declare validation now run through `computeLocalLegalEdges`, which
  derives every directed edge from EFFECTIVE state (`clearBeige` /
  `clearVacationMode` / `forceActive` / project / research / military edits
  via `applyBlitzNationEdit`). Backend `legalEdges` is no longer consulted —
  it goes stale on local edits, which was the actual bug.
- [x] clear beige still visually beige. `effectiveColorOrdinal` swaps
  `BEIGE` → `GRAY` (ordinals read from generated `NATION_COLOR_LABELS`) when
  `effectiveNation.beigeTurns === 0`, so the swatch matches the cleared state
  instantly.
- [x] The frontend should not assume the score stays the same when overrides
  change projects / research / military / infra. `BlitzNationRow.score` was
  dropped from the DTO. `BlitzMilitaryRules` now ships
  `researchScoreByOrdinal`, `projectScore`, `unitScoreByOrdinal`, and
  `unitScoreCappedAt50ByOrdinal` (only for the six score-counted units;
  INFRASTRUCTURE is excluded because its contribution rides on the separate
  infra/40 term). `computeBlitzNationScore` in
  `src/pages/war/blitz/blitzNationMath.ts` is the single source of truth on
  the frontend; it mirrors `PW.computeNonInfraScoreBase` /
  `PW.scoreBreakdown` exactly. `applyBlitzNationEdit` attaches
  `effectiveScore` to `BlitzEffectiveNationMathView`. `isInWarRange` and
  `formatLocalBlockReason` consume `effectiveScore`, the side-row sort uses
  the base-score helper for stable ordering, and `buildBlitzSheetTsv`
  recomputes the score column from rules + base inputs.
- [x] The layout of the controls in `select rows` is a bit haphazard.
- [x] `Apply overrides` button should probably be in bottom instead of top for UX purposes.
- [x] Expand rows should be in `Select rows`
- [x] `Clear attacker off wars` should say `Clear X attacker off wars` (where X is number of wars) and should be disabled out when no wars (same thing for defender button) (also just to remind you that the clear off/def buttons are still not useable and always disabled even when there are existing wars)
- [x] Change `Reset Hour` to say e.g. `Reset Hour (UTC)` (and other useability tweaks. Avoid overly performative language or leaking commentary or implementation details that just add cognitive load to the user)
- [x] Change `Reset 4 UTC` to just say e.g. `+4 UTC` also the `X%` chip in the expander should have something to indicate what it is.
- [x] Columns are too wide e.g. cities is just a 1-2 digit number, color is just a square but the columns are much wider than that and causes the tables to have scrollbars unnecessarily.
- [x] The blitz page should not use a container, it should be full width.
- [x] `Add or Simulate declarations` should have a short quote beneath the label e.g. (consider what works best)
> Check the nations on both sides you want to assign a war to and use the `declare` OR use `Run planner` to auto assign all wars.
- [x] Reduce table font size and row/chip padding and row height so more rows can be visible at a time
- [x] Copy TSV should open a modal that e.g.
- Lets you select the attacker alliances you want to include (default to ALL)
- Lets you specify if war type and initial attacks are included (default to not include those)
  Done: `Copy TSV` now opens a modal with attacker-alliance filters defaulting
  to all included alliances, a read-only TSV preview, opt-in `War type`, and
  opt-in `Initial attacks`. Initial attacks are sourced from the backend
  `BlitzAssignedWar.initialAttackTypeOrdinal` field and are not generated in the
  frontend.
- [x] Manual declares against active/recent same-opponent pairs reject without
  requiring visible existing-war rows. Backend emits directed `pairLockouts`,
  frontend local legality consumes them, and hidden existing-war mode still
  blocks the pair while leaving display `existingWars[]` empty.
- [x] Exact military overrides should only be missile/nuke since those are the only units you can't set via MMR.
  Done: the bulk override band's exact military section now renders only the
  generated missile and nuke metadata (`BLITZ_EXACT_OVERRIDE_UNITS`). Ordinary
  soldier/tank/aircraft/ship values remain covered by unit/buy MMR controls and
  max-units; the reducer still keeps ordinal-bucket support for request
  serialization and tests.
- [x] Add support for via query string initializing the page with some overrides (to all nations) e.g. would be useful to have a version of the above link with every nation with their beige/vm cleared, activity forced, and set to 5553, and avg infra 2500 (to simulate a wartime scenario quicker)
  Done: after Stage 1 resolves real nation rows, route override params apply to
  every resolved nation through the same draft-edit reducer path used by bulk
  overrides. Supported keys are `forceActive=true|false`, `clearBeige=true`,
  `clearVacationMode=true` (alias `clearVM=true`), `unitMmr=5553` (alias
  `mmr=5553`), `buyMmr=1111`, and `avgInfra=2500`. The committed Stage 1 query
  writer preserves these keys but does not churn them during selector edits.
- [x] Either switch the backend jackson mapper used by the frontend (not any other object mapper) to enable SerializationFeature.WRITE_ENUMS_USING_INDEX or switch the enums to numbers.
  Done for the blitz response contract without changing the shared frontend
  mapper: `BlitzWarning` now serializes `codeOrdinal`, and
  `PlannerDiagnostic` now serializes `codeOrdinal` / `severityOrdinal` /
  `nationRoleOrdinal` while keeping backend enum constructors/accessors for
  planner code and tests. The frontend labels those ordinals through
  `COMMANDS.options` metadata instead of response enum strings.
