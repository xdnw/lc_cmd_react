import type { WebTable } from "@/lib/apitypes";
import { placeholder } from "@/lib/placeholders";
import { alliancePositionLabel } from "@/lib/alliancePosition";
import { isBuiltMmrCapacity, normalizeReadinessValue } from "@/lib/layouts/tabs/dbNationReadiness";

// These expressions are data dependencies, not positions in the visible table.
export const ROSTER_FIELDS = {
    id: placeholder("DBNation", "getnation_id"),
    nation: placeholder("DBNation", "getnation"),
    leader: placeholder("DBNation", "getleader"),
    allianceId: placeholder("DBNation", "getalliance_id"),
    alliance: placeholder("DBNation", "getalliancename"),
    rank: placeholder("DBNation", "getposition"),
    activity: placeholder("DBNation", "getactive_m"),
    vm: placeholder("DBNation", "getvm_turns"),
    cities: placeholder("DBNation", "getcities"),
    score: placeholder("DBNation", "getscore"),
    mmrReview: placeholder("DBNation", "correctalliancemmr"),
    depositValue: placeholder("DBNation", "getnetdepositsconverted"),
    depositPerCity: placeholder("DBNation", "getdepositvaluepercity"),
};
export const ROSTER_REQUIRED_COLUMNS = [
    ROSTER_FIELDS.id, ROSTER_FIELDS.nation, ROSTER_FIELDS.leader, ROSTER_FIELDS.allianceId, ROSTER_FIELDS.alliance,
    ROSTER_FIELDS.rank, ROSTER_FIELDS.activity, ROSTER_FIELDS.vm,
];
export function rosterProjection(expressions: readonly string[]): string[] {
    // Canonical request order avoids refetching private measures for view-only reordering.
    return [...new Set([...ROSTER_REQUIRED_COLUMNS, ...[...expressions].sort()])];
}


export type RosterRow = {
    id: number;
    nation: string;
    leader: string | null;
    allianceId: number;
    alliance: string | null;
    rank: number;
    inactiveMinutes: number | null;
    vacationTurns: number | null;
};
export type RosterFilter = "all" | "members" | "applicants";
export type RosterActivity = "all" | "active" | "inactive";

export const FINANCE_FIELDS = [ROSTER_FIELDS.depositValue, ROSTER_FIELDS.depositPerCity];
export function isFinanceField(expression: string): boolean {
    return FINANCE_FIELDS.includes(expression.toLowerCase());
}
export function hasFinanceMeasures(expressions: readonly string[]): boolean {
    return expressions.some(isFinanceField);
}

export function isMmrException(row: RosterRow, value: unknown): boolean {
    return row.rank > 1 && row.vacationTurns === 0 && value === false;
}

function positiveId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
function nonnegative(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
function optionalText(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value : null;
}
export function rosterAllianceIds(ids?: readonly number[] | null): number[] {
    return [...new Set((ids ?? []).filter(positiveId))].sort((a, b) => a - b);
}
export function rosterSelector(ids: readonly number[]): string | null {
    const valid = rosterAllianceIds(ids);
    return valid.length ? valid.map(allianceSelector).join(",") : null;
}

// PW.parseAllianceId rejects a one-character numeric token before parsing.
const allianceSelector = (id: number) => `AA:${String(id).padStart(2, "0")}`;

// Exact alliance profile count predicates. These are passed through to Locutus
// unchanged; the known names describe only these complete populations.
export const ALLIANCE_POPULATION_FILTERS = {
    members: "#position>1,#vm_turns=0",
    applicants: "#position=1",
    taxable: "#isTaxable",
    gray: "#color=gray,#vm_turns=0",
    activeGray: "#color=gray,#vm_turns=0,#active_m<7200",
    freeOffensiveSlots: "#cities<10,#FreeOffensiveSlots>0,(#color!=beige|#isblockaded=0)",
} as const;

// These exact profile populations already fix membership. Gray and free-slot
// populations can still contain different ranks.
export function fixedPublicMembership(selector: string): boolean {
    const start = selector.search(/,\s*\(?#/);
    const tail = start === -1 ? "" : selector.slice(start + 1).toLowerCase();
    return [ALLIANCE_POPULATION_FILTERS.members, ALLIANCE_POPULATION_FILTERS.applicants, ALLIANCE_POPULATION_FILTERS.taxable]
        .some(predicate => predicate.toLowerCase() === tail);
}

export type ExplicitRoster = {
    selector: string;
    allianceIds: number[];
    nationIds: number[];
    population: string;
};

// This destination compares bounded, explicitly identified populations. Leave
// arbitrary Locutus selector grammar to the expert table; predicates on an
// explicitly named population are passed to TABLE, not reimplemented here.
export function parseExplicitRoster(value: string | undefined | null): ExplicitRoster | null {
    const selector = value?.trim();
    if (!selector) return null;
    const filterStart = selector.search(/,\s*\(?#/);
    const base = filterStart < 0 ? selector : selector.slice(0, filterStart);
    const predicates = filterStart < 0 ? "" : selector.slice(filterStart);
    const allianceIds = new Set<number>(), nationIds = new Set<number>();
    const normalized: string[] = [];
    for (const token of base.split(",")) {
        const term = token.trim();
        const alliance = /^(?:AA:|https:\/\/politicsandwar\.com\/alliance\/id=)(\d+)$/i.exec(term);
        const nation = /^(?:nation:|https:\/\/politicsandwar\.com\/nation\/id=)(\d+)$/i.exec(term);
        const id = Number((alliance ?? nation)?.[1]);
        if (!positiveId(id)) return null;
        if (alliance) {
            allianceIds.add(id);
            normalized.push(allianceSelector(id));
        } else {
            nationIds.add(id);
            normalized.push(nationUrl(id));
        }
    }
    // Only predicate leaves may follow the identified population. The
    // backend's set grammar can otherwise union additional selectors before
    // any requested private measures are evaluated.
    if (predicates && !isBoundedPredicateTail(predicates.slice(1))) return null;
    const population = predicates === "," + ALLIANCE_POPULATION_FILTERS.members ? "Members (excluding VM)"
        : predicates === "," + ALLIANCE_POPULATION_FILTERS.applicants ? "Applicants"
        : predicates.toLowerCase() === "," + ALLIANCE_POPULATION_FILTERS.taxable.toLowerCase() ? "Taxable nations"
        : predicates === "," + ALLIANCE_POPULATION_FILTERS.gray ? "Gray nations (non-VM)"
        : predicates === "," + ALLIANCE_POPULATION_FILTERS.activeGray ? "Active gray nations (<5d)"
        : predicates === "," + ALLIANCE_POPULATION_FILTERS.freeOffensiveSlots ? "Under 10 cities · free offensive slots"
        : predicates ? "Matching nations"
        : nationIds.size ? "Chosen nations" : "Members & applicants";
    return { selector: normalized.join(",") + predicates, allianceIds: [...allianceIds], nationIds: [...nationIds], population };
}

function isBoundedPredicateTail(tail: string): boolean {
    // Validate only the selector/predicate boundary; Locutus still owns
    // placeholder syntax, argument parsing, predicate evaluation and access.
    if (tail.includes("%guild_alliances%")) return false;
    const isPredicate = (leaf: string): boolean => {
        const term = leaf.trim();
        if (term.startsWith("(") && term.endsWith(")")) return isBoundedPredicateTail(term.slice(1, -1));
        return term.startsWith("#") && term.length > 1;
    };
    const brackets: string[] = [];
    let start = 0;
    for (let i = 0; i < tail.length; i++) {
        const ch = tail[i];
        if (ch === "(" || ch === "{" || ch === "[") brackets.push(ch);
        else if (ch === ")" || ch === "}" || ch === "]") {
            const open = brackets.pop();
            if (open !== ({ ")": "(", "}": "{", "]": "[" }[ch])) return false;
        } else if (!brackets.length && (ch === "," || ch === "|" || ch === "^")) {
            if (!isPredicate(tail.slice(start, i))) return false;
            start = i + 1;
        }
    }
    return !brackets.length && isPredicate(tail.slice(start));
}

export function rosterHref(selector: string | null | undefined): string | null {
    return selector && parseExplicitRoster(selector) ? `/nations/${encodeURIComponent(selector)}` : null;
}

export function decodeRoster(table: WebTable | null | undefined, allianceIds: readonly number[], nationIds: readonly number[] = [], columns: readonly string[] = ROSTER_REQUIRED_COLUMNS) {
    const indexByExpression = new Map(columns.map((key, index) => [key, index]));
    if (indexByExpression.size !== columns.length || !ROSTER_REQUIRED_COLUMNS.every(key => indexByExpression.has(key))
        || !table || !Array.isArray(table.cells) || !Array.isArray(table.cells[0])
        || table.cells[0].length !== columns.length
        || !columns.every((key, index) => table.cells[0][index] === key)) {
        throw new Error("The roster response did not match its requested columns.");
    }
    // TABLE can succeed at the transport level while rejecting an entire
    // expression during formatter construction. Unlike a missing cell,
    // this is not a usable projection and must not replace the prior frame.
    if (table.errors?.some(error => error.row == null)) {
        throw new Error("A requested roster column is unavailable.");
    }
    const allowed = new Set(allianceIds);
    const allowedNations = new Set(nationIds);
    const seen = new Set<number>();
    const rows: RosterRow[] = [];
    const rawRows: WebTable["cells"] = [];
    let omitted = 0;
    const finance = hasFinanceMeasures(columns);
    const rowErrors = new Map<number, Set<number | undefined>>();
    for (const error of table.errors ?? []) {
        if (error.row == null) continue;
        const columns = rowErrors.get(error.row) ?? new Set<number | undefined>();
        columns.add(error.col);
        rowErrors.set(error.row, columns);
    }
    for (const [rowIndex, cells] of table.cells.slice(1).entries()) {
        if (!Array.isArray(cells) || cells.length !== columns.length) { omitted++; continue; }
        const value = (expression: string) => cells[indexByExpression.get(expression)!];
        const id = value(ROSTER_FIELDS.id), name = value(ROSTER_FIELDS.nation);
        const leader = value(ROSTER_FIELDS.leader), allianceId = value(ROSTER_FIELDS.allianceId);
        const alliance = value(ROSTER_FIELDS.alliance), rank = value(ROSTER_FIELDS.rank);
        const lastActive = indexByExpression.has("{lastactivems}") ? value("{lastactivems}") : undefined;
        const activity = lastActive === null || (lastActive !== undefined && (typeof lastActive !== "number" || !Number.isFinite(lastActive) || lastActive <= 0))
            ? null : value(ROSTER_FIELDS.activity);
        const vm = value(ROSTER_FIELDS.vm);
        if (!positiveId(id) || seen.has(id) || typeof allianceId !== "number" || !Number.isSafeInteger(allianceId) || allianceId < 0
            || (!allowed.has(allianceId) && !allowedNations.has(id)) || !optionalText(name)
            || typeof rank !== "number" || !Number.isInteger(rank) || rank < 0 || rank > 5
            || (rank === 0 && (allianceId !== 0 || !allowedNations.has(id))) || (finance && rank <= 1)) {
            omitted++;
            continue;
        }
        seen.add(id);
        const parsed = {
            id, nation: name, leader: optionalText(leader), allianceId, alliance: allianceId === 0 ? null : optionalText(alliance),
            rank: allianceId === 0 ? 0 : rank, inactiveMinutes: nonnegative(activity),
            vacationTurns: nonnegative(vm),
        };
        // Normalize the required domain values and documented readiness sentinels.
        // All other arbitrary expressions keep their exact returned cells.
        const canonical = [...cells];
        canonical[indexByExpression.get(ROSTER_FIELDS.leader)!] = parsed.leader;
        canonical[indexByExpression.get(ROSTER_FIELDS.alliance)!] = parsed.alliance;
        canonical[indexByExpression.get(ROSTER_FIELDS.rank)!] = parsed.rank;
        canonical[indexByExpression.get(ROSTER_FIELDS.activity)!] = parsed.inactiveMinutes;
        canonical[indexByExpression.get(ROSTER_FIELDS.vm)!] = parsed.vacationTurns;
        for (const [expression, index] of indexByExpression) {
            canonical[index] = normalizeReadinessValue(expression, canonical[index]);
            if ((isFinanceField(expression) || expression === ROSTER_FIELDS.mmrReview) &&
                (rowErrors.get(rowIndex)?.has(index) || rowErrors.get(rowIndex)?.has(undefined))) canonical[index] = null;
            if (isFinanceField(expression)) {
                const amount = canonical[index];
                canonical[index] = typeof amount === "number" && Number.isFinite(amount) ? amount : null;
                if (expression === ROSTER_FIELDS.depositPerCity && indexByExpression.has(ROSTER_FIELDS.cities)) {
                    const cities = value(ROSTER_FIELDS.cities);
                    if (typeof cities !== "number" || !Number.isFinite(cities) || cities <= 0) canonical[index] = null;
                }
            }
            if (expression === ROSTER_FIELDS.mmrReview) {
                canonical[index] = isMmrException(parsed, canonical[index]) ? false : null;
            }
        }
        const buildingMmrIndex = indexByExpression.get("{getmmrbuildingdecimal}");
        if (buildingMmrIndex !== undefined && canonical[buildingMmrIndex] === null) {
            // Missing cached city data also leaves current-building caps unavailable.
            for (const [expression, index] of indexByExpression) {
                if (isBuiltMmrCapacity(expression)) canonical[index] = null;
            }
        }
        rawRows.push(canonical);
        rows.push(parsed);
    }
    return { rows, rawRows, indexByExpression, omitted, errors: table.errors ?? [] };
}

// The member-only finance projection deliberately excludes applicants. Keep the
// preceding known applicant identities available for hidden checked-set review;
// never fill their private amounts or retain omitted members from an old read.
export function withExcludedApplicants(current: ReturnType<typeof decodeRoster>, previous: ReturnType<typeof decodeRoster> | null) {
    if (!previous) return current;
    const ids = new Set(current.rows.map(row => row.id));
    const rows = [...current.rows], rawRows = [...current.rawRows];
    for (const [i, row] of previous.rows.entries()) {
        if (row.rank !== 1 || ids.has(row.id)) continue;
        rows.push(row);
        rawRows.push([...current.indexByExpression.keys()].map(key => {
            const index = previous.indexByExpression.get(key);
            return ROSTER_REQUIRED_COLUMNS.includes(key) && index !== undefined ? previous.rawRows[i][index] : null;
        }));
    }
    return { ...current, rows, rawRows };
}

export const rankLabel = (rank: number) => alliancePositionLabel(rank) ?? "Unknown";

export function matchesRosterFilter(row: RosterRow, filter: RosterFilter): boolean {
    return filter === "all" || (filter === "members" ? row.rank > 1 : row.rank === 1);
}

export function matchesRosterActivity(row: RosterRow, activity: RosterActivity): boolean {
    if (activity === "active") return row.vacationTurns === 0
        && row.inactiveMinutes !== null && row.inactiveMinutes < 1440;
    if (activity === "inactive") return row.inactiveMinutes !== null && row.inactiveMinutes > 7200;
    return true;
}

export function nationUrl(id: number): string {
    return `https://politicsandwar.com/nation/id=${id}`;
}

export function rosterSelection(ids: ReadonlySet<string | number>): string {
    return [...ids].filter(positiveId).sort((a, b) => a - b).map(nationUrl).join(",");
}

export function activityLabel(minutes: number | null): string {
    if (minutes === null) return "Unknown";
    if (minutes < 60) return `${Math.floor(minutes)}m`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
    return `${Math.floor(minutes / 1440)}d`;
}

