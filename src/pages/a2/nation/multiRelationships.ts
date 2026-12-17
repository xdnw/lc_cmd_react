import type { MultiOverview, NationCustomization, NetworkCorrelation, OverviewIndex, Profile, SnapshotChoice, UidCombination, UidTransitionWindow, UidTransitionOverlap } from "./multiPatternsModel";
import { findActivityMatches, activityMatchKind } from "./multiActivityMatches";
import { createPairActivityContext, preparePairActivity, comparePairActivity } from "./multiPairActivity";
import { bothDefaults, compareProgression, developmentSupport, indexProgression, progressionSeedMembers, MAX_PROGRESSION_GROUP, type ProgressionPair } from "./multiProgression";
export const relationKey=(a:number,b:number)=>a<b?a+":"+b:b+":"+a;
const DAY=86_400_000, MAX_GROUP=48, MAX_NEAR_BUCKET=24, MAX_CANDIDATES=80_000, MAX_RESULTS=10_000;
type PairActivity=ReturnType<typeof comparePairActivity>;
type UidEvidence={
    shared:number[];known:boolean;smallest:number|null;combination:UidCombination|null;rareCount:number;
    // Same specific UID actually observed on both sides within this window.
    freshShared:number[];freshSmallest:number|null;freshCombination:UidCombination|null;
    sameLatest:boolean;latestSharedGroupId:number|null;latestSharedAtA:number|null;latestSharedAtB:number|null;
    observedBoth:number;observedEither:number;observedSharedA:number;observedSharedB:number;
    nearChanges:number;nearDays:number;timedUidTypesA:number;timedUidTypesB:number;orderedChanges:number;
    matchedTransitions:number;matchedTransitionDays:number;transitionCountA:number;transitionCountB:number;
    medianTransitionLagHours:number|null;
    freshCountA:number;freshCountB:number;
    // Range of distinct cached nations making the same directed transition in
    // the two UTC dates containing each matched change. Null unless complete.
    transitionCohort:{min:number;max:number}|null;
    recurringCohort:UidTransitionOverlap|null;
};
export interface ProfileMatch { label:string; match:boolean; globalCount:number|null; defaultMatch:boolean }
export interface ProfileEvidence {
    fields:ProfileMatch[]; matchCount:number; knownCount:number; rarest:number|null;
    defaults:number; knownDefaults:number; rareCount:number;
    sameLand:boolean|null; landCount:number|null; modalLand:boolean|null;
}
export interface Relationship {
    key:string; a:number; b:number; uid:UidEvidence;
    sharedIpsA:number|null; sharedIpsB:number|null; lastAccessA:number|null;lastAccessB:number|null;
    network:NetworkCorrelation|null; activity:PairActivity|null; profile:ProfileEvidence|null; ageGap:number|null;
    progression?:ProgressionPair|null;
}
export interface ChangeWitness {
    fromGroupId:number; toGroupId:number; start:number; end:number; globalCount:number;
}
export interface TransitionGroup {
    members:number[]; witnesses:[ChangeWitness,ChangeWitness]; recurringCohort?:UidTransitionOverlap;
}
type ChangeEvent=ChangeWitness&{members:number[]};
export interface RelationshipsResult {
    pairs:Relationship[]; considered:number; candidateLimit:boolean; resultLimit:boolean;
    largeUidGroups:number; busyUidWindows:number; activityLimited:boolean;
    transitionGroups:TransitionGroup[]; transitionGroupsLimited:boolean;
}
const choiceFields=["flag","portrait","currency","titles"] as const;
const labels={flag:"Flag",portrait:"Portrait",currency:"Currency",titles:"Titles"} as const;
function isDefault(n:NationCustomization,key:typeof choiceFields[number]) {
    return key==="portrait"?n.portraitSet===false:key==="currency"?n.dollar===true:false;
}
function matching(a:SnapshotChoice|null|undefined,b:SnapshotChoice|null|undefined) {return a&&b?a.groupId===b.groupId:null;}
export function compareCustomization(a:NationCustomization|undefined,b:NationCustomization|undefined):ProfileEvidence|null {
    if(!a||!b)return null;
    const fields:ProfileMatch[]=[];
    let rarest:number|null=null,rareCount=0,defaults=0,knownDefaults=0;
    for(const [av,bv] of [[a.modalLand,b.modalLand],[a.portraitSet===null?null:!a.portraitSet,b.portraitSet===null?null:!b.portraitSet],[a.dollar,b.dollar]]){
        if(av!=null&&bv!=null){knownDefaults++;if(av&&bv)defaults++;}
    }
    for(const key of choiceFields) {
        const same=matching(a[key],b[key]);if(same===null)continue;
        const defaultMatch=same&&(isDefault(a,key)||isDefault(b,key));
        const frequency=same?Math.max(a[key]!.globalCount,b[key]!.globalCount):null;
        if(same&&!defaultMatch&&frequency!==null){rarest=Math.min(rarest??frequency,frequency);if(frequency<=32)rareCount++;}
        fields.push({label:labels[key],match:same,globalCount:frequency,defaultMatch});
    }
    const sameLand=matching(a.land,b.land),landCount=sameLand?Math.max(a.land!.globalCount,b.land!.globalCount):null;
    const modalLand=a.modalLand===null||b.modalLand===null?null:a.modalLand&&b.modalLand;
    if(sameLand&&modalLand!==true&&landCount!==null&&landCount<=32)rareCount++;
    if(!fields.length&&sameLand===null&&!knownDefaults)return null;
    return {fields,matchCount:fields.filter(f=>f.match).length,knownCount:fields.length,rarest,defaults,knownDefaults,rareCount,sameLand,landCount,modalLand};
}
function prepareUid(n:Profile,cutoff:number){
    const obs=[...n.uidObservations].sort((a,b)=>a.observedAtMs-b.observedAtMs);
    const times=new Map<number,number[]>(),transitions=new Map<string,number[]>(),observed=new Set<number>(),lastSeen=new Map<number,number>();
    let previous:number|null=null,transitionCount=0;
    const record=<T,>(map:Map<T,number[]>,key:T,time:number)=>{
        const values=map.get(key);if(values)values.push(time);else map.set(key,[time]);
    };
    // A timestamp may contain multiple distinct UIDs. These establish membership
    // but not an ordering or a unique state; never invent transitions into/through
    // that timestamp by relying on SQL/order or the numeric group identifier.
    for(let i=0;i<obs.length;){
        const t=obs[i].observedAtMs,groups=new Set<number>();
        do{groups.add(obs[i++].groupId);}while(i<obs.length&&obs[i].observedAtMs===t);
        for(const id of groups){
            lastSeen.set(id,t);
            if(t>=cutoff)observed.add(id);
        }
        if(groups.size!==1){previous=null;continue;}
        const id=groups.values().next().value!;
        if(t>=cutoff){
            record(times,id,t);
            if(previous!==null&&previous!==id){
                record(transitions,previous+">"+id,t);transitionCount++;
            }
        }
        previous=id;
    }
    const latest=n.latestUidGroupId!=null&&(!obs.length||previous===n.latestUidGroupId)?n.latestUidGroupId:null;
    return {ids:new Set(n.groupIds),times,transitions,observed,lastSeen,latest,transitionCount};
}
/** Greedy earliest feasible matching of ordered timestamps, with one use per
 * occurrence. For equal-radius time intervals this maximizes match count
 * without inventing sessions or requiring all cross-products of observations.
 */
function matchNear(x:readonly number[],y:readonly number[],accept:(a:number,b:number)=>void){
    let i=0,j=0;
    while(i<x.length&&j<y.length){
        if(Math.abs(x[i]-y[j])<=DAY){accept(x[i++],y[j++]);}
        else if(x[i]<y[j])i++;else j++;
    }
}
/** Fetch-time observations, not sessions. Match each occurrence once; compare
 * directed transitions separately from ordinary matching UID observations. */
const transitionWindowKey=(key:string,day:number)=>key+'@'+day;
const windowKey=(w:UidTransitionWindow)=>transitionWindowKey(w.fromGroupId+">"+w.toGroupId,w.endDay);
const windowPairKey=(a:string,b:string)=>a<b?a+"|"+b:b+"|"+a;
// Both two-date windows containing a same-UTC-date match are valid. Use
// the larger intersection of those alternatives, not a midnight boundary
// that makes the same association artificially exclusive.
function containingWindows(direction:string,start:number,end:number){
    const day=Math.floor(end/DAY),key=transitionWindowKey(direction,day);
    return Math.floor(start/DAY)===day?[key,transitionWindowKey(direction,day+1)]:[key];
}
const eventWindows=(e:ChangeWitness)=>containingWindows(e.fromGroupId+">"+e.toGroupId,e.start,e.end);
function indexOverlaps(data:MultiOverview,windows:ReadonlyMap<string,UidTransitionWindow>){
    const byPair=new Map<string,UidTransitionOverlap>(), byWindow=new Map<string,{other:string;overlap:UidTransitionOverlap}[]>();
    for(const overlap of data.uidTransitionOverlapsOmitted?[]:data.uidTransitionOverlaps??[]){
        const a=windowKey(overlap.first),b=windowKey(overlap.second),wa=windows.get(a),wb=windows.get(b);
        if(!wa||!wb||Math.abs(wa.endDay-wb.endDay)<2||overlap.globalCount<2||overlap.globalCount>Math.min(wa.globalCount,wb.globalCount))continue;
        byPair.set(windowPairKey(a,b),overlap);
        for(const [key,other] of [[a,b],[b,a]]){
            const links=byWindow.get(key)??[];links.push({other,overlap});byWindow.set(key,links);
        }
    }
    for(const links of byWindow.values())links.sort((a,b)=>a.overlap.globalCount-b.overlap.globalCount);
    return {byPair,byWindow};
}
type OverlapIndex=ReturnType<typeof indexOverlaps>;
/** Pick the largest exact intersection among valid, non-overlapping
 * containing-window alternatives. Missing counts cannot become rarity. */
function conservativeOverlap(a:readonly string[],b:readonly string[],overlaps:OverlapIndex){
    let largest:UidTransitionOverlap|null=null;
    const day=(key:string)=>Number(key.slice(key.lastIndexOf("@")+1));
    for(const x of a)for(const y of b){
        if(Math.abs(day(x)-day(y))<2)continue;
        const overlap=overlaps.byPair.get(windowPairKey(x,y));
        if(!overlap)return null;
        if(!largest||overlap.globalCount>largest.globalCount)largest=overlap;
    }
    return largest;
}
// Only concrete observed matches can credit a repeated association. Each
// window represents at most three distinct containing-window signatures.
function smallestRecurringCohort(matched:Map<string,string[]>,overlaps:OverlapIndex|undefined){
    let best:UidTransitionOverlap|null=null;
    if(!overlaps||matched.size<2)return best;
    const byWindow=new Map<string,string[][]>();
    for(const choices of matched.values())for(const key of choices){
        const list=byWindow.get(key)??[];list.push(choices);byWindow.set(key,list);
    }
    const seen=new Set<string>();
    const consider=(key:string,other:string,current:UidTransitionOverlap|null)=>{
        let chosen=current;
        for(const a of byWindow.get(key)??[])for(const b of byWindow.get(other)??[]){
            if(a===b)continue;
            const pair=windowPairKey(a.join(","),b.join(","));
            if(seen.has(pair))continue;seen.add(pair);
            const candidate=conservativeOverlap(a,b,overlaps);
            if(candidate&&(!chosen||candidate.globalCount<chosen.globalCount))chosen=candidate;
        }
        return chosen;
    };
    for(const key of byWindow.keys()){
        const links=overlaps.byWindow.get(key)??[];
        if(links.length<=byWindow.size){
            for(const {other,overlap} of links){
                if(best&&overlap.globalCount>=best.globalCount)break;
                if(byWindow.has(other))best=consider(key,other,best);
            }
        }else for(const other of byWindow.keys()){
            if(key>=other)continue;
            const overlap=overlaps.byPair.get(windowPairKey(key,other));
            if(overlap&&(!best||overlap.globalCount<best.globalCount))best=consider(key,other,best);
        }
    }
    return best;
}
function comparePreparedUid(a:ReturnType<typeof prepareUid>,b:ReturnType<typeof prepareUid>,index:OverviewIndex,combinations:ReadonlyMap<string,UidCombination>=new Map(),transitionWindows:ReadonlyMap<string,UidTransitionWindow>=new Map(),overlaps?:OverlapIndex):UidEvidence {
    const shared=[...a.ids].filter(id=>b.ids.has(id)).sort((x,y)=>(index.byGroup.get(x)?.globalWindowCount??Infinity)-(index.byGroup.get(y)?.globalWindowCount??Infinity));
    const sizes=shared.flatMap(id=>{const n=index.byGroup.get(id)?.globalWindowCount;return n==null?[]:[n];});
    const freshShared:number[]=[];
    let nearChanges=0,observedEither=0,observedSharedA=0,observedSharedB=0;
    const dates=new Set<number>();
    for(const id of shared){
        const seenA=a.observed.has(id),seenB=b.observed.has(id);
        if(seenA)observedSharedA++;
        if(seenB)observedSharedB++;
        if(seenA||seenB)observedEither++;
        if(seenA&&seenB)freshShared.push(id);
        matchNear(a.times.get(id)??[],b.times.get(id)??[],(x,y)=>{
            nearChanges++;dates.add(Math.floor(Math.max(x,y)/DAY));
        });
    }
    let orderedChanges=0,matchedTransitions=0,cohortMin=Infinity,cohortMax=0,supportedChanges=0;
    const transitionDates=new Set<number>(),matchedWindows=new Map<string,string[]>(),transitionLags:number[]=[];
    for(const [key,at] of a.transitions){
        const bt=b.transitions.get(key);if(!bt)continue;
        orderedChanges++;
        matchNear(at,bt,(x,y)=>{
            matchedTransitions++;const day=Math.floor(Math.max(x,y)/DAY);transitionDates.add(day);
            transitionLags.push(Math.abs(x-y));
            const matchKey=transitionWindowKey(key,day);
            const support=transitionWindows.get(matchKey)?.globalCount;
            if(support!=null&&support>=2&&overlaps?.byWindow.size){const choices=containingWindows(key,Math.min(x,y),Math.max(x,y));matchedWindows.set(choices.join(","),choices);}
            if(support!=null&&support>=2){supportedChanges++;cohortMin=Math.min(cohortMin,support);cohortMax=Math.max(cohortMax,support);}
        });
    }
    transitionLags.sort((x,y)=>x-y);
    const mid=Math.floor(transitionLags.length/2);
    const medianTransitionLagHours=transitionLags.length
        ?(transitionLags[mid]+transitionLags[Math.floor((transitionLags.length-1)/2)])/7_200_000:null;
    let combination:UidCombination|null=null,freshCombination:UidCombination|null=null;
    const freshIds=new Set(freshShared);
    // Compare actual global conjunction frequency, not the product of individual frequencies.
    if(combinations.size)for(let i=0;i<shared.length;i++)for(let j=i+1;j<shared.length;j++){
        const c=combinations.get(relationKey(shared[i],shared[j]));
        if(!c)continue;
        if(!combination||c.globalWindowCount<combination.globalWindowCount)combination=c;
        if(freshIds.has(shared[i])&&freshIds.has(shared[j])&&(!freshCombination||c.globalWindowCount<freshCombination.globalWindowCount))freshCombination=c;
    }
    const freshSizes=freshShared.flatMap(id=>{const n=index.byGroup.get(id)?.globalWindowCount;return n==null?[]:[n];});
    const latestSharedGroupId=a.latest!=null&&a.latest===b.latest?a.latest:null;
    return {shared,combination,known:a.ids.size>0&&b.ids.size>0,smallest:sizes.length?Math.min(...sizes):null,rareCount:sizes.filter(v=>v<=8).length,
        sameLatest:latestSharedGroupId!==null,latestSharedGroupId,
        latestSharedAtA:latestSharedGroupId===null?null:a.lastSeen.get(latestSharedGroupId)??null,
        latestSharedAtB:latestSharedGroupId===null?null:b.lastSeen.get(latestSharedGroupId)??null,
        freshShared,freshSmallest:freshSizes.length?Math.min(...freshSizes):null,freshCombination,
        observedBoth:freshShared.length,observedEither,observedSharedA,observedSharedB,
        nearChanges,nearDays:dates.size,timedUidTypesA:a.times.size,timedUidTypesB:b.times.size,orderedChanges,matchedTransitions,matchedTransitionDays:transitionDates.size,
        transitionCountA:a.transitionCount,transitionCountB:b.transitionCount,medianTransitionLagHours,
        freshCountA:a.observed.size,freshCountB:b.observed.size,
        transitionCohort:matchedTransitions>0&&supportedChanges===matchedTransitions?{min:cohortMin,max:cohortMax}:null,
        recurringCohort:smallestRecurringCohort(matchedWindows,overlaps)};
}
export function compareUid(a:Profile,b:Profile,index:OverviewIndex,cutoff:number):UidEvidence {
    return comparePreparedUid(prepareUid(a,cutoff),prepareUid(b,cutoff),index);
}
function activitySupports(p:PairActivity|null){return p!=null&&activityMatchKind(p)!=null;}
/** Initial scan priority, not an estimated probability. Sort actual dimensions in the shared table. */
function evidenceOrder(p:Relationship) {
    const activity=activitySupports(p.activity),rareProfile=(p.profile?.rareCount??0)>=2;
    const direct=(p.sharedIpsA??0)>0||(p.sharedIpsB??0)>0;
    const network=p.uid.shared.length>0||direct;
    const uncommon=p.uid.rareCount>0||(p.uid.combination?.globalWindowCount??Infinity)<=8;
    const uncommonFresh=(p.uid.freshSmallest??Infinity)<=8||(p.uid.freshCombination?.globalWindowCount??Infinity)<=8;
    const uncommonJoint=(p.uid.freshCombination?.globalWindowCount??Infinity)<=8||
        (p.uid.freshSmallest??Infinity)<=8&&p.uid.freshShared.length>1;
    const repeatedTransition=p.uid.matchedTransitions>=2&&p.uid.matchedTransitionDays>=2;
    const neighborhood=(p.network?.neighborOverlap??0)>=.5&&(p.network?.commonNeighbors??0)>=2;
    // A cached shared-network neighborhood can follow from the same UID
    // association. Keep it as network context, not another evidence family.
    const development=developmentSupport(p.progression)<=MAX_PROGRESSION_GROUP;
    const defaultDevelopment=development&&bothDefaults(p.progression);
    const corroboration=activity||rareProfile||development;
    // Order the first review by recurrence, specificity and other available
    // observations. A boundary-only match, or a single close fetch, cannot
    // acquire priority just because its global network population is small.
    if(repeatedTransition&&uncommonFresh&&corroboration)return 8;
    if((repeatedTransition||uncommonJoint)&&corroboration)return 7;
    if(uncommonFresh&&corroboration)return 6;
    if(repeatedTransition||uncommonJoint)return 5;
    if(defaultDevelopment||activity&&(rareProfile||neighborhood||development))return 4;
    if(development||activity||rareProfile||neighborhood||uncommonFresh)return 3;
    if(uncommon||p.uid.shared.length>1)return 2;
    return network?1:0;
}
function compareOrder(a:Relationship,b:Relationship){
    return evidenceOrder(b)-evidenceOrder(a)||b.uid.matchedTransitionDays-a.uid.matchedTransitionDays||
        b.uid.matchedTransitions-a.uid.matchedTransitions||
        (a.uid.recurringCohort?.globalCount??Infinity)-(b.uid.recurringCohort?.globalCount??Infinity)||
        (a.uid.transitionCohort?.max??Infinity)-(b.uid.transitionCohort?.max??Infinity)||
        (b.uid.matchedTransitions/Math.max(1,b.uid.transitionCountA,b.uid.transitionCountB))-(a.uid.matchedTransitions/Math.max(1,a.uid.transitionCountA,a.uid.transitionCountB))||
        b.uid.observedBoth-a.uid.observedBoth||
        (a.uid.freshCombination?.globalWindowCount??Infinity)-(b.uid.freshCombination?.globalWindowCount??Infinity)||
        (a.uid.freshSmallest??Infinity)-(b.uid.freshSmallest??Infinity)||
        b.uid.rareCount-a.uid.rareCount||b.uid.orderedChanges-a.uid.orderedChanges||b.uid.nearDays-a.uid.nearDays||
        Number(bothDefaults(b.progression))-Number(bothDefaults(a.progression))||developmentSupport(a.progression)-developmentSupport(b.progression)||
        (a.uid.combination?.globalWindowCount??Infinity)-(b.uid.combination?.globalWindowCount??Infinity)||
        (a.uid.smallest??Infinity)-(b.uid.smallest??Infinity)||
        (b.network?.neighborOverlap??-1)-(a.network?.neighborOverlap??-1)||
        (b.activity?.excessWeeks??0)-(a.activity?.excessWeeks??0)||
        (b.profile?.rareCount??0)-(a.profile?.rareCount??0)||a.a-b.a||a.b-b.b;
}
function rareChoices(n:NationCustomization){
    const out:string[]=[];
    if(n.land&&n.modalLand===false&&n.land.globalCount<=32)out.push("land:"+n.land.groupId);
    for(const field of choiceFields){const d=n[field];if(d&&!isDefault(n,field)&&d.globalCount<=32)out.push(field+":"+d.groupId);}
    return out;
}
// Intersect actual bounded, independently witnessed change cohorts rather than
// joining transitive pair relationships. A shared event on one date alone never
// produces a group. Two observations of the same directed event cannot be reused.
function recurringTransitionGroups(events:ChangeEvent[],overlaps:OverlapIndex){
    const groups=new Map<string,TransitionGroup>();
    const byMember=new Map<number,number[]>();
    const byWindow=new Map<string,ChangeEvent[]>();
    let probes=0,limited=false;
    const MAX_PROBES=150_000, MAX_SEEDS=2_000;
    const spend=()=>{if(++probes<=MAX_PROBES)return true;limited=true;return false;};
    const record=(old:ChangeEvent,e:ChangeEvent,members:number[],recurringCohort?:UidTransitionOverlap)=>{
        const recurringCount=recurringCohort?.globalCount;
        if(members.length<(recurringCount==null?3:2)||members.length>MAX_GROUP||recurringCount!=null&&members.length>recurringCount)return;
        if(Math.floor(old.end/DAY)===Math.floor(e.end/DAY))return;
        if(old.fromGroupId===e.fromGroupId&&old.toGroupId===e.toGroupId&&old.end>=e.start)return;
        const key=members.join(":"),prior=groups.get(key);
        if(!prior&&groups.size>=MAX_SEEDS){limited=true;return;}
        const rank=(g:TransitionGroup)=>g.recurringCohort?.globalCount??Math.max(...g.witnesses.map(w=>w.globalCount));
        const support=recurringCount??Math.max(old.globalCount,e.globalCount);
        if(!prior||support<rank(prior)||support===rank(prior)&&recurringCount!=null&&prior.recurringCohort==null){
            const witness=({members:_,...change}:ChangeEvent):ChangeWitness=>change;
            groups.set(key,{members,witnesses:[witness(old),witness(e)],recurringCohort});
        }
    };
    events.sort((a,b)=>a.end-b.end||a.start-b.start||a.fromGroupId-b.fromGroupId||a.toGroupId-b.toGroupId);
    for(const e of events)for(const key of eventWindows(e)){const list=byWindow.get(key)??[];list.push(e);byWindow.set(key,list);}
    const examined=new Map<ChangeEvent,Set<ChangeEvent>>();
    // A narrow repeated intersection can occur inside two crowded migrations.
    // Follow only returned genuine intersections, then require exact selected
    // <=24h spans rather than treating the coarser two-date windows as matches.
    outer:for(const overlap of overlaps.byPair.values()){
        if(overlap.globalCount>MAX_GROUP)continue;
        const left=byWindow.get(windowKey(overlap.first))??[],right=byWindow.get(windowKey(overlap.second))??[];
        for(const a of left)for(const b of right){
            if(!spend())break outer;
            const visited=examined.get(a)??new Set<ChangeEvent>();if(visited.has(b))continue;
            visited.add(b);examined.set(a,visited);
            const context=conservativeOverlap(eventWindows(a),eventWindows(b),overlaps);
            if(!context||context.globalCount>MAX_GROUP)continue;
            const members:number[]=[];let i=0,j=0;
            while(i<a.members.length&&j<b.members.length){
                if(!spend())break outer;
                const x=a.members[i],y=b.members[j];
                if(x===y){members.push(x);i++;j++;}else if(x<y)i++;else j++;
            }
            record(a.end<=b.end?a:b,a.end<=b.end?b:a,members,context);
            if(limited)break outer;
        }
    }
    // Individually small change cohorts also supply recurring sets even when
    // overlap context is unavailable or the two windows are adjacent.
    if(!limited)outer:for(let i=0;i<events.length;i++){
        const e=events[i],counts=new Map<number,number>();
        if(e.globalCount>MAX_GROUP)continue;
        for(const id of e.members)for(const j of byMember.get(id)??[]){
            if(!spend())break outer;
            counts.set(j,(counts.get(j)??0)+1);
        }
        for(const [j,count] of counts){
            if(count<3)continue;
            const old=events[j],members=e.members.filter(id=>old.members.includes(id));
            const overlap=conservativeOverlap(eventWindows(old),eventWindows(e),overlaps);
            // The known overlap branch above already considered this pair.
            if(overlap&&overlap.globalCount<=MAX_GROUP)continue;
            record(old,e,members);
            if(limited)break outer;
        }
        for(const id of e.members){const list=byMember.get(id);if(list)list.push(i);else byMember.set(id,[i]);}
    }
    return {groups:[...groups.values()],limited};
}
/** Candidate generation scales with selected memberships, bounded temporal buckets, cached edges,
 * rare profile buckets, and the activity matcher's explicit budget. No population-wide all-pairs. */
export function buildRelationships(data:MultiOverview,index:OverviewIndex,focus?:number):RelationshipsResult {
    const candidates=new Map<string,[number,number]>();
    let candidateLimit=false,largeUidGroups=0,busyUidWindows=0,activityLimited=false;
    const add=(a:number,b:number)=>{
        if(a===b||!index.nations.has(a)||!index.nations.has(b))return;
        const key=relationKey(a,b);if(candidates.has(key))return;
        if(candidates.size>=MAX_CANDIDATES){candidateLimit=true;return;}
        candidates.set(key,a<b?[a,b]:[b,a]);
    };
    const allPairs=(ids:number[])=>{for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)add(ids[i],ids[j]);};
    const small=index.profiles.length<=40;
    const progression=indexProgression(data,index);
    const uids=new Map(index.profiles.map(n=>[n.nationId,prepareUid(n,data.uidWindowStartMs)]));
    const transitionWindows=new Map((data.uidTransitionWindowsOmitted?[]:data.uidTransitionWindows??[]).map(c=>[transitionWindowKey(c.fromGroupId+'>'+c.toGroupId,c.endDay),c]));
    const overlaps=indexOverlaps(data,transitionWindows);
    const events:ChangeEvent[]=[];
    let transitionGroupsLimited=false;
    const addNearPairs=(list:{id:number;t:number}[],discoverPairs=true,direction?:string)=>{
        list.sort((a,b)=>a.t-b.t);let right=0,left=0;
        for(let i=0;i<list.length;i++){
            while(right<list.length&&list[right].t-list[i].t<=DAY)right++;
            while(left<i&&list[i].t-list[left].t>DAY)left++;
            if(discoverPairs){
                if(right-left>MAX_NEAR_BUCKET)busyUidWindows++;
                else for(let j=i+1;j<right;j++)add(list[i].id,list[j].id);
            }
            // Maximal exact 24-hour spans only; omit nested windows containing
            // the same events. The two-date global count contains every member.
            if(!direction||right-i<2||i>0&&list[right-1].t-list[i-1].t<=DAY)continue;
            const end=list[right-1].t,key=transitionWindowKey(direction,Math.floor(end/DAY));
            const support=transitionWindows.get(key);
            const joint=containingWindows(direction,list[i].t,end).some(k=>(overlaps.byWindow.get(k)?.[0]?.overlap.globalCount??Infinity)<=MAX_GROUP);
            if(!support||!joint&&support.globalCount>MAX_GROUP)continue;
            // Bound exact span construction even inside a crowded migration;
            // only a narrow global intersection warrants the larger span.
            if(right-i>(joint?512:MAX_GROUP)){transitionGroupsLimited=true;continue;}
            const members=[...new Set(list.slice(i,right).map(o=>o.id))].sort((a,b)=>a-b);
            if(members.length<(joint?2:3)||members.length>support.globalCount)continue;
            if(events.length>=6_000){transitionGroupsLimited=true;continue;}
            events.push({members,fromGroupId:support.fromGroupId,toGroupId:support.toGroupId,start:list[i].t,end,globalCount:support.globalCount});
        }
    };
    const combinations=new Map((data.uidCombinations??[]).map(c=>[relationKey(c.firstGroupId,c.secondGroupId),c]));
    if(focus==null&&(!small||transitionWindows.size)){
        // Share the sorted directed-change scan for pair discovery and exact
        // recurring group witnesses; neither requires expanding common UIDs.
        const changes=new Map<string,{id:number;t:number}[]>();
        for(const [id,history] of uids)for(const [key,times] of history.transitions){
            let list=changes.get(key);if(!list){list=[];changes.set(key,list);}
            for(const t of times)list.push({id,t});
        }
        for(const [direction,list] of changes)if(list.length>1)addNearPairs(list,!small,direction);
    }
    const recurring=recurringTransitionGroups(events,overlaps);
    transitionGroupsLimited ||= recurring.limited;
    if(focus!=null){
        for(const n of index.profiles)add(focus,n.nationId);
    }else if(small){
        allPairs(index.profiles.map(n=>n.nationId));
    }else{
        // A witnessed recurrent set can exceed the ordinary near-event pair
        // bucket without being a population-wide expansion. Compare only its
        // bounded members, within the existing candidate budget.
        for(const group of recurring.groups){if(candidateLimit)break;allPairs(group.members);}
        for(const cohort of progression.cohorts){if(candidateLimit)break;allPairs(progressionSeedMembers(cohort));}
        // Rare associations first. A high-prevalence shared identifier is available in UID groups,
        // not a quadratic population of weak dyads.
        const groups=[...index.groups].sort((a,b)=>a.globalWindowCount-b.globalWindowCount);
        const large=new Set<number>();
        for(const g of groups){
            if(g.members.length>MAX_GROUP||g.globalWindowCount>MAX_GROUP&&g.members.length>2){largeUidGroups++;large.add(g.id);continue;}
            allPairs(g.members.map(n=>n.nationId));
        }
        // Joint rarity can be strong even if each network alone is common. Enumerate
        // only bounded intersections, not pairs within either large network.
        if(combinations.size){
            const jointMembers=new Map<string,number[]>();
            // The endpoint emits joint frequencies only if its global distinct-pair
            // scan completed within its probe budget; selected work is a subset.
            for(const n of index.profiles)for(let i=0;i<n.groupIds.length;i++)for(let j=i+1;j<n.groupIds.length;j++){
                const key=relationKey(n.groupIds[i],n.groupIds[j]),c=combinations.get(key);
                if(!c||c.globalWindowCount>MAX_GROUP)continue;
                const ids=jointMembers.get(key);if(ids)ids.push(n.nationId);else jointMembers.set(key,[n.nationId]);
            }
            for(const ids of jointMembers.values())if(ids.length<=MAX_GROUP)allPairs(ids);
        }
        for(const e of data.networkEdges)add(e.fromNationId,e.toNationId);
        if(large.size){
            const events=new Map<number,{id:number;t:number}[]>();
            for(const n of index.profiles)for(const o of n.uidObservations)if(large.has(o.groupId)&&o.observedAtMs>=data.uidWindowStartMs){
                const row={id:n.nationId,t:o.observedAtMs},list=events.get(o.groupId);
                if(list)list.push(row);else events.set(o.groupId,[row]);
            }
            for(const list of events.values())addNearPairs(list);
        }
        // Two matching uncommon non-default choices can seed discovery. Common default
        // cosmetics/location are visible context only, never a candidate explosion.
        const signatures=new Map<string,number[]>();
        for(const n of data.customization?.nations??[]){
            const keys=rareChoices(n);
            for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++){
                const key=keys[i]+"|"+keys[j],ids=signatures.get(key);
                if(ids)ids.push(n.nationId);else signatures.set(key,[n.nationId]);
            }
        }
        for(const ids of signatures.values())if(ids.length<=32)allPairs(ids);
        const matches=findActivityMatches(index.profiles.filter(n=>n.createdAtMs>0).map(n=>({nationId:n.nationId,activityBits:n.activityBits,activeDays:n.activeDays,activeTurns:n.activeTurns,createdAtMs:n.createdAtMs})),data.firstTurn);
        activityLimited=matches.candidateLimitReached||matches.truncatedGroups>0||matches.skippedBuckets>0;
        for(const match of matches.groups)for(const id of match.memberIds)add(match.anchorId,id);
    }
    const customization=new Map(data.customization?.nations.map(n=>[n.nationId,n])??[]);
    const directed=new Map(data.networkEdges.map(e=>[e.fromNationId+">"+e.toNationId,e]));
    const network=new Map((data.networkCorrelations??[]).map(e=>[relationKey(e.firstNationId,e.secondNationId),e]));
    const context=createPairActivityContext(data.firstTurn,index.count);
    const prepared=new Map<number,ReturnType<typeof preparePairActivity>>();
    for(const n of index.profiles){prepared.set(n.nationId,n.createdAtMs>0?preparePairActivity(n,context):null);}
    const pairs:Relationship[]=[];
    for(const [key,[a,b]] of candidates){
        const x=index.nations.get(a)!,y=index.nations.get(b)!;
        const left=prepared.get(a),right=prepared.get(b);
        const ea=directed.get(a+">"+b),eb=directed.get(b+">"+a);
        const pair:Relationship={key,a,b,uid:comparePreparedUid(uids.get(a)!,uids.get(b)!,index,combinations,transitionWindows,overlaps),
            sharedIpsA:ea&&ea.sharedIps>=0?ea.sharedIps:null,sharedIpsB:eb&&eb.sharedIps>=0?eb.sharedIps:null,
            lastAccessA:ea&&ea.lastSharedAccessMs>0?ea.lastSharedAccessMs:null,lastAccessB:eb&&eb.lastSharedAccessMs>0?eb.lastSharedAccessMs:null,
            network:network.get(key)??null,activity:left&&right?comparePairActivity(left,right,context):null,
            profile:compareCustomization(customization.get(a),customization.get(b)),
            progression:compareProgression(progression,a,b),
            ageGap:x.createdAtMs>0&&y.createdAtMs>0?Math.round(Math.abs(x.createdAtMs-y.createdAtMs)/DAY):null};
        pairs.push(pair);
    }
    pairs.sort(compareOrder);
    return {pairs:pairs.slice(0,MAX_RESULTS),considered:candidates.size,candidateLimit,resultLimit:pairs.length>MAX_RESULTS,largeUidGroups,busyUidWindows,activityLimited,transitionGroups:recurring.groups.filter(g=>g.members.length>=3),transitionGroupsLimited};
}
