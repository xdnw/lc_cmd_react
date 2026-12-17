/** Explicit contact/initiative scenario. Same world transition as existing
 * alternating-side lab, now opportunity clock is separate from game calendar.
 * Contacts are supplied by scenario, not inferred real login times. This
 * policy sees current synthetic state, not future contacts or seeded rolls.
 * Hidden stock estimates and intel latency are still separate hypotheses. */
import type {Action} from "./kernel.ts";
import {advanceCalendar,apply,indexWorld,canAct,canDeclare,mobilize,resolveMove,nation,type World,type FundingPlan,type Declaration,type Unit,type Move} from "./world.ts";

export interface Contact {turn:number;offset:number;actor:number;initiative:number}
export type Intent =
 | {kind:"attack";actor:number;war:number;action:Action}
 | Declaration
 | {kind:"buy";actor:number;unit:Unit;quantity:number}
 | {kind:"wait";actor:number};
export interface ContactContext {turn:number;offset:number}
export type Controller=(observation:World,ready:readonly number[],context:ContactContext)=>Intent[];
export interface ContactEvent extends Contact {
 intent:Intent;status:"executed"|"wait"|"inactive"|"invalid";resolved?:Move["outcome"];
}
export interface ScheduleResult {end:World;trace:ContactEvent[]}
export const strike=(m:Move):Intent=>({kind:"attack",actor:m.actor,war:m.war,action:m.action});
/** Revalidate a primitive against the evolving world. No second combat
 * implementation or cached hypothetical outcome. Failure spends contact, not
 * game MAP/resources. Shared by execution, bounded proposals and forecasts. */
export function resolveIntent(w:World,intent:Intent,successRoll?:number):{world:World;status:ContactEvent["status"];resolved?:Move["outcome"]}{
 const actor=nation(w,intent.actor);
 if(!canAct(w,actor.id))return {world:w,status:"inactive"};
 if(intent.kind==="wait")return {world:w,status:"wait"};
 const state={...w,next:actor.side,passed:false};
 if(intent.kind==="attack"){
  const m=resolveMove(state,actor.id,intent.war,intent.action,successRoll);
  return m?{world:apply(state,m),status:"executed",resolved:m.outcome}:{world:w,status:"invalid"};
 }
 if(intent.kind==="declare"){
  if(!canDeclare(state,actor,nation(state,intent.target)))return {world:w,status:"invalid"};
  return {world:apply(state,intent),status:"executed"};
 }
 try{return {world:mobilize(state,actor.id,intent.unit,intent.quantity),status:"executed"}}
 catch(e){if(e instanceof Error&&e.message==="Illegal purchase")return {world:w,status:"invalid"};throw e}
}
/** All same-time choices see the pre-group snapshot, then actual actions
 * resolve in scenario-provided initiative order. A stale/illegal attempt
 * loses this opportunity, not permission for instantaneous retries. */
/** Undefined delegates this boundary to the reserve-band baseline;
 * a supplied plan (including empty) specifies the side's entire request. */
export type FundingController=(observation:World)=>FundingPlan|undefined;
export interface ContactRunOptions {
 /** A common random number per contact, independent of action choice or
  * preceding contact results. Omitted = deterministic modal comparator. */
 combatSeed?:number;
 /** Estimate observed stocks/state independently of actual execution. */
 observe?:(actual:World,side:0|1,context:ContactContext)=>World;
 /** Explicit side-wide support choices at each modeled calendar boundary.
  * Absent side or undefined result uses reserve-band baseline; a plan
  * requests only what the side elects (no implicit per-member refills). */
 funding?:readonly [FundingController|undefined,FundingController|undefined];
}
export function contactRoll(seed:number,c:Contact):number{
 if(!Number.isSafeInteger(seed))throw Error("Invalid combat seed");
 // Hash the stable semantic contact; no shared mutable random stream.
 const key=seed+":"+c.turn+":"+c.offset+":"+c.actor;
 let h=2166136261;
 for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619);
 h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);
 return ((h^(h>>>16))>>>0)/4294967296;
}
export function runContacts(start:World,contacts:readonly Contact[],controllers:readonly [Controller,Controller],options:ContactRunOptions={},
 beforeGroup?:(snapshot:World,contact:ContactContext)=>void,
 afterTurn?:(snapshot:World)=>void):ScheduleResult{
 const sorted=[...contacts].sort((a,b)=>a.turn-b.turn||a.offset-b.offset||a.initiative-b.initiative);
 let w=indexWorld(structuredClone(start)), i=0;const trace:ContactEvent[]=[];
 for(const c of sorted)if(c.turn<start.turn||c.turn>=start.endTurn||!Number.isInteger(c.turn)||!Number.isFinite(c.offset)||!Number.isFinite(c.initiative))
  throw Error("Invalid contact calendar");
 const observationFor=(side:0|1,context:ContactContext)=>{
  const snapshot=structuredClone(w);
  for(const n of snapshot.nations)if(n.inactiveTurns)n.inactiveTurns=n.inactiveTurns.filter(t=>t<=w.turn);
  const observation=options.observe?.(snapshot,side,context)??snapshot;observation.next=side;
  return indexWorld(observation);
 };
 const tick=()=>{
  // Immutable end-of-turn checkpoint before reset, expiry, and transfers.
  afterTurn?.(w);
  if(!options.funding){w=advanceCalendar(w);return;}
  const plan:Record<number,FundingPlan[number]>={};
  for(const side of [0,1] as const){
   const controller:FundingController|undefined=options.funding[side];if(!controller)continue;
   const orders=controller(observationFor(side,{turn:w.turn,offset:Number.MAX_SAFE_INTEGER}));
   if(!orders)continue;
   for(const n of w.nations)if(n.side===side)plan[n.id]={};
   for(const [key,order] of Object.entries(orders)){
    const id=Number(key);if(nation(w,id).side!==side)throw Error("Funding controller exceeds side scope");
    plan[id]=order;
   }
  }
  w=advanceCalendar(w,plan);
 };
 while(i<sorted.length){
  const first=sorted[i];while(w.turn<first.turn)tick();
  let end=i+1;while(end<sorted.length&&sorted[end].turn===first.turn&&sorted[end].offset===first.offset)end++;
  const group=sorted.slice(i,end);
  if(new Set(group.map(c=>c.actor)).size!==group.length||
   new Set(group.map(c=>c.initiative)).size!==group.length)throw Error("Specify actor-unique contact and tie initiative");
  // Internal simulation checkpoint; never passed to a deciding controller.
  // World transitions are immutable; callers retain only chosen snapshots.
  beforeGroup?.(w,{turn:first.turn,offset:first.offset});
  const intents=new Map<number,Intent>();
  for(const side of [0,1] as const){
   // The controller knows who is ready, not the hidden initiative tie order.
   // Sorting by identity prevents the supplied scenario from leaking its
   // actual resolution order through array iteration in coordinated policies.
   const ready=group.filter(c=>nation(w,c.actor).side===side&&canAct(w,c.actor)).map(c=>c.actor).sort((a,b)=>a-b);
   if(!ready.length)continue;
   const context={turn:first.turn,offset:first.offset};
   const observation=observationFor(side,context);
   for(const intent of controllers[side](observation,ready,context)){
    if(!ready.includes(intent.actor)||intents.has(intent.actor))throw Error("Controller exceeds contact scope");
    intents.set(intent.actor,intent);
   }
  }
  for(const c of group){
   const event:ContactEvent={...c,intent:intents.get(c.actor)??{kind:"wait",actor:c.actor},status:"wait"};
   trace.push(event);
   const result=resolveIntent(w,event.intent,options.combatSeed===undefined?undefined:contactRoll(options.combatSeed,c));
   w=result.world;event.status=result.status;event.resolved=result.resolved;

  }
  i=end;
 }
 while(w.turn<w.endTurn)tick();
 return {end:w,trace};
}
