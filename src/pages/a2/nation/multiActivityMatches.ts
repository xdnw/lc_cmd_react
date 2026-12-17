import {
    comparePairActivity, createPairActivityContext, forEachObservedTurn, preparePairActivity,
    type PairActivityContext, type PairActivityMetrics, type PreparedPairActivity,
} from "./multiPairActivity";

/** Heuristic candidate retrieval, exact anchor-to-member observations.
 * Association and unusual timing do not establish account ownership.
 */
export type ActivityMatchProfile = {
    nationId: number;
    activityBits: string;
    activeDays: number;
    activeTurns: number;
    createdAtMs?: number | null;
};
export type ActivityMatchKind = "coactivity" | "adjacent";
export type ActivityMatchGroup = {
    kind: ActivityMatchKind;
    anchorId: number;
    /** Includes anchor; every other member matches it, not necessarily each other. */
    memberIds: number[];
    minOverlap: number;
    minCoverage: number;
    minSharedDays: number;
    minExcess: number;
    minExcessWeeks: number;
    minAdjacent: number;
    minAdjacentDays: number;
    minAdjacentExcess: number;
    minAdjacentCoverage: number;
};
export type ActivityMatchResult = {
    groups: ActivityMatchGroup[];
    eligible: number;
    checkedCandidates: number;
    distinctProfiles: number;
    baselineLimited: number;
    skippedBuckets: number;
    skippedCandidateBuckets: number;
    candidateLimitReached: boolean;
    totalGroups: number;
    truncatedGroups: number;
    invalidProfiles: number;
};
export const ACTIVITY_MATCH_LIMITS = {
    minOverlap: 0.60,
    minContainment: 0.85,
    minContainmentExcess: 4,
    minContainmentRelativeExcess: 0.25,
    minSharedTurns: 8,
    minSharedDays: 4,
    minExcessWeeks: 2,
    minExcessTurns: 3,
    minRelativeExcess: 0.12,
    minAdjacent: 8,
    minAdjacentDirection: 6,
    minAdjacentCoverage: 0.70,
    minAdjacentExcess: 4,
    minAdjacentRelativeExcess: 0.25,
    bucketSize: 48,
    exactPopulation: 200,
    candidates: 150_000,
    groups: 500,
    outputMemberIds: 50_000,
} as const;

const HASH_COUNT = 24;
type Profile = {prepared: PreparedPairActivity; memberIds: number[]};
type Link = {other: number; metrics: PairActivityMetrics; kind: ActivityMatchKind};
type GroupStats = Omit<ActivityMatchGroup,"anchorId"|"memberIds"|"kind">;
type GroupSpec = GroupStats & {
    kind: ActivityMatchKind;
    anchor: number;
    anchorSingleton: boolean;
    indices: number[];
    memberCount: number;
};
type CandidateBucket = {left: number[]; right?: number[]};
export type ActivityMatchOptions = {candidatePairs?: readonly (readonly [number,number])[]};

const coverage = (m: PairActivityMetrics) => Math.max(m.coverageA??0,m.coverageB??0);
const adjacentCoverage = (m: PairActivityMetrics) => Math.max(m.adjacent.aToBCoverage??0,m.adjacent.bToACoverage??0);
const excessPass = (excess:number,expected:number,absolute:number,relative:number) =>
    excess+1e-9 >= Math.max(absolute,relative*expected);

export function activityMatchKind(m: PairActivityMetrics): ActivityMatchKind | null {
    const limits=ACTIVITY_MATCH_LIMITS;
    if (!m.comparable) return null;
    const repeated=m.sharedDays>=limits.minSharedDays && m.excessWeeks>=limits.minExcessWeeks;
    const strongOverlap=(m.overlap??0)>=limits.minOverlap &&
        excessPass(m.excess,m.expected,limits.minExcessTurns,limits.minRelativeExcess);
    // Low-Jaccard directional matches need stronger containment and surplus:
    // shared routine and a dense reference make incidental containment easier.
    const strongContainment=coverage(m)>=limits.minContainment && m.shared>=limits.minSharedTurns &&
        excessPass(m.excess,m.expected,limits.minContainmentExcess,limits.minContainmentRelativeExcess);
    if (repeated && (strongOverlap || strongContainment)) return "coactivity";
    const adj=m.adjacent;
    const strongDirection=(adj.aToB>=limits.minAdjacentDirection && (adj.aToBCoverage??0)>=limits.minAdjacentCoverage) ||
        (adj.bToA>=limits.minAdjacentDirection && (adj.bToACoverage??0)>=limits.minAdjacentCoverage);
    if (strongDirection && adj.total>=limits.minAdjacent && adj.days>=limits.minSharedDays && adj.excessWeeks>=limits.minExcessWeeks &&
        excessPass(adj.excess,adj.expected,limits.minAdjacentExcess,limits.minAdjacentRelativeExcess)) return "adjacent";
    return null;
}

/** A fixed stratum's maximum possible excess against any other count j is
 * k - k²/n, attained at j=k. Removing opportunities cannot increase it.
 * The sum of these maxima is a safe absolute upper bound, not a suspicion metric.
 */
function possible(p: PreparedPairActivity,ctx: PairActivityContext) {
    let active=0,adjacent=0;
    const upper=(k:number,n:number)=>n?k-k*k/n:0;
    for(let i=0;i<ctx.opportunities.length;i++){
        active+=upper(p.counts.active[i],ctx.opportunities[i]);
        adjacent+=upper(p.counts.starts[i],ctx.transitionOpportunities[i])+upper(p.counts.ends[i],ctx.transitionOpportunities[i]);
    }
    return active+1e-9>=ACTIVITY_MATCH_LIMITS.minExcessTurns || adjacent+1e-9>=ACTIVITY_MATCH_LIMITS.minAdjacentExcess;
}

function mix32(value:number) {
    let x=value>>>0;
    x=Math.imul(x^(x>>>16),0x7feb352d);
    x=Math.imul(x^(x>>>15),0x846ca68b);
    return (x^(x>>>16))>>>0;
}
function buildTurnHashes(turnCount:number) {
    const table=new Uint32Array(turnCount*HASH_COUNT);
    for(let t=0;t<turnCount;t++) for(let h=0;h<HASH_COUNT;h++) table[t*HASH_COUNT+h]=mix32(t^mix32(h+0x9e3779b9));
    return table;
}
function signature(words:Uint32Array,table:Uint32Array) {
    const mins=new Uint32Array(HASH_COUNT);mins.fill(0xffffffff);
    let count=0;
    forEachObservedTurn(words,t=>{
        count++;
        const base=t*HASH_COUNT;
        for(let h=0;h<HASH_COUNT;h++) if(table[base+h]<mins[h]) mins[h]=table[base+h];
    });
    return {mins,count};
}
function groupStats(m:PairActivityMetrics,kind:ActivityMatchKind):GroupStats {
    return {minOverlap:m.overlap??0,minCoverage:coverage(m),minSharedDays:m.sharedDays,minExcess:m.excess,
        minExcessWeeks:kind==="coactivity"?m.excessWeeks:m.adjacent.excessWeeks,
        minAdjacent:m.adjacent.total,minAdjacentDays:m.adjacent.days,minAdjacentExcess:m.adjacent.excess,minAdjacentCoverage:adjacentCoverage(m)};
}
function minimum(a:GroupStats,b:GroupStats):GroupStats {
    return {minOverlap:Math.min(a.minOverlap,b.minOverlap),minCoverage:Math.min(a.minCoverage,b.minCoverage),
        minSharedDays:Math.min(a.minSharedDays,b.minSharedDays),minExcess:Math.min(a.minExcess,b.minExcess),
        minExcessWeeks:Math.min(a.minExcessWeeks,b.minExcessWeeks),minAdjacent:Math.min(a.minAdjacent,b.minAdjacent),
        minAdjacentDays:Math.min(a.minAdjacentDays,b.minAdjacentDays),minAdjacentExcess:Math.min(a.minAdjacentExcess,b.minAdjacentExcess),
        minAdjacentCoverage:Math.min(a.minAdjacentCoverage,b.minAdjacentCoverage)};
}
const compareSpecs=(a:GroupSpec,b:GroupSpec)=>Number(b.kind==="coactivity")-Number(a.kind==="coactivity")||
    b.minExcessWeeks-a.minExcessWeeks||(a.kind==="coactivity"&&b.kind==="coactivity"
        ? b.minCoverage-a.minCoverage||b.minOverlap-a.minOverlap||b.minSharedDays-a.minSharedDays||b.minExcess-a.minExcess
        : b.minAdjacentCoverage-a.minAdjacentCoverage||b.minAdjacentDays-a.minAdjacentDays||b.minAdjacentExcess-a.minAdjacentExcess)||
    b.memberCount-a.memberCount||a.anchor-b.anchor;

/** Small selections: exact all-pairs. Larger selections: explicit pair seeds,
 * MinHash bands of active sets (two- and single-hash bands for asymmetric
 * coverage), rare observed turns, and opposite transition bands. Every
 * candidate shares the same exact verification budget. The search is bounded
 * by N*turnCount preparation, fixed hash/turn-bucket work, bucket size and
 * the comparison budget; no global all-pairs search or external requests.
 */
export function findActivityMatches(profiles:readonly ActivityMatchProfile[],firstTurn:number,options:ActivityMatchOptions={}):ActivityMatchResult {
    const result:ActivityMatchResult={groups:[],eligible:0,checkedCandidates:0,distinctProfiles:0,baselineLimited:0,
        skippedBuckets:0,skippedCandidateBuckets:0,candidateLimitReached:false,totalGroups:0,truncatedGroups:0,invalidProfiles:0};
    const window=profiles.find(p=>p.activityBits?.length===60||p.activityBits?.length===180)?.activityBits.length;
    if (!window||!Number.isSafeInteger(firstTurn)||firstTurn<0) {result.invalidProfiles=profiles.length;return result;}
    const ctx=createPairActivityContext(firstTurn,window===60?360:1080);
    const grouped=new Map<string,Profile|"routine"|null>(), seenIds=new Set<number>(), byId=new Map<number,number>();
    const distinct:Profile[]=[];
    const groupIndices=new Map<Profile,number>();
    for(const raw of [...profiles].sort((a,b)=>a.nationId-b.nationId)){
        if(!Number.isSafeInteger(raw.nationId)||raw.nationId<=0||seenIds.has(raw.nationId)||raw.activityBits?.length!==window){result.invalidProfiles++;continue;}
        const prepared=preparePairActivity(raw,ctx);
        if(!prepared){result.invalidProfiles++;continue;}
        seenIds.add(raw.nationId);
        // Same observed bits with a different existence window do not imply
        // identical opportunity counts. Compress only equal common contracts.
        const key=prepared.availableFrom+":"+raw.activityBits;
        const existing=grouped.get(key);
        if(existing!==undefined){
            if(existing==="routine")result.baselineLimited++;
            else if(existing){existing.memberIds.push(raw.nationId);result.eligible++;byId.set(raw.nationId,groupIndices.get(existing)!);}
            continue;
        }
        if(prepared.activeDays<ACTIVITY_MATCH_LIMITS.minSharedDays||ctx.turnCount-prepared.availableFrom<84){grouped.set(key,null);continue;}
        if(!possible(prepared,ctx)){grouped.set(key,"routine");result.baselineLimited++;continue;}
        const profile={prepared,memberIds:[raw.nationId]}, index=distinct.length;
        grouped.set(key,profile);groupIndices.set(profile,index);distinct.push(profile);byId.set(raw.nationId,index);result.eligible++;
    }
    result.distinctProfiles=distinct.length;
    if(result.eligible<2)return result;
    const n=distinct.length, links:Link[][]=distinct.map(()=>[]), tested=new Set<number>();
    function verify(a:number,b:number){
        if(a===b)return true;
        if(a>b)[a,b]=[b,a];
        const key=a*n+b;
        if(tested.has(key))return true;
        if(tested.size>=ACTIVITY_MATCH_LIMITS.candidates){result.candidateLimitReached=true;return false;}
        tested.add(key);
        const metrics=comparePairActivity(distinct[a].prepared,distinct[b].prepared,ctx);
        const kind=activityMatchKind(metrics);
        if(kind){
            links[a].push({other:b,metrics,kind});
            links[b].push({other:a,metrics,kind});
        }
        return true;
    }
    for(const pair of options.candidatePairs??[]){
        const a=byId.get(pair[0]),b=byId.get(pair[1]);
        if(a!==undefined&&b!==undefined&&!verify(a,b))break;
    }
    if(n<=ACTIVITY_MATCH_LIMITS.exactPopulation){
        outer:for(let a=0;a<n;a++)for(let b=a+1;b<n;b++)if(!verify(a,b))break outer;
    }else if(!result.candidateLimitReached){
        const table=buildTurnHashes(ctx.turnCount);
        const coBands:Array<Map<string,CandidateBucket|null>>=Array.from({length:HASH_COUNT},()=>new Map());
        const adjacentBands:Array<Map<string,CandidateBucket|null>>=Array.from({length:HASH_COUNT/2},()=>new Map());
        const turnBuckets:Array<CandidateBucket|null|undefined>=new Array(ctx.turnCount);
        const cap=ACTIVITY_MATCH_LIMITS.bucketSize;
        function add(band:Map<string,CandidateBucket|null>,key:string,index:number,right=false){
            let bucket=band.get(key);
            if(bucket===null)return;
            if(!bucket){bucket={left:[]};band.set(key,bucket);}
            if(bucket.left.length+(bucket.right?.length??0)>=cap){band.set(key,null);result.skippedBuckets++;return;}
            if(right)(bucket.right??=[]).push(index);else bucket.left.push(index);
        }
        distinct.forEach(({prepared:p},i)=>{
            const co=signature(p.words,table).mins;
            // Two-hash bands preserve the selective high-Jaccard retrieval.
            for(let h=0;h<HASH_COUNT/2;h++)add(coBands[h],co[2*h]+":"+co[2*h+1],i);
            // Single-hash bands improve containment recall at uneven activity
            // rates. Crowded bands are skipped rather than fanning out.
            for(let h=0;h<HASH_COUNT/2;h++)add(coBands[h+HASH_COUNT/2],String(co[2*h]),i);
            forEachObservedTurn(p.words,t=>{
                let bucket=turnBuckets[t];
                if(bucket===null)return;
                if(!bucket)bucket=turnBuckets[t]={left:[]};
                if(bucket.left.length>=cap){turnBuckets[t]=null;result.skippedBuckets++;return;}
                bucket.left.push(i);
            });
            const end=signature(p.ends,table), start=signature(p.starts,table);
            for(let h=0;h<HASH_COUNT/2;h++){
                if(end.count)add(adjacentBands[h],end.mins[2*h]+":"+end.mins[2*h+1],i);
                if(start.count)add(adjacentBands[h],start.mins[2*h]+":"+start.mins[2*h+1],i,true);
            }
        });
        const buckets:CandidateBucket[]=[];
        for(const band of coBands)for(const b of band.values())if(b&&b.left.length>1)buckets.push(b);
        for(const b of turnBuckets)if(b&&b.left.length>1)buckets.push(b);
        for(const band of adjacentBands)for(const b of band.values())if(b&&b.left.length&&b.right?.length)buckets.push(b);
        const cost=(b:CandidateBucket)=>b.right?b.left.length*b.right.length:b.left.length*(b.left.length-1)/2;
        buckets.sort((a,b)=>cost(a)-cost(b));
        for(const bucket of buckets){
            if(tested.size>=ACTIVITY_MATCH_LIMITS.candidates){result.skippedCandidateBuckets++;result.candidateLimitReached=true;continue;}
            let complete=true;
            if(bucket.right){
                pairs:for(const a of bucket.left)for(const b of bucket.right)if(!verify(a,b)){complete=false;break pairs;}
            }else{
                pairs:for(let i=0;i<bucket.left.length;i++)for(let j=i+1;j<bucket.left.length;j++)
                    if(!verify(bucket.left[i],bucket.left[j])){complete=false;break pairs;}
            }
            if(!complete)result.skippedCandidateBuckets++;
        }
    }
    result.checkedCandidates=tested.size;
    const sets=new Map<string,GroupSpec>();
    function addSet(anchor:number,indices:number[],kind:ActivityMatchKind,stats:GroupStats,anchorSingleton=false){
        indices.sort((a,b)=>a-b);
        const key=indices.join(",")+(anchorSingleton?"|only:"+anchor:"");
        const current=sets.get(key);
        const memberCount=indices.reduce((sum,i)=>sum+(anchorSingleton&&i===anchor?1:distinct[i].memberIds.length),0);
        const next={anchor,indices,kind,memberCount,anchorSingleton,...stats};
        if(!current||compareSpecs(next,current)<0)sets.set(key,next);
    }
    distinct.forEach((p,anchor)=>{
        const self= p.memberIds.length>1?comparePairActivity(p.prepared,p.prepared,ctx):null;
        const selfKind=self?activityMatchKind(self):null;
        if(self&&selfKind==="coactivity")addSet(anchor,[anchor],selfKind,groupStats(self,selfKind));
        for(const kind of ["coactivity","adjacent"] as const){
            const neighbors=links[anchor].filter(link=>link.kind===kind);
            if(!neighbors.length)continue;
            const indices=[anchor,...neighbors.map(link=>link.other)];
            let stats=groupStats(neighbors[0].metrics,kind);
            for(let i=1;i<neighbors.length;i++)stats=minimum(stats,groupStats(neighbors[i].metrics,kind));
            if(self&&selfKind===kind)stats=minimum(stats,groupStats(self,kind));
            addSet(anchor,indices,kind,stats,p.memberIds.length>1&&selfKind!==kind);
        }
    });
    const specs=[...sets.values()].sort(compareSpecs);
    result.totalGroups=specs.length;
    let members=0;
    for(const spec of specs){
        if(result.groups.length>=ACTIVITY_MATCH_LIMITS.groups||members+spec.memberCount>ACTIVITY_MATCH_LIMITS.outputMemberIds)continue;
        const memberIds=spec.indices.flatMap(i=>spec.anchorSingleton&&i===spec.anchor
            ? [distinct[i].memberIds[0]]:distinct[i].memberIds).sort((a,b)=>a-b);
        const {anchor,kind,minOverlap,minCoverage,minSharedDays,minExcess,minExcessWeeks,minAdjacent,minAdjacentDays,minAdjacentExcess,minAdjacentCoverage}=spec;
        result.groups.push({anchorId:distinct[anchor].memberIds[0],kind,memberIds,minOverlap,minCoverage,minSharedDays,minExcess,minExcessWeeks,
            minAdjacent,minAdjacentDays,minAdjacentExcess,minAdjacentCoverage});
        members+=memberIds.length;
    }
    result.truncatedGroups=result.totalGroups-result.groups.length;
    return result;
}
