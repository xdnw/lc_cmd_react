import { activityMatchKind } from "./multiActivityMatches";
import type { MultiOverview, OverviewIndex, Profile } from "./multiPatternsModel";
import { relationKey, type Relationship, type RelationshipsResult, type TransitionGroup } from "./multiRelationships";
import { indexProgression, progressionForGroup, progressionSeedMembers, type ProgressionCohort } from "./multiProgression";

export type EvidenceGroup = {
    key:string; members:Profile[]; uidIds:number[]; uidBasis:boolean; joint:boolean; parentKey?:string;
    profileChoices:string[]; activityAnchors:number[];
    pairs:Relationship[]; possible:number; timingLinks:number; profileLinks:number;
    recurrentLinks:number; rarest:number|null; jointSize:number|null;
    freshUidCount:number; freshGlobal:number|null; transition?:TransitionGroup; progression?:ProgressionCohort;
};
const MAX_MEMBERS=48;
const keyOf=(ids:readonly number[])=>ids.join(":");

/** Exact selected sets, not connected components. A timing star only asserts the
 * observed links from its named anchor; other cells may be unknown. */
export function findEvidenceGroups(data:MultiOverview,index:OverviewIndex,result:RelationshipsResult) {
    const progression=indexProgression(data,index);
    type Seed={ids:number[]; uidIds:Set<number>; joint:boolean; profileChoices:Set<string>; activityAnchors:Set<number>; jointSize:number|null; transition?:TransitionGroup};
    const seeds=new Map<string,Seed>();
    const put=(ids:number[])=>{
        if(ids.length<3||ids.length>MAX_MEMBERS)return;
        const ordered=[...ids].sort((a,b)=>a-b), key=keyOf(ordered);
        let seed=seeds.get(key);
        if(!seed){seed={ids:ordered,uidIds:new Set(),joint:false,profileChoices:new Set(),activityAnchors:new Set(),jointSize:null};seeds.set(key,seed);}
        return seed;
    };
    for(const g of index.groups) {
        if(g.globalWindowCount>MAX_MEMBERS)continue;
        put(g.members.map(n=>n.nationId))?.uidIds.add(g.id);
    }
    // Intersection work is bounded by the smaller membership list, not the
    // cross product of two networks. Very broad inputs remain in the UID view.
    for(const c of data.uidCombinations??[]) {
        if(c.globalWindowCount>MAX_MEMBERS)continue;
        const a=index.byGroup.get(c.firstGroupId),b=index.byGroup.get(c.secondGroupId);
        if(!a||!b)continue;
        const [small,large]=a.members.length<=b.members.length?[a,b]:[b,a];
        if(small.members.length>512)continue;
        const seed=put(small.members.filter(n=>n.groupIds.includes(large.id)).map(n=>n.nationId));
        if(seed){seed.uidIds.add(a.id);seed.uidIds.add(b.id);seed.joint=true;seed.jointSize=Math.min(seed.jointSize??Infinity,c.globalWindowCount);}
    }
    // Same selected nations making two separately observed directed changes.
    // Keep the actual overlap; don't turn neighboring pairs into a clique.
    for(const transition of result.transitionGroups){
        const seed=put(transition.members);
        if(!seed)continue;
        seed.transition=transition;
        for(const w of transition.witnesses){seed.uidIds.add(w.fromGroupId);seed.uidIds.add(w.toGroupId);}
    }
    // Exact weekly development cohorts are independently discoverable, and
    // merge with other evidence only for identical selected membership.
    for(const cohort of progression.cohorts)put(progressionSeedMembers(cohort));
    // Two independent uncommon observed choices, including non-modal map
    // location. Default and missing choices never generate a profile group.
    const signatures=new Map<string,{ids:number[];label:string}>();
    for(const n of data.customization?.nations??[]) {
        if(!index.nations.has(n.nationId))continue;
        const choices=[
            ["Map",n.modalLand===false?n.land:null],["Flag",n.flag],
            ["Portrait",n.portraitSet===true?n.portrait:null],
            ["Currency",n.dollar===false?n.currency:null],["Titles",n.titles],
        ] as const;
        const rare=choices.filter(([,v])=>v&&v.globalCount<=32);
        for(let i=0;i<rare.length;i++)for(let j=i+1;j<rare.length;j++){
            const [a,x]=rare[i],[b,y]=rare[j],key=a+":"+x!.groupId+"/"+b+":"+y!.groupId;
            let sig=signatures.get(key);if(!sig){sig={ids:[],label:a+" + "+b};signatures.set(key,sig);}
            sig.ids.push(n.nationId);
        }
    }
    for(const sig of signatures.values()){const seed=put(sig.ids);if(seed)for(const label of sig.label.split(" + "))seed.profileChoices.add(label);}
    const adjacency=new Map<number,Relationship[]>();
    const rank=new Map<string,number>();
    const pairByKey=new Map<string,Relationship>();
    result.pairs.forEach((p,i)=>{
        rank.set(p.key,i);pairByKey.set(p.key,p);
        for(const id of [p.a,p.b]){let list=adjacency.get(id);if(!list){list=[];adjacency.set(id,list);}list.push(p);}
    });
    // Suppress redundant timing subsets of a directly observed UID/profile set,
    // but retain genuine alternative overlapping sets; never merge transitively.
    const containing=new Map<number,Seed[]>();
    for(const seed of seeds.values())for(const id of seed.ids){let list=containing.get(id);if(!list){list=[];containing.set(id,list);}list.push(seed);}
    for(const [anchor,links] of adjacency){
        const ids=[anchor,...links.filter(p=>p.activity&&activityMatchKind(p.activity)).map(p=>p.a===anchor?p.b:p.a)];
        if(ids.length<3||ids.length>MAX_MEMBERS)continue;
        const same=seeds.get(keyOf([...ids].sort((a,b)=>a-b)));
        if(same){same.activityAnchors.add(anchor);continue;}
        if(containing.get(anchor)?.some(s=>ids.every(id=>s.ids.includes(id))))continue;
        put(ids)?.activityAnchors.add(anchor);
    }
    const groups:EvidenceGroup[]=[];
    const jointCounts=new Map((data.uidCombinations??[]).map(c=>[relationKey(c.firstGroupId,c.secondGroupId),c.globalWindowCount]));
    const observedByNation=new Map(index.profiles.map(n=>[n.nationId,new Set(n.uidObservations.filter(o=>o.observedAtMs>=data.uidWindowStartMs).map(o=>o.groupId))]));
    for(const [key,seed] of seeds){
        const members=seed.ids.map(id=>index.nations.get(id)!);
        const pairs:Relationship[]=[];
        const set=new Set(seed.ids);
        const possible=members.length*(members.length-1)/2;
        const degree=seed.ids.reduce((sum,id)=>sum+(adjacency.get(id)?.length??0),0);
        if(degree<possible){for(const id of seed.ids)for(const p of adjacency.get(id)??[])if(p.a===id&&set.has(p.b))pairs.push(p);}
        else for(let a=0;a<seed.ids.length;a++)for(let b=a+1;b<seed.ids.length;b++){const p=pairByKey.get(relationKey(seed.ids[a],seed.ids[b]));if(p)pairs.push(p);}
        pairs.sort((a,b)=>rank.get(a.key)!-rank.get(b.key)!);
        const uidIds=members[0].groupIds.filter(id=>members.every(n=>n.groupIds.includes(id))).sort((a,b)=>(index.byGroup.get(a)?.globalWindowCount??Infinity)-(index.byGroup.get(b)?.globalWindowCount??Infinity)||a-b);
        const freshIds=new Set(uidIds.filter(id=>members.every(n=>observedByNation.get(n.nationId)?.has(id))));
        let freshGlobal:number|null=null,jointSize=seed.jointSize;
        for(const id of freshIds){const count=index.byGroup.get(id)?.globalWindowCount;if(count!=null)freshGlobal=Math.min(freshGlobal??Infinity,count);}
        for(let a=0;a<uidIds.length;a++)for(let b=a+1;b<uidIds.length;b++){
            const size=jointCounts.get(relationKey(uidIds[a],uidIds[b]));
            if(size!=null){
                jointSize=Math.min(jointSize??Infinity,size);
                if(freshIds.has(uidIds[a])&&freshIds.has(uidIds[b]))freshGlobal=Math.min(freshGlobal??Infinity,size);
            }
        }
        // Keep a stricter profile-only subset in its directly shared UID parent.
        const development=progressionForGroup(progression,seed.ids);
        const parent=!development&&!seed.uidIds.size&&seed.profileChoices.size&&!seed.activityAnchors.size?(containing.get(seed.ids[0])??[]).filter(s=>s.uidIds.size&&s.ids.length>seed.ids.length&&seed.ids.every(id=>s.ids.includes(id))).sort((a,b)=>a.ids.length-b.ids.length)[0]:undefined;
        groups.push({key,members,uidIds,uidBasis:seed.uidIds.size>0,joint:seed.joint,parentKey:parent?keyOf(parent.ids):undefined,profileChoices:[...seed.profileChoices],activityAnchors:[...seed.activityAnchors],pairs,
            possible,timingLinks:pairs.filter(p=>p.activity&&activityMatchKind(p.activity)).length,
            profileLinks:pairs.filter(p=>(p.profile?.rareCount??0)>=2).length,recurrentLinks:pairs.filter(p=>p.uid.matchedTransitionDays>=2).length,
            rarest:uidIds.length?index.byGroup.get(uidIds[0])?.globalWindowCount??null:null,jointSize,freshUidCount:freshIds.size,freshGlobal,transition:seed.transition,progression:development});
    }
    // Same qualitative ordering as pair discovery; no composite guilt score.
    groups.sort((a,b)=>(rank.get(a.pairs[0]?.key)??Infinity)-(rank.get(b.pairs[0]?.key)??Infinity)||b.members.length-a.members.length||a.key.localeCompare(b.key));
    return groups;
}
