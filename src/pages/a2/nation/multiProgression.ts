import type { MultiOverview, OverviewIndex } from "./multiPatternsModel";

export interface ProgressionMember {
    nationId:number;
    defaultProfile:boolean|null;
}
export interface ProgressionSummary {
    foundedDayMs:number;
    startCities:number;
    endCities:number;
    wins:number;
    losses:number;
    globalCount:number;
    globalDefaultCount:number;
    globalKnownProfileCount:number;
}
export interface ProgressionCohort extends ProgressionSummary {
    members:ProgressionMember[];
}
export interface ProgressionSnapshot {
    fromDateMs:number;
    toDateMs:number;
    comparablePopulation:number;
    cohorts:ProgressionCohort[];
}
export interface ProgressionPair {
    summary:ProgressionSummary;
    defaultA:boolean|null;
    defaultB:boolean|null;
}
const DAY=86_400_000;
export const MAX_PROGRESSION_GROUP=48;
const whole=(n:number)=>Number.isSafeInteger(n)&&n>=0;

/** Each valid selected nation occupies at most one exact snapshot signature.
 * Never turn absence, unavailable profiles or omitted checkpoints into negatives. */
export function indexProgression(data:MultiOverview,index:OverviewIndex){
    const snapshot=data.progression;
    const byNation=new Map<number,{cohort:ProgressionCohort;summary:ProgressionSummary;defaultProfile:boolean|null}>();
    const cohorts:ProgressionCohort[]=[];
    if(!snapshot||!whole(snapshot.fromDateMs)||snapshot.toDateMs-snapshot.fromDateMs!==7*DAY||
        snapshot.fromDateMs%DAY!==0||snapshot.fromDateMs<data.uidWindowStartMs||snapshot.toDateMs>data.generatedAtMs||
        !whole(snapshot.comparablePopulation))return {cohorts,byNation};
    const seen=new Set<number>();
    // If a contradictory payload repeats a member, do not arbitrarily choose
    // between two alleged signatures. This also keeps discovery linear.
    for(const c of snapshot.cohorts){
        if(c.members.some(m=>seen.has(m.nationId))||new Set(c.members.map(m=>m.nationId)).size!==c.members.length)return {cohorts,byNation};
        for(const m of c.members)seen.add(m.nationId);
    }
    for(const c of snapshot.cohorts){
        if(![c.foundedDayMs,c.startCities,c.endCities,c.wins,c.losses,c.globalCount,c.globalDefaultCount,c.globalKnownProfileCount].every(whole)||
            c.foundedDayMs%DAY!==0||c.foundedDayMs>snapshot.fromDateMs||c.endCities<c.startCities||
            (c.endCities===c.startCities&&!c.wins&&!c.losses)||c.globalCount<2||c.globalCount>snapshot.comparablePopulation||
            c.globalCount<c.members.length||c.globalKnownProfileCount>c.globalCount||c.globalDefaultCount>c.globalKnownProfileCount||
            c.members.filter(m=>m.defaultProfile===true).length>c.globalDefaultCount||
            c.members.filter(m=>m.defaultProfile===false).length>c.globalKnownProfileCount-c.globalDefaultCount||
            c.members.filter(m=>m.defaultProfile===null).length>c.globalCount-c.globalKnownProfileCount)continue;
        const members=c.members.filter(m=>{
            const n=index.nations.get(m.nationId);
            return n&&(n.createdAtMs<=0||Math.floor(n.createdAtMs/DAY)*DAY===c.foundedDayMs);
        });
        if(members.length<2)continue;
        const cohort={...c,members};
        const {members:_,...summary}=cohort;
        cohorts.push(cohort);
        for(const m of members)byNation.set(m.nationId,{cohort,summary,defaultProfile:m.defaultProfile});
    }
    return {cohorts,byNation};
}
export type ProgressionIndex=ReturnType<typeof indexProgression>;

/** An unknown profile could be default-like; do not infer rarity from missing data. */
function defaultSupportUpperBound(p:ProgressionSummary){
    return p.globalDefaultCount+p.globalCount-p.globalKnownProfileCount;
}

/** Small exact sets, or the observed default-like subset of a larger cohort.
 * Do not expand a crowded signature into population-wide pairs. */
export function progressionSeedMembers(c:ProgressionCohort):number[]{
    if(c.globalCount<=MAX_PROGRESSION_GROUP)return c.members.map(n=>n.nationId);
    if(c.globalDefaultCount>=2&&defaultSupportUpperBound(c)<=MAX_PROGRESSION_GROUP)
        return c.members.filter(n=>n.defaultProfile===true).map(n=>n.nationId);
    return [];
}
export function compareProgression(index:ProgressionIndex,a:number,b:number):ProgressionPair|null{
    const left=index.byNation.get(a),right=index.byNation.get(b);
    return left&&right&&left.cohort===right.cohort?{summary:left.summary,defaultA:left.defaultProfile,defaultB:right.defaultProfile}:null;
}
export function bothDefaults(p:ProgressionPair|null|undefined){
    return p?.defaultA===true&&p.defaultB===true;
}
export function developmentSupport(p:ProgressionPair|null|undefined){
    if(!p)return Infinity;
    return bothDefaults(p)?defaultSupportUpperBound(p.summary):p.summary.globalCount;
}
export function progressionForGroup(index:ProgressionIndex,ids:readonly number[]){
    const first=index.byNation.get(ids[0]);
    if(!first||!ids.every(id=>index.byNation.get(id)?.cohort===first.cohort))return undefined;
    const members=ids.map(nationId=>({nationId,defaultProfile:index.byNation.get(nationId)!.defaultProfile}));
    return {...first.summary,members};
}
