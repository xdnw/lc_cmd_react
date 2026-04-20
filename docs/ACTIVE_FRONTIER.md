# Active Frontier

## Workstream

- Rankings web explorer routes and adapter plan.

## Current State

- Ranking endpoint discovery now lives in `src/utils/RankingUtil.ts`, including a shared endpoint humanizer used by both graph and ranking pickers/titles.
- Ranking editor/view routes are implemented in `src/pages/rankings/edit_ranking.tsx` and `src/pages/rankings/view_ranking.tsx`, with route wiring beside graphs in `src/appRoutes.ts`.
- Ranking hydration and adaptation are split into `src/pages/rankings/rankingHydration.ts` and `src/pages/rankings/rankingTableAdapter.ts`, then consumed by `src/pages/rankings/RankingResultTable.tsx`.
- Focused coverage exists for adapter behavior, route behavior, and shared-table interactions in `src/pages/rankings/rankingTableAdapter.test.ts`, `src/pages/rankings/rankingRoutes.test.tsx`, and `src/pages/rankings/RankingResultTable.test.tsx`.

## Remaining Acceptance Gaps

- None for the rankings web explorer workstream in the current plan.

## Next Command Or Slice

- Re-run targeted rankings tests plus repo-level lint/typecheck when ranking endpoint or table-integration behavior changes.

## Blockers

- None currently. The current shared `RankingResult` contract is intentionally single-key, so implementation should not invent multi-key transport.