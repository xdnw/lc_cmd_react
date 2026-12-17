# Backend limits and conditional follow-through (Locutus read-only)

[Root backlog](../../backlog.md). This is a developer constraint/decision reference, **not a second backlog of endpoints to implement and not a source of interface copy**. Enforce these contracts in implementations; don't display backend limitations, permission mechanics or receipt semantics as routine qualifications. The frontend task owns the actual player or officer outcome. A compact contextual command with real output can be an excellent completed UX; if existing command/read paths are convenient enough, omit the native continuation. A missing typed projection isn't itself a reason to create a screen, history, inventory or workflow. Where a demonstrably useful operation is blocked, ask for the smallest real Locutus change and explain the activity it enables. Use established domain state/policies and generated types after approval. No Locutus edits, bot restart, live database writes or real mutation tests are authorized here. The IDs are conditional backend continuations, distinct from frontend turn parts (1/2).

## Cross-cutting correctness

<a name="core-01-b"></a>
- **CORE-01/B — authoritative scope and stale action rejection (conditional).** [CORE-01](core.md#core-01): if request/session behavior still permits a guild switch to retarget an in-flight operation, expose or enforce an unambiguous server-validated actor/guild binding. Invalidate stale capabilities; client cache isolation alone is not authorization. Concrete approval request: return an opaque expected-scope value in SESSION derived from the exact authenticated record, effective resolved guild and linked nation/registration; send it with scoped batch, direct API and SSE requests. In PageHandler/AuthBindings compare it against the actor/guild actually used for binding before running any command (validate once per batch, retain request-local binding); reject mismatches without executing and request a fresh session. Session-changing endpoints are exempt; real permission checks still run. AuthBindings.getAuth also refreshes auth cookies on ordinary requests. Ensure late responses from prior authority cannot re-establish it after a transition (stale rotated session records must be rejected or refresh must be made transition-safe); dropping a response in JavaScript does not prevent Set-Cookie. Do not expose the auth token, trust client IDs or invent a parallel permission system. No new guild selection system is required.

<a name="core-02-b"></a>
- **CORE-04/B — picker-specific eligible guilds and auth selection (authorized source implemented; user-side build/review pending).** `input_options(SessionGuild)` enumerates mutual cached servers and the verified nation home (legacy home behavior for nation-only sessions); generic command Guild options remain unchanged. `AuthBindings.guild/isEligibleGuild` and `EndpointPages.set_guild/set_token` use the same direct eligibility rule, including old cookie enforcement, without per-request guild enumeration. Login/OAuth/logout responses clear or retain an applicable selection together with auth cookie changes using independent Set-Cookie headers; invalid requested guild does not invalidate valid login. Operation authorization remains decisive. Web registration explicitly verifies the selected nation's in-game Discord field, rejects conflicting maps, and does not merge a prior actor into OAuth. Paired tokens invalidated on inconsistent registration, exact revocation, no token on unlink response. `WebIdentityContractTest` added; user forbids Locutus compile/run/DB/restart in this turn. React uses source-shaped isolated fixtures; deploy only with matching backend. Fixed mail and /web links still have no cross-device correlation; tabs/devices fall back to Home. Only consider expiring opaque correlation if cross-device return becomes necessary.

- **CORE-02/B — meaningful command terminal outcomes.** [CORE-02](core.md#core-02): establish a distinguishable completion/error/cancel/confirmation contract for actions whose output is ambiguous; distinguish partial effects from no effects, provide relevant receipt or affected IDs where already known. Confirmation must refer to reviewed arguments and actual authorization; don't automatically retry uncertain mutations. No need to replace ordinary text command output.

<a name="personal-01-b"></a>
- **PERSONAL-01/B — secure credential changes.** [PERSONAL-01](communications.md#personal-01): only if ordinary registration cannot be handled using a safe existing path, provide specifically authorized credential submission via body, redacted responses/logs, revocation/status without revealing the original secret. No secret in generated sharing URLs, SSE query params or local caches.

## Economy

<a name="econ-03-b"></a>
- **ECON-03/B — selected member deposit balances.** [ECON-03](economy.md#econ-03): if officers cannot decide whom to fund using authorized roster reads, return the needed selected member deposit balance(s) and actual access scope. No private stockpile inferred from deposits or global account index. Distinguish account visibility from authority to send funds.

<a name="econ-05-b"></a>
- **ECON-05/B — batch preflight and receipts.** [ECON-05](economy.md#econ-05): reuse actual transfer/collection checks for recipient- and amount-specific validation, distinguish actionable rows from excluded/error rows, bind confirmation to the reviewed operation; return per-row results or receipt reference, including partial completion. No client-side invented settlement or transactionality.

<a name="econ-06-b"></a>
- **ECON-06/B — escrow exception detail.** [ECON-06](economy.md#econ-06): expose actual escrow account entries, resource amounts, recipient and expiry/release eligibility where defined, and permission-scoped actions with result. Don't derive an escrow status from arbitrary transfer messages.

<a name="econ-08-b"></a>
- **ECON-08/B — tax policy preview.** [ECON-08](economy-policy.md#econ-08): `required_tax_rates` now returns the existing required-rate report without spreadsheet output, using the same calculation as `/tax listBracketAuto`. If more is needed, extend the backend to evaluate unsaved policy and actual affected/eligible nations; separate proposal from mutation. Do not treat the present report as a setter dry run.

<a name="econ-09-b"></a>
- **ECON-09/B — funding source choices.** [ECON-09](economy-policy.md#econ-09): only if bank setup or payment actually needs it, return authorized existing bank/offshore account choices and relevant link/access information. No credential material or enumeration of unrelated accounts. Read authorization must be checked independently from transfer permission.

<a name="econ-10-b"></a>
- **ECON-10/B — eligible grants for a chosen goal.** [ECON-10](economy-grants-market.md#econ-10): provide actual applicable templates, grant parameters/constraints, recipient eligibility and authoritative calculated amount/preflight when meaningful. Distinguish estimate from approved grant. Reuse existing template and grant services.

<a name="econ-11-b"></a>
- **ECON-11/B — typed grant program contract only if genuinely blocked after delivered management.** [ECON-11](economy-grants-market.md#econ-11): actual existing list and edit now available. Approved InfraTemplate required-offensive count and RawsTemplate zero-overdraw serializers verified in source; user-managed build/rollout pending. Old response may remain lossy; typed detail only for useful missing fields, no parallel store.

<a name="econ-12-b"></a>
- **ECON-12/A–B — active approved grant request lifecycle.** [ECON-12](economy-grants-market.md#econ-12): shared existing request and review functions across Discord/web with additive compatible storage, exact reviewed typed settlement outcome, optional Discord logging. Actual funding history is the existing transaction viewer across command/manual transfers by real note/party, not a bespoke request archive. Existing owner/user approval governs source work; do not duplicate or compile/run Locutus here.

<a name="econ-18-b"></a>
- **ECON-18/B — correct a specific bank movement (parked).** [ECON-18](economy.md#econ-18): only if ECON-02/04 and existing commands cannot answer a concrete bank discrepancy; return the minimal actual account/transaction data for correction. No investigation or financial report workspace.

## People and alliance operations

- **PEOPLE-05 — combined rank/access effects (conditional):** [PEOPLE-05](people.md#people-05): `IACommands.setRank` can enqueue Discord changes before ACCEPT_APPLICANTS key acquisition or in-game position write fails. No atomic success/retry assumption. If ordinary combined update requires an ordering correction and meaningful stage results, request this concrete source change; safe game-only or actual command/result handling remains available. No approval implied.

<a name="ia-02-b"></a>
- **IA-02/B — actual interview/mentor work state.** [IA-02](people.md#ia-02): actual applicant-to-interview channel and mentor relation, permission filtered, if staff repeatedly need it in applicant rows. Use real channel/category as represented; no separate stage model. Do not infer stages from channel names or message prose, or invent a parallel recruitment system.

<a name="ia-05-b"></a>
- **IA-05/B — stored build guidance.** [IA-05](people.md#ia-05): configured build/range read with actual min and max and safe explicit update when staff need to manage programs. The approved listall max-bound source correction is delivered, pending user-side build/restart; add writes before overlap warning, so no pretending it is authoritative preview. Only request missing typed state, not a new build planner or duplicated economic calculation.

<a name="war-02-b"></a>
- **WAR-02/B — own-war subject correction: approved and implemented, deployment pending.** [WAR-02/1](military.md#war-02): `IAEndpoints.my_wars(ValueStore, GuildDB, DBNation)` no longer substitutes the global max-war nation; it uses the injected authenticated nation throughout, retains `@IsMemberIngameOrDiscord` and returns the unchanged `WebMyWars` shape. Offline `compileJava` passed. React rejects wrong-subject responses (including empty ones) and offers the in-game wars link; the lab now returns each profile's actual seeded own wars. User will review and restart the backend separately. No live verification or broad WAR-02 completion claimed. Any other-nation operation remains separately scoped/authorized.

<a name="war-04-b"></a>
- **WAR-04/B — structured defensive candidates.** [WAR-04](military.md#war-04): return real counter candidate nation IDs and actual ranking/exclusion evidence, enough for selection and handoff. Preserve the algorithm and context of the existing counter command; do not reproduce its eligibility locally.

<a name="war-05-b"></a>
- **WAR-05/B — find the actual war room and change it.** [WAR-05](military.md#war-05): return room for selected enemy and relevant participant/authorized operation against explicit room identity, not ambient Discord invocation channel. Only actual backend-defined status.

<a name="war-06-b"></a>
- **WAR-06/B — restricted readiness data (conditional).** [WAR-06](military.md#war-06): staff-visible readiness metrics with correct visibility, freshness and missing-data handling; do not add hidden game data to public endpoints or presume access.

<a name="war-08-b"></a>
- **WAR-08/B — assignment validation and distribution result.** [WAR-08](military.md#war-08): if existing sheet-based workflow lacks needed data, explicit assignment IDs/rows, current validation and actual distribution result with partial failures. Keep existing blitz and conversion algorithms.

<a name="war-09-b"></a>
- **WAR-09/B — spy assignments (conditional).** [WAR-09](military.md#war-09): return real generated assignment/validation rows and meaningful distribution result where permitted. Keep restricted intel visibility and unknown outcome explicit.

<a name="war-10-b"></a>
- **WAR-10/B — specific blockade request source defect (conditional).** [WAR-10/A](military.md#war-10) actual officer `/war blockade find` available. `unblockadeMe` stores request metadata before force-warning and can invoke sendMessage on missing channel; if necessary ask for exact ordering/absent-channel correction. No ticket system or inferred request inventory.

<a name="dip-03-b"></a>
- **DIP-03/B — DNR reasoning.** [DIP-03](diplomacy.md#dip-03): expose the actual raid permission evaluation and useful applicable rule/reason for a specific subject, with correct guild policy. Do not recompute policy from displayed treaties/coalitions alone.

<a name="dip-04-b"></a>
- **DIP-04/B — specific DNR/relationship follow-up (conditional).** [DIP-04](diplomacy.md#dip-04): authorized current violation/setup information with explicit association and available response only if a persistent state exists. No invented case tracking.

<a name="dip-05-b"></a>
- **DIP-05/B — authoritative typed pending treaty proposals.** [DIP-05/A](diplomacy.md#dip-05) actual authorized one-alliance `/treaty list` can return pending from API; cache fallback may omit pending. Only request scoped typed authoritative inventory/availability and actual direction/identity for supported action if ordinary deliberate command insufficient. No false native status.

## Configuration and communication

<a name="server-03-b"></a>
- **SERVER-03/B — pick an actual Discord channel for a feature.** [SERVER-03](server.md#server-03): permission-filtered channel/category identities, stale configured references and explicit channel target for supported changes, not ambient invocation context.

<a name="server-04-b"></a>
- **SERVER-04/B — self-role rules read.** [SERVER-04](server.md#server-04): scope current role constraints and allowed changes to actual guild policy; reuse role validation and report bulk partial results where existing commands don't supply them.
  - Approved exact Discord member ID binding is in source; use existing actual MemberAccess/mask for unregistered user in SERVER-04/1a. User-managed rollout. Ordinary direct eligible-role identities/current membership remain conditional; list returns names and assignment predicate now corrected, don't guess exact identity.
  - Approved source correction: `IACommands.listAssignableRoles` now filters by the held required-role keys; add and remove share the assignment predicate. Ordinary self-removal is allowed under the same rule; the original staff-role check remains mandatory for another member. User-managed compile/restart pending; typed eligible-role identities only if native selection warrants it.

<a name="comms-03-b"></a>
- **COMMS-03/B — in-game mail recipient result (conditional).** [COMMS-03](communications.md#comms-03): if actual output cannot identify failed recipients and prevent resending to successful ones, expose real resolved recipients/results and actual selected account. If ordinary mail read/reply needs a small explicit account/message binding, consider separately. No second mail client.
  - `IACommands.mail` loops recipients but normal returned MailApiResponse text lacks explicit nation identity except exception branch. Add actual per-recipient identity/status only if needed for safe failure-only retry, with approval; never infer order or retry all.

<a name="comms-04-b"></a>
- **COMMS-04/B — change an actual published announcement.** [COMMS-04](communications.md#comms-04): only useful parent/type/content/archive fields for existing announcement edit/reuse plus actual permissions; specific send errors where it changes action. No broad recipient history or delivery analytics; avoid exposing private variants.

<a name="comms-05-b"></a>
- **COMMS-05/B — menu library.** [COMMS-05](communications.md#comms-05): read actual named menu records/buttons, contextual target and validation for edit/publish. Do not keep a pretend server menu library in browser state.

<a name="comms-06-b"></a>
- **COMMS-06/B — embed publication.** [COMMS-06](communications.md#comms-06): explicit authorized guild/channel/message target, actual supported embed/buttons, authoritative update/send and outcome; no native composer dependent on unavailable publishing.

<a name="personal-02-b"></a>
- **PERSONAL-02/B — resolved in source.** [PERSONAL-02](communications.md#personal-02): explicit ordinary alert choices, self-role eligibility/removal correction, and current caller-only global privacy status via `WebSession.privacy_opt_out` are delivered and wired in frontend. No additional backend change required; user-managed build/restart pending.

<a name="personal-03-b"></a>
- **PERSONAL-03/B — target alert subscriptions.** [PERSONAL-03](communications.md#personal-03): actual current subscriptions, target/filter criteria, allowed unsubscribe/change, permission-scoped state.

<a name="personal-04-b"></a>
- **PERSONAL-04/B — bank/trade subscriptions.** [PERSONAL-04](communications.md#personal-04): authorized actual resource/threshold/account subscription list, supported updates and current state, with no unrelated transaction or user disclosure.

## Queries and reports

<a name="data-05-b"></a>
- **DATA-05/B — shared frequently reused selection/view (conditional).** [DATA-05](data.md#data-05): only if existing alias/save commands do not suffice for a repeated workflow, return the actual relevant stored selections or recipes with authorized edit identity. Keep browser-local drafts clearly distinct.

<a name="data-10-b"></a>
- **DATA-10/B — parked, merged into DATA-09.** [DATA-10](data.md#data-10): no planned native report records, case list or moderation dashboard. Existing optional specific-nation report actions suffice unless repeated concrete need establishes otherwise.

