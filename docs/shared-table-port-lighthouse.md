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

## Post-Port Validation

- Fresh post-port artifacts:
	- `test-results/shared-table-lighthouse-post-port-2.json`
	- `test-results/shared-table-lighthouse-post-port-3.json`
	- `test-results/shared-table-lighthouse-post-port-4.json`
	- `test-results/shared-table-lighthouse-post-port-5.json`
- Command: same as baseline, with `--output-path` set to the post-port artifact.

### Best Fresh Post-Port Run

- Artifact: `test-results/shared-table-lighthouse-post-port-2.json`
- Audit date: 2026-04-23

| Category | Score |
| --- | ---: |
| Performance | 26 |
| Accessibility | 100 |
| Best Practices | 96 |
| SEO | 83 |

| Metric | Baseline | Post-Port |
| --- | ---: | ---: |
| First Contentful Paint | 6.9 s | 7.0 s |
| Largest Contentful Paint | 13.2 s | 13.3 s |
| Speed Index | 7.1 s | 7.5 s |
| Time to Interactive | 13.2 s | 13.3 s |
| Total Blocking Time | 50 ms | 1,060 ms |
| Max Potential First Input Delay | 70 ms | 1,040 ms |
| Cumulative Layout Shift | 0.001 | 0.018 |

### Readout

- The first post-port Lighthouse run exposed a worse `TBT` profile than baseline; follow-up runtime fixes reduced that post-port main-thread work from roughly `3.4 s` to roughly `2.9 s` and lowered `scriptEvaluation` from roughly `2.84 s` to roughly `2.47 s` in the best fresh rerun.
- Those fixes were table-runtime specific: they removed redundant snapshot parent updates, stopped forcing full filtered-id snapshots through every export-state update, and removed an extra legacy row-wrapper layer before the in-memory provider.
- Even after those cuts, the representative `#/view_table` route still regresses materially versus baseline on blocking time. The remaining dominant cost is route-wide JavaScript/React execution in this dev-server workflow, not server latency or table layout.
- `Reduce unused JavaScript` remains the largest concrete Lighthouse opportunity, still near `1.99 MiB` of estimated savings on this route.

### Current Conclusion

- The shared-table runtime is no longer the only obvious source of extra work on the route, but the port is not performance-complete yet.
- The next performance slice should target remaining prepared-data callers and route-level bundle/evaluation cost, using the post-port artifacts above as the comparison point for subsequent fixes.

### Most Recent Rerun After DataTable Runtime Fixes

- Artifact: `test-results/shared-table-lighthouse-post-port-4.json`
- Audit date: 2026-04-23

| Category | Score |
| --- | ---: |
| Performance | 25 |
| Accessibility | 100 |
| Best Practices | 96 |
| SEO | 83 |

| Metric | Baseline | Best Earlier Post-Port | Latest Post-Fix |
| --- | ---: | ---: | ---: |
| First Contentful Paint | 6.9 s | 7.0 s | 7.0 s |
| Largest Contentful Paint | 13.2 s | 13.3 s | 13.2 s |
| Speed Index | 7.1 s | 7.5 s | 7.9 s |
| Time to Interactive | 13.2 s | 13.3 s | 13.2 s |
| Total Blocking Time | 50 ms | 1,060 ms | 1,490 ms |
| Max Potential First Input Delay | 70 ms | 1,040 ms | 1,420 ms |
| Cumulative Layout Shift | 0.001 | 0.018 | 0.018 |

### Latest Readout

- The DataTable runtime fixes removed the catastrophic in-app behavior from this slice: selection clicks no longer trigger page refetches, follow-up queries no longer tear down the table shell, and the latest standard Lighthouse rerun did not reproduce the ad hoc `TBT ~5.0 s` regression reported during manual use.
- That said, the latest controlled rerun is still worse than the best earlier post-port artifact on blocking time (`1.49 s` vs `1.06 s`) and remains far behind the baseline (`50 ms`).
- FCP, LCP, and TTI stayed effectively flat, which reinforces the earlier conclusion that the remaining regression is dominated by route-wide JavaScript and React execution rather than network latency or table layout.

### Latest Rerun After AbstractTable And Selection Stabilization

- Artifact: `test-results/shared-table-lighthouse-post-port-5.json`
- Audit date: 2026-04-23

| Category | Score |
| --- | ---: |
| Performance | 27 |
| Accessibility | 100 |
| Best Practices | 96 |
| SEO | 83 |

| Metric | Baseline | Post-Port 4 | Post-Port 5 |
| --- | ---: | ---: | ---: |
| First Contentful Paint | 6.9 s | 7.0 s | 7.0 s |
| Largest Contentful Paint | 13.2 s | 13.2 s | 13.2 s |
| Speed Index | 7.1 s | 7.9 s | 7.5 s |
| Time to Interactive | 13.2 s | 13.2 s | 13.2 s |
| Total Blocking Time | 50 ms | 1,490 ms | 1,010 ms |
| Max Potential First Input Delay | 70 ms | 1,420 ms | 960 ms |
| Cumulative Layout Shift | 0.001 | 0.018 | 0.018 |

### Latest Readout

- Stabilizing `AbstractTable`'s dynamic props and memoizing `useIdSelection()` removed the fresh-load maximum-update-depth loop on `#/conflicts` and brought the representative `#/view_table` Lighthouse run back to the best post-port range.
- `post-port-5` is still far behind the baseline on blocking time, but it now beats the previous post-port reruns and no longer matches the catastrophic ad hoc run reported by the user.
- The remaining acceptance gap is still route-wide JavaScript/React execution rather than table teardown or selection-triggered query churn.

### Latest Rerun After Import-Boundary Cleanup

- Artifact: `test-results/shared-table-lighthouse-post-port-6.json`
- Audit date: 2026-04-24
- Environment note: local Vite dev server on explicit loopback `http://127.0.0.1:4175/` to avoid the earlier Chrome interstitial.

| Metric | Baseline | Post-Port 5 | Post-Port 6 |
| --- | ---: | ---: | ---: |
| Performance | 55 | 27 | 55 |
| First Contentful Paint | 6.9 s | 7.0 s | 6.8 s |
| Largest Contentful Paint | 13.2 s | 13.2 s | 13.0 s |
| Speed Index | 7.1 s | 7.5 s | 7.3 s |
| Time to Interactive | 13.2 s | 13.2 s | 13.0 s |
| Total Blocking Time | 50 ms | 1,010 ms | 40 ms |
| Max Potential First Input Delay | 70 ms | 960 ms | 70 ms |
| Cumulative Layout Shift | 0.001 | 0.018 | 0.000004 |

### Current Readout

- Splitting the Google Sheets action and `CommandDialogForm` behind lazy boundaries removed the remaining post-port blocking-time regression on the representative route.
- `post-port-6` lands back at the baseline `Performance 55` score and slightly beats the baseline on `TBT` (`40 ms` vs `50 ms`).
- The remaining slow metrics (`FCP`, `LCP`, `TTI`) now line up with the original baseline profile, which means the shared-table port is no longer the source of a new performance regression on this route.
- The shared-table port can now be considered performance-complete for this representative dev-server workflow; future work here is baseline route/app-shell optimization, not unfinished port fallout.