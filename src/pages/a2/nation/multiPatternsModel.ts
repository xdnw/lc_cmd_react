import type { ProgressionSnapshot } from "./multiProgression";

/** Source-shaped, cached-only MultiEndpoints.multi_overview response. */
export interface SnapshotChoice { groupId: number; globalCount: number }
export interface NationCustomization {
    nationId: number;
    land: SnapshotChoice | null; modalLand: boolean | null;
    flag: SnapshotChoice | null; portrait: SnapshotChoice | null; portraitSet: boolean | null;
    currency: SnapshotChoice | null; dollar: boolean | null; titles: SnapshotChoice | null;
}
export interface MultiCustomization {
    snapshotDateMs: number;
    populationCount: number;
    nations: NationCustomization[];
}
export interface NetworkCorrelation {
    firstNationId:number; secondNationId:number; commonNeighbors:number;
    neighborOverlap:number|null; ipOverlap:number|null;
}
export interface UidCombination { firstGroupId:number; secondGroupId:number; globalWindowCount:number; globalWindowLiveCount:number }
export interface UidTransitionWindow { fromGroupId:number; toGroupId:number; endDay:number; globalCount:number }
export interface UidTransitionOverlap { first:UidTransitionWindow; second:UidTransitionWindow; globalCount:number }
export interface PriorUidBan { nationId:number; banDateMs:number; lastPreBanObservationMs:number }
export interface MultiOverview {
    generatedAtMs: number;
    firstTurn: number;
    lastTurn: number;
    uidWindowStartMs: number;
    nations: MultiNation[];
    uidGroups: { groupId: number; globalLatestCount: number; globalWindowCount: number; globalLatestLiveCount?:number; globalWindowLiveCount?:number; priorMultiBans?:PriorUidBan[]|null }[];
    priorMultiBansOmitted?:boolean;
    uidCombinations?:UidCombination[];
    uidCombinationsOmitted?:boolean;
    uidTransitionWindows?:UidTransitionWindow[];
    uidTransitionWindowsOmitted?:boolean;
    uidTransitionOverlaps?:UidTransitionOverlap[];
    uidTransitionOverlapsOmitted?:boolean;
    networkEdges: { fromNationId: number; toNationId: number; lastSharedAccessMs: number; sharedIps: number }[];
    networkReports: { nationId: number; updatedAtMs: number; neighborCount?:number|null; sharedIpTotal?:number|null }[];
    networkCorrelations?: NetworkCorrelation[];
    networkCorrelationsOmitted?: boolean;
    customization?: MultiCustomization | null;
    progression?: ProgressionSnapshot | null;
    networkEdgesOmitted: boolean;
}
export interface MultiNation {
    nationId: number;
    nationName: string;
    allianceId: number;
    allianceName: string;
    createdAtMs: number;
    lastActiveMs: number;
    cities: number;
    vmTurns: number;
    gameVerified?: boolean | null;
    activityBits: string;
    latestUidGroupId?: number | null;
    uidObservations: { groupId: number; observedAtMs: number }[];
}
export const TURN_MS = 7_200_000;
const bitCount = Uint8Array.from({length: 256}, (_, n) => {
    let c = 0;
    for (; n; n &= n - 1) c++;
    return c;
});
export interface TimeBin { from: number; to: number; label: string; day: boolean }
const dateLabel = (turn: number) => new Date(turn * TURN_MS).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
export function makeBins(first: number, last: number, byTurn: boolean): TimeBin[] {
    const bins: TimeBin[] = [];
    for (let from = first; from <= last;) {
        const to = byTurn ? from : Math.min(last, Math.floor(from / 12) * 12 + 11);
        bins.push({from, to, day: from % 12 === 0, label: byTurn ? dateLabel(from) + " " + String((from % 12) * 2).padStart(2, "0") + ":00 UTC" : dateLabel(from) + " UTC"});
        from = to + 1;
    }
    return bins;
}
export interface Profile extends MultiNation {
    bits: Uint8Array;
    activeTurns: number;
    activeDays: number;
    groupIds: number[];
}
export interface Cohort {
    id: number; name: string; members: Profile[];
    activeCount: number; shared: number; expected: number; excess: number | null; comparable: number;
    turns: Uint32Array;
}
export interface NetworkGroup {
    id: number; members: Profile[]; latestCount: number; globalLatestCount: number; globalWindowCount: number;
    mostRecent: number;
    globalLatestLiveCount?: number; globalWindowLiveCount?: number; priorMultiBans?:PriorUidBan[]|null;
}
export function activeAt(bits: Uint8Array, offset: number): boolean {
    return !!(bits[offset >>> 3] & (1 << (offset & 7)));
}
function decodeBits(encoded: string, n: number) {
    const raw = atob(encoded);
    if (raw.length !== Math.ceil(n / 8)) throw new Error("Unexpected activity history length.");
    return Uint8Array.from(raw, c => c.charCodeAt(0));
}
export function strata(first: number, count: number) {
    const keys = Array.from({length: count}, (_, i) => {
        const turn = first + i, weekday = new Date(turn * TURN_MS).getUTCDay();
        return (weekday === 0 || weekday === 6 ? 12 : 0) + turn % 12;
    });
    const opportunities = new Uint16Array(24);
    keys.forEach(k => opportunities[k]++);
    return {keys, opportunities};
}
function makeCohort(id: number, name: string, members: Profile[], first: number, count: number, time: ReturnType<typeof strata>): Cohort {
    const turns = new Uint32Array(count);
    const comparableCounts = new Uint32Array(count), totals = new Float64Array(24), squares = new Float64Array(24);
    let comparable = 0;
    for (const member of members) {
        // Compare full-window nations with several observed days; everyone remains visible.
        const use = member.createdAtMs > 0 && member.createdAtMs <= first * TURN_MS && member.activeDays >= 3;
        const own = new Uint16Array(24);
        if (use) comparable++;
        for (let offset = 0; offset < count; offset++) if (activeAt(member.bits, offset)) {
            turns[offset]++;
            if (use) { comparableCounts[offset]++; own[time.keys[offset]]++; }
        }
        if (use) own.forEach((c, k) => { totals[k] += c; squares[k] += c * c; });
    }
    let shared = 0, expected = 0;
    comparableCounts.forEach(c => { shared += c * (c - 1) / 2; });
    time.opportunities.forEach((n, k) => { if (n) expected += (totals[k] ** 2 - squares[k]) / (2 * n); });
    const excess = comparable >= 2 && expected >= 5 ? shared / expected : null;
    return {id, name, members, activeCount: members.filter(n => n.activeTurns > 0).length, shared, expected, excess, comparable, turns};
}
export function indexOverview(data: MultiOverview) {
    const count = data.lastTurn - data.firstTurn + 1;
    if (!Number.isInteger(count) || count <= 0 || count > 1080 || !Array.isArray(data.nations)) throw new Error("Invalid activity window.");
    const profiles: Profile[] = data.nations.map(n => {
        const bits = decodeBits(n.activityBits, count), days = new Set<number>();
        let activeTurns = 0;
        for (let i = 0; i < count; i++) if (activeAt(bits, i)) { activeTurns++; days.add(Math.floor((data.firstTurn + i) / 12)); }
        const groupIds = [...new Set(n.uidObservations.map(u => u.groupId).concat(n.latestUidGroupId == null ? [] : [n.latestUidGroupId]))];
        return {...n, bits, activeTurns, activeDays: days.size, groupIds};
    });
    const nations = new Map(profiles.map(n => [n.nationId, n]));
    const byAlliance = new Map<number, Profile[]>();
    const byGroup = new Map<number, NetworkGroup>(data.uidGroups.map(g => [g.groupId, {id:g.groupId, members:[], latestCount:0, globalLatestCount:g.globalLatestCount, globalWindowCount:g.globalWindowCount, globalLatestLiveCount:g.globalLatestLiveCount,globalWindowLiveCount:g.globalWindowLiveCount, priorMultiBans:data.priorMultiBansOmitted?null:g.priorMultiBans, mostRecent:0}]));
    for (const n of profiles) {
        const alliance = byAlliance.get(n.allianceId);
        if (alliance) alliance.push(n); else byAlliance.set(n.allianceId, [n]);
        for (const id of n.groupIds) {
            const group = byGroup.get(id);
            if (!group) continue;
            group.members.push(n);
            if (n.latestUidGroupId === id) group.latestCount++;
        }
        for (const o of n.uidObservations) {
            const group = byGroup.get(o.groupId);
            if (group) group.mostRecent = Math.max(group.mostRecent, o.observedAtMs);
        }
    }
    const schedule = strata(data.firstTurn, count);
    const cohorts = [...byAlliance].map(([id, members]) => makeCohort(id, members[0].allianceName || (id ? "Alliance #" + id : "Unaffiliated"), members, data.firstTurn, count, schedule));
    const groups = [...byGroup.values()].filter(g => g.members.length && (g.globalWindowCount > 1 || g.globalLatestCount > 1 || relatedPriorBans(g).length > 0));
    const reportDates = new Map(data.networkReports.map(r => [r.nationId, r.updatedAtMs]));
    return {profiles, nations, cohorts, groups, byGroup, reportDates, count};
}
export type OverviewIndex = ReturnType<typeof indexOverview>;
export function compareActivity(a: Profile, b: Profile, firstTurn: number) {
    let shared = 0;
    const days = new Set<number>();
    for (let i = 0; i < a.bits.length; i++) {
        let overlap = a.bits[i] & b.bits[i];
        shared += bitCount[overlap];
        while (overlap) {
            const offset = i * 8 + (31 - Math.clz32(overlap & -overlap));
            days.add(Math.floor((firstTurn + offset) / 12));
            overlap &= overlap - 1;
        }
    }
    const union = a.activeTurns + b.activeTurns - shared;
    return {shared, sharedDays: days.size, similarity: union ? shared / union : null, comparable: Math.min(a.activeDays, b.activeDays) >= 3};
}
export function binValues(bins: TimeBin[], firstTurn: number, getTurn: (offset: number) => number, size: number): number[] {
    return bins.map(({from,to}) => {
        let sum = 0;
        for (let t = from; t <= to; t++) sum += getTurn(t - firstTurn);
        return size ? sum / ((to - from + 1) * size) : 0;
    });
}
export function sharedGroups(n: Profile, index: OverviewIndex) {
    return n.groupIds.filter(id => {
        const group = index.byGroup.get(id);
        return !!group && (group.globalWindowCount > 1 || group.globalLatestCount > 1 || relatedPriorBans(group).length > 0);
    });
}

/** Exclude an isolated selected nation's own recorded ban from shared-history associations. */
export function relatedPriorBans(group: NetworkGroup) {
    return group.members.length?(group.priorMultiBans??[]).filter(b=>group.members.length>1||group.members[0].nationId!==b.nationId):[];
}
export interface PriorBanRelation extends PriorUidBan { groupIds:number[] }
/** Distinct prior nations across the family; repeated UID matches are actual same-ID associations. */
export function familyPriorBans(groups: NetworkGroup[]): PriorBanRelation[] {
    const related=new Map<number,PriorBanRelation>();
    for(const group of groups)for(const ban of relatedPriorBans(group)){
        const existing=related.get(ban.nationId);
        if(existing){
            if(!existing.groupIds.includes(group.id)) existing.groupIds.push(group.id);
            existing.lastPreBanObservationMs=Math.max(existing.lastPreBanObservationMs,ban.lastPreBanObservationMs);
        }else related.set(ban.nationId,{...ban,groupIds:[group.id]});
    }
    return [...related.values()].sort((a,b)=>b.groupIds.length-a.groupIds.length||b.banDateMs-a.banDateMs||a.nationId-b.nationId);
}
/** A deliberate prior-ban pivot: union current members of actual matching UIDs, not transitive pair links. */
export function priorBanMembers(index:OverviewIndex, nationId:number) {
    const members=new Map<number,Profile>(), groupIds=new Set<number>();
    let record:PriorUidBan|undefined;
    for(const group of index.groups){
        const match=relatedPriorBans(group).find(b=>b.nationId===nationId);
        if(!match)continue;
        record=match;groupIds.add(group.id);
        for(const member of group.members)if(member.nationId!==nationId)members.set(member.nationId,member);
    }
    return {members:[...members.values()],groupIds,record};
}
/** Collapse identical selected member sets, retaining every underlying UID group.
 * A single selected member only forms a repeated set with the same prior-ban associations. */
export function networkFamilies(groups: NetworkGroup[]): NetworkGroup[][] {
    const families = new Map<string, NetworkGroup[]>();
    for (const group of groups) {
        const priorIds=relatedPriorBans(group).map(b=>b.nationId).sort((a,b)=>a-b);
        const key = group.members.length > 1 ? group.members.map(n=>n.nationId).sort((a,b)=>a-b).join(",") :
            group.members.length===1&&priorIds.length?"prior:"+group.members[0].nationId+":"+priorIds.join(","):"single:"+group.id;
        const existing = families.get(key);
        if (existing) existing.push(group); else families.set(key,[group]);
    }
    return [...families.values()].map(f=>f.sort((a,b)=>a.globalWindowCount-b.globalWindowCount||a.id-b.id))
        .sort((a,b)=>b[0].members.length-a[0].members.length||b.length-a.length||a[0].globalWindowCount-b[0].globalWindowCount);
}
