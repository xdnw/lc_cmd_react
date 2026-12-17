import {describe,it,expect} from "vitest";
import {createPairActivityContext,preparePairActivity,comparePairActivity} from "./multiPairActivity";

// 1970-01-05 Monday UTC. Each slot is one observed two-hour turn.
const FIRST=48,T=7_200_000;
function input(nationId:number,turns:number[],days=30,createdAtMs?:number){
    const bytes=new Uint8Array(days*12/8);
    for(const t of turns)bytes[t>>>3]|=1<<(t&7);
    return {nationId,activityBits:btoa(String.fromCharCode(...bytes)),createdAtMs};
}
function pair(a:number[],b:number[],createdB?:number,days=30){
    const context=createPairActivityContext(FIRST,days*12);
    return comparePairActivity(preparePairActivity(input(1,a,days),context)!,
        preparePairActivity(input(2,b,days,createdB),context)!,context);
}
describe("common-window, schedule-adjusted pair evidence",()=>{
    it("conditions pair expectation on weekday/weekend playing slots in each UTC week",()=>{
        // Two observations per 5 weekday opportunities per week at slot zero;
        // one shared date in three separate weeks.
        const m=pair([0,12,84,96,168,180],[0,24,84,108,168,192]);
        expect(m.activeA).toBe(6);expect(m.activeB).toBe(6);
        expect(m.shared).toBe(3);expect(m.sharedDays).toBe(3);expect(m.sharedWeeks).toBe(3);
        expect(m.overlap).toBe(1/3);expect(m.coverageA).toBe(.5);expect(m.coverageB).toBe(.5);
        expect(m.expected).toBeCloseTo(2.4);expect(m.excess).toBeCloseTo(.6);expect(m.excessWeeks).toBe(0);
    });
    it("compares only the known common existence window, including a later-created nation",()=>{
        const trailing=[84,96,168,180,252,264];
        const m=pair([0,12,...trailing],[0,12,...trailing],(FIRST+84)*T);
        expect(m.commonFirstTurn).toBe(FIRST+84);
        expect(m.activeA).toBe(6);expect(m.activeB).toBe(6);
        expect(m.daysA).toBe(6);expect(m.daysB).toBe(6);
        expect(m.shared).toBe(6);expect(m.overlap).toBe(1);
        expect(m.expected).toBeCloseTo(2.4);expect(m.excess).toBeCloseTo(3.6);expect(m.excessWeeks).toBe(3);
    });
    it("counts adjacent opposite observations separately from shared turns",()=>{
        const a=Array.from({length:4},(_,w)=>[w*84,w*84+12,w*84+36]).flat();
        const m=pair(a,a.map(t=>t+1));
        expect(m.shared).toBe(0);expect(m.overlap).toBe(0);
        expect(m.adjacent.aToB).toBe(12);expect(m.adjacent.bToA).toBe(0);
        expect(m.adjacent.aToBCoverage).toBe(1);
        expect(m.adjacent.expectedAToB).toBeCloseTo(7.2);
        expect(m.adjacent.excess).toBeCloseTo(4.8);
        expect(m.adjacent.days).toBe(12);expect(m.adjacent.weeks).toBe(4);expect(m.adjacent.excessWeeks).toBe(4);
    });
    it("does not treat sustained overlapping observations as alternating transitions",()=>{
        const a=[1,2,3,4,5,6,13,14,15,16,17,18],b=a.map(t=>t+1);
        const m=pair(a,b);
        expect(m.shared).toBe(10);
        expect(m.adjacent.total).toBe(0);
    });
    it("does not fabricate an adjacent transition across a creation boundary or outside the window",()=>{
        const m=pair([11,359],[12,0],(FIRST+12)*T);
        expect(m.commonFirstTurn).toBe(FIRST+12);
        expect(m.adjacent.aToB).toBe(0);
        expect(m.adjacent.bToA).toBe(0);
        expect(m.comparable).toBe(false);
    });
    it("represents absent observations and empty common windows as unavailable ratios",()=>{
        const m=pair([],[],(FIRST+360)*T);
        expect(m.overlap).toBeNull();expect(m.coverageA).toBeNull();expect(m.coverageB).toBeNull();
        expect(m.activeA).toBe(0);expect(m.activeB).toBe(0);expect(m.comparable).toBe(false);
    });
});
