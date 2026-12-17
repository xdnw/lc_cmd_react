/** Offline operation hypotheses; not a production policy or universal campaign value.
 * Each proposal is a legal first action plus an optional, revalidated follow-on.
 * Compare actual transitions against multiple independent response policies. */
import {apply, canDeclare, declarationIndex, decisions, declarations, forceValue, isDeclaration, moves, nation, repairCost, score, sideMetrics, stocksValue, zeroResources, zeroUnits,
 type Decision, type Declaration, type Fighter, type Front, type Move, type World, type Side} from "./world.ts";
import {exchange} from "./policy.ts";
import type {UnitCounts} from "./kernel.ts";

export type Strategy = (w: World) => Decision | null;
export interface Mission { side:Side; protect:number; threat:number }
export interface FollowOn {actor:number; target:number; type:Declaration["type"]; deadline:number}
export interface Operation { name:string; first:Decision|null; follow?:FollowOn }
export type Source = "first"|"follow-declare"|"follow-attack"|"baseline"|"opponent";
export interface TraceEvent {turn:number;side:Side;source:Source;decision:Decision|null; actorScore?:number; targetScore?:number; markedAllyDamage:number}
export interface MissionOutcome {
 allyDefeats:number; allyMaterialDamage:number; allyLoss:UnitCounts;
 allyInfraLost:number; allyStockSpent:number;
 ownCasualtyCost:number; ownNetAssetChange:number; threatForce:UnitCounts;
 threatAttacksOnAlly:number; threatDamageToAlly:number;
}
export interface Rollout {operation:Operation; end:World; trace:TraceEvent[]; outcome:MissionOutcome}
export interface Response {name:string; strategy:Strategy}
const actionLabel=(m:Move)=>m.action.kind+(m.action.groundForce?":"+m.action.groundForce:"");
const sameDecision=(a:Decision|null,b:Decision|null)=>{
 if(!a||!b)return a===b;
 if(isDeclaration(a))return isDeclaration(b)&&a.actor===b.actor&&a.target===b.target&&a.type===b.type;
 return !isDeclaration(b)&&a.war===b.war&&a.actor===b.actor&&a.target===b.target&&
 a.action.kind===b.action.kind&&a.action.groundForce===b.action.groundForce;
};
const attackCost=(w:World,m:Move)=>forceValue(m.outcome.targetLosses,w.prices)+
 repairCost(Math.max(0,Math.max(...nation(w,m.target).cityInfra)-m.outcome.infraDestroyed),Math.max(...nation(w,m.target).cityInfra))
 +m.outcome.loot+m.outcome.moneyDestroyed;
function best<T>(xs:T[],value:(x:T)=>number,min=0):T|null{
 let pick:T|null=null, v=min;
 for(const x of xs){const s=value(x);if(s>v){pick=x;v=s}}
 return pick;
}
/** Direct exchange deliberately cannot see deferred operations, a weak baseline.
 * Explicitly include locally favorable declarations; test their first attack,
 * not a permanent reward for committed slots. */
export const directExchange:Strategy=(w)=>{
 const strike=best(moves(w,w.next),m=>exchange(w,m,"net")/m.outcome.mapCost);
 const strikeRate=strike?exchange(w,strike,"net")/strike.outcome.mapCost:0;
 let declaration:Declaration|null=null,rate=Math.max(0,strikeRate);
 for(const d of declarations(w,w.next)){
  const next=apply(w,d); const id=next.fronts.at(-1)!.id;
  const enemyReply=best(moves(next,next.next).filter(m=>m.war===id),m=>exchange(next,m,"net"));
  const ready=apply(next,enemyReply);
  const attack=best(moves(ready,ready.next).filter(m=>m.war===id),m=>exchange(ready,m,"net"));
  const net=((attack?exchange(ready,attack,"net"):0)-(enemyReply?exchange(next,enemyReply,"net"):0))/6;
  if(net>rate){declaration=d;rate=net}
 }
 return declaration??strike;
};
/** Prioritize actions that actually harm the designated ally; no static flags. */
export function pressAlly(mission:Mission):Strategy {
 return w=>best(moves(w,w.next).filter(m=>m.actor===mission.threat&&m.target===mission.protect),
   m=>attackCost(w,m)/m.outcome.mapCost)??directExchange(w);
}
/** Aggressively defend against favorable enemy exchanges, even when that
 * diverts the threat away from the protected nation. General response, no
 * knowledge of the root operation or the proposed follower. */
export const respondLocally:Strategy=w=>best(moves(w,w.next),
 m=>exchange(w,m,"net")/m.outcome.mapCost)??directExchange(w);
function maxImmediateThreat(w:World,m:Mission){
 return Math.max(0,...moves(w,(1-m.side) as Side)
  .filter(a=>a.actor===m.threat&&a.target===m.protect).map(a=>attackCost(w,a)));
}
function followAttack(w:World,war:number,mission:Mission):Move|null{
 const before=maxImmediateThreat(w,mission);
 const candidates=moves(w,w.next).filter(m=>m.war===war);
 // Rank by actual next legal opposing attack damage change, then immediate
 // exchange. This is only a proposal follower, not global utility.
 let pick:Move|null=null, reduction=0,trade=0;
 for(const m of candidates){
  const change=before-maxImmediateThreat(apply(w,m),mission);
  const e=exchange(w,m,"net");
  if(change>Math.max(0,reduction)||(change===reduction&&e>trade)){
   pick=m;reduction=change;trade=e;
  }
 }
 return pick;
}
/** Legal at execution, not just at proposal generation. Wait for an activity
 * window only until deadline; never force an illegal declaration or attack.
 * Independent baseline remains available if an operation fails to materialize. */
export function continuation(operation:Operation,mission:Mission,baseline:Strategy, mark:(source:Source)=>void=()=>{}):Strategy{
 let first=true, followWar:number|undefined;
 return w=>{
  if(first){first=false;mark("first");return operation.first}
  const f=operation.follow;
  if(f&&followWar===undefined&&w.turn<=f.deadline){
   const actor=nation(w,f.actor),target=nation(w,f.target);
   if(actor.side===w.next&&canDeclare(w,actor,target)){
    const legal:Declaration={kind:"declare",actor:f.actor,target:f.target,type:f.type};
    followWar=Math.max(0,...w.fronts.map(x=>x.id))+1;
    mark("follow-declare");return legal;
   }
  }
  if(followWar!==undefined&&w.fronts.some(x=>x.id===followWar&&x.status==="active")){
   const attack=followAttack(w,followWar,mission);
   if(attack){mark("follow-attack");return attack;}
  }
  mark("baseline");return baseline(w);
 };
}
export interface ProposalBudget {direct:number; linked:number; waitTurns:number}
/** Keep concrete direct choices as well as causally linked hypotheses where
 * the first move changes a prospective follower's range. Range topology is
 * used to propose, never to score. Bounded shortlist, not a full joint search.
 * Build the score index once; unchanged prospective followers query the
 * crossed inverse-range boundaries after each move on the mission threat.
 * Small-world cloning and wide boundary output remain cost limits, not
 * evidence of production scalability.
 */
export function propose(w:World,mission:Mission,budget:ProposalBudget={direct:4,linked:12,waitTurns:3}):Operation[]{
 if(w.next!==mission.side)throw Error("Plan must start on mission side");
 const all=moves(w,w.next).sort((a,b)=>exchange(w,b,"net")/b.outcome.mapCost-exchange(w,a,"net")/a.outcome.mapCost);
 const direct=all.slice(0,budget.direct).map(first=>({name:"direct:"+first.actor+":"+actionLabel(first),first} as Operation));
 const base=directExchange(w);
 if(base&&!direct.some(x=>sameDecision(x.first,base)))direct.push({name:"exchange-first",first:base});
 direct.push({name:"wait",first:null});
 const opened:Operation[]=[],preserved:Operation[]=[],declareFirst:Operation[]=[];
 const threat=nation(w,mission.threat),index=declarationIndex(w);
 const alreadyInWar=new Set(w.fronts.filter(f=>f.status==="active"&&(f.a===threat.id||f.b===threat.id))
  .map(f=>f.a===threat.id?f.b:f.a));
 const prospective=(actor:number,move:Move)=>actor!==move.actor&&!alreadyInWar.has(actor);
 const follow=(actor:number):FollowOn=>({actor,target:threat.id,type:"ORDINARY",deadline:w.turn+budget.waitTurns});
 // A range-losing strike is not necessarily bad. Identify concrete actors
 // it excludes, then compare feasible alternatives retaining/using that
 // contact. Bound this hypothesis family, independently of opened links.
 const threatened=new Map<number,Fighter>();
 const previews=all.filter(m=>m.target===mission.threat).map(m=>{
  const after=apply(w,m),changed=nation(after,m.target);
  const delta=index.rangeDelta(score(threat),score(changed),threat.side);
  for(const a of delta.lost)if(threatened.size<budget.linked&&prospective(a.id,m))threatened.set(a.id,a);
  return {m,changed,delta};
 });
 for(const {m,changed,delta} of previews){
  for(const a of delta.opened){
   if(opened.length>=budget.linked)break;
   if(!prospective(a.id,m))continue;
   opened.push({name:"linked:"+actionLabel(m)+":"+a.id,first:m,follow:follow(a.id)});
  }
  for(const a of threatened.values()){
   if(preserved.length>=budget.linked)break;
   if(!prospective(a.id,m)||score(changed)<score(a)*.75||score(changed)>score(a)*2.5)continue;
   preserved.push({name:"preserve:"+actionLabel(m)+":"+a.id,first:m,follow:follow(a.id)});
  }
 }
 // Include the actual range-losing action as a comparison even if its
 // immediate exchange falls below the direct shortlist; losing contact
 // may be optimal under another force distribution/mission.
 let atRisk=0;
 for(const {m,delta} of previews)if(atRisk<budget.linked&&
   delta.lost.some(a=>prospective(a.id,m))&&!direct.some(d=>sameDecision(d.first,m))){
  direct.push({name:"loss:"+actionLabel(m),first:m});atRisk++;
 }
 for(const a of threatened.values())if(canDeclare(w,a,threat))
  for(const type of ["ORDINARY","ATTRITION","RAID"] as const)
   declareFirst.push({name:"declare-before-loss:"+a.id+":"+type,first:{kind:"declare",actor:a.id,target:threat.id,type}});
 // Retain different enabling/preserving mechanisms instead of filling a
 // shortlist entirely with whichever analogous strike was ranked first.
 const linked:Operation[]=[];
 for(let i=0;linked.length<budget.linked&&(opened[i]||preserved[i]||declareFirst[i]);i++)
  for(const options of [opened,preserved,declareFirst])if(options[i]&&linked.length<budget.linked)linked.push(options[i]);
 // Distinct causal openings before spending the budget on other legal
 // war-role variants. No defaults are assumed optimal.
 const variants:Operation[]=linked.flatMap(op=>op.follow?(["ATTRITION","RAID"] as const).map(type=>({
  ...op,name:op.name+":"+type,follow:{...op.follow!,type}
 })):[]);
 const shortlist=[...linked,...variants].slice(0,budget.linked);
 // Separate a good first action from a good coordinated continuation.
 for(const op of shortlist)if(!direct.some(d=>sameDecision(d.first,op.first)))
  direct.push({name:"ablation:"+op.name,first:op.first});
 return [...direct,...shortlist];
}
function missionOutcome(start:World,end:World,trace:TraceEvent[],mission:Mission):MissionOutcome{
 const a=nation(start,mission.protect),b=nation(end,mission.protect),foe=nation(end,mission.threat);
 const allyLoss=Object.fromEntries(Object.keys(b.loss).map(k=>[k,b.loss[k as keyof UnitCounts]-a.loss[k as keyof UnitCounts]])) as UnitCounts;
 const allyInfraLost=a.cityInfra.reduce((v,x,i)=>v+Math.max(0,x-b.cityInfra[i]),0);
 const allyMaterialDamage=forceValue(allyLoss,end.prices)+a.cityInfra.reduce((v,x,i)=>v+repairCost(b.cityInfra[i],x),0);
 const allyStockSpent=stocksValue(b.spent,end.prices)-stocksValue(a.spent,start.prices);
 const old=sideMetrics(start,mission.side),now=sideMetrics(end,mission.side);
 return {allyDefeats:b.defeats-a.defeats,allyMaterialDamage,allyLoss,allyInfraLost,allyStockSpent,
  ownCasualtyCost:now.casualtyValue-old.casualtyValue,ownNetAssetChange:now.assets-old.assets,
  threatForce:{...foe.units},
  threatAttacksOnAlly:trace.filter(e=>e.decision&&!isDeclaration(e.decision)&&e.decision.actor===mission.threat&&e.decision.target===mission.protect&&e.decision.action.kind!=="FORTIFY").length,
  threatDamageToAlly:trace.reduce((v,t)=>v+t.markedAllyDamage,0)};
}
/** Same calendar horizon for all evaluated operations, re-resolve every move.
 * The model's MOST_LIKELY transition is deterministic, not a risk estimate. */
export function rollout(start:World,operation:Operation,mission:Mission,opponent:Strategy,baseline:Strategy=directExchange):Rollout{
 let w=structuredClone(start),step=0;const trace:TraceEvent[]=[];
 let source:Source="opponent"; const own=continuation(operation,mission,baseline,s=>{source=s});
 while(w.turn<w.endTurn){
  if(++step>20000)throw Error("Non-progress in operation rollout");
  source="opponent";const selected=(w.next===mission.side?own:opponent)(w);
  const m=selected===null?null:decisions(w,w.next).find(d=>sameDecision(d,selected));
  if(m===undefined)throw Error("Policy selected an illegal or stale action");
  const harm=m&&!isDeclaration(m)&&m.actor===mission.threat&&m.target===mission.protect?attackCost(w,m):0;
  trace.push({turn:w.turn,side:w.next,source,decision:m,actorScore:m?score(nation(w,m.actor)):undefined,targetScore:m?score(nation(w,m.target)):undefined,markedAllyDamage:harm});
  w=apply(w,m);
 }
 return {operation,end:w,trace,outcome:missionOutcome(start,w,trace,mission)};
}
/** One explicitly chosen mission preference: avoid defeat, then actual
 * physical ally damage, then own losses. It is not a general war value. */
export const compareMission=(a:MissionOutcome,b:MissionOutcome)=>
 a.allyDefeats-b.allyDefeats||a.allyMaterialDamage-b.allyMaterialDamage||a.ownCasualtyCost-b.ownCasualtyCost;
/** Report non-dominated casualty/mission trade-offs under a single response.
 * Cross-response robustness and acceptable own damage are officer decisions;
 * one convenient decimal weight must not silently decide them. */
export function dominates(a:MissionOutcome,b:MissionOutcome){
 const av=[a.allyDefeats,a.allyMaterialDamage,a.ownCasualtyCost,-a.ownNetAssetChange];
 const bv=[b.allyDefeats,b.allyMaterialDamage,b.ownCasualtyCost,-b.ownNetAssetChange];
 return av.every((v,i)=>v<=bv[i])&&av.some((v,i)=>v<bv[i]);
}
export function compareOperations(w:World,mission:Mission,responses:Response[],proposals=propose(w,mission),baseline:Strategy=directExchange){
 if(!responses.length)throw Error("Compare at least one independently chosen response policy");
 // Return the entire outcome matrix rather than silently aggregate policies.
 return proposals.map(operation=>({operation,results:responses.map(response=>({response:response.name,
  ...rollout(w,operation,mission,response.strategy,baseline)}))}));
}

const force=(soldiers:number,tanks:number,aircraft:number,ships:number):UnitCounts=>({soldiers,tanks,aircraft,ships});
function fighter(id:number,side:Side,u:UnitCounts,baseScore:number):Fighter{
 return {id,side,units:u,baseScore,cityInfra:Array(20).fill(1800),stocks:{money:90e6,gasoline:30000,munitions:30000,steel:10000,aluminum:10000},
  desired:{...u},dailyCap:zeroUnits(),boughtToday:zeroUnits(),loss:zeroUnits(),spent:zeroResources(),bankNet:zeroResources(),wins:0,defeats:0};
}
const activeFront=(id:number,a:number,b:number,aMaps:number,bMaps:number):Front=>({id,a,b,aMaps,bMaps,type:"ATTRITION",aResistance:100,bResistance:100,
 air:null,ground:null,blockade:null,aFortified:false,bFortified:false,expires:80,status:"active"});
export type Follower="strong"|"weak"|"late"|"inactive";
export const protectMission:Mission={side:0,protect:2,threat:4};
/** Matched causal intervention: same opener/threat/fronts, equal current
 * follower score despite differing strength, differing only force/activity.
 * The upper-range crossing is calibrated from paired actual kernel strikes,
 * not fabricated casualty results. */
export function rangeFixture(follower:Follower="strong",crossing=true,turns=24):World{
 const opener=fighter(1,0,force(40000,1000,1600,0),1800);
 const ally=fighter(2,0,force(30000,600,100,0),1400);
 const helper=fighter(3,0,follower==="weak"?force(15000,200,100,0):force(150000,8000,500,0),0);
 const threat=fighter(4,1,force(100000,5500,300,0),3900);
 // Existing war only opener attacks initially; threat can press ally before
 // follower can act. Fixed purchases isolate range and strength in this case.
 const w:World={turn:23,endTurn:23+turns,next:0,passed:false,prices:{money:1,gasoline:3400,munitions:2500,steel:3700,aluminum:3100},
  nations:[opener,ally,helper,threat],fronts:[activeFront(1,1,4,4,0),activeFront(2,4,2,6,0)],
  campaign:{declarations:true,immediateReplacement:false}};
 const root=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_INFRA")!;
 const control=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_MONEY")!;
 const after=score(nation(apply(w,root),4)),other=score(nation(apply(w,control),4));
 helper.baseScore=(crossing?(after+other)/2:after-4)/2.5-score(helper);
 if(follower==="late")helper.inactiveTurns=[23,24];
 if(follower==="inactive")helper.inactiveTurns=Array.from({length:turns},(_,i)=>23+i);
 return w;
}


/** Mirror challenge: the current war expires at the next boundary and the
 * high-score follower is not available until then. More current infra loss
 * can deny the only useful future contact. Initial strike mechanics are
 * identical to the opened-contact fixture; alter the follower score window
 * and calendar availability, not the damage result. */
export function rangeLossFixture(follower:Follower="strong",turns=24):World{
 const w=rangeFixture(follower,true,turns);
 const a=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_INFRA")!;
 const b=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_MONEY")!;
 const min=(score(nation(apply(w,a),4))+score(nation(apply(w,b),4)))/2;
 const helper=nation(w,3);helper.baseScore=(helper.baseScore??0)+min/.75-score(helper);
 if(follower==="strong"||follower==="weak")helper.inactiveTurns=[w.turn];
 nation(w,4).inactiveTurns=[w.turn,w.turn+1];
 w.fronts[0].expires=w.turn+1;
 return w;
}
