# Shared Table Lighthouse Baseline

## Target

- Route: `http://localhost:5173/#/view_table?type%3DDBNation%26sel%3D*%26col%3D%257Bgetmarkdownurl%257D%253BNation%26col%3D%257Bgetallianceurlmarkup%257D%253BAA%26col%3D%257Bgetagedays%257D%253BAge%26col%3D%257Bgetcolor%257D%253BColor%26col%3D%257Bgetcities%257D%253BCities%26col%3D%257Bgetscore%257D%253BScore%26sort%3D1%253Bdesc%26sort%3D5%253Bdesc`
- Audit date: 2026-04-23
- Environment: local Vite dev server via `npm run dev` on Windows, desktop preset, headless Chrome 147
- Artifact: `test-results/shared-table-lighthouse-baseline.json`

## Command

```bash
npx lighthouse "http://localhost:5173/#/view_table?type%3DDBNation%26sel%3D*%26col%3D%257Bgetmarkdownurl%257D%253BNation%26col%3D%257Bgetallianceurlmarkup%257D%253BAA%26col%3D%257Bgetagedays%257D%253BAge%26col%3D%257Bgetcolor%257D%253BColor%26col%3D%257Bgetcities%257D%253BCities%26col%3D%257Bgetscore%257D%253BScore%26sort%3D1%253Bdesc%26sort%3D5%253Bdesc" --preset=desktop --output=json --output-path="./test-results/shared-table-lighthouse-baseline.json" --chrome-flags="--headless=new --no-sandbox --disable-dev-shm-usage"
```

## Scorecard

| Category | Score |
| --- | ---: |
| Performance | 55 |
| Accessibility | 100 |
| Best Practices | 96 |
| SEO | 83 |

## Key Metrics

| Metric | Value |
| --- | ---: |
| First Contentful Paint | 6.9 s |
| Largest Contentful Paint | 13.2 s |
| Speed Index | 7.1 s |
| Time to Interactive | 13.2 s |
| Total Blocking Time | 50 ms |
| Max Potential First Input Delay | 70 ms |
| Cumulative Layout Shift | 0.001 |

## Baseline Readout

- The route rendered correctly in the app shell and showed the expected table during manual verification before the audit.
- The main baseline problem is late content visibility, not heavy synchronous blocking: `LCP` and `TTI` are both 13.2 s while `TBT` is only 50 ms.
- Lighthouse flagged `Reduce unused JavaScript` as the largest concrete opportunity, with estimated savings of 1,982 KiB.
- The measured DOM size was 804 elements, which is not yet an excessive-DOM failure on this sample route.
- Root document response time was only 10 ms, so the baseline does not point to local server latency as the bottleneck.

## Caveats

- This is a development-server baseline, not a production-build baseline. It is still useful for before/after comparison on the same local workflow while the table rewrite is in progress.
- Lighthouse reports `finalUrl` as `http://localhost:5173/` for this hash-routed SPA, but `finalDisplayedUrl` in the JSON artifact preserves the requested `#/view_table...` route.
- The audit included the current app shell and route hydration costs, so post-port comparison should reuse the same command and route for consistency.

## Follow-up For Cutover Validation

- Re-run the same command after the shared-table renderer cutover.
- Compare at minimum: Performance score, FCP, LCP, Speed Index, TTI, TBT, and unused-JavaScript findings.
- If post-port performance regresses materially on this route, inspect whether the regression comes from table render work, route bootstrap/hydration, or unchanged app-shell bundle cost before attributing it to the new grid.