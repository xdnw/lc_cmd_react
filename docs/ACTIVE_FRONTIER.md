# Active Frontier

## Workstream

- Rankings web explorer routes and adapter plan.

## Current State

- The rankings page plan in `docs/page-plans/reports/rankings.md` has been rewritten against the actual frontend contract and existing table stack.
- The plan now fixes the previous wrong-layer drift and makes route shape, hydration, selection, highlighting, share URLs, validation, and performance requirements explicit.

## Remaining Acceptance Gaps

- Implement `getRankingEndpoints()` and the shared endpoint-label helper.
- Add ranking editor and view routes.
- Add ranking hydration and ranking-to-table adapter helpers.
- Wire route registration and add focused adapter/route tests.

## Next Command Or Slice

- Start from `src/utils/RankingUtil.ts`, `src/pages/rankings/rankingTableAdapter.ts`, and route wiring near `src/appRoutes.ts` graph routes.

## Blockers

- None currently. The current shared `RankingResult` contract is intentionally single-key, so implementation should not invent multi-key transport.