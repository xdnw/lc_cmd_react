import {allianceClusters,evidenceCoverage,uidChangesCompared,uidNearCompared} from "./multiEvidencePresentation";
import {describe,it,expect} from "vitest";
import {buildRelationships,compareCustomization,compareUid} from "./multiRelationships";
import {findEvidenceGroups} from "./multiRelationshipGroups";
import {indexProgression, progressionSeedMembers, type ProgressionCohort} from "./multiProgression";
import {indexOverview,TURN_MS,type MultiNation,type MultiOverview,type NationCustomization} from "./multiPatternsModel";
const first=12000,last=first+359;
const day=TURN_MS*12;
function nation(id:number,groups:number[]=[]):MultiNation{
    const b=new Uint8Array(45);
    return {nationId:id,nationName:"N"+id,allianceId:1,allianceName:"A",createdAtMs:(first-300)*TURN_MS,lastActiveMs:0,cities:5,vmTurns:0,activityBits:btoa(String.fromCharCode(...b)),latestUidGroupId:groups[groups.length-1]??null,uidObservations:groups.map((groupId,i)=>({groupId,observedAtMs:first*TURN_MS+i*day*3+id*1000}))};
}
function snapshot(id:number,rare:boolean):NationCustomization{
    const common={groupId:1,globalCount:2000},choice=rare?{groupId:2,globalCount:3}:common;
    return {nationId:id,land:choice,modalLand:!rare,flag:choice,portrait:choice,portraitSet:rare,currency:common,dollar:true,titles:common};
}
function data(nations:MultiNation[]):MultiOverview{
    return {generatedAtMs:(last+1)*TURN_MS,firstTurn:first,lastTurn:last,uidWindowStartMs:first*TURN_MS,nations,
        uidGroups:[{groupId:1,globalLatestCount:500,globalWindowCount:2000},{groupId:2,globalLatestCount:3,globalWindowCount:4},{groupId:3,globalLatestCount:3,globalWindowCount:5}],
        networkEdges:[],networkReports:[],networkEdgesOmitted:false};
}
const windowStart=first*TURN_MS;
function observed(id:number,rows:[number,number][],latest:number|null):MultiNation{
    return {...nation(id),latestUidGroupId:latest,
        uidObservations:rows.map(([groupId,offsetDays])=>({groupId,observedAtMs:windowStart+offsetDays*day}))};
}
function uidFor(a:MultiNation,b:MultiNation){
    const d=data([a,b]),i=indexOverview(d);
    return compareUid(i.profiles[0],i.profiles[1],i,d.uidWindowStartMs);
}
describe("combined cached relationship discovery",()=>{
    it("prioritizes recurring rare UID and corroborating rare choices over shared common defaults",()=>{
        const d=data([nation(1,[1]),nation(2,[1]),nation(3,[2,3,2]),nation(4,[2,3,2]),nation(5)]);
        d.customization={snapshotDateMs:first*TURN_MS,populationCount:5000,nations:[snapshot(1,false),snapshot(2,false),snapshot(3,true),snapshot(4,true)]};
        d.networkCorrelations=[{firstNationId:3,secondNationId:4,commonNeighbors:8,neighborOverlap:.9,ipOverlap:.8}];
        const r=buildRelationships(d,indexOverview(d));expect(r.pairs[0].key).toBe("3:4");
        expect(r.pairs[0].uid).toMatchObject({smallest:4,rareCount:2,nearChanges:3,nearDays:3,orderedChanges:2,sameLatest:true});
        expect(r.pairs[0].profile?.rareCount).toBe(3);expect(r.pairs[0].network?.neighborOverlap).toBe(.9);
        const common=r.pairs.find(p=>p.key==="1:2")!;
        expect(common.profile).toMatchObject({rareCount:0,defaults:3});expect(common.uid.smallest).toBe(2000);
        expect(r.pairs.find(p=>p.key==="1:5")?.profile).toBeNull();
    });
    it("does not expand a very common UID into every pair, but supports an explicit anchor",()=>{
        const d=data(Array.from({length:100},(_,i)=>nation(i+1,[1])));
        // The exact same fetch date for all 100 is a saturated bucket, not 4,950 meaningful pairs.
        const idx=indexOverview(d),r=buildRelationships(d,idx);
        expect(r.largeUidGroups).toBe(1);expect(r.busyUidWindows).toBeGreaterThan(0);expect(r.considered).toBe(0);
        const focused=buildRelationships(d,idx,1);expect(focused.considered).toBe(99);expect(focused.pairs).toHaveLength(99);
    });
    it("discovers a rare conjunction of two individually common UIDs without expanding either group",()=>{
        const d=data([nation(1,[1,2]),nation(2,[1,2]),...Array.from({length:60},(_,i)=>nation(i+3,i<30?[1]:[2]))]);
        d.uidGroups[1].globalWindowCount=1700;
        d.uidCombinations=[{firstGroupId:1,secondGroupId:2,globalWindowCount:3,globalWindowLiveCount:2}];
        // Spread common-group fetch dates enough that the shared UID pair is a
        // direct conjunction result, not just membership rarity.
        const r=buildRelationships(d,indexOverview(d));
        expect(r.pairs[0].key).toBe("1:2");
        expect(r.pairs[0].uid.combination?.globalWindowCount).toBe(3);
        expect(r.pairs[0].uid.smallest).toBe(1700);
        expect(r.largeUidGroups).toBe(2);
    });
    it("does not convert absent or default snapshot choices into rare matching choices",()=>{
        expect(compareCustomization(undefined,snapshot(1,true))).toBeNull();
        const common=compareCustomization(snapshot(1,false),snapshot(2,false))!;
        expect(common.matchCount).toBe(4);expect(common.rareCount).toBe(0);
    });
    it("keeps tied groups as membership but never invents a transition through them",()=>{
        const a=observed(1,[[1,-2],[2,1],[3,1],[1,2],[2,3]],2);
        const b=observed(2,[[1,-1],[3,1],[2,1],[1,2],[2,3.25]],2);
        const u=uidFor(a,b);
        expect(u.shared.sort()).toEqual([1,2,3]);
        expect(u).toMatchObject({observedBoth:3,observedEither:3,observedSharedA:3,observedSharedB:3,
            nearChanges:2,nearDays:2,orderedChanges:1,matchedTransitions:1,matchedTransitionDays:1,
            transitionCountA:1,transitionCountB:1,medianTransitionLagHours:6,
            latestSharedGroupId:2,latestSharedAtA:windowStart+3*day,latestSharedAtB:windowStart+3.25*day});
        const tied=uidFor(observed(3,[[1,-1],[2,1],[3,1]],null),observed(4,[[1,-1],[3,1],[2,1]],null));
        expect(tied).toMatchObject({orderedChanges:0,nearChanges:0,matchedTransitions:0,sameLatest:false,
            latestSharedGroupId:null,latestSharedAtA:null,latestSharedAtB:null});
    });
    it("distinguishes transition types from repeated one-to-one synchronized occurrences",()=>{
        const a=observed(1,[[1,-1],[2,1],[1,2],[2,3],[1,4],[2,5]],2);
        const b=observed(2,[[1,-2],[2,1.25],[1,2.25],[2,3.25]],2);
        expect(uidFor(a,b)).toMatchObject({orderedChanges:2,matchedTransitions:3,matchedTransitionDays:3,
            transitionCountA:5,transitionCountB:3,medianTransitionLagHours:6,nearChanges:3,nearDays:3,
            observedBoth:2,observedEither:2,sameLatest:true});
        const delayed=observed(2,[[1,-2],[2,12],[1,13],[2,14]],2);
        expect(uidFor(a,delayed)).toMatchObject({orderedChanges:2,matchedTransitions:0,matchedTransitionDays:0,
            medianTransitionLagHours:null,nearChanges:0,nearDays:0});
    });
    it("uses the population of the direction and later UTC date for each matched change",()=>{
        const a=observed(1,[[1,-1],[2,1.9],[1,3.1],[3,5]],3);
        const b=observed(2,[[1,-1],[2,2.1],[1,3.5]],1);
        const d=data([a,b]),day0=Math.floor(windowStart/day);
        d.uidTransitionWindows=[
            {fromGroupId:1,toGroupId:2,endDay:day0+1,globalCount:99}, // earlier date, not the match window
            {fromGroupId:1,toGroupId:2,endDay:day0+2,globalCount:5},
            {fromGroupId:2,toGroupId:1,endDay:day0+3,globalCount:12},
            {fromGroupId:1,toGroupId:2,endDay:day0+3,globalCount:77}, // reverse direction is different
        ];
        const result=()=>buildRelationships(d,indexOverview(d)).pairs[0].uid;
        expect(result()).toMatchObject({matchedTransitions:2,matchedTransitionDays:2,transitionCohort:{min:5,max:12},freshCountA:3,freshCountB:2});
        d.uidTransitionWindows=d.uidTransitionWindows.slice(0,2);
        expect(result()).toMatchObject({matchedTransitions:2,transitionCohort:null});
        d.uidTransitionWindowsOmitted=true;
        expect(result().transitionCohort).toBeNull();
    });
    it("finds same-direction matched changes within two crowded UID groups without expanding either",()=>{
        const d=data([observed(1,[[1,-1],[2,2]],2),observed(2,[[1,-1],[2,2.1]],2),
            ...Array.from({length:30},(_,i)=>observed(i+3,[[1,-1]],1)),
            ...Array.from({length:65},(_,i)=>observed(i+33,[[2,2]],2))]);
        d.uidGroups[0].globalWindowCount=900;d.uidGroups[1].globalWindowCount=800;
        const r=buildRelationships(d,indexOverview(d));
        expect(r.largeUidGroups).toBe(2);expect(r.busyUidWindows).toBeGreaterThan(0);
        expect(r.pairs).toHaveLength(1);
        expect(r.pairs[0]).toMatchObject({key:"1:2",uid:{matchedTransitions:1,transitionCohort:null}});
    });
    it("orders recurrent changes by their actual cohort without counting shared-network overlap as independent corroboration",()=>{
        const d=data([observed(1,[[1,-1],[2,1],[1,3]],1),observed(2,[[1,-1],[2,1.1],[1,3.1]],1),
            observed(3,[[3,-1],[4,1],[3,3]],3),observed(4,[[3,-1],[4,1.1],[3,3.1]],3)]);
        d.uidGroups.push({groupId:4,globalLatestCount:100,globalWindowCount:100});
        d.uidGroups.forEach(g=>g.globalWindowCount=100);
        const base=Math.floor(windowStart/day);
        d.uidTransitionWindows=[
            {fromGroupId:1,toGroupId:2,endDay:base+1,globalCount:26},{fromGroupId:2,toGroupId:1,endDay:base+3,globalCount:30},
            {fromGroupId:3,toGroupId:4,endDay:base+1,globalCount:3},{fromGroupId:4,toGroupId:3,endDay:base+3,globalCount:4},
        ];
        d.networkCorrelations=[{firstNationId:1,secondNationId:2,commonNeighbors:20,neighborOverlap:.9,ipOverlap:.9}];
        expect(buildRelationships(d,indexOverview(d)).pairs[0]).toMatchObject({key:"3:4",uid:{transitionCohort:{min:3,max:4}}});
    });
    it("preserves older boundary membership while reporting the real observation freshness",()=>{
        const a=observed(1,[[2,-20]],2),b=observed(2,[[2,-5]],2);
        expect(uidFor(a,b)).toMatchObject({shared:[2],observedBoth:0,observedEither:0,
            observedSharedA:0,observedSharedB:0,latestSharedGroupId:2,latestSharedAtA:windowStart-20*day,
            latestSharedAtB:windowStart-5*day,nearChanges:0,matchedTransitions:0});
        const different=observed(2,[[2,-5],[3,3]],3);
        expect(uidFor(a,different)).toMatchObject({shared:[2],observedEither:0,sameLatest:false,
            latestSharedGroupId:null});
    });
    it("does not promote an old rare UID just because both nations freshly share a different common one",()=>{
        const d=data([observed(1,[[2,-15],[1,10]],1),observed(2,[[2,-14],[1,15]],1),
            observed(3,[[3,10]],3),observed(4,[[3,15]],3)]);
        d.uidCombinations=[{firstGroupId:1,secondGroupId:2,globalWindowCount:2,globalWindowLiveCount:2}];
        d.customization={snapshotDateMs:first*TURN_MS,populationCount:5000,nations:[1,2,3,4].map(id=>snapshot(id,true))};
        const r=buildRelationships(d,indexOverview(d));
        const old=r.pairs.find(p=>p.key==="1:2")!;
        expect(old.uid).toMatchObject({shared:[2,1],smallest:4,freshShared:[1],freshSmallest:2000,freshCombination:null});
        expect(old.uid.combination?.globalWindowCount).toBe(2);
        expect(r.pairs[0].key).toBe("3:4");
    });
    it("distinguishes seeing different previously shared UIDs from a fresh common observation",()=>{
        const u=uidFor(observed(1,[[2,-1],[1,5]],1),observed(2,[[1,-1],[2,5]],2));
        expect(u).toMatchObject({shared:[2,1],observedSharedA:1,observedSharedB:1,observedBoth:0,freshShared:[],freshSmallest:null});
    });
    it("puts repeated supported observations ahead of even a rarer stale boundary association",()=>{
        const d=data([observed(1,[[2,-20]],2),observed(2,[[2,-10]],2),
            observed(3,[[1,-1],[3,1],[1,2],[3,3]],3),observed(4,[[1,-2],[3,1.25],[1,2.25],[3,3.25]],3)]);
        d.uidGroups[2].globalWindowCount=400;
        const r=buildRelationships(d,indexOverview(d));
        expect(r.pairs[0].key).toBe("3:4");
        expect(r.pairs[0].uid.matchedTransitions).toBe(3);
        expect(r.pairs.find(p=>p.key==="1:2")?.uid.observedEither).toBe(0);
    });
});

describe("related group discovery",()=>{
    it("discovers the same three nations changing between widely used UIDs on separate dates, despite changing bystanders",()=>{
        const core=[1,2,3].map((id)=>observed(id,[[1,-1],[2,1+id/100],[1,5+id/100]],1));
        const d=data([...core,observed(4,[[1,-1],[2,1.1]],2),observed(5,[[2,-1],[1,5.1]],1),...Array.from({length:60},(_,i)=>nation(i+6,[i<30?1:2]))]);
        d.uidGroups[1].globalWindowCount=1700;
        const day0=Math.floor(windowStart/day);
        d.uidTransitionWindows=[
            {fromGroupId:1,toGroupId:2,endDay:day0+1,globalCount:5},
            {fromGroupId:2,toGroupId:1,endDay:day0+5,globalCount:7},
        ];
        const i=indexOverview(d),r=buildRelationships(d,i),groups=findEvidenceGroups(d,i,r);
        expect(r.transitionGroupsLimited).toBe(false);
        expect(r.transitionGroups).toMatchObject([{members:[1,2,3],witnesses:[{globalCount:5},{globalCount:7}]}]);
        expect(groups.map(g=>g.key)).toEqual(["1:2:3"]);
        expect(groups[0]).toMatchObject({uidBasis:true,uidIds:[2,1],recurrentLinks:3,possible:3});
        expect(groups[0].pairs.map(p=>p.key).sort()).toEqual(["1:2","1:3","2:3"]);
        // A single shared change, an omitted global count, or a population-wide
        // migration does not create a recurrent small group.
        for(const windows of [d.uidTransitionWindows.slice(0,1),d.uidTransitionWindows.map(w=>({...w,globalCount:1000})),[]]){
            const next={...d,uidTransitionWindows:windows};
            expect(buildRelationships(next,indexOverview(next)).transitionGroups).toEqual([]);
        }
    });
    it("discovers a narrow recurrence inside two broad changes with different bystanders, without expanding the migrations",()=>{
        const core=[1,2,3].map(id=>observed(id,[[1,-1],[2,1+id/100],[1,5+id/100]],1));
        const d=data([...core,...Array.from({length:60},(_,i)=>observed(i+4,[[1,-1],[2,1.1]],2)),
            ...Array.from({length:70},(_,i)=>observed(i+64,[[2,-1],[1,5.1]],1))]);
        d.uidGroups[1].globalWindowCount=1700;
        const base=Math.floor(windowStart/day);
        const first={fromGroupId:1,toGroupId:2,endDay:base+1,globalCount:63},second={fromGroupId:2,toGroupId:1,endDay:base+5,globalCount:73};
        const nextFirst={...first,endDay:first.endDay+1},nextSecond={...second,endDay:second.endDay+1};
        d.uidTransitionWindows=[first,second,nextFirst,nextSecond];
        const overlaps=(count:number)=>[first,nextFirst].flatMap(a=>[second,nextSecond].map(b=>({first:a,second:b,globalCount:count})));
        d.uidTransitionOverlaps=overlaps(3);
        const result=()=>buildRelationships(d,indexOverview(d));
        const r=result();
        expect(r.transitionGroups).toMatchObject([{members:[1,2,3],recurringCohort:{globalCount:3}}]);
        expect(r.pairs.map(p=>p.key).sort()).toEqual(["1:2","1:3","2:3"]);
        expect(r.pairs[0].uid.recurringCohort?.globalCount).toBe(3);
        expect(r.pairs[0].uid.transitionCohort).toEqual({min:63,max:73});
        // A large repeated cohort is not an exclusive small group, and omitted
        // context is not a negative or estimated rarity.
        d.uidTransitionOverlaps=overlaps(60);
        expect(result().transitionGroups).toEqual([]);
        // Don't emphasize a tiny intersection manufactured by choosing the
        // earlier UTC window where another valid window includes more nations.
        d.uidTransitionOverlaps=overlaps(3);
        d.uidTransitionOverlaps[3].globalCount=60;
        expect(result().transitionGroups).toEqual([]);
        expect(buildRelationships(d,indexOverview(d),1).pairs.find(p=>p.key==="1:2")?.uid.recurringCohort?.globalCount).toBe(60);
        d.uidTransitionOverlaps=overlaps(3);
        d.uidTransitionOverlapsOmitted=true;
        expect(result().transitionGroups).toEqual([]);
        const focused=buildRelationships(d,indexOverview(d),1).pairs.find(p=>p.key==="1:2");
        expect(focused?.uid.recurringCohort).toBeNull();
    });
    it("finds a repeated dyad in crowded cohorts without fabricating a group",()=>{
        const d=data([...[1,2].map(id=>observed(id,[[1,-1],[2,1],[1,5]],1)),
            ...Array.from({length:60},(_,i)=>observed(i+3,[[1,-1],[2,1]],2)),
            ...Array.from({length:60},(_,i)=>observed(i+63,[[2,-1],[1,5]],1))]);
        d.uidGroups[1].globalWindowCount=1700;
        const base=Math.floor(windowStart/day);
        const first={fromGroupId:1,toGroupId:2,endDay:base+1,globalCount:62},second={fromGroupId:2,toGroupId:1,endDay:base+5,globalCount:62};
        const nextFirst={...first,endDay:first.endDay+1},nextSecond={...second,endDay:second.endDay+1};
        d.uidTransitionWindows=[first,second,nextFirst,nextSecond];
        d.uidTransitionOverlaps=[first,nextFirst].flatMap(a=>[second,nextSecond].map(b=>({first:a,second:b,globalCount:2})));
        const r=buildRelationships(d,indexOverview(d));
        expect(r.transitionGroups).toEqual([]);
        expect(r.pairs.map(p=>p.key)).toEqual(["1:2"]);
        expect(r.pairs[0].uid.recurringCohort?.globalCount).toBe(2);
        // A count of two from two overlapping date windows cannot credit
        // one observed occurrence twice, even if both window keys exist.
        const overlap={...first,endDay:base+2};
        d.uidTransitionWindows.push(overlap);
        d.uidTransitionOverlaps=[{first,second:overlap,globalCount:2}];
        expect(buildRelationships(d,indexOverview(d),1).pairs.find(p=>p.key==="1:2")?.uid.recurringCohort).toBeNull();
    });
    it("compares a recurrent 30-member change group without expanding either common UID",()=>{
        const d=data([...Array.from({length:30},(_,i)=>observed(i+1,[[1,-1],[2,1+i/100],[1,5+i/100]],1)),
            ...Array.from({length:60},(_,i)=>nation(i+31,[i<30?1:2]))]);
        d.uidGroups[1].globalWindowCount=1700;
        const day0=Math.floor(windowStart/day);
        d.uidTransitionWindows=[
            {fromGroupId:1,toGroupId:2,endDay:day0+1,globalCount:30},
            {fromGroupId:2,toGroupId:1,endDay:day0+5,globalCount:30},
        ];
        const i=indexOverview(d),r=buildRelationships(d,i),groups=findEvidenceGroups(d,i,r);
        expect(r.transitionGroups).toHaveLength(1);
        expect(groups[0]).toMatchObject({possible:435,recurrentLinks:435});
        expect(groups[0].members).toHaveLength(30);
        expect(r.considered).toBe(435);
    });
    it("does not merge overlapping cohorts or reuse the same direction across UTC windows",()=>{
        const d=data([
            observed(1,[[1,-1],[2,1.9]],2),
            ...[2,3].map(id=>observed(id,[[1,-1],[2,2.05],[1,5]],1)),
            observed(4,[[2,-1],[1,5.1]],1),
        ]);
        const day0=Math.floor(windowStart/day);
        d.uidTransitionWindows=[
            {fromGroupId:1,toGroupId:2,endDay:day0+2,globalCount:3},
            {fromGroupId:1,toGroupId:2,endDay:day0+3,globalCount:2},
            {fromGroupId:2,toGroupId:1,endDay:day0+5,globalCount:3},
        ];
        expect(buildRelationships(d,indexOverview(d)).transitionGroups).toEqual([]);
    });
    it("retains exact UID sets rather than merging overlapping sets into a ring",()=>{
        const d=data([nation(1,[2]),nation(2,[2,3]),nation(3,[2,3]),nation(4,[3])]);
        const i=indexOverview(d),groups=findEvidenceGroups(d,i,buildRelationships(d,i));
        expect(groups.map(g=>g.key).sort()).toEqual(["1:2:3","2:3:4"]);
        expect(groups.find(g=>g.key==="1:2:3")!.uidIds).toEqual([2]);
        expect(groups.every(g=>g.possible===3)).toBe(true);
    });
    it("groups a rare joint association even when its individual UIDs are widespread",()=>{
        const d=data([nation(1,[1,2]),nation(2,[1,2]),nation(3,[1,2]),nation(4,[1]),nation(5,[2])]);
        d.uidGroups[1].globalWindowCount=2000;
        d.uidCombinations=[{firstGroupId:1,secondGroupId:2,globalWindowCount:3,globalWindowLiveCount:3}];
        const i=indexOverview(d),groups=findEvidenceGroups(d,i,buildRelationships(d,i));
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({key:"1:2:3",joint:true,jointSize:3,possible:3});
    });
    it("keeps a historical group discoverable without presenting a stale joint association as fresh",()=>{
        const d=data([observed(1,[[2,-5],[1,2]],1),observed(2,[[2,-3],[1,4]],1),observed(3,[[2,-4],[1,3]],1)]);
        d.uidCombinations=[{firstGroupId:1,secondGroupId:2,globalWindowCount:3,globalWindowLiveCount:3}];
        const i=indexOverview(d),groups=findEvidenceGroups(d,i,buildRelationships(d,i));
        expect(groups[0]).toMatchObject({key:"1:2:3",uidIds:[2,1],freshUidCount:1,freshGlobal:2000,jointSize:3});
    });
    it("groups two uncommon profile choices, including map, without treating defaults as a group",()=>{
        const d=data([nation(1),nation(2),nation(3),nation(4),nation(5),nation(6)]);
        d.customization={snapshotDateMs:first*TURN_MS,populationCount:5000,nations:[snapshot(1,true),snapshot(2,true),snapshot(3,true),snapshot(4,false),snapshot(5,false),snapshot(6,false)]};
        const i=indexOverview(d),groups=findEvidenceGroups(d,i,buildRelationships(d,i));
        expect(groups.map(g=>g.key)).toEqual(["1:2:3"]);
        expect(groups[0].profileChoices).toEqual(expect.arrayContaining(["Map","Flag"]));
    });
    it("does not claim unreturned pairs were compared",()=>{
        const d=data([nation(1,[2]),nation(2,[2]),nation(3,[2])]);
        const i=indexOverview(d),r=buildRelationships(d,i);
        const groups=findEvidenceGroups(d,i,{...r,pairs:r.pairs.slice(0,1),resultLimit:true});
        expect(groups[0]).toMatchObject({key:"1:2:3",possible:3});
        expect(groups[0].pairs).toHaveLength(1);
    });
});

describe("group presentation evidence coverage",()=>{
    it("keeps alliance order stable and preserves unaffiliated members",()=>{
        const d=data([{...nation(4),allianceId:0,allianceName:""},{...nation(3),allianceId:2,allianceName:"Beta"},nation(2),nation(1)]);
        const groups=allianceClusters(indexOverview(d).profiles);
        expect(groups.map(g=>[g.name,g.members.map(n=>n.nationId)])).toEqual([["A",[1,2]],["Beta",[3]],["Unaffiliated",[4]]]);
    });
    it("does not count shared static UID or missing activity/profile as comparable changes",()=>{
        const d=data([nation(1,[2]),nation(2,[2]),nation(3,[2,3,2]),nation(4,[2,3,2])]);
        d.customization={snapshotDateMs:first*TURN_MS,populationCount:5000,nations:[snapshot(3,true),snapshot(4,true)]};
        const r=buildRelationships(d,indexOverview(d));
        expect(evidenceCoverage(r.pairs)).toEqual({uid:1,timing:0,profile:1});
    });
});

describe("UID observation comparability",()=>{
    it("distinguishes boundary-only membership, static observations and actual transition comparison",()=>{
        const d=data([observed(1,[[2,-20]],2),observed(2,[[2,-10]],2),observed(3,[[2,1]],2),observed(4,[[3,1]],3),
            observed(5,[[2,-1],[3,1],[2,2]],2),observed(6,[[2,-1],[3,1],[2,2]],2)]);
        const r=buildRelationships(d,indexOverview(d));
        const get=(key:string)=>r.pairs.find(p=>p.key===key)!;
        expect(get("1:2").uid.shared).toEqual([2]);
        expect(uidNearCompared(get("1:2"))).toBe(false);
        expect(uidChangesCompared(get("1:2"))).toBe(false);
        expect(uidNearCompared(get("3:4"))).toBe(true);
        expect(get("3:4").uid.nearDays).toBe(0);
        expect(uidChangesCompared(get("3:4"))).toBe(false);
        expect(uidChangesCompared(get("5:6"))).toBe(true);
        expect(get("5:6").uid.matchedTransitionDays).toBe(2);
    });
});


describe("weekly parallel development",()=>{
    const makeCohort=(members:ProgressionCohort["members"],patch:Partial<ProgressionCohort>={}):ProgressionCohort=>({
        foundedDayMs:Math.floor(nation(1).createdAtMs/day)*day,startCities:4,endCities:5,wins:3,losses:1,
        globalCount:5,globalDefaultCount:3,globalKnownProfileCount:5,members,...patch
    });
    const member=(nationId:number,defaultProfile:boolean|null=true)=>({nationId,defaultProfile});
    const makeData=(cohorts:ProgressionCohort[],ns=Array.from({length:60},(_,i)=>nation(i+1)))=>{
        const d=data(ns);
        d.progression={fromDateMs:windowStart+14*day,toDateMs:windowStart+21*day,comparablePopulation:1000,cohorts};
        return d;
    };
    it("discovers independent groups and two-member pairs on broad selection, keeping worldwide counts",()=>{
        const d=makeData([makeCohort([member(1),member(2),member(3,false)]),makeCohort([member(4),member(5,null)],{wins:7,globalKnownProfileCount:4})]);
        const idx=indexOverview(d),result=buildRelationships(d,idx),groups=findEvidenceGroups(d,idx,result);
        expect(result.considered).toBe(4);
        expect(result.pairs[0].key).toBe("1:2");
        expect(result.pairs.find(p=>p.key==="1:3")?.progression).toMatchObject({summary:{globalCount:5,wins:3},defaultA:true,defaultB:false});
        expect(result.pairs.find(p=>p.key==="4:5")?.progression?.defaultB).toBeNull();
        expect(groups.map(g=>g.key)).toEqual(["1:2:3"]);
        expect(groups[0].progression).toMatchObject({globalCount:5,globalDefaultCount:3,members:[member(1),member(2),member(3,false)]});
        expect(groups[0].uidIds).toHaveLength(0);
    });
    it("merges identical UID membership and preserves development evidence on focus",()=>{
        const ns=[nation(1,[2]),nation(2,[2]),nation(3,[2]),...Array.from({length:50},(_,i)=>nation(i+4))];
        const d=makeData([makeCohort([member(1),member(2),member(3)])],ns),idx=indexOverview(d);
        const r=buildRelationships(d,idx),g=findEvidenceGroups(d,idx,r);
        expect(g.filter(g=>g.key==="1:2:3")).toHaveLength(1);
        expect(g.find(g=>g.key==="1:2:3")).toMatchObject({uidIds:[2],progression:{globalCount:5}});
        const focused=buildRelationships(d,idx,1);
        expect(focused.pairs.find(p=>p.key==="1:2")?.progression?.summary.globalCount).toBe(5);
        expect(focused.pairs.find(p=>p.key==="1:4")?.progression).toBeNull();
    });
    it("does not expand crowded cohorts except a small observed default-like subset",()=>{
        const d=makeData([makeCohort(Array.from({length:50},(_,i)=>member(i+1,i<3)),{globalCount:100,globalDefaultCount:3,globalKnownProfileCount:100})]);
        const idx=indexOverview(d),r=buildRelationships(d,idx);
        expect(r.considered).toBe(3);
        expect(findEvidenceGroups(d,idx,r).map(g=>g.key)).toEqual(["1:2:3"]);
        expect(progressionSeedMembers({...d.progression!.cohorts[0],globalDefaultCount:60})).toEqual([]);
        expect(progressionSeedMembers({...d.progression!.cohorts[0],globalKnownProfileCount:50})).toEqual([]);
        expect(buildRelationships(d,idx,4).pairs.find(p=>p.key==="4:5")?.progression?.summary.globalCount).toBe(100);
    });
    it("excludes unchanged and regressing counters, mismatched founding day and unavailable snapshots",()=>{
        const ns=[nation(1),nation(2),{...nation(3),createdAtMs:nation(3).createdAtMs-day},...Array.from({length:50},(_,i)=>nation(i+4))];
        const d=makeData([makeCohort([member(1),member(2)],{endCities:4,wins:0,losses:0}),makeCohort([member(3),member(4)],{endCities:3}),makeCohort([member(5),member(6)],{foundedDayMs:Math.floor(nation(1).createdAtMs/day)*day-day})],ns);
        expect(indexProgression(d,indexOverview(d)).cohorts).toEqual([]);
        expect(buildRelationships(d,indexOverview(d)).considered).toBe(0);
        d.progression=null;
        expect(findEvidenceGroups(d,indexOverview(d),buildRelationships(d,indexOverview(d)))).toEqual([]);
    });
    it("rejects inconsistent dates, count denominators and duplicate membership instead of inventing rarity",()=>{
        const d=makeData([makeCohort([member(1),member(2)])]);
        d.progression!.toDateMs+=day;
        expect(indexProgression(d,indexOverview(d)).cohorts).toHaveLength(0);
        d.progression!.toDateMs-=day;
        d.progression!.cohorts[0].globalCount=1;
        expect(indexProgression(d,indexOverview(d)).cohorts).toHaveLength(0);
        d.progression!.cohorts=[makeCohort([member(1),member(2)]),makeCohort([member(2),member(3)],{wins:5})];
        expect(indexProgression(d,indexOverview(d)).cohorts).toHaveLength(0);
    });
});
