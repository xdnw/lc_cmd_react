/** Exact evidence for a pair of observed-turn histories. UTC weeks and
 * weekday/weekend slots form a deliberately local expected-overlap model.
 * These are descriptive conditional expectations, not p-values or sessions.
 */
export type PairActivityInput = {
    nationId: number;
    activityBits: string;
    createdAtMs?: number | null;
};

const TURN_MS = 7_200_000;
const PER_DAY = 12;
const PER_WEEK = 84;
const STRATA = 24;
const dayOf = (turn: number) => Math.floor(turn / PER_DAY);
// Unix epoch Thursday; ISO-like UTC weeks start Monday.
const weekOf = (day: number) => Math.floor((day + 3) / 7);

export type PairActivityContext = {
    firstTurn: number;
    lastTurn: number;
    turnCount: number;
    keys: Uint16Array;
    weeks: Uint8Array;
    opportunities: Uint16Array;
    transitionOpportunities: Uint16Array;
    weekCount: number;
};

export function createPairActivityContext(firstTurn: number, turnCount: number): PairActivityContext {
    if (!Number.isSafeInteger(firstTurn) || firstTurn < 0 || !Number.isInteger(turnCount) || turnCount < 1 || turnCount > 1080 ||
        !Number.isSafeInteger(firstTurn + turnCount - 1)) throw new Error("Invalid activity window.");
    const firstWeek = weekOf(dayOf(firstTurn));
    const weekCount = weekOf(dayOf(firstTurn + turnCount - 1)) - firstWeek + 1;
    const keys = new Uint16Array(turnCount), weeks = new Uint8Array(turnCount);
    const opportunities = new Uint16Array(weekCount * STRATA), transitionOpportunities = new Uint16Array(weekCount * STRATA);
    for (let i = 0; i < turnCount; i++) {
        const turn = firstTurn + i, day = dayOf(turn), week = weekOf(day) - firstWeek;
        const dow = (day + 4) % 7; // Sunday=0, Saturday=6
        const key = week * STRATA + (dow === 0 || dow === 6 ? PER_DAY : 0) + turn % PER_DAY;
        keys[i] = key;
        weeks[i] = week;
        opportunities[key]++;
        if (i + 1 < turnCount) transitionOpportunities[key]++;
    }
    return {firstTurn, lastTurn: firstTurn + turnCount - 1, turnCount, keys, weeks, opportunities, transitionOpportunities, weekCount};
}

export const packedActive = (words: Uint32Array, offset: number) =>
    Boolean(words[offset >>> 5] & (1 << (offset & 31)));

function setActive(words: Uint32Array, offset: number) {
    words[offset >>> 5] |= 1 << (offset & 31);
}

export function forEachObservedTurn(words: Uint32Array, visit: (offset: number) => void) {
    for (let index = 0; index < words.length; index++) {
        let word = words[index];
        while (word !== 0) {
            const bit = 31 - Math.clz32(word & -word);
            visit(index * 32 + bit);
            word = (word & (word - 1)) >>> 0;
        }
    }
}

export function activityPopcount(value: number): number {
    let x = value >>> 0;
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

type Counts = {active: Uint16Array; starts: Uint16Array; ends: Uint16Array};
export type PreparedPairActivity = {
    nationId: number;
    availableFrom: number;
    words: Uint32Array;
    /** Transitions at t, for adjacent turns t and t+1 (not inferred sessions). */
    starts: Uint32Array;
    ends: Uint32Array;
    activeTurns: number;
    activeDays: number;
    counts: Counts;
};

function decodeWords(bits: string, context: PairActivityContext, availableFrom: number): Uint32Array | null {
    if (typeof bits !== "string" || bits.length !== Math.ceil(Math.ceil(context.turnCount / 8) / 3) * 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(bits)) return null;
    try {
        const bytes = atob(bits);
        if (bytes.length !== Math.ceil(context.turnCount / 8)) return null;
        const words = new Uint32Array(Math.ceil(context.turnCount / 32));
        for (let i = availableFrom; i < context.turnCount; i++) {
            if (bytes.charCodeAt(i >>> 3) & (1 << (i & 7))) setActive(words, i);
        }
        return words;
    } catch { return null; }
}

function dayCount(words: Uint32Array, context: PairActivityContext, start: number): number {
    let count = 0, prev = -1;
    forEachObservedTurn(words, offset => {
        if (offset < start) return;
        const day = dayOf(context.firstTurn + offset);
        if (day !== prev) { prev = day; count++; }
    });
    return count;
}

export function preparePairActivity(input: PairActivityInput, context: PairActivityContext): PreparedPairActivity | null {
    if (!Number.isSafeInteger(input.nationId) || input.nationId <= 0) return null;
    // If creation is known, preserve only its overlapping existence window.
    // Callers elect whether unknown creation is admissible; they must not claim
    // that all earlier turns were observable.
    const created = input.createdAtMs;
    const availableFrom = typeof created === "number" && Number.isFinite(created) && created > 0
        ? Math.max(0, Math.min(context.turnCount, Math.floor(created / TURN_MS) - context.firstTurn)) : 0;
    const words = decodeWords(input.activityBits, context, availableFrom);
    if (!words) return null;
    const starts = new Uint32Array(words.length), ends = new Uint32Array(words.length);
    const counts: Counts = {
        active: new Uint16Array(context.opportunities.length),
        starts: new Uint16Array(context.opportunities.length),
        ends: new Uint16Array(context.opportunities.length),
    };
    let activeTurns = 0;
    for (let t = availableFrom; t < context.turnCount; t++) {
        const active = packedActive(words, t), key = context.keys[t];
        if (active) { counts.active[key]++; activeTurns++; }
        if (t + 1 >= context.turnCount) continue;
        const next = packedActive(words, t + 1);
        if (active && !next) { setActive(ends, t); counts.ends[key]++; }
        else if (!active && next) { setActive(starts, t); counts.starts[key]++; }
    }
    return {nationId: input.nationId, availableFrom, words, starts, ends, activeTurns, activeDays: dayCount(words, context, availableFrom), counts};
}

export type AdjacentPairActivity = {
    aToB: number;
    bToA: number;
    expectedAToB: number;
    expectedBToA: number;
    aToBCoverage: number | null;
    bToACoverage: number | null;
    total: number;
    expected: number;
    excess: number;
    days: number;
    weeks: number;
    sharedDays: number;
    sharedWeeks: number;
    excessWeeks: number;
};
export type PairActivityMetrics = {
    commonFirstTurn: number;
    commonLastTurn: number;
    activeA: number;
    activeB: number;
    daysA: number;
    daysB: number;
    shared: number;
    sharedDays: number;
    sharedWeeks: number;
    excessWeeks: number;
    overlap: number | null;
    coverageA: number | null;
    coverageB: number | null;
    expected: number;
    excess: number;
    comparable: boolean;
    adjacent: AdjacentPairActivity;
};

type PartialCounts = {a: Counts; b: Counts; opportunities: Uint16Array; transitions: Uint16Array};
function firstWeekCounts(a: PreparedPairActivity, b: PreparedPairActivity, ctx: PairActivityContext, start: number, week: number): PartialCounts {
    const make = () => ({active: new Uint16Array(STRATA), starts: new Uint16Array(STRATA), ends: new Uint16Array(STRATA)});
    const result = {a: make(), b: make(), opportunities: new Uint16Array(STRATA), transitions: new Uint16Array(STRATA)};
    // At most one partial UTC week. Later complete strata reuse the prepared
    // profiles; no repeated scan of the older nation's whole history.
    for (let t = start; t < ctx.turnCount && ctx.weeks[t] === week; t++) {
        const k = ctx.keys[t] % STRATA;
        result.opportunities[k]++;
        if (packedActive(a.words, t)) result.a.active[k]++;
        if (packedActive(b.words, t)) result.b.active[k]++;
        if (t + 1 >= ctx.turnCount) continue;
        result.transitions[k]++;
        if (packedActive(a.starts, t)) result.a.starts[k]++;
        if (packedActive(a.ends, t)) result.a.ends[k]++;
        if (packedActive(b.starts, t)) result.b.starts[k]++;
        if (packedActive(b.ends, t)) result.b.ends[k]++;
    }
    return result;
}

function intersection(a: Uint32Array, b: Uint32Array, ctx: PairActivityContext, start: number) {
    const perWeek = new Uint16Array(ctx.weekCount);
    let count = 0, days = 0, weeks = 0, prevDay = -1, prevWeek = -1;
    for (let i = start >>> 5; i < a.length; i++) {
        // Mask the first word of the common window if needed.
        let word = (a[i] & b[i] & (i === (start >>> 5) ? 0xffffffff << (start & 31) : 0xffffffff)) >>> 0;
        count += activityPopcount(word);
        while (word) {
            const t = i * 32 + 31 - Math.clz32(word & -word);
            const day = dayOf(ctx.firstTurn + t), week = ctx.weeks[t];
            perWeek[week]++;
            if (day !== prevDay) { prevDay = day; days++; }
            if (week !== prevWeek) { prevWeek = week; weeks++; }
            word = (word & (word - 1)) >>> 0;
        }
    }
    return {count, days, weeks, perWeek};
}
function oppositeIntersection(a: PreparedPairActivity, b: PreparedPairActivity, ctx: PairActivityContext, start: number) {
    const perWeek = new Uint16Array(ctx.weekCount);
    let aToB = 0, bToA = 0, days = 0, weeks = 0, prevDay = -1, prevWeek = -1;
    for (let i = start >>> 5; i < a.words.length; i++) {
        const mask = i === (start >>> 5) ? 0xffffffff << (start & 31) : 0xffffffff;
        const ab = (a.ends[i] & b.starts[i] & mask) >>> 0, ba = (b.ends[i] & a.starts[i] & mask) >>> 0;
        aToB += activityPopcount(ab); bToA += activityPopcount(ba);
        let word = (ab | ba) >>> 0; // the two directions cannot share the same offset
        while (word) {
            const t = i * 32 + 31 - Math.clz32(word & -word);
            const day = dayOf(ctx.firstTurn + t), week = ctx.weeks[t];
            perWeek[week]++;
            if (day !== prevDay) { prevDay = day; days++; }
            if (week !== prevWeek) { prevWeek = week; weeks++; }
            word = (word & (word - 1)) >>> 0;
        }
    }
    return {aToB, bToA, days, weeks, perWeek};
}
const fraction = (numerator: number, denominator: number) => denominator > 0 ? numerator / denominator : null;
const expectation = (a: number,b: number,n: number) => n > 0 ? a * b / n : 0;

/** Pair metrics on the common existence window. Conditional null: preserve
 * each nation's active (or adjacent transition) count within each UTC
 * week × weekday/weekend × time-of-day stratum, independently reassign dates.
 * This controls weekly changes and routines but not all scheduled game events,
 * observation outages or serial dependence. The result is not statistical significance.
 */
export function comparePairActivity(a: PreparedPairActivity,b: PreparedPairActivity,ctx: PairActivityContext): PairActivityMetrics {
    const start = Math.max(a.availableFrom,b.availableFrom);
    const commonFirstTurn = ctx.firstTurn + start;
    const firstWeek = start < ctx.turnCount ? ctx.weeks[start] : ctx.weekCount;
    const partial = start > 0 && start < ctx.turnCount ? firstWeekCounts(a,b,ctx,start,firstWeek) : null;
    const observed = intersection(a.words,b.words,ctx,start);
    const adjacentObserved = oppositeIntersection(a,b,ctx,start);
    let activeA=0,activeB=0,startsA=0,startsB=0,endsA=0,endsB=0,expected=0,expectedAToB=0,expectedBToA=0,excessWeeks=0,adjacentExcessWeeks=0;
    for (let week = firstWeek; week < ctx.weekCount; week++) {
        let weekExpected=0,weekExpectedAB=0,weekExpectedBA=0;
        for (let k=0;k<STRATA;k++) {
            const abs=week*STRATA+k, p=week===firstWeek?partial:null;
            const ac=p?p.a.active[k]:a.counts.active[abs], bc=p?p.b.active[k]:b.counts.active[abs];
            const as=p?p.a.starts[k]:a.counts.starts[abs], bs=p?p.b.starts[k]:b.counts.starts[abs];
            const ae=p?p.a.ends[k]:a.counts.ends[abs], be=p?p.b.ends[k]:b.counts.ends[abs];
            const n=p?p.opportunities[k]:ctx.opportunities[abs], n2=p?p.transitions[k]:ctx.transitionOpportunities[abs];
            activeA+=ac;activeB+=bc;startsA+=as;startsB+=bs;endsA+=ae;endsB+=be;
            weekExpected+=expectation(ac,bc,n);
            weekExpectedAB+=expectation(ae,bs,n2);
            weekExpectedBA+=expectation(be,as,n2);
        }
        expected+=weekExpected;expectedAToB+=weekExpectedAB;expectedBToA+=weekExpectedBA;
        if (observed.perWeek[week]-weekExpected >= 1-1e-9) excessWeeks++;
        if (adjacentObserved.perWeek[week]-weekExpectedAB-weekExpectedBA >= 1-1e-9) adjacentExcessWeeks++;
    }
    const daysA=start===a.availableFrom?a.activeDays:dayCount(a.words,ctx,start);
    const daysB=start===b.availableFrom?b.activeDays:dayCount(b.words,ctx,start);
    const adjacentTotal=adjacentObserved.aToB+adjacentObserved.bToA, adjacentExpected=expectedAToB+expectedBToA;
    return {commonFirstTurn,commonLastTurn:ctx.lastTurn,activeA,activeB,daysA,daysB,
        shared:observed.count,sharedDays:observed.days,sharedWeeks:observed.weeks,excessWeeks,
        overlap:fraction(observed.count,activeA+activeB-observed.count),
        coverageA:fraction(observed.count,activeA),coverageB:fraction(observed.count,activeB),
        expected,excess:observed.count-expected,
        comparable:ctx.turnCount-start>=PER_WEEK && daysA>=4 && daysB>=4,
        adjacent:{aToB:adjacentObserved.aToB,bToA:adjacentObserved.bToA,expectedAToB,expectedBToA,
            aToBCoverage:fraction(adjacentObserved.aToB,Math.min(endsA,startsB)), bToACoverage:fraction(adjacentObserved.bToA,Math.min(endsB,startsA)),
            total:adjacentTotal,expected:adjacentExpected,excess:adjacentTotal-adjacentExpected,days:adjacentObserved.days,weeks:adjacentObserved.weeks,
            sharedDays:adjacentObserved.days,sharedWeeks:adjacentObserved.weeks,excessWeeks:adjacentExcessWeeks}};
}
