import { describe, it, expect } from "vitest";
import { ACTIVITY_MATCH_LIMITS, findActivityMatches, type ActivityMatchProfile } from "./multiActivityMatches";

const FIRST=48,T=7_200_000;
const profile=(nationId:number,turns:readonly number[],windowDays=30,createdAtMs?:number):ActivityMatchProfile=>{
    const bytes=new Uint8Array(windowDays*12/8);
    for(const turn of turns)bytes[turn>>>3]|=1<<(turn&7);
    return {nationId,activityBits:btoa(String.fromCharCode(...bytes)),createdAtMs,
        activeDays:new Set(turns.map(t=>Math.floor(t/12))).size,activeTurns:new Set(turns).size};
};
// An irregular shared weekly routine: three of five weekday opportunities.
const repeated=(weeks=4,start=0)=>Array.from({length:weeks},(_,w)=>[start+w*84,start+w*84+12,start+w*84+36]).flat();
const randomStream=(seed:number)=>()=> (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296;

describe("bounded activity pattern discovery",()=>{
    it("compresses identical histories, rejects both-quiet, low-support and exact deterministic routines",()=>{
        const turns=repeated(),low=[0,12,24],routine=Array.from({length:30},(_,d)=>d*12);
        const input=[profile(8,turns),profile(3,turns),profile(6,turns),profile(9,[]),profile(10,[]),
            profile(11,low),profile(12,low),profile(13,routine),profile(14,routine)];
        const result=findActivityMatches(input,FIRST);
        expect(result.eligible).toBe(3);
        expect(result.distinctProfiles).toBe(1);expect(result.baselineLimited).toBe(2);
        expect(result.checkedCandidates).toBe(0);
        expect(result.groups).toMatchObject([{kind:"coactivity",anchorId:3,memberIds:[3,6,8],minOverlap:1,minSharedDays:12,minExcessWeeks:4}]);
        expect(result.groups[0].minExcess).toBeCloseTo(4.8);
        expect(findActivityMatches([...input].reverse(),FIRST)).toEqual(result);
    });

    it("finds a quieter nation's contained activity despite low whole-window Jaccard",()=>{
        const b=repeated(),a=[...b,...Array.from({length:30},(_,d)=>[d*12+5,d*12+6]).flat()];
        const result=findActivityMatches([profile(101,a),profile(202,b)],FIRST);
        expect(result.checkedCandidates).toBe(1);
        expect(result.groups).toMatchObject([{kind:"coactivity",anchorId:101,memberIds:[101,202],
            minOverlap:12/72,minCoverage:1,minSharedDays:12,minExcessWeeks:4}]);
    });

    it("keeps weak directional overlap and expected routine containment out of automatic matches",()=>{
        const quiet=repeated();
        const extra=Array.from({length:30},(_,d)=>[d*12+5,d*12+6]).flat();
        const partial=[...quiet.filter((_,i)=>i!==0&&i!==3),...extra]; // 10/12 directional coverage
        expect(findActivityMatches([profile(1,quiet),profile(2,partial)],FIRST).groups).toEqual([]);
        const routine=[...quiet,...extra,...Array.from({length:4},(_,w)=>w*84+24)];
        expect(findActivityMatches([profile(1,quiet),profile(2,routine)],FIRST).groups).toEqual([]);
    });

    it("compares related nations founded during the period only on their common existence window",()=>{
        const tail=repeated(3,84);
        const a=[...repeated(1),...tail], b=tail;
        const result=findActivityMatches([profile(1,a),profile(2,b,30,(FIRST+84)*T)],FIRST);
        expect(result.groups).toMatchObject([{kind:"coactivity",memberIds:[1,2],minOverlap:1,minCoverage:1,minSharedDays:9,minExcessWeeks:3}]);
    });

    it("distinguishes observations on different dates despite the same recurring schedule",()=>{
        const a=repeated(2),b=repeated(2,168);
        expect(findActivityMatches([profile(1,a),profile(2,b)],FIRST).groups).toEqual([]);
    });

    it("discovers repeated adjacent opposite observations with zero same-turn overlap",()=>{
        const a=repeated(),b=a.map(t=>t+1);
        const result=findActivityMatches([profile(1,a),profile(2,b)],FIRST);
        expect(result.groups).toMatchObject([{kind:"adjacent",memberIds:[1,2],minOverlap:0,minAdjacent:12,minAdjacentDays:12,minExcessWeeks:4,minAdjacentCoverage:1}]);
    });

    it("does not mistake a single scheduled burst shared by independently active nations for recurring synchrony",()=>{
        const random=randomStream(222);
        const input=Array.from({length:50},(_,i)=>profile(i+1,Array.from({length:360},(_,t)=>t)
            .filter(t=>random()<(t>=84&&t<168?.94:.005))));
        const result=findActivityMatches(input,FIRST);
        expect(result.checkedCandidates).toBeGreaterThan(0);expect(result.groups).toEqual([]);
    });

    it("does not attach members by transitive chaining",()=>{
        // A-B and B-C share repeated subsets; A-C has no common observations.
        const a=Array.from({length:4},(_,w)=>[w*84,w*84+12,w*84+36]).flat();
        const c=a.map(t=>t+4),b=[...a,...c];
        const result=findActivityMatches([profile(1,a),profile(2,b),profile(3,c)],FIRST);
        expect(result.groups.some(g=>g.anchorId===2&&g.memberIds.length===3)).toBe(true);
        expect(result.groups.some(g=>g.anchorId===1&&g.memberIds.includes(3))).toBe(false);
        expect(result.groups.some(g=>g.anchorId===3&&g.memberIds.includes(1))).toBe(false);
        expect(new Set(result.groups.map(g=>g.memberIds.join(","))).size).toBe(result.groups.length);
    });

    it("skips crowded candidate buckets but retrieves asymmetric and adjacent candidates in broad scope",()=>{
        const common=repeated(),other=Array.from({length:360},(_,i)=>i).filter(t=>!common.includes(t));
        const crowd=other.slice(0,250).map((turn,i)=>profile(i+1,[...common,turn]));
        const adj=repeated().map(t=>t+3),quiet=repeated().map(t=>t+7);
        // A separate adjacent pair and a small shared subset of a dense profile
        // live outside the crowded high-similarity bucket.
        crowd.push(profile(501,adj),profile(502,adj.map(t=>t+1)),profile(503,quiet),
            profile(504,[...quiet,...Array.from({length:30},(_,d)=>[d*12+8,d*12+10]).flat()]));
        const result=findActivityMatches(crowd,FIRST);
        expect(result.distinctProfiles).toBe(254);expect(result.skippedBuckets).toBeGreaterThan(0);
        expect(result.checkedCandidates).toBeLessThan(254*253/2);
        expect(result.checkedCandidates).toBeLessThanOrEqual(ACTIVITY_MATCH_LIMITS.candidates);
        expect(result.groups.some(g=>g.kind==="adjacent"&&g.memberIds.includes(501)&&g.memberIds.includes(502))).toBe(true);
        expect(result.groups.some(g=>g.kind==="coactivity"&&g.memberIds.includes(503)&&g.memberIds.includes(504))).toBe(true);
    });

    it("caps group output and retains exact duplicate group total",()=>{
        const input=Array.from({length:510},(_,i)=>{
            // Distinct slots on two weekdays, in two separate UTC weeks.
            const s0=i%12,s1=(s0+1+Math.floor(i/12)%11)%12,s2=Math.floor(i/132)%12,s3=(s2+1)%12;
            const turns=[s0,12+s1,84+s2,96+s3];
            return [profile(i*2+1,turns),profile(i*2+2,turns)];
        }).flat();
        const result=findActivityMatches(input,FIRST);
        expect(result.totalGroups).toBe(510);expect(result.groups).toHaveLength(ACTIVITY_MATCH_LIMITS.groups);
        expect(result.truncatedGroups).toBe(10);
        expect(result.groups.every(g=>g.kind==="coactivity"&&g.memberIds.length===2&&g.minOverlap===1)).toBe(true);
    });

    it("does not treat heavily active independent histories as unusual shared timing",()=>{
        const random=randomStream(42);
        const input=Array.from({length:300},(_,i)=>profile(i+1,Array.from({length:1080},(_,t)=>t).filter(()=>random()<.8),90));
        const result=findActivityMatches(input,FIRST);
        expect(result.checkedCandidates).toBeGreaterThan(0);
        expect(result.groups).toEqual([]);
    });

    it("handles 90-day end bits and distinct creation opportunities without collapsing malformed histories",()=>{
        const a=[...repeated(12),1079];
        const m=findActivityMatches([profile(4,a,90),profile(5,a,90)],FIRST);
        expect(m.groups).toMatchObject([{kind:"coactivity",memberIds:[4,5],minOverlap:1,minSharedDays:37}]);
        const result=findActivityMatches([profile(1,repeated()),profile(2,repeated(),90),
            {...profile(3,[]),activityBits:""},{...profile(4,[]),activityBits:"!".repeat(60)}],FIRST);
        expect(result.eligible).toBe(1);expect(result.invalidProfiles).toBe(3);expect(result.groups).toEqual([]);
    });
});
