const rules = {
 warRangeMin:.75,warRangeMax:2.5,defensiveSlotCap:3,baseOffensiveSlotCap:5,sameOpponentLockoutTurns:12,
 researchMaxLevel:20,bitsPerResearchSlot:5,mmrUnitOrdinals:[0,1,2,3],mmrMaxByUnitOrdinal:[5,5,5,3,0,0,0,0,0],
 capacityPerBuildingByUnitOrdinal:[3000,250,15,5,0,0,0,0,0],dailyBuyPerBuildingByUnitOrdinal:[1000,50,3,1,0,0,0,0,0],
 capacityResearchOrdinalByUnitOrdinal:Array(9).fill(-1),capacityResearchBonusByUnitOrdinal:Array(9).fill(0),
 dailyBuyResearchOrdinalByUnitOrdinal:Array(9).fill(-1),dailyBuyResearchBonusByUnitOrdinal:Array(9).fill(0),
 propagandaAffectsDailyBuyByUnitOrdinal:Array(9).fill(false),militaryProjectOrdinals:[],
 propagandaProjectOrdinal:-1,missileLaunchPadProjectOrdinal:-1,spaceProgramProjectOrdinal:-1,nuclearResearchProjectOrdinal:-1,nuclearLaunchProjectOrdinal:-1,intelligenceAgencyProjectOrdinal:-1,spySatelliteProjectOrdinal:-1,
 propagandaDailyBuyMultiplier:1.1,missileLaunchPadDailyBuy:2,spaceProgramDailyBuy:3,nuclearResearchDailyBuy:1,nuclearLaunchDailyBuy:1,spyBaseDailyBuy:2,spyIntelligenceAgencyDailyBuyBonus:1,spySatelliteDailyBuyBonus:1,spyBaseUnitCap:50,spyIntelligenceAgencyUnitCap:60,
 researchScoreByOrdinal:[],projectScore:20,unitScoreByOrdinal:[.0004,.025,.3,1,0,5,15,0,.025],unitScoreCappedAt50ByOrdinal:[false,false,false,false,false,true,true,false,false],unitBaseCostByOrdinal:[5,60,4000,50000,1,150000,1750000,50000,0],
};
const size=180;
const nationIds=Array.from({length:2*size},(_,i)=>i<size?10000+i:20000+i-size);
const names=nationIds.map((_,i)=>i<size?`North ${String(i+1).padStart(3,'0')}`:`South ${String(i-size+1).padStart(3,'0')}`);
const scalar:number[]=[], units:number[]=[], bits:number[]=[];
for(let i=0;i<nationIds.length;i++){
 const side=i<size?0:1, j=i%size;
 const cities=j===0?26:24-(j%5), infra=(1800+(j%4)*100)*100;
 const caps=[cities*15000,cities*1250,cities*75,cities*15,0,0,0,50,0];
 const count=caps.map((cap,k)=>Math.floor(cap*(k===2?(.95-(j%4)*.15):(.8-(j%3)*.15))));
 scalar.push(side,cities,infra,side===1&&j===2?5:0,side===1&&j===3?10:0,j*10,9000-j*20,8000,8500,side===0&&j===0?1:5,3,5,0,side===1&&j===1?1:2,j%24,0,0);
 units.push(...count,...caps,...Array(9).fill(0));bits.push(0,0,0);
}
const original = Array.from({length:140},(_,j)=>({declarerNationId:nationIds[j],targetNationId:nationIds[size+j],warTypeOrdinal:1}));
const idx=(id:number)=>nationIds.indexOf(id);
const initialCombat=6|(6<<4)|(100<<8)|(100<<15);
const objective={scoreMean:0,scoreP10:0,scoreP50:0,scoreP90:0,sampleCount:1};
type Opening = {declarerNationId: number; targetNationId: number; warTypeOrdinal: number};
type Request = {attackers: string; defenders: string; runAssignment: boolean; captureTrace: boolean; plannedWars: Opening[]; excludedOpeningPairs: number[]; horizonTurns: number};
function plan(request: Request) {
 const preview = !request.runAssignment && !request.captureTrace;
 const expectedAttackers = preview ? "aa:401" : nationIds.slice(0,size).join(",");
 const expectedDefenders = preview ? "aa:402" : nationIds.slice(size).join(",");
 if (request.attackers !== expectedAttackers || request.defenders !== expectedDefenders) throw new Error("Blitz opening fixture supports aa:401 vs aa:402 and the frozen corresponding nation IDs only.");


 const isSim=!request.runAssignment&&request.captureTrace;
 const key = (war: Opening) => `${war.declarerNationId}:${war.targetNationId}:${war.warTypeOrdinal}`;
 const initial = original.filter(w=>w.targetNationId!==20002&&w.targetNationId!==20003);
 const fixed: Opening[] = [
   {declarerNationId:10000,targetNationId:20001,warTypeOrdinal:0},
   {declarerNationId:10060,targetNationId:20009,warTypeOrdinal:1},
   {declarerNationId:10060,targetNationId:20010,warTypeOrdinal:1},
   {declarerNationId:10120,targetNationId:20060,warTypeOrdinal:1},
 ];
 const edited = initial.filter(w=>w.targetNationId!==20000).concat(fixed);
 const same = (a:Opening[],b:Opening[]) => a.length===b.length&&a.map(key).sort().join(",")===b.map(key).sort().join(",");
 if (isSim && !same(request.plannedWars, edited)) throw new Error("Exact simulation did not receive the edited opening.");
 let assignments: Opening[] = [];
 if (request.runAssignment) {
   if (!request.plannedWars.length && !request.excludedOpeningPairs.length) assignments = initial;
   else if (same(request.plannedWars,fixed) && request.excludedOpeningPairs.length===2 && request.excludedOpeningPairs[0]===10000 && request.excludedOpeningPairs[1]===20000) assignments = edited;
   else throw new Error("Reoptimization did not receive the expected pinned replacements and excluded old opening.");
 } else if (isSim) assignments = request.plannedWars;
 const pairs=assignments.flatMap(w=>[idx(w.declarerNationId),idx(w.targetNationId)]);
 const lanes=assignments.flatMap(w=>[w.warTypeOrdinal,request.runAssignment?1:0,-1]);
 const trace=isSim?{
  startTurn:120,turnMetaLanes:Array(12).fill(0),
  changedNationIndexes:[],changedNationMasks:[],changedNationLanes:[],changedWarIndexes:[],changedWarMasks:[],changedWarLanes:[],
  declaredWarPairs:pairs,declaredWarLanes:assignments.flatMap(w=>[120,initialCombat,w.warTypeOrdinal]),
  concludedWarLanes:[],summaryScalarLanes:[],summaryWarTypeCounts:[],summaryAttackOutcomeCounts:[],summaryUnitLossCounts:[],summaryInfraLossCents:[],
  eventTurnOffsets:[0,assignments.length*2],eventLanes:assignments.flatMap((_,i)=>[0,i]),
 }:null;
 return {currentTurn:120,horizonTurns:request.horizonTurns,plannerNationCount:2*size,allianceIds:[401,402],allianceNames:['Northfront','Southfront'],
  participantIds:nationIds,participantNames:names,participantAllianceIndexes:nationIds.map((_,i)=>i<size?0:1),
  plannerScalarLanes:scalar,plannerBitLanes:bits,plannerUnitLanes:units,existingWarPairs:[],existingWarLanes:[],pairLockoutPairs:[],pairLockoutLanes:[],
  assignmentPairs:pairs,assignmentLanes:lanes,warningLanes:[],diagnosticLanes:[],objective:request.runAssignment||isSim?objective:null,trace};
}

/** Fixed fixture for the direct opening editor walkthrough, not a simulator. */
export function blitzOpeningFixture(name: string, args: Record<string, string | string[]>): unknown | undefined {
 if (process.env.LC_LAB_BLITZ_OPENING !== "1") return undefined;
 if (name === "blitzrules") return rules;
 if (name === "blitzplan") {
   if (typeof args.request !== "string") throw new Error("Blitz opening fixture expects a single request.");
   return plan(JSON.parse(args.request) as Request);
 }
 return undefined;
}
