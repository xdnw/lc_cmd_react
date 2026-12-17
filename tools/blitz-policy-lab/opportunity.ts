/** Candidate discovery for an observed contact, not a strategy or objective.
 * Reuse prepareOpportunity for all actors sharing a snapshot. Range legality
 * comes from the directional index; attack & purchase previews reuse the
 * authoritative workshop transitions. No cloned full-world rollouts here. */
import {resolveIntent,strike,type Intent} from "./contact-scheduler.ts";
import {groundStrength,enumerateActions,attackTemplates,inspectAttack,type AttackFailure,type Outcome} from "./kernel.ts";
import {activeFor,advanceCalendar,buyable,canAct,canDeclare,declarationIndex,mobilize,moves,nation,score,slots,units,view,resolveMove,
 type Fighter,type Front,type Move,type Unit,type World} from "./world.ts";

export interface OpportunityOptions {targets?:number; attacks?:number; focusTargets?:ReadonlySet<number>}
export interface OpportunityResult {
 intents:Intent[];
 /** Exact actor-local legal attack previews already computed for retrieval. */
 attackMoves:Move[];
 diagnostics:{legalTargets:number;attackPreviews:number;selectedTargets:number;buyVariants:number}
}
type Scored = {n:Fighter;score:number};
const limit=(n:number|undefined,fallback:number)=>Number.isFinite(n)?Math.max(0,Math.floor(n!)):fallback;
function chooseBy<T>(xs:readonly T[],f:(x:T)=>number,where:(x:T)=>boolean=()=>true):T|undefined{
 let best:T|undefined, value=-Infinity;
 for(const x of xs)if(where(x)){
  const v=f(x);if(v>value){best=x;value=v}
 }
 return best;
}
function lowerBound(xs:readonly Scored[],pred:(x:Scored)=>boolean){
 let lo=0,hi=xs.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(pred(xs[mid]))hi=mid;else lo=mid+1}
 return lo;
}
function uniquePush<T>(out:T[],x:T|undefined,cap:number){
 if(x!==undefined&&out.length<cap&&!out.includes(x))out.push(x);
}

/** Build once per observed snapshot O(N log N + W).
 * Each contact inspects its exact legal range slice (including the existing
 * index's roster-order sort), actor-incident legal attack variants, and only
 * raw score endpoints crossed by possible buys. Combat previews are local;
 * evaluating resulting campaign outcomes belongs to the caller. No claim of
 * sublinear enumeration where the range itself is dense. */
export function prepareOpportunity(w:World){
 const byId=new Map(w.nations.map(n=>[n.id,n]));
 const index=declarationIndex(w);
 const scored:[Scored[],Scored[]]=[[],[]];
 const scoreById=new Map<number,number>();
 const incident=new Map<number,Front[]>();
 const eligibilityIncident=new Map<number,Front[]>();
 for(const n of w.nations){
  incident.set(n.id,[]);eligibilityIncident.set(n.id,[]);
  const ns=score(n);scoreById.set(n.id,ns);
  if(n.baseScore!==undefined)scored[n.side].push({n,score:ns});
 }
 for(const xs of scored)xs.sort((a,b)=>a.score-b.score||a.n.id-b.n.id);
 for(const f of w.fronts){
  if(f.status==="active"){incident.get(f.a)?.push(f);incident.get(f.b)?.push(f)}
  if(f.status==="active"||(f.endedAt??-Infinity)+12>w.turn){
   eligibilityIncident.get(f.a)?.push(f);eligibilityIncident.get(f.b)?.push(f);
  }
 }
 // canDeclare reads only the two nation states, their active slot counts,
 // pair occupancy/lockout and the calendar. Retain those in the local
 // preview so a crossed range endpoint does not trigger a global war scan.
 function canDeclareAfterBuy(a:Fighter,d:Fighter){
  const fronts=[...new Set([...(eligibilityIncident.get(a.id)??[]),...(eligibilityIncident.get(d.id)??[])])];
  return canDeclare({...w,nations:[a,d],fronts},a,d);
 }
 const knownScore=(n:Fighter)=>scoreById.get(n.id)!;
 // Attack generation only reads current actor + the states of active
 // opponents. Retain all active incident fronts (shared flags already
 // reconciled by the world), no global per-candidate combat generation.
 function localState(a:Fighter):World {
  const fronts=incident.get(a.id)??[];
  return {...w,next:a.side,fronts,nations:[a,...new Set(fronts.map(f=>byId.get(f.a===a.id?f.b:f.a)!))]};
 }
 function targets(a:Fighter,legal:Fighter[],cap:number,focus?:ReadonlySet<number>){
  const out:Fighter[]=[];
  if(!cap)return out;
  // Existing allied pressure is a distinct opportunity, not a reward.
  // Vulnerability in one military lane does not imply vulnerability in another.
  const ratios=[
   (d:Fighter)=>groundStrength(a.units)/Math.max(1,groundStrength(d.units)),
   (d:Fighter)=>a.units.aircraft/Math.max(1,d.units.aircraft),
   (d:Fighter)=>a.units.ships/Math.max(1,d.units.ships)
  ];
  const active=(d:Fighter)=>incident.get(d.id)??[];
  const pressure=(d:Fighter)=>Math.max(0,...active(d).map(f=>{
   const ally=view(f,f.a===d.id?f.b:f.a);
   // An existing ally with little resistance represents an imminent
   // coordination opportunity, not a goal for every declaration.
   return 100-ally.actorResistance;
  }));
  const lanes:(()=>Fighter|undefined)[]=[
   ()=>chooseBy(legal,d=>pressure(d)+active(d).length,d=>active(d).length>0),
   ()=>chooseBy(legal,ratios[0],()=>groundStrength(a.units)>0),
   ()=>chooseBy(legal,ratios[1],()=>a.units.aircraft>0),
   ()=>chooseBy(legal,ratios[2],()=>a.units.ships>0),
   ()=>chooseBy(legal,d=>-knownScore(d)),
   ()=>chooseBy(legal,d=>knownScore(d)),
   ()=>chooseBy(legal,d=>-Math.abs(knownScore(d)-knownScore(a)))
  ];
  // One representative per opportunity category; avoid duplicate picks
  // and fill from distributed range samples (not just roster prefix).
  // Mission targets are real legal candidates, not additional slots or a
  // deployment claim. Keep a general representative too when possible.
  if(focus?.size){
   const focused=legal.filter(d=>focus.has(d.id));
   for(const ratio of ratios)uniquePush(out,chooseBy(focused,ratio),Math.max(1,Math.ceil(cap/2)));
   for(const d of focused)uniquePush(out,d,Math.max(1,Math.ceil(cap/2)));
  }
  for(const lane of lanes)uniquePush(out,lane(),cap);
  if(out.length<cap){
   const spread=legal;
   for(let i=0;i<Math.min(cap,spread.length);i++)
    uniquePush(out,spread[Math.round(i*(spread.length-1)/Math.max(1,cap-1))],cap);
   for(const n of spread)uniquePush(out,n,cap);
  }
  return out;
 }
 function attacks(local:World,a:Fighter,all:Move[],cap:number){
  const out:Move[]=[];
  if(!cap)return out;
  // Different effects, not one scalar reward. Select representative
  // available variants, then preserve different front/force participation.
  const vs=(m:Move)=>view(local.fronts.find(f=>f.id===m.war)!,a.id);
  const lanes:Array<[f:(m:Move)=>number,where?:(m:Move)=>boolean]>=[
   [m=>100-vs(m).actorResistance,m=>m.action.kind==="FORTIFY"],
   [m=>m.outcome.odds[3],m=>m.outcome.targetResistanceLost>=vs(m).targetResistance],
   ...units.map(u=>[(m:Move)=>m.outcome.targetLosses[u],(m:Move)=>m.outcome.targetLosses[u]>0] as [((m:Move)=>number),((m:Move)=>boolean)]),
   [m=>m.outcome.odds[3],m=>m.outcome.controlDelta.airControl!==undefined],
   [m=>m.outcome.odds[3],m=>m.outcome.controlDelta.groundControl!==undefined],
   [m=>m.outcome.odds[3],m=>m.outcome.controlDelta.blockade!==undefined],
   [m=>m.outcome.infraDestroyed,m=>m.outcome.infraDestroyed>0],
   [m=>m.outcome.loot+m.outcome.moneyDestroyed,m=>m.outcome.loot+m.outcome.moneyDestroyed>0]
  ];
  // Give each active war one non-fortification representative when
  // possible, before exhausting one war's action variants.
  for(const f of local.fronts)uniquePush(out,chooseBy(all,m=>m.outcome.odds[3],m=>m.war===f.id&&m.action.kind!=="FORTIFY"),cap);
  for(const [f,p] of lanes)uniquePush(out,chooseBy(all,f,p),cap);
  // Distinct attack forms, including all legal infantry/tank alternatives.
  const kinds=new Set(all.map(m=>m.action.kind+":"+m.action.groundForce));
  for(const k of kinds)uniquePush(out,chooseBy(all,m=>m.outcome.odds[3],m=>m.action.kind+":"+m.action.groundForce===k),cap);
  for(const m of all)uniquePush(out,m,cap);
  return out;
 }
 function purchases(a:Fighter,local:World,legal:Fighter[],all:Move[]):Intent[]{
  const out:Intent[]=[];
  const seen=new Set<string>();
  const add=(u:Unit,quantity:number)=>{
   if(quantity<1||seen.has(u+":"+quantity))return;
   seen.add(u+":"+quantity);out.push({kind:"buy",actor:a.id,unit:u,quantity})
  };
  const ownScore=knownScore(a);
  const enemies=scored[a.side===0?1:0];
  const minLegal=chooseBy(legal,d=>-knownScore(d));
  const originalActions=new Set(all.map(m=>m.war+":"+m.action.kind+":"+m.action.groundForce));
  const participants=(u:Unit)=>u==="aircraft"?"AIRSTRIKE":u==="ships"?"NAVAL":"GROUND";
  // The kernel currently requires >=50 soldiers, >=3 planes, >=1 ship.
  // This only chooses a probe point; the actual enumeration decides legality.
  const participationMin:Record<Unit,number>={soldiers:50,tanks:1,aircraft:3,ships:1};
  for(const u of units){
   const max=Math.floor(buyable(a,u,local,Infinity,a.capacity?.[u]??a.desired[u]));
   if(max<=0)continue;
   add(u,max);
   // Probe the minimum viable force, and the largest purchase that
   // does not make participation unaffordable in an active front.
   const threshold=Math.max(1,participationMin[u]-a.units[u]);
   if(threshold<=max){
    const applicable=(q:number)=>{
     const hypothetical={...a,units:{...a.units,[u]:a.units[u]+q}};
     return local.fronts.some(f=>{
      const target=byId.get(f.a===a.id?f.b:f.a)!;
      return enumerateActions(hypothetical,target,view(f,a.id))
       .some(m=>m.kind.startsWith(participants(u))&&(u!=="tanks"||m.groundForce==="FULL"));
     });
    };
    if(a.units[u]<participationMin[u]){
     const small=mobilize(local,a.id,u,threshold);
     const smallActor=nation(small,a.id);
     const removesUnitBlock=local.fronts.some(f=>attackTemplates().some(action=>{
      const failures=inspectAttack(a,view(f,a.id),action);
      return failures.some(f=>f.constraint==="units"&&f.lane===u)&&
       !inspectAttack(smallActor,view(f,a.id),action).some(f=>f.constraint==="units"&&f.lane===u);
     }));
     // A min buy can be useful with another predicate still blocked (e.g.
     // only 3 MAP now). Do not suppress it just because the consumer needs
     // a subsequent calendar or funding transition. Actual replay rechecks.
     if(removesUnitBlock||moves(small,a.side,a.id).some(m=>!originalActions.has(m.war+":"+m.action.kind+":"+m.action.groundForce))||
       (!local.fronts.length&&w.campaign?.declarations))add(u,threshold);
    }
    if(applicable(threshold)&&!applicable(max)){
     let lo=threshold,hi=max;
     while(lo+1<hi){const mid=(lo+hi)>>>1;if(applicable(mid))lo=mid;else hi=mid}
     add(u,lo);
    }
   }
   if(!w.campaign?.declarations||a.baseScore===undefined||slots(local,a.id).off>=(a.maxOff??5))continue;
   const at=(q:number)=>({...a,units:{...a.units,[u]:a.units[u]+q}});
   const maxScore=score(at(max));
   function firstQuantity(pred:(q:number)=>boolean){
    let lo=0,hi=max+1;
    while(lo<hi){const mid=(lo+hi)>>>1;if(pred(mid))hi=mid;else lo=mid+1}
    return lo;
   }
   // Preserve the first real current declaration edge that would be lost
   // by maximizing the purchase. It is an alternative, not a restriction.
   if(minLegal&&knownScore(minLegal)<maxScore*.75)
    add(u,firstQuantity(q=>knownScore(minLegal)<score(at(q))*.75)-1);
   // A purchase can bring the actor into range of a stronger target. Scan
   // only the newly crossed score endpoints, and check actual legality at
   // the first qualifying breakpoint. Never present a phantom declaration.
   const lo=lowerBound(enemies,d=>d.score>ownScore*2.5),
    hi=lowerBound(enemies,d=>d.score>maxScore*2.5);
   for(let i=lo;i<hi;i++){
    const d=enemies[i];
    const q=firstQuantity(q=>d.score<=score(at(q))*2.5);
    if(q<=max&&canDeclareAfterBuy(at(q),d.n)){add(u,q);break}
   }
  }
  return out;
 }
 return {propose(actor:number,options:OpportunityOptions={}):OpportunityResult{
  const a=byId.get(actor);
  if(!a)throw Error("Unknown nation "+actor);
  const wait:Intent={kind:"wait",actor};
  if(w.turn>=w.endTurn||!canAct(w,actor))return {intents:[wait],attackMoves:[],diagnostics:{legalTargets:0,attackPreviews:0,selectedTargets:0,buyVariants:0}};
  const local=localState(a);
  const all=moves(local,a.side,actor);
  const legal=index.targets(actor);
  const selected=targets(a,legal,limit(options.targets,8),options.focusTargets);
  const buys=purchases(a,local,legal,all);
  const strikes=attacks(local,a,all,limit(options.attacks,18)).map(strike);
  const declarations:Intent[]=selected.flatMap(d=>(["ORDINARY","ATTRITION","RAID"] as const).map(type=>({kind:"declare",actor,target:d.id,type})));
  return {intents:[wait,...strikes,...declarations,...buys],attackMoves:all,diagnostics:{legalTargets:legal.length,attackPreviews:all.length,selectedTargets:selected.length,buyVariants:buys.length}};
 }};
}
/** Convenient single contact path; use prepared snapshot for multiple actors. */
export function proposeIntents(w:World,actor:number,options?:OpportunityOptions):Intent[]{
 return prepareOpportunity(w).propose(actor,options).intents;
}


export interface BlockedStrike {intent:Extract<Intent,{kind:"attack"}>;failures:AttackFailure[]}
/** Actual role MAP/force/stock failures from the shared combat law. No
 * fictitious combat preview for an unaffordable action. */
export function blockedStrikes(w:World,actor:number):BlockedStrike[]{
 if(w.turn>=w.endTurn||!canAct(w,actor))return [];
 const n=nation(w,actor),out:BlockedStrike[]=[];
 for(const f of activeFor(w,actor))for(const action of attackTemplates()){
  const failures=inspectAttack(n,view(f,actor),action);
  if(failures.length)out.push({intent:{kind:"attack",actor,war:f.id,action},failures});
 }
 return out;
}
export interface CompetingStrike {spend:Intent;consumer:Intent;failures:AttackFailure[]}
/** One-boundary forward retrieval: identify a concrete later legal
 * strike in the wait trajectory that is blocked by a competing current
 * action (notably shared inventory across separate role MAP pools).
 * Bounded representatives; no implied preference for the later strike.
 * All probes use actual reserve/calendar laws and no opponent contacts. */
export function competingNextTurnStrikes(w:World,actor:number,limit=12):CompetingStrike[]{
 if(!Number.isSafeInteger(limit)||limit<1)throw Error("Invalid conflict investigation limit");
 if(!canAct(w,actor)||w.turn+1>=w.endTurn)return [];
 const afterWait=advanceCalendar(w),waiting=nation(afterWait,actor);
 const blocked=new Set(blockedStrikes(w,actor).map(x=>JSON.stringify(x.intent)));
 const consumers:Extract<Intent,{kind:"attack"}>[]=[];
 const distinct=new Set<string>();
 for(const m of moves(afterWait,waiting.side,actor)){
  const i=strike(m) as Extract<Intent,{kind:"attack"}>;
  const lane=i.action.kind.startsWith("AIRSTRIKE")?"air":i.action.kind.startsWith("NAVAL")?"navy":i.action.kind;
  const key=i.war+":"+lane+":"+i.action.groundForce;
  if(blocked.has(JSON.stringify(i))&&!distinct.has(key)){distinct.add(key);consumers.push(i);}
  if(consumers.length>=limit)break;
 }
 if(!consumers.length)return [];
 const roots=prepareOpportunity(w).propose(actor,{targets:0,attacks:limit}).intents.filter(i=>i.kind==="attack"||i.kind==="buy").slice(0,limit);
 const result:CompetingStrike[]=[];
 for(const spend of roots){
  const r=resolveIntent(w,spend);if(r.status!=="executed")continue;
  const after=advanceCalendar(r.world),a=nation(after,actor);
  for(const consumer of consumers){
   const f=activeFor(after,actor).find(f=>f.id===consumer.war);
   if(!f)continue; // termination/expiry is a distinct retrieval family
   const failures=inspectAttack(a,view(f,actor),consumer.action);
   if(failures.some(f=>f.constraint==="stock"||f.constraint==="map")){
    result.push({spend,consumer,failures});if(result.length>=limit)return result;
   }
  }
 }
 return result;
}


/** Actual legality and modal outcome of a concrete strike in one observed
 * snapshot. Failure of the world/contact is distinct from combat predicates;
 * casualty arithmetic never runs on an illegal template. */
export type StrikeInspection =
 | {status:"legal";outcome:Outcome}
 | {status:"blocked";failures:AttackFailure[];reason?:"horizon"|"unavailable"|"warClosed"};
export type StrikeIntent=Extract<Intent,{kind:"attack"}>;
export function inspectStrike(w:World,intent:StrikeIntent):StrikeInspection{
 if(w.turn>=w.endTurn)return {status:"blocked",failures:[],reason:"horizon"};
 if(!canAct(w,intent.actor))return {status:"blocked",failures:[],reason:"unavailable"};
 const f=w.fronts.find(f=>f.id===intent.war&&f.status==="active"&&(f.a===intent.actor||f.b===intent.actor));
 if(!f)return {status:"blocked",failures:[],reason:"warClosed"};
 const m=resolveMove(w,intent.actor,intent.war,intent.action);
 if(m)return {status:"legal",outcome:m.outcome};
 return {status:"blocked",failures:inspectAttack(nation(w,intent.actor),view(f,intent.actor),intent.action)};
}
export interface ChangedStrike {consumer:StrikeIntent;change:"enabled"|"disabled"|"changed";before:StrikeInspection;after:StrikeInspection}
/** Look at actual incident-edge consumers whenever either participant's
 * state changes. Same concrete template resolved before and after, including
 * changed odds/casualties on an already legal attack. Union of active edges
 * catches closing/releasing a war without pretending it remains legal.
 * O(N + W + K*templates) per pair of worlds for maps, filtered incident
 * edges and local previews, K = inspected incident edges. Output diversity
 * is by role/war and then attack family, not target or alliance heuristics. */
export function compareAffectedStrikes(before:World,after:World,changedNationIds:readonly number[],limit=24):ChangedStrike[]{
 if(!Number.isSafeInteger(limit)||limit<0)throw Error("Invalid strike investigation limit");
 if(!limit)return [];
 const ids=new Set(changedNationIds);
 const connected=(w:World)=>w.fronts.filter(f=>f.status==="active"&&(ids.has(f.a)||ids.has(f.b)));
 const fronts=[...new Map([...connected(before),...connected(after)].map(f=>[f.id,f])).values()];
 const map=(w:World)=>({nations:new Map(w.nations.map(n=>[n.id,n])),fronts:new Map(w.fronts.map(f=>[f.id,f]))});
 const bm=map(before),am=map(after);
 function local(w:World,m:ReturnType<typeof map>,f:Front):World{
  const actual=m.fronts.get(f.id);
  return {...w,nations:[m.nations.get(f.a)!,m.nations.get(f.b)!],fronts:actual?[actual]:[]};
 }
 const groups:ChangedStrike[][]=[];
 for(const f of fronts)for(const actor of [f.a,f.b]){
  const b=local(before,bm,f),a=local(after,am,f),group:ChangedStrike[]=[];
  const families=new Map<string,ChangedStrike[]>();
  for(const action of attackTemplates()){
   const consumer:StrikeIntent={kind:"attack",actor,war:f.id,action};
   const prior=inspectStrike(b,consumer),next=inspectStrike(a,consumer);
   if(prior.status==="blocked"&&next.status==="blocked")continue;
   const change=prior.status==="blocked"?"enabled":next.status==="blocked"?"disabled":
    JSON.stringify(prior.outcome)!==JSON.stringify(next.outcome)?"changed":null;
   if(!change)continue;
   const family=action.kind.startsWith("AIRSTRIKE")?"air":action.kind.startsWith("NAVAL")?"naval":action.kind==="GROUND"?"ground":"fortify";
   const bucket=families.get(family)??[];
   bucket.push({consumer,change,before:prior,after:next});families.set(family,bucket);
  }
  // Distinct families before all variants of one family. Favor displaying
  // lost/gained operation and legal changed effect as separate evidence.
  for(const family of families.values())family.sort((a,b)=>Number(a.change==="changed")-Number(b.change==="changed"));
  const lanes=[...families.values()];
  for(let i=0;lanes.some(xs=>xs.length>i);i++)for(const xs of lanes)if(xs[i])group.push(xs[i]);
  if(group.length)groups.push(group);
 }
 const out:ChangedStrike[]=[];
 for(let i=0;groups.some(g=>g.length>i);i++)for(const g of groups)if(g[i]){
  out.push(g[i]);if(out.length>=limit)return out;
 }
 return out;
}

