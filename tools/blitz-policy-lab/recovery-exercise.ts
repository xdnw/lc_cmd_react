/** A conditional multi-round comparison for the manual commander. The
 * incident component is closed over active wars, so real flags, occupied
 * slots, MAP and replacement spending survive projection. No grants from a
 * partial coalition, no inferred actual future attendance. */
import {resolveIntent,strike,type Intent} from "./contact-scheduler.ts";
import {localReply} from "./routine-policy.ts";
import {recoveryReply} from "./contest-policy.ts";
import {activeFor,advanceCalendar,canAct,canDeclare,forceValue,indexWorld,moves,nation,stocksValue,units,unitValue,view,front,WAR_PROTECTION_TURNS,DAILY_RESET_TURNS,SAME_PAIR_LOCKOUT_TURNS,type World,type Move,type Side} from "./world.ts";
import type {UnitCounts} from "./kernel.ts";

export interface RecoveryScope {ids:readonly number[];target:number;victims:readonly number[];side:Side;end:number}
export function recoveryScope(w:World,target:number,victims:readonly number[]):RecoveryScope{
 const ids=new Set([target,...victims]),queue=[...ids];
 for(let i=0;i<queue.length;i++)for(const f of activeFor(w,queue[i])){
  const d=f.a===queue[i]?f.b:f.a;
  if(!ids.has(d)){ids.add(d);queue.push(d);}
 }
 // Include one complete protection window and at least one subsequent
 // purchase boundary; actual scenario horizon is a hard limit.
 return {ids:[...ids].sort((a,b)=>a-b),target,victims,side:nation(w,victims[0]).side,
  end:Math.min(w.endTurn,w.turn+WAR_PROTECTION_TURNS+DAILY_RESET_TURNS)};
}
export function projectRecovery(w:World,s:RecoveryScope):World{
 const ids=new Set(s.ids);
 return indexWorld({...w,endTurn:s.end,nations:w.nations.filter(n=>ids.has(n.id)),
  fronts:w.fronts.filter(f=>ids.has(f.a)&&ids.has(f.b)&&(f.status==="active"||(f.endedAt??-Infinity)+SAME_PAIR_LOCKOUT_TURNS>w.turn))});
}
type Posture="pressure"|"recovery";
export interface RecoveryReport {posture:Posture;ownLoss:number;enemyLoss:number;ownSpend:number;victimLoss:number;targetField:UnitCounts;ownField:number;actions:number;targetAttacks:number;targetDeclarations:number;targetBuys:number;remainingRisk:number;at:World}
const exchange=(w:World,m:Move)=>forceValue(m.outcome.targetLosses,w.prices)-forceValue(m.outcome.actorLosses,w.prices)-stocksValue(m.outcome.consumption,w.prices);
const finish=(w:World,m:Move)=>m.outcome.targetResistanceLost>=view(front(w,m.war),m.actor).targetResistance;
/** A basic independent holding doctrine used only within this conditional
 * probe: preserve access if an actual positive non-finishing exchange is
 * available, unless an immediate opposing finishing attack exists. Other
 * wars remain real competing actions. No extra hypothetical operations. */
function contain(w:World,a:number,s:RecoveryScope):Intent{
 const own=nation(w,a),all=moves(w,own.side,a);
 const threats=moves(w,nation(w,s.target).side,s.target).filter(m=>m.target===a);
 const emergency=threats.some(m=>finish(w,m)&&m.outcome.success>=2);
 const order=all.filter(m=>m.target!==s.target||emergency||!finish(w,m))
  .sort((a,b)=>exchange(w,b)-exchange(w,a));
 if(order.length&&exchange(w,order[0])>0)return strike(order[0]);
 // If no real attack is worthwhile, re-opening a currently legal contact
 // can be useful; do not blindly conclude the held war by falling through.
 if(canDeclare(w,own,nation(w,s.target))){
  const i:Intent={kind:"declare",actor:a,target:s.target,type:"ORDINARY"};
  const r=resolveIntent(w,i);
  if(r.status==="executed"&&moves(r.world,own.side,a).some(m=>m.target===s.target&&exchange(r.world,m)>0))return i;
 }
 if(w.campaign?.autoPurchase===false){
  const buy=recoveryReply(w,a);if(buy.kind==="buy")return buy;
 }
 return {kind:"wait",actor:a};
}
/** Same conditional contact calendar for every alternative. No actual
 * future scenario contacts are consumed. Both sides have one contact per
 * modeled window; new declarations consume a contact and do not get a
 * free subsequent strike. The zero-refill scenario still spends stocks
 * and buys under the normal modeled rules, including protected rebuilding.
 * Endpoint is actual reached state, not a 'beige' or control reward. */
export function recoveryExercise(start:World,s:RecoveryScope,posture:Posture,cadence=4):RecoveryReport{
 const initial=projectRecovery(start,s);let w=initial,actions=0,targetAttacks=0,targetDeclarations=0,targetBuys=0;
 const noGrants=Object.fromEntries(s.ids.map(id=>[id,{}]));
 const victimSet=new Set(s.victims);
 while(w.turn<s.end){
  if(w.turn>start.turn&&(w.turn-start.turn-1)%cadence===0){
   // Matched common observation; order hypothesis is enemy-first for
   // pressure and own-first for recovery, not actual hidden initiative.
   const order=[...s.ids].sort((a,b)=>{
    const av=Number(nation(w,a).side===s.side),bv=Number(nation(w,b).side===s.side);
    return (posture==="pressure"?av-bv:bv-av)||a-b;
   });
   const choices=order.filter(id=>canAct(w,id)).map(id=>{
    const n=nation(w,id);
    return n.side===s.side?contain(w,id,s):posture==="recovery"?recoveryReply(w,id):localReply(w,id,"pressure");
   });
   for(const i of choices){
    const r=resolveIntent(w,i);w=r.world;
    if(r.status==="executed"){actions++;if(i.actor===s.target){
     if(i.kind==="attack")targetAttacks++;if(i.kind==="declare")targetDeclarations++;if(i.kind==="buy")targetBuys++;
    }}
   }
  }
  w=advanceCalendar(w,noGrants);
 }
 let ownLoss=0,enemyLoss=0,ownSpend=0,victimLoss=0,ownField=0;
 for(const n of w.nations){
  const b=nation(initial,n.id),loss=units.reduce((sum,u)=>sum+(n.loss[u]-b.loss[u])*unitValue(u,w.prices),0);
  if(n.side===s.side){
   ownLoss+=loss;ownField+=forceValue(n.units,w.prices);
   ownSpend+=stocksValue(Object.fromEntries(Object.keys(n.spent).map(k=>[k,n.spent[k as keyof typeof n.spent]-b.spent[k as keyof typeof b.spent]])),w.prices);
  }else enemyLoss+=loss;
  if(victimSet.has(n.id))victimLoss+=loss;
 }
 // A last observed conditional opportunity at the common endpoint.
 // A future declaration and strike are separate potential uses, NOT
 // counted as losses. They merely indicate residual capability.
 const last={...w,endTurn:w.turn+1};
 const danger=(state:World)=>Math.max(0,...moves(state,nation(state,s.target).side,s.target).filter(m=>victimSet.has(m.target)).map(m=>forceValue(m.outcome.targetLosses,state.prices)));
 let remainingRisk=danger(last);
 for(const victim of s.victims)if(canDeclare(last,nation(last,s.target),nation(last,victim))){
  const r=resolveIntent(last,{kind:"declare",actor:s.target,target:victim,type:"ORDINARY"});
  if(r.status==="executed")remainingRisk=Math.max(remainingRisk,danger(r.world));
 }
 return {posture,ownLoss,enemyLoss,ownSpend,victimLoss,targetField:nation(w,s.target).units,ownField,actions,targetAttacks,targetDeclarations,targetBuys,remainingRisk,at:w};
}
