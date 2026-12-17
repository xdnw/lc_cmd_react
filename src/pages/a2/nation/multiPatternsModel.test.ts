import { describe, it, expect } from "vitest";
import { activeAt, binValues, compareActivity, familyPriorBans, indexOverview, makeBins, networkFamilies, priorBanMembers, sharedGroups, TURN_MS, type MultiNation, type MultiOverview } from "./multiPatternsModel";
const first=12000, last=first+359;
function profile(id:number, offsets:number[], uid:number[]=[1,2], latest:number|null=uid[uid.length-1]??null):MultiNation {
    const bytes=new Uint8Array(45); offsets.forEach(i=>bytes[i>>>3]|=1<<(i&7));
    return {nationId:id,nationName:"Nation "+id,allianceId:1,allianceName:"Alliance",cities:5,vmTurns:0,createdAtMs:(first-500)*TURN_MS,lastActiveMs:last*TURN_MS,
        activityBits:btoa(String.fromCharCode(...bytes)),latestUidGroupId:latest,uidObservations:uid.map((groupId,i)=>({groupId,observedAtMs:(first-2+100*i)*TURN_MS}))};
}
function data(nations:MultiNation[]):MultiOverview {
    return {generatedAtMs:(last+1)*TURN_MS,firstTurn:first,lastTurn:last,uidWindowStartMs:first*TURN_MS,nations,
        uidGroups:[{groupId:1,globalLatestCount:0,globalWindowCount:18},{groupId:2,globalLatestCount:2,globalWindowCount:2}],
        networkEdges:[],networkReports:[],networkEdgesOmitted:false};
}
describe("broad cached multi patterns",()=>{
    it("decodes inclusive LSB bits and UTC day boundaries",()=>{
        const n=indexOverview(data([profile(1,[0,7,8,11,12,359])])).profiles[0];
        expect(n.activeTurns).toBe(6);expect(n.activeDays).toBe(3);expect(activeAt(n.bits,8)).toBe(true);
        const bins=makeBins(first,last,false);
        expect(bins).toHaveLength(30);expect(binValues(bins,first,i=>Number(activeAt(n.bits,i)),1)[0]).toBe(4/12);
        expect(makeBins(first+5,first+13,false).map(b=>b.to-b.from+1)).toEqual([7,2]);
    });
    it("excludes joint inactivity from overlap",()=>{
        const idx=indexOverview(data([profile(1,[0,12,24,36]),profile(2,[0,12,24,48]),profile(3,[])]));
        expect(compareActivity(idx.profiles[0],idx.profiles[1],first)).toEqual({shared:3,sharedDays:3,similarity:0.6,comparable:true});
        expect(compareActivity(idx.profiles[2],idx.profiles[2],first)).toEqual({shared:0,sharedDays:0,similarity:null,comparable:false});
    });
    it("compares same schedule and avoids sparsely supported ratios",()=>{
        const a=Array.from({length:30},(_,i)=>i*12);
        const sync=indexOverview(data([profile(1,a),profile(2,a),profile(3,a)]));
        expect(sync.cohorts[0].shared).toBe(90);expect(sync.cohorts[0].excess).toBeCloseTo(1);
        const repeated=Array.from({length:15},(_,i)=>i*24);
        const burst=indexOverview(data([profile(1,repeated),profile(2,repeated),profile(3,repeated)]));
        expect(burst.cohorts[0].excess!).toBeGreaterThan(1.8);
        expect(indexOverview(data([profile(1,[0]),profile(2,[0])])).cohorts[0].excess).toBeNull();
    });
    it("collapses identical member sets but preserves global count and missing latest",()=>{
        const idx=indexOverview(data([profile(1,[0]),profile(2,[12],[1,2],null)]));
        expect(networkFamilies(idx.groups).map(f=>f.map(g=>g.id))).toEqual([[2,1]]);
        expect(idx.byGroup.get(1)?.globalWindowCount).toBe(18);expect(idx.byGroup.get(2)?.latestCount).toBe(1);
        expect(sharedGroups(idx.profiles[1],idx)).toEqual([1,2]);
        expect(networkFamilies(indexOverview(data([profile(1,[0])])).groups)).toHaveLength(2);
    });
    it("retains old ban associations even when only one current nation shares the UID, grouping exact repeated prior records",()=>{
        const d=data([profile(1,[0])]);
        const prior={nationId:99,banDateMs:100,lastPreBanObservationMs:80};
        d.uidGroups=[{groupId:1,globalLatestCount:1,globalWindowCount:1,priorMultiBans:[prior]},
            {groupId:2,globalLatestCount:1,globalWindowCount:1,priorMultiBans:[{...prior,lastPreBanObservationMs:90}]}];
        const idx=indexOverview(d);
        expect(sharedGroups(idx.profiles[0],idx)).toEqual([1,2]);
        const family=networkFamilies(idx.groups);
        expect(family).toHaveLength(1);
        expect(familyPriorBans(family[0])).toEqual([{...prior,lastPreBanObservationMs:90,groupIds:[1,2]}]);
        d.uidGroups[1].priorMultiBans=[{...prior,nationId:98}];
        expect(networkFamilies(indexOverview(d).groups)).toHaveLength(2);
        d.uidGroups[0].priorMultiBans=[{...prior,nationId:1}];
        expect(indexOverview(d).groups.map(g=>g.id)).toEqual([2]); // an own ban is not a link
        d.priorMultiBansOmitted=true;
        expect(indexOverview(d).groups).toEqual([]);
    });
    it("pivots from an older ban across distinct selected UID groups without asserting a pair link",()=>{
        const prior={nationId:99,banDateMs:100,lastPreBanObservationMs:80};
        const d=data([profile(1,[0],[1]),profile(2,[12],[2]),profile(99,[0],[1])]);
        d.uidGroups=[{groupId:1,globalLatestCount:2,globalWindowCount:2,priorMultiBans:[prior]},
            {groupId:2,globalLatestCount:1,globalWindowCount:1,priorMultiBans:[prior]}];
        const pivot=priorBanMembers(indexOverview(d),99);
        expect(pivot.members.map(n=>n.nationId)).toEqual([1,2]);
        expect([...pivot.groupIds]).toEqual([1,2]);
        expect(priorBanMembers(indexOverview(d),98).members).toEqual([]);
    });
    it("rejects a mismatched activity window instead of pretending it is empty",()=>{
        const n=profile(1,[0]); n.activityBits="AA==";
        expect(()=>indexOverview(data([n]))).toThrow("Unexpected activity history length");
    });
});