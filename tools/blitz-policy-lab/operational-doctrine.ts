/** Forward coalition comparator. Independent of campaign search. Concrete
 * threatened uses compete with ordinary exchange and procurement; no fixed
 * target demand or protection/slot reward. A next-use probe assumes the
 * named participants attend. It does not grant a future scheduled contact. */
import {resolveIntent,strike,type Controller,type Intent} from "./contact-scheduler.ts";
import {activeFor,advanceClock,canAct,canDeclare,declarationIndex,front,forceValue,moves,nation,opposite,resolveMove,stocksValue,units,view,type World,type Move} from "./world.ts";
import {recoveryScope,recoveryExercise,type RecoveryReport} from "./recovery-exercise.ts";
import {prepareOpportunity} from "./opportunity.ts";

const wait=(actor:number):Intent=>({actor,kind:"wait"});
const compare=(a:number[],b:number[])=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;};
const loss=(w:World,m:Move)=>forceValue(m.outcome.targetLosses,w.prices);
const cost=(w:World,m:Move)=>forceValue(m.outcome.actorLosses,w.prices)+stocksValue(m.outcome.consumption,w.prices);
const other=(f:{a:number;b:number},a:number)=>a===f.a?f.b:f.a;
const best=(w:World,ms:Move[])=>ms.reduce<Move|undefined>((a,m)=>!a||loss(w,m)>loss(w,a)?m:a,undefined);
const damage=(w:World,m:Move|undefined)=>m?loss(w,m):0;

/** Compare two distinct conditional recovery behaviors over the same
 * full protection + reset horizon. Actual subsequent harm and residual
 * opportunity are separate; avoid counting hypothetical terminal attacks
 * as actual casualties. A more favorable immediate exchange cannot excuse
 * a known adverse longer-horizon consequence by ignoring it. */
function exercise(w:World,target:number,victims:readonly number[],scope=recoveryScope(w,target,victims)){
 return (["pressure","recovery"] as const).map(p=>recoveryExercise(w,scope,p));
}
function recoveryChange(before:RecoveryReport[],after:RecoveryReport[]){
 // Robust reduction in actual future victim loss, with residual capability
 // as a separate adverse check. The monetary unit is a local comparison,
 // not an alliance strategic objective.
 return Math.min(...before.map((b,i)=>b.victimLoss-after[i].victimLoss+
  Math.min(0,b.remainingRisk-after[i].remainingRisk)));
}
type Entry={intent:Intent;opponent?:number;prevented:number;restored:number;exchange:number;cost:number};
function entries(w:World,a:number,threats:Map<number,Move>,opportunity=prepareOpportunity(w)):Entry[]{
 const n=nation(w,a),out:Entry[]=[{intent:wait(a),prevented:0,restored:0,exchange:0,cost:0}];
 const option=opportunity.propose(a,{targets:0,attacks:0});
 const direct=option.attackMoves;
 const current=Math.max(0,...direct.map(m=>loss(w,m)-cost(w,m)));
 const finishing=new Set(direct.filter(m=>m.outcome.targetResistanceLost>=view(front(w,m.war),a).targetResistance).map(m=>m.target));
 const resetBefore=new Map<number,{scope:ReturnType<typeof recoveryScope>;reports:RecoveryReport[]}>();
 const victims=(t:number)=>[...new Set([a,...activeFor(w,t).map(f=>other(f,t))])];
 for(const m of direct){
  const r=resolveIntent(w,strike(m));if(r.status!=="executed")continue;
  const foe=threats.get(m.target),after=foe&&best(r.world,moves(r.world,nation(r.world,m.target).side,m.target));
  const prevented=damage(w,foe)-damage(r.world,after);
  // Compare actual subsequent losses across a shared multi-round recovery
  // exercise, not the number of retained wars.
  let restored=0;
  if(finishing.has(m.target)){
   const partners=victims(m.target);
   if(!resetBefore.has(m.target)){
    const scope=recoveryScope(w,m.target,partners);
    resetBefore.set(m.target,{scope,reports:exercise(w,m.target,partners,scope)});
   }
   const baseline=resetBefore.get(m.target)!;
   restored=recoveryChange(baseline.reports,exercise(r.world,m.target,partners,baseline.scope));
  }
  out.push({intent:strike(m),opponent:m.target,prevented,restored,exchange:loss(w,m)-cost(w,m),cost:cost(w,m)});
 }
 for(const i of option.intents)if(i.kind==="buy"){
  const r=resolveIntent(w,i);if(r.status!=="executed")continue;
  // One purchased force has to make a material usable difference in a
  // real war. Compare against the same clock without investing.
  const no=advanceClock(w),yes=advanceClock(r.world);
  const before=Math.max(0,...moves(no,n.side,a).map(m=>loss(no,m)-cost(no,m)));
  const after=Math.max(0,...moves(yes,n.side,a).map(m=>loss(yes,m)-cost(yes,m)));
  const spent=stocksValue(Object.fromEntries(Object.keys(n.stocks).map(k=>[k,n.stocks[k as keyof typeof n.stocks]-nation(r.world,a).stocks[k as keyof typeof n.stocks]])),w.prices);
  out.push({intent:i,prevented:0,restored:after-before,exchange:after-Math.max(current,before),cost:spent});
 }
 // Deployment is optional, and a named enemy must actually threaten a
 // coalition member. Exercise a legal follow-on and real enemy reply.
 // No military value for simply occupying its free defensive slot.
 const index=declarationIndex(w);
 for(const d of index.targets(a)){
  const intent:Intent={kind:"declare",actor:a,target:d.id,type:"ORDINARY"};
  const opened=resolveIntent(w,intent);if(opened.status!=="executed")continue;
  const enemy=best(opened.world,moves(opened.world,d.side,d.id));
  let reply=opened.world;
  if(enemy)reply=resolveIntent(reply,strike(enemy)).world;
  const attacks=moves(reply,n.side,a).filter(m=>m.target===d.id);
  const hit=attacks.reduce<Move|undefined>((p,m)=>!p||loss(reply,m)-cost(reply,m)>loss(reply,p)-cost(reply,p)?m:p,undefined);
  if(!hit)continue;
  const after=resolveIntent(reply,strike(hit)).world;
  const prior=damage(w,threats.get(d.id));
  const responseHarm=damage(opened.world,enemy);
  const incremental=Math.max(0,responseHarm-prior);
  const prevented=prior-damage(after,best(after,moves(after,d.side,d.id)));
  out.push({intent,opponent:d.id,prevented:-incremental,restored:prevented,
   exchange:loss(reply,hit)-cost(reply,hit)-incremental,cost:cost(reply,hit)+incremental});
 }
 return out;
}
/** Current-use protection, conditional recovery and ordinary exchange all
 * compete. The price conversion is an explicit *local comparator*,
 * not the campaign objective. No unconditional action category precedence.
 * Preview another actor only on the common current observation or a
 * shared reached state (legal on both); one primitive per actual contact. */
export const manualCommander:Controller=(w,ready)=>{
 const side=w.next,foes=opposite(side),threats=new Map<number,Move>();
 for(const n of w.nations)if(n.side===foes&&canAct(w,n.id)){
  const hit=best(w,moves(w,foes,n.id));if(hit&&loss(w,hit)>0)threats.set(n.id,hit);
 }
 const opportunity=prepareOpportunity(w);
 const board=new Map(ready.map(a=>[a,entries(w,a,threats,opportunity)]));
 // Use the weaker of present and post-reset protection when a conclusion
 // has an adverse consequence; do not count the same loss twice.
 const rank=(e:Entry)=>[Math.max(e.exchange+Math.min(0,e.restored),e.prevented-e.cost+Math.min(0,e.restored),e.restored-e.cost+Math.min(0,e.prevented)),e.prevented,e.restored,e.exchange,-e.cost];
 const sort=(xs:Entry[])=>[...xs].sort((a,b)=>compare(rank(b),rank(a)));
 // Actors with few substitute effects get their contact first. When the
 // first changes a threat, recompute the relevant actor choices on shared
 // reached state, never send an instruction not legal at observation.
 const scarcity=(a:number)=>{const rows=sort(board.get(a)!);return rank(rows[0])[0]-(rank(rows.find(r=>r.opponent!==rows[0].opponent)??{intent:wait(a),prevented:0,restored:0,exchange:0,cost:0})[0])};
 const order=[...ready].sort((a,b)=>scarcity(b)-scarcity(a)||a-b);
 let state=w;const out:Intent[]=[];
 for(const a of order){
  const original=board.get(a)!;const refreshed=state===w?original:entries({...state,next:side},a,threats);
  const allowed=new Set(original.map(x=>JSON.stringify(x.intent)));
  const row=sort(refreshed.filter(x=>allowed.has(JSON.stringify(x.intent))))[0];
  const intent=row&&rank(row)[0]>0?row.intent:wait(a);
  const r=resolveIntent(state,intent);out.push(r.status==="executed"||r.status==="wait"?intent:wait(a));
  if(r.status==="executed"){
   const touched=new Set([a,...(row?.opponent===undefined?[]:[row.opponent])]);
   for(const id of [...touched])for(const f of [...activeFor(state,id),...activeFor(r.world,id)])touched.add(other(f,id));
   for(const t of touched)if(nation(r.world,t).side===foes){
    const hit=best(r.world,moves(r.world,foes,t));
    if(hit&&loss(r.world,hit)>0)threats.set(t,hit);else threats.delete(t);
   }
  }
  state=r.world;
 }
 return out;
};
