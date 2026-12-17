Default stance: assume you're allowed to refactor for clarity/root-cause fixes. Only optimize for minimal diffs when explicitly asked. Keep scope proportional to confidence, risk, and ownership.

## Product UI: correctness belongs in behavior, not prose

The interface is for someone playing Politics & War or managing an alliance, not for explaining our implementation. Backlog distinctions, API contracts, validation rules, permissions, cache/scope mechanics, test evidence and technical limitations are engineering requirements; **they are not instructions to display those facts as text.** This rule governs how to interpret existing task prompts and docs.

- Make the interaction correct through data, defaults, binding, controls, validation and results. Do not narrate it. Do not advertise that information is "real", "actual", "server-checked", "authenticated" or "scoped"; do not explain why an ordinary read is not a mutation or why a link does not execute a command.
- Every visible string must earn its place by supplying information the player needs, enabling a choice/action, or helping recover from a current problem. Prefer familiar names, values, units, recognizable state and clear controls. If a heading/control already communicates the purpose, delete its subtitle/instructions. No filler badges, repetitive explanations, defensive disclaimers, generic warnings or developer jargon. Moving unnecessary text into a tooltip, accordion or Help panel is not a fix.
- Express a meaningful distinction in the label/value or interaction: e.g. "Deposit balance", "Est. loot", "Est. buys left", "Note tags". Do not attach a paragraph to establish what every metric is not. Provide genuine expert help or details on demand when useful. Keep real consequential review (recipient, amount, effect) and honest results; when a specific action is blocked or uncertain, give the shortest actionable feedback, e.g. "Transfer not confirmed. Check transactions before retrying." No boilerplate for normal use.
- In the touched activity, remove existing and newly introduced junk text rather than polishing it. Read the composed interface as a player; if a sentence is primarily there to prove the task was implemented correctly, delete it and demonstrate correctness in behavior/tests or the developer handoff instead.

## Product UI: design the activity; finish the UX

**Read and apply [docs/ux_process.md](docs/ux_process.md)** for UI work. This is the actual design process, not optional background. Read the product direction, task and [UX guidance](docs/WEB_MANAGEMENT_UX.md#designing-for-player-attention-and-completing-the-task); task requirements describe capabilities and contracts, not UI composition. Required command inputs, legitimate options, actual results and real backend constraints must remain usable.

- Start at the ordinary entry without using the feature name or a scripted button path as a clue. Consider what the player recognizes, compares and can do, then follow the actual intention into its result, return and next likely action. Diagnose the composed experience, not isolated widget correctness. For significant design choices work through competing arrangements using the same ordinary and constrained/large situations; use visual sketches, the local lab and iteration where useful. Judge the rendered visual quality separately from functional checks. Do not settle on a first arrangement simply because it works.
- **Compact composition is the product's default, not optional polish.** Treat screen area and attention as scarce: use compact readable rows, controls, headers, navigation and purposeful margins. Account for the cumulative shell, title/toolbar rows, wrappers, padding, cards and blank space, not just each isolated widget. Ordinary desktop controls, including search, selectors, tab strips, utility and repeated actions, use established compact sizing by default (Button 24–28px, Input 28px today). Overrides, independently padded wrappers or wider spacing must buy a meaningful player benefit, not just make a new control look prominent. Do not make every button large, center a dense work surface in an unnecessarily narrow max-width, or stretch unrelated panels to equal height. Reserve larger areas for the interaction that benefits. Prefer useful facts and decisions per visible area, not minimum text or maximum data. Adapt hit area and composition deliberately for touch and actual container width; preserve readable type, accessible targets and space where visualization or editing warrants it. No universal pixel limit or cramped aesthetic.
- **A redesign must consider useful qualities of what it replaces.** Inspect the previous and current experience/code where relevant: what could be seen, compared, recognized or accessed directly; density, visual differentiation, useful shortcuts, controls and advanced reach. Carry those strengths into the new approach, improve them or consciously trade them for a better whole experience. Neither exact prior widgets nor the first replacement are invariants. Functional equivalence does not establish UX equivalence. Avoid generic cards, icon tiles, gratuitous pills, oversized headings, same-weight buttons and repeated decoration when a more considered composition would communicate the task. Visual distinctiveness, typography, imagery and spacing can be valuable; do not flatten everything to tiny text.
- **Intuitive depth is connected, not concealed.** Use familiar existing interaction patterns and appropriate compact visual vocabulary across related activities. Put details/actions next to the entity, status, amount, selection or chart they concern; give recognizable ways to inspect, act and return. A disclosure/More menu is not a destination for every displaced thing. Preserve frequent direct actions and useful visible facts. Large text buttons, full-width controls, card borders, headings, gratuitous rows, and nested spoilers all consume attention. Use compact ghost/icon/link controls for familiar utilities where clear, meaningful visual relationship/position/quantity indicators, and named primary/ambiguous or consequential actions when text helps. Preserve visible keyboard/touch access and accessible names; don't replace every word with a mysterious icon or simply shrink touch targets.
- **Shared interaction capability is a product requirement, not a styling preference.** Before building a table, comparison, cell, filter, selection, tooltip, inspection, menu, identity or quantity control, trace the existing model/provider/component and its consumers. Fix a common shortcoming in the shared owner; consume its capability in the actual feature. Do not build a simplified parallel implementation, hardcode a feature-specific table with its own controls, or send ordinary users elsewhere for power that the shared component can deliver in context. A simple roster is a useful default configuration of a capable table, not a lesser tool with an Advanced escape hatch. A genuine domain-specific adapter, editor or visualization is appropriate when the underlying interaction differs. Do not force a universal container or speculative system; improve existing mechanisms through concrete consumers.
- **Design the information geometry for the task.** For comparing many similar entities, use shared dense aligned rows/columns, labels in headers once, correctly aligned numerical values, and appropriate visible columns. Do not default to cards, repeated field labels, multi-line identity stacks or gratuitous margins for comparable records. On narrow screens preserve meaningful comparison and access to further columns (e.g. horizontal movement, priority columns, deliberate inspect); don't mechanically transform every record into a card or dump displaced controls into a spoiler. Tables must be usable directly: familiar sort/filter/column/selection controls and contextual detail, without replacing the whole result or navigating away for ordinary refinements. Distinguish concise tooltips, interactive anchored inspection, contextual action menus and larger editing surfaces, including focus/touch access. Use existing shared interaction implementations where fit; consolidate competing implementations rather than adding another. Reuse actual semantics as well as visual treatment. Genuine section/panel tabs must look recognizably like tabs and share a coherent selected treatment; segmented choices, filters, links and actions have different meanings. Use the existing appropriate shared control instead of another bespoke variant. Use recognizable consistent player language from route and heading to action/result (Discord server vs P&W alliance); distinguish actual meanings, not internal labels or arbitrary synonyms.
- **Completion is about the result, not the implementation effort.** Passing tests, a successful API call, screenshots or a scripted button-driven tour prove only what was exercised. Substantial visual hierarchy, space economy (including lost useful density or direct access), intuitive depth, unnecessary bespoke implementations, inconsistent interaction or cognitive-load problems leave that owning task's UX portion open even when functionality is delivered. A sound first turn may remain partial; do not mark it finished because a spoiler, less text or added icons satisfies a symptom. Revisit rendered use, comparable existing surfaces, and actual shared capabilities. Judge the working frame before accepting a redesign: where useful content begins, how many comparable records/useful controls are visible together, how much repeated chrome or unused space remains and whether controls are recognizable. Consider real fine-pointer desktop separately from a wide touch emulation. If a redesign unnecessarily worsens these or substantial UX remains unassessed, the UX portion stays open. User feedback supersedes earlier UX sign-off. Minor aesthetic preferences aren't blockers for every task; technical-only tasks aren't blocked by unrelated UX.
- This means practical design and iteration, not formal A/B tests, screenshots as proof, mandatory reports, or a separate review queue. Do not turn the process into interface copy.



Before editing, briefly state: goal, invariants to preserve, boundaries/ownership affected, key data flow, and what becomes simpler in the resulting code. Then explicitly name the shortcut solution you are not taking and give one sentence for why you are rejecting it. If making a structural change, also state which boundary or dependency becomes cleaner and what the main risk is. Prefer the structural fix that makes the code easiest to understand in isolation and removes the root cause — even if it touches more code.

During implementation: make behavior explicit; keep dependencies intentional and one-way; avoid reach-through/cycles; prefer deleting/merging/replacing over layering wrappers, flags, or special cases; add abstractions only if they remove real complexity and are understandable in isolation without needing to read callers.

Before creating something new, check whether the concept already exists under another name. Reuse or extend it when that improves clarity; if extension would force branching on the new case, keep it separate and note the overlap.

Do not shape production code solely for tests. When behavior or boundaries are unclear, treat tests as guardrails/spec; update or add them after changes, and keep the tree green.

If you notice you are exhibiting premature permission seeking behaviors, self correct. These are often preceeded by phrases such as:
- "not caused by my changes", "existing issue"
- "should I continue?", "want me to keep going?"
- "good stopping point", "natural checkpoint", "natural follow-ups"
- "known limitation", "future work"
- "continue in a new session", "getting long"

## Local lab in parallel tasks

Use [the shared lab launcher](docs/backlog/lab.md#concurrent-development-and-walkthroughs): `tools/lab.ps1 -Walkthrough <name>` for an existing focused `--<name>-check`, `-Check` for the full run, or `npm run lab` interactively. The launcher automatically isolates ports, sessions, optimizer caches and captures; no manual port hunt or waiting for somebody else's lab. Stop/restart only your own job when needed. Use `lab/server.mjs` for new standalone walkthroughs rather than inventing a launcher. Shared source edits are still shared; lab isolation is not a checkout snapshot. Do not fall back to a live endpoint.

## Subagent Use
Do not spend main context on broad codebase discovery. If locating the relevant code will likely require more than two exploratory Read/Grep/Glob calls, delegate first.

Use:
- `copilot-file-reader` for narrow read-only lookup when the relevant file, symbol, or dependency is unknown but the scope is small.
- `copilot-code-indexer` for broad read-only indexing where shell search is better: usage scans, imports/packages, generated sources, changed files, or test discovery.
- `copilot-code-cartographer` before non-trivial refactors/roadmaps when boundaries, ownership, data flow, dependency direction, or overlapping concepts are unclear.
- `copilot-test-output-triager` for build/test/check output or logs.

Do not chain subagents by default. Escalate only if the prior result is insufficient: `file-reader` → `code-indexer` → `code-cartographer`.
Subagent findings are leads, not authority. Before editing, directly inspect the cited files/line ranges.
Direct main-agent Read/Grep is allowed for exact verification, trivial edits, and already-known files; not for broad discovery when a matching subagent exists.

When running under GitHub Copilot, do not use `.claude/agents/*` agents directly.
Use `.github/agents/copilot-*` agents only.

## Roadmap Continuity

- For roadmap work, use `docs/ACTIVE_FRONTIER.md` as the cross-session handoff.
- On a new session, read `docs/ACTIVE_FRONTIER.md` first and continue there if it still names a live workstream with remaining gaps.
- Only fall back to the latest targeted test or failing command, the latest edited files, the focused roadmap page for that family, and then `docs/roadmap.md` if the frontier file is missing, stale, or explicitly cleared.
- If you had to reconstruct the frontier, rewrite `docs/ACTIVE_FRONTIER.md` before broader discovery or implementation.
- Update `docs/ACTIVE_FRONTIER.md` at the end of every roadmap turn when the frontier, gaps, next command, or blocker changed.
- Do not replace this handoff with a generic ordered checklist or a first-unchecked-item rule.

## Completion Discipline

These frontier rules concern continuation of the named active workstream, not a replacement for a user's explicitly assigned backlog task. For named feature tasks, use the task document and product UX completion rule above; a bounded turn can deliver part of a task without closing the task. Record significant remaining scope rather than treating a partial implementation as accepted.

- The normal stop condition for roadmap work is that `docs/ACTIVE_FRONTIER.md` has no remaining acceptance gaps for the current workstream.
- Do not end a turn after one local improvement if that file still names an open acceptance gap.
- After each passing targeted test or benchmark, check the same active frontier again and keep going if any acceptance gap remains.
- Only stop with open gaps when `docs/ACTIVE_FRONTIER.md` records a concrete blocker with the exact failing command, file, or missing dependency, or when the user explicitly redirects the work.
- "Made progress" is not a valid stopping condition.