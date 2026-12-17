# Manual comparison policies — actual branches and exclusions

These describe **offline** comparison policies, not a validated alliance strategy or the production Java planner. The distinction between legally available, nominated, forecast, executed and useful matters.

## Common candidate retrieval

```mermaid
flowchart TD
 A["Observed nation and incident wars"] --> B["Existing war actions"]
 A --> C["New wars"]
 A --> D["Buy military"]
 A --> E["Wait"]
 B --> B1["Legal ground force variants, air targets, navy, fortify"]
 B1 --> B2["Distinct wars, force losses, finishing, control changes"]
 C --> C1["Range, slots, protection, pair lockout and activity"]
 C1 --> C2["Ally pressure, weak lanes, score extremes, directed cohort"]
 D --> D1["Capacity, daily allowance and affordability"]
 D1 --> D2["Max or threshold buy; preserve or open real range"]
 E --> E1["Preserve the current state until another modeled contact"]
```

All candidates use the shared workshop transition laws. Buying does not spend MAP. Declaring does not inflict damage. Blockade/control/resistance are not intrinsic payoffs. Attack retrieval can see different control outcomes, loot and infra; these are consequences, not automatic priorities. Exact legal range slice is not the same as exhaustive declaration evaluation.

| Branch | Actual context and limits |
| --- | --- |
| Attack | Enforce legal MAP, units, resources and war state. All legal variants in the joint board. S3 chooses a bounded subset across opponents, daily recovery, declare, possible finish, fortify and lanes of losses. No general anticipation of enemy redeployment. |
| Declare | Current directional eligibility, including current score/fill, protection and mutual pair lockout. Retrieve up to eight distinct target representatives from actual range, including targeted cohort when supplied, allied pressure, lane strengths and score. Keep ordinary/attrition/raid at root; continuation uses ordinary. Cheap baseline only declares if no profitable existing strike. Directed alternative can declare even when another target is profitable, but only if a directly simulated follow-on strike shows positive material exchange. This is still a weak screen. |
| Rebuild | Actual unit capacity/allowance, stocks, purchases to capacity, useful minimum participation, affordability and crossed score boundaries. No comprehensive quantity/multi-resource portfolio. In the standing joint allocator, buys only occur if no profitable attack; the budgeted alternative search tests buys alongside attacks. |
| Wait | Included as a real alternative. In a multi-round session it means skip this primitive opportunity, not a promise to stop until turn change. Future modeled opportunities remain the same. Lack of a demonstrated better plan is not a real-game instruction to sit idle. |

## S3 balanced — one nation

```mermaid
flowchart TD
 A["Common candidate families"] --> B["Nominate bounded roots"]
 B --> C["Standing choice: best direct exchange"]
 B --> D["Matched local continuation"]
 D --> E["Opponent pressure or recovery"]
 D --> F["Allied attacks and recovery"]
 D --> G["Next boundary and additional contact"]
 E --> H{"Expiring purchase improves later group use?"}
 F --> H
 G --> H
 H -->|Yes, no displaced later use| I["Consider purchase despite a worse first exchange"]
 H -->|No| J{"Later group exchange improves without worse total exchange?"}
 J -->|Yes| K["Use alternate"]
 J -->|No clear improvement| L["Keep standing or report unresolved trade-off"]
```

Default 12 roots, 9 foes, 3 friendly actors including root; some legal actions/regions are excluded. Modal outcomes unless alternative roll hypotheses supplied. Near-reset extra activity hypothesis only when elective purchases. Two initial reply/initiative pairings or four crossed via fullPanel, not a full game tree. The protection/initiative variants nominate a specific threatened role from the observed adaptive wait trajectory and may privilege that role or a later strengthened root attack. Balanced avoids that nomination. All are limited comparisons, not demonstrated strategic intelligence.

## Joint dispatcher — all observed ready actors

```mermaid
flowchart TD
 A["Common legal board"] --> B["Standing allocation"]
 A --> C["If order: directed cohort allocation"]
 A --> D["Alternate roots"]
 B --> B1["Actors with fewer equivalent targets first"]
 B1 --> B2["Recompute on shared state; positive strike else recovery, declare, wait"]
 C --> C1["Real active target or legal new war with plausible follow-up"]
 C1 --> C2["Reassign actors as target reach and slots change"]
 D --> D1["Interleave buy, declare, different enemy, wait, fortify, other attack"]
 D1 --> D2["Change one actor and reallocate remaining ready actors"]
 B2 --> F["Forecast complete plans"]
 C2 --> F
 D2 --> F
```

```mermaid
flowchart TD
 A["Matched root contacts"] --> B["Both sides decide on current state"]
 B --> C["Actual initiative order; revalidate each primitive"]
 C --> D{"More session rounds?"}
 D -->|Yes| B
 D -->|No| E["Calendar transition: MAP, reset, expiry, funding, replacement"]
 E --> F{"More modeled turns?"}
 F -->|Yes| B
 F -->|No| G["Compare reached consequences"]
 G --> H["Military exchange; actual later actions"]
 G --> I["If directed: cohort actual later inflicted losses and force at window end"]
 H --> J{"Clearly improved across matched replies?"}
 I --> J
 J -->|Yes| K["Use improved plan"]
 J -->|Trade-off| L["Retain reference or report unresolved alternatives"]
```

Root and continuation initially observe the same state for a group; a stale action cannot execute for free. Additional rounds are a parameterized activity hypothesis (one primitive each round, same turn); they do not replenish MAP or daily buys. A purchase or declaration can be followed by an attack **if** another actual scheduled opportunity and law permit it. Root actor availability and session rounds are matched across alternatives. The forecast initially assumes all available opposing actors can respond; activity sensitivity remains bounded, not a model of actual correlated logins. Foe policy can be supplied independently; default pressure and recovery, crossed with initiative variants. A fixed protect cohort maps current hostile war neighbors; suppress cohort names opponents directly. The directed continuation is independently executable, not an extra reward for engagements. Order deadline ends directed behavior; common horizon and post-window consequences continue.

The selection is a strict componentwise comparison, not an overall war strategy. The default comparator still uses replacement-price immediate/total and later net exchange; explicit order also compares actual cohort-inflicted unit losses and ending cohort military **by lane** during the stated window. Cumulative cohort casualties, spending, ultimate field and actual post-window impact are separately visible; do not call heavier attrition suppression if the target fully rebuilds. Incomparable alternatives often retain the standing comparator, even where a real officer would accept a sacrifice. No conditional future planning for full opponent adaptation, banking strategy, sophisticated protection rotations, longer economic damage or simultaneous coalition assignment search.

## Production Java (different)

Current `ObjectiveDrivenAttackChoicePolicy` ranks attacks by weighted estimated military/economic consequences and tactical control value per MAP, with a one-MAP wait comparison; `CampaignAttackPhase` selects one move across incident wars per actor in successive stable initiative rounds. Separate declaration/purchase/funding execution and the broader campaign objective remain. This is not the S3 or joint dispatcher above. Java not run/compiled in this task.

## Inspect and reproduce, offline only

`node --experimental-strip-types run-contacts.ts --scenario=finish-release --turns=76 --p0=dispatch --p1=recover --order0=suppress --cohort0=4 --until0=80 --lookahead=65 --session=3 --repairs=4 --replies=pressure,recover --inspect=true`

Use `--p0=directed` with the same explicit cohort for an actual adaptive campaign independent of repair search; `--session=1` contrasts single primitive contacts. Existing `--search=N --examine=N --ex0=directed` runs a common later trajectory rather than rewarding an endpoint flag. No live data, backend execution, or player-facing recommendation from these fixtures.

## Operation allocation comparator (new offline alternative)

```mermaid
flowchart TD
 A["Current operation and actual ready contacts"] --> B["Existing target wars"]
 A --> C["Possible new deployment"]
 B --> D["Build shared-target joint attack / buy / wait packages"]
 D --> E["Try reassignment if contacts overlap"]
 C --> F["Match all eligible ready actors to requested target room"]
 F --> G["Exercise real subsequent attacks; attempt replacement matching"]
 E --> H["Compare opposed joint action consequences"]
 G --> H
 H --> I["Execute on observed contacts; revalidate"]
 I --> J["War ends, protection, score, reset or future contact changes"]
 J --> A
```

This diagram is not evidence of sufficient decision quality. The **actual internal mechanisms**:
- target demand: one current requested contact or all actual room in surge; sorted legal inverse matching first, up to two repairs chosen from poor exercised matched edges. No strategic demand sizing or free additional contact.
- existing target wave: all initially legal attack variants against target, actual buy variants and wait, retained width default six; keep distinct partial extrema of current hostile attack envelope, field, own losses, spent supply, available follow-up. Hold rejects a modal finishing strike; rotate allows it only if a sibling active war can span new modeled protection and it doesn't extend an existing protection window. Surge contrasts order and pressure; stage buys only if an examined follow-up becomes stronger; release tries a real finish that opens a formerly unavailable declaration.
- state after each candidate actually changes other actors' outcomes. Opposing pressure vs recovery, both order hypotheses, second actual clock-only contact. Root selection still lexicographic replacement-cost/pressure proxy. If multiple target wars compete for the same actor, bounded three switches reexercise shared root within connected active component. It is not exhaustive or a general joint campaign allocator.
- renewal is one alternative, changes behavior independently per target as protection/current declaration room changes. Long study exercises actual later bank/refill/procurement, expiry/reentry and adaptive opponent policy. A full law result is not a prediction of real outcome.

Reproduce: `node --experimental-strip-types run-contacts.ts --scenario=finish-release --turns=76 --period0=3 --period1=3 --session=2 --seed=17 --targets0=4 --protect0=2 --deployment=true --width=4 --trajectory=true`. Set `--p0=op-contest` (or hold/surge/stage/release/rotate) and explicit `--until0=84` for one separately executable policy, likewise opponent side. Trajectory is experimental actual end-turn checkpoint data, not historical replay contract. Review actual comparative cases and limitations in [study](README.md).


## Forward comparator: operational doctrine (Dec 17)

Separate executable `--p0=manual` comparator; does not call campaign repair. This remains a local heuristic, not a comprehensive manual strategy.

```mermaid
flowchart TD
 A["Observed contacts and actual wars"] --> B["Who can harm whom now?"]
 B --> C["Inspect each actor's alternatives"]
 C --> D["Attack: exchange and actual threat reduction"]
 C --> E["Buy: usable next-turn military improvement"]
 C --> F["Declare: actual exchange after hostile reply"]
 D --> G{"Can any attack end this war?"}
 G -->|Yes| H["Exercise each alternative at next reset: existing wars, new legal attack, held stock"]
 G -->|No| I["Compare immediate effects"]
 H --> I
 E --> I
 F --> I
 I --> J["Prioritize actor with fewer substitutes; reassess peer consequences"]
 J --> K["Revalidate observed contact; attack, declare, buy or wait"]
 K --> A
```

Actual internals: max available concrete hostile attack priced by field replacement costs, not entire possible opponent schedule or marginal threat to each ally. One legal purchase at next reset and directed hostile redeclaration against existing partners, not all subsequent rounds. Local score compares exchange and actual harm reduction, penalizes adverse post-reset comparison; no independent sustained-access or long-run economy reasoning. Purchase checks one legal next-turn attack after clock progression. Declaration checks one actual hostile reply and a next legal strike. Actor scarcity uses alternative rank then reevaluates peer effects; not globally optimal assignment. These are explicit deficiencies: timed multi-actor consequences, purchase/recovery through protection and expiry, differing activity, resource commitments and score distribution. [Held-out campaign failure and study](README.md).
