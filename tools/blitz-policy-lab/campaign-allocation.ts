/** Joint observed-contact allocation for a conditional campaign program.
 * Every option is legal on the same observation. Allocation uses actual
 * reached state, a bounded common follow-up exercise, and alternatives
 * that exchange actors across competing jobs. No slot-count reward. */
import {resolveIntent,strike,type Intent} from "./contact-scheduler.ts";
import {activeFor,advanceClock,buyable,canDeclare,forceValue,front,inspectDeclaration,moves,nation,opposite,projectParticipants,stocksValue,unitValue,units,view,type World,type Move} from "./world.ts";
import {localReply} from "./routine-policy.ts";
import type {Job} from "./campaign-repair.ts";

type Choice={intent:Intent;job?:Job;estimate:number[]};
type Branch={choices:Choice[];world:World;estimate:number[]};
const intentKey=(i:Intent)=>JSON.stringify(i);
const wait=(actor:number):Intent=>({kind:"wait",actor});
const finish=(w:World,m:Move)=>m.outcome.targetResistanceLost>=view(front(w,m.war),m.actor).targetResistance;
const compare=(a:number[],b:number[])=>{for(let i=0;i<a.length;i++){if(a[i]!==b[i])return b[i]-a[i];}return 0;};
const loss=(w:World,m:Move)=>forceValue(m.outcome.targetLosses,w.prices);
const own=(w:World,m:Move)=>forceValue(m.outcome.actorLosses,w.prices)+stocksValue(m.outcome.consumption,w.prices);
const other=(f:{a:number;b:number},a:number)=>f.a===a?f.b:f.a;
const activeCount=(w:World,t:number)=>activeFor(w,t).length;
function protectedHarm(w:World,j:Job):number{
 const d=nation(w,j.target);
 return Math.max(0,...moves(w,d.side,d.id).filter(m=>m.target===j.victim).map(m=>m.outcome.targetLosses[j.lane]*unitValue(j.lane,w.prices)));
}
function strikeOptions(w:World,j:Job,a:number,retained:ReadonlySet<number>):Choice[]{
 w=projectParticipants(w,[a,j.target,j.victim]);
 const before=j.kind==="contest"?Math.max(0,nation(w,j.target).units[j.lane]-j.ceiling!)*unitValue(j.lane,w.prices):protectedHarm(w,j);
 return moves(w,nation(w,a).side,a).filter(m=>m.target===j.target&&(!retained.has(m.target)||!finish(w,m))).flatMap(m=>{
  const i=strike(m),r=resolveIntent(w,i);if(r.status!=="executed")return [];
  const after=j.kind==="contest"?Math.max(0,nation(r.world,j.target).units[j.lane]-j.ceiling!)*unitValue(j.lane,w.prices):protectedHarm(r.world,j);
  if(j.kind==="contest"&&after>=before)return [];
  return [{intent:i,job:j,estimate:[before-after,loss(w,m)-own(w,m),loss(w,m)]}];
 }).sort((a,b)=>compare(a.estimate,b.estimate));
}
function selectOptions(rows:Choice[]):Choice[]{
 if(!rows.length)return [];
 // Preserve contrasting actual effects: prevent the named use, trade, or
 // hit field even at a loss. These are branch retrieval criteria, not
 // terminal campaign value.
 const result=new Map<string,Choice>();
 for(const order of [[0,1,2],[1,0,2],[2,0,1]]){
  const best=[...rows].sort((a,b)=>compare(order.map(i=>a.estimate[i]),order.map(i=>b.estimate[i])))[0];
  result.set(intentKey(best.intent),best);
 }
 return [...result.values()];
}
function menu(w:World,a:number,jobs:readonly Job[],fallback:Intent,retained:ReadonlySet<number>):Choice[]{
 const out:Choice[]=[{intent:wait(a),estimate:[0,0,0]}];
 const m=fallback.kind==="attack"?moves(w,w.next,a).find(m=>intentKey(strike(m))===intentKey(fallback)):undefined;
 if(!m||!retained.has(m.target)||!finish(w,m)){
  if(m)out.push({intent:fallback,estimate:[0,loss(w,m)-own(w,m),0]});
  else out.push({intent:fallback,estimate:[0,0,0]});
 }else {
  // Preserve access only in an explicitly requested retention experiment;
  // still allow actual attacks on another war or a real non-finishing hit.
  const alternatives=moves(w,w.next,a).filter(x=>!retained.has(x.target)||!finish(w,x));
  const hit=alternatives.sort((x,y)=>(loss(w,y)-own(w,y))-(loss(w,x)-own(w,x)))[0];
  if(hit)out.push({intent:strike(hit),estimate:[0,loss(w,hit)-own(w,hit),0]});
 }
 for(const j of jobs){
  if(j.actors&&!j.actors.includes(a))continue;
  if(j.kind==="interdict"||j.kind==="contest"){
   out.push(...selectOptions(strikeOptions(w,j,a,retained)));
   if(activeCount(w,j.target)<j.commitments&&canDeclare(w,nation(w,a),nation(w,j.target))){
    const i:Intent={kind:"declare",actor:a,target:j.target,type:"ORDINARY"},r=resolveIntent(projectParticipants(w,[a,j.target,j.victim]),i);
    if(r.status==="executed"){
     // Opening is admitted only with a concrete usable consumer, but its
     // future hypothetical effect never becomes a counted casualty.
     const follow=strikeOptions(r.world,j,a,retained)[0];
     if(follow)out.push({intent:i,job:j,estimate:follow.estimate});
    }
   }
  }else if(j.kind==="release"){
   const d=nation(w,j.followTarget!),actor=nation(w,a);
   const reasons=inspectDeclaration(w,actor,d);
   if(!reasons.length||reasons.some(b=>b.constraint!=="offSlots"))continue;
   for(const m of moves(w,w.next,a).filter(m=>m.target===j.target&&finish(w,m)&&!retained.has(m.target))){
    const i=strike(m),r=resolveIntent(projectParticipants(w,[a,j.target,j.followTarget!,j.victim]),i);
    if(r.status!=="executed"||!canDeclare(r.world,nation(r.world,a),nation(r.world,d.id)))continue;
    const opened=resolveIntent(r.world,{kind:"declare",actor:a,target:d.id,type:"ORDINARY"});
    if(opened.status!=="executed")continue;
    const next=strikeOptions(opened.world,{...j,target:d.id},a,retained)[0];
    if(next)out.push({intent:i,job:j,estimate:next.estimate});
   }
  }else if(j.kind==="prepare"&&w.campaign?.autoPurchase===false){
   const local=projectParticipants(w,[a,j.target,j.victim]),n=nation(local,a),at=advanceClock(local);
   if(at.turn>=at.endTurn)continue;
   const old=strikeOptions(at,j,a,retained)[0]?.estimate??[0,0,0];
   for(const unit of units){
    const quantity=Math.floor(buyable(n,unit,w,Infinity,n.capacity?.[unit]??n.desired[unit]));
    if(!quantity)continue;
    const i:Intent={kind:"buy",actor:a,unit,quantity},r=resolveIntent(local,i);
    if(r.status!=="executed")continue;
    const next=strikeOptions(advanceClock(r.world),j,a,retained)[0];if(!next)continue;
    if(compare(next.estimate,old)<0)out.push({intent:i,job:j,estimate:next.estimate.map((v,i)=>v-old[i])});
   }
  }
 }
 // Same primitive can serve different linked jobs: keep the alternative
 // if its subsequent obligations differ.
 const unique=new Map<string,Choice>();
 for(const c of out){const k=intentKey(c.intent)+":"+JSON.stringify(c.job??null);if(!unique.has(k))unique.set(k,c);}
 return [...unique.values()];
}
function advance(w:World,i:Intent):World|undefined{
 const r=resolveIntent(w,i);return r.status==="executed"||r.status==="wait"?r.world:undefined;
}
function keep(branches:Branch[],width:number):Branch[]{
 const result=new Map<string,Branch>();
 const insert=(b:Branch)=>{if(result.size<width)result.set(JSON.stringify(b.choices.map(c=>[c.intent,c.job])),b);};
 for(const order of [[0,1,2],[1,0,2],[2,0,1]]){
  const sorted=[...branches].sort((a,b)=>compare(order.map(i=>a.estimate[i]),order.map(i=>b.estimate[i])));
  for(const b of sorted.slice(0,Math.max(1,Math.floor(width/3))))insert(b);
 }
 for(const b of [...branches].sort((a,b)=>compare(a.estimate,b.estimate)))insert(b);
 return [...result.values()];
}
/** Common two subsequent contact windows. All roots spend the same
 * actual conditional opportunities. Opponent chooses among real legal
 * attacks for the threatened victims (or real directed declarations).
 * Rebuild/finish/declare only yield value by actual consumer execution. */
function exercise(initial:World,branch:Branch,jobs:readonly Job[],retained:ReadonlySet<number>,futureAllies:boolean):number[]{
 let w=branch.world;const side=initial.next;
 const targeted=[...new Set(jobs.map(j=>j.target))];
 const ready=branch.choices.map(c=>c.intent.actor);
 const affected=new Set([...ready,...targeted,...jobs.map(j=>j.victim)]);
 // Include other actual hostile wars competing for the root actors and
 // protected recipients. Do not simulate unrelated coalition activity.
 for(const a of affected)for(const f of [...activeFor(initial,a),...activeFor(w,a)])affected.add(other(f,a));
 const enemies=[...affected].filter(a=>nation(w,a).side!==side).sort((a,b)=>a-b);
 const lossPairs=new Map(jobs.filter(j=>j.kind!=="contest").map(j=>[j.victim+":"+j.lane,j]));
 const protect=new Set(jobs.map(j=>j.victim));
 for(let k=0;k<2&&w.turn+1<w.endTurn;k++){
  w=advanceClock(w);
  const seen=w;
  const foeOrders=enemies.map(a=>{
   const rows=moves(seen,opposite(side),a).filter(m=>protect.has(m.target))
    .sort((a,b)=>loss(seen,b)-loss(seen,a));
   if(rows.length)return strike(rows[0]);
   for(const d of protect)if(canDeclare(seen,nation(seen,a),nation(seen,d)))return {kind:"declare",actor:a,target:d,type:"ORDINARY"} as Intent;
   return localReply(seen,a,"pressure",[...protect,...ready]);
  });
  for(const i of foeOrders)w=advance(w,i)??w;
  if(!futureAllies)continue;
  const common=w;
  const allies=branch.choices.map(c=>{
   const a=c.intent.actor,j=c.job;
   if(j){
    const target=j.kind==="release"?j.followTarget!:j.target;
    const next={...j,target};
    const hit=strikeOptions(common,next,a,retained)[0];
    if(hit)return hit.intent;
    if(((j.kind!=="interdict"&&j.kind!=="contest")||activeCount(common,target)<j.commitments)&&canDeclare(common,nation(common,a),nation(common,target)))return {kind:"declare",actor:a,target,type:"ORDINARY"} as Intent;
   }
   const fallback=localReply(common,a,"field-trade",enemies),m=fallback.kind==="attack"?moves(common,side,a).find(m=>intentKey(strike(m))===intentKey(fallback)):undefined;
   if(m&&retained.has(m.target)&&finish(common,m))return wait(a);
   return fallback;
  });
  for(const i of allies)w=advance(w,i)??w;
 }
 let harm=0,ownLoss=0,enemyLoss=0,spent=0,remaining=0;
 for(const j of lossPairs.values())harm+=(nation(w,j.victim).loss[j.lane]-nation(initial,j.victim).loss[j.lane])*unitValue(j.lane,w.prices);
 for(const id of affected){
  const n=nation(w,id),b=nation(initial,id);
  const l=units.reduce((sum,u)=>sum+(n.loss[u]-b.loss[u])*unitValue(u,w.prices),0);
  if(n.side===side){ownLoss+=l;spent+=stocksValue(Object.fromEntries(Object.keys(n.spent).map(k=>[k,n.spent[k as keyof typeof n.spent]-b.spent[k as keyof typeof b.spent]])),w.prices);}
  else enemyLoss+=l;
 }
 for(const j of jobs)if(j.kind==="interdict")remaining=Math.max(remaining,protectedHarm(w,j));
 // Explicit local proposal comparator. The campaign judges these choices
 // on actual complete outcomes, not the number of assigned wars or the
 // conditional probe's temporary exchange.
 const requirements=jobs.filter(j=>j.kind==="contest");
 const excess=requirements.map(j=>Math.max(0,nation(w,j.target).units[j.lane]-j.ceiling!)/Math.max(1,j.ceiling!));
 return [-Math.max(0,...excess),-excess.reduce((s,n)=>s+n,0),-harm,-remaining,enemyLoss-ownLoss-spent,enemyLoss-ownLoss];
}
export interface Allocation {intents:Intent[];branches:number;exercises:number}
/** Joint alternative assignments, one observation and shared reached state.
 * Most constrained actors first, diversified beam over actual legal
 * combinations. Search covers competing target jobs simultaneously; every
 * branch may assign a flexible contact to a different target or its normal
 * action. Width bounds work, not a claimed optimality proof. */
export function allocateCampaign(w:World,ready:readonly number[],fallbacks:ReadonlyMap<number,Intent>,jobs:readonly Job[],width=6):Allocation{
 const live=jobs.filter(j=>w.turn>=j.from&&w.turn<=j.until);
 if(!live.length)return {intents:ready.map(a=>fallbacks.get(a)??wait(a)),branches:0,exercises:0};
 const retained=new Set(live.filter(j=>j.kind==="retain").map(j=>j.target));
 const options=new Map(ready.map(a=>[a,menu(w,a,live,fallbacks.get(a)??wait(a),retained)]));
 // Keep unrelated contacts under the incumbent rather than giving this
 // local operation accidental authority to suspend the rest of the war.
 const affected=new Set(live.flatMap(j=>[j.target,j.victim,...(j.followTarget===undefined?[]:[j.followTarget])]));
 const targetOf=(i:Intent)=>i.kind==="declare"?i.target:i.kind==="attack"?other(front(w,i.war),i.actor):undefined;
 for(const a of ready)if(options.get(a)!.some(c=>c.job)||!options.get(a)!.some(c=>intentKey(c.intent)===intentKey(fallbacks.get(a)??wait(a))))affected.add(a);
 // Active fronts and chosen incumbent declarations connect participants.
 // Closure retains all shared effects even when they cross job boundaries.
 let changed=true;
 while(changed){
  const before=affected.size;
  for(const a of affected)for(const f of activeFor(w,a))affected.add(other(f,a));
  for(const a of ready){const i=fallbacks.get(a)??wait(a),t=targetOf(i);if(t!==undefined&&(affected.has(a)||affected.has(t))){affected.add(a);affected.add(t);}}
  changed=affected.size!==before;
 }
 const actorOrder=ready.filter(a=>affected.has(a)).sort((a,b)=>options.get(a)!.length-options.get(b)!.length||a-b);
 if(!actorOrder.length)return {intents:ready.map(a=>fallbacks.get(a)??wait(a)),branches:0,exercises:0};
 // Root choices can mutate only complete connected participants. Pair
 // projection retains lock edges; clock-only probes intentionally omit
 // coalition funding and procurement.
 w=projectParticipants(w,[...affected]);
 let beam:Branch[]=[{choices:[],world:w,estimate:[0,0,0]}],branches=0;
 for(const a of actorOrder){
  const next:Branch[]=[];
  for(const b of beam)for(const c of options.get(a)!){
   if(c.intent.kind==="declare"&&(c.job?.kind==="interdict"||c.job?.kind==="contest")&&activeCount(b.world,c.job.target)>=c.job.commitments)continue;
   const state=advance(b.world,c.intent);if(!state)continue;
   next.push({choices:[...b.choices,c],world:state,estimate:b.estimate.map((v,i)=>v+c.estimate[i])});branches++;
  }
  beam=keep(next,width);
 }
 // Actual incumbent (including explicit retention filter) must be present
 // even if the heuristic beam pruned it. Revalidate shared conditions.
 let baseline:Branch={choices:[],world:w,estimate:[0,0,0]};
 for(const a of actorOrder){
  const opts=options.get(a)!,choice=opts.find(c=>!c.job&&intentKey(c.intent)===intentKey(fallbacks.get(a)??wait(a)))??opts.filter(c=>!c.job).at(-1)!;
  const next=advance(baseline.world,choice.intent);
  if(next)baseline={choices:[...baseline.choices,choice],world:next,estimate:[0,0,0]};
  else baseline={choices:[...baseline.choices,{intent:wait(a),estimate:[0,0,0]}],world:baseline.world,estimate:[0,0,0]};
 }
 const finals=[baseline,...beam];
 const valueFor=(b:Branch)=>{
  const dense=exercise(w,b,live,retained,true),sparse=exercise(w,b,live,retained,false);
  return [Math.min(dense[0],sparse[0]),dense[1]+sparse[1],Math.min(dense[2],sparse[2]),dense[2]+sparse[2],Math.min(dense[3],sparse[3]),Math.min(dense[4],sparse[4]),dense[4]+sparse[4],dense[5]+sparse[5]];
 };
 let best=baseline,value=valueFor(baseline);
 for(const b of beam){
  const score=valueFor(b);
  if(compare(score,value)<0){best=b;value=score;}
 }
 const chosen=new Map(best.choices.map(c=>[c.intent.actor,c.intent]));
 return {intents:ready.map(a=>chosen.get(a)??fallbacks.get(a)??wait(a)),branches,exercises:finals.length*2};
}
