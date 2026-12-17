/** Offline operation-level comparison. A deployment is a set of interdependent
 * contacts, not a score for individual declarations. Current observation only;
 * all actual activity, initiative and combat rolls belong to runContacts. */
import {resolveIntent,runContacts,strike,type Controller,type Intent,type Contact,type ContactRunOptions} from "./contact-scheduler.ts";
import {dispatchBaseline} from "./group-dispatch.ts";
import {localReply} from "./routine-policy.ts";
import {recoveryReply} from "./contest-policy.ts";
import {prepareOpportunity} from "./opportunity.ts";
import {physicalOutcome,type PhysicalOutcome} from "./policy-search.ts";
import {declarationIndex,canDeclare,advanceClock,projectParticipants,forceValue,moves,nation,opposite,stocksValue,SAME_PAIR_LOCKOUT_TURNS,WAR_PROTECTION_TURNS,DAILY_RESET_TURNS,units,zeroUnits,zeroResources,resources,
 type Front,type World,type Side,type Resources} from "./world.ts";
import type {UnitCounts,War} from "./kernel.ts";

export interface OperationIntent {side:Side;targets:readonly number[];protect:readonly number[];until:number}
export type DeploymentMode="contest"|"hold"|"surge"|"stage"|"release"|"rotate";
type Pair={actor:number;target:number};
export interface MatchResult {pairs:Pair[];eligibleEdges:number;unfilled:{target:number;count:number}[]}
const wait=(actor:number):Intent=>({kind:"wait",actor});
const pairKey=(p:Pair)=>p.actor+"/"+p.target;

/** Match target needs, not a preselected declaring nation. A contact is
 * a scarce unit of execution, not an artificial offensive-war maximum.
 * Every target's FULL current legal inverse range is considered.
 * The capacity asks are alternative operation proposals, not rewards.
 * Augmenting paths let flexible actors move to another target when a
 * constrained actor can perform their original assignment. */
export function matchDeployment(w:World,ready:readonly number[],demand:ReadonlyMap<number,number>,excluded:ReadonlySet<string>=new Set(),idx=declarationIndex(w)):MatchResult {
 const readySet=new Set(ready),menus=new Map<number,number[]>(),slots:Pair[]=[];
 let eligibleEdges=0;
 const activeTargets=new Set(demand.keys()),engaged=new Set<number>();
 for(const f of w.fronts)if(f.status==="active"){
  if(activeTargets.has(f.a))engaged.add(f.b);
  if(activeTargets.has(f.b))engaged.add(f.a);
 }
 const requested=new Map<number,number>();
 for(const [t,count] of demand){
  if(nation(w,t).side===w.next||!Number.isSafeInteger(count)||count<0)throw Error("Invalid mission demand");
  const n=Math.min(count,idx.defensiveRoom(t));requested.set(t,n);
  if(!n)continue;
  const candidates=idx.declarers(t).filter(a=>readySet.has(a.id)&&!excluded.has(pairKey({actor:a.id,target:t})));
  // Prefer not to displace an existing mission combatant if another
  // eligible contact exists. This is a tie/order for feasible witnesses,
  // not a value judgement or strength restriction; augmentation can displace it.
  candidates.sort((a,b)=>Number(engaged.has(a.id))-Number(engaged.has(b.id))||a.id-b.id);
  menus.set(t,candidates.map(a=>a.id));eligibleEdges+=candidates.length;
  for(let i=0;i<n;i++)slots.push({target:t,actor:-1});
 }
 slots.sort((a,b)=>(menus.get(a.target)?.length??0)-(menus.get(b.target)?.length??0)||a.target-b.target);
 const owner=new Map<number,number>();
 // Standard alternating-path repair. Record both the predecessor slot and
 // actor: the previous choice never becomes a second simultaneous declaration.
 function assign(start:number){
  const queue=[start],parent=new Map<number,{slot:number;actor:number}|null>([[start,null]]),seen=new Set<number>();
  for(let k=0;k<queue.length;k++){
   const s=queue[k];
   for(const a of menus.get(slots[s].target)??[]){
    if(seen.has(a))continue;seen.add(a);
    const prior=owner.get(a);
    if(prior===undefined){
     let current=s,actor=a;
     while(true){owner.set(actor,current);slots[current].actor=actor;const p=parent.get(current)!;if(!p)break;current=p.slot;actor=p.actor;}
     return true;
    }
    if(!parent.has(prior)){parent.set(prior,{slot:s,actor:a});queue.push(prior);}
   }
  }
  return false;
 }
 for(let i=0;i<slots.length;i++)assign(i);
 const pairs=slots.filter(p=>p.actor!==-1),counts=new Map<number,number>();
 for(const p of pairs)counts.set(p.target,(counts.get(p.target)??0)+1);
 return {pairs,eligibleEdges,unfilled:[...requested].flatMap(([target,n])=>n>(counts.get(target)??0)?[{target,count:n-(counts.get(target)??0)}]:[])};
}

/** Incident-local projection. Keep every active/locked edge of actors
 * whose forces/flags may change, and every endpoint the kernel reads.
 * No calendar/funding step on a partial world. Shared laws handle each move. */
function prepareLocal(w:World){return (actors:readonly number[])=>projectParticipants(w,actors);}

type Measures={counter:UnitCounts;field:UnitCounts;loss:UnitCounts;protectedLoss:UnitCounts;spend:Resources;nextStrike:UnitCounts};
type Branch={world:World;intents:Intent[];m:Measures};
function measure(initial:World,w:World,target:number,actors:readonly number[],protectedIds:ReadonlySet<number>):Measures{
 const d=nation(w,target),counter=zeroUnits(),nextStrike=zeroUnits(),loss=zeroUnits(),protectedLoss=zeroUnits(),spend=zeroResources();
 // Actual current hostile alternatives: ability to switch victims and
 // attack branches, conditional on their remaining MAP/stocks/forces.
 // Per-lane maxima are an envelope of alternatives, NOT simultaneous hits.
 for(const m of moves(w,d.side,target))if(!protectedIds.size||protectedIds.has(m.target))
  for(const u of units)counter[u]=Math.max(counter[u],m.outcome.targetLosses[u]);
 for(const a of actors){
  const n=nation(w,a),before=nation(initial,a);
  for(const u of units)loss[u]+=n.loss[u]-before.loss[u];
  for(const r of resources)spend[r]+=n.spent[r]-before.spent[r];
  for(const m of moves(w,n.side,a))if(m.target===target)
   for(const u of units)nextStrike[u]=Math.max(nextStrike[u],m.outcome.targetLosses[u]);
 }
 for(const n of w.nations)if(protectedIds.has(n.id)){
  const before=nation(initial,n.id);for(const u of units)protectedLoss[u]+=n.loss[u]-before.loss[u];
 }
 return {counter,field:d.units,loss,protectedLoss,spend,nextStrike};
}
const lex=(a:readonly number[],b:readonly number[])=>{for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]-b[i];}return 0};
function criteria(w:World,mode:DeploymentMode){
 const counter=(b:Branch)=>forceValue(b.m.counter,w.prices),field=(b:Branch)=>forceValue(b.m.field,w.prices);
 const loss=(b:Branch)=>forceValue(b.m.loss,w.prices),spend=(b:Branch)=>stocksValue(b.m.spend,w.prices);
 const future=(b:Branch)=>forceValue(b.m.nextStrike,w.prices);
 // Distinct proposal selectors, not an additive campaign objective.
 // At least a protection-first, pressure-first, next-action and
 // cost-preserving branch survive a sufficient search budget.
 const protection=(b:Branch)=>[counter(b),field(b),loss(b),spend(b)];
 const pressure=(b:Branch)=>[field(b),counter(b),loss(b),spend(b)];
 const staging=(b:Branch)=>[-future(b),counter(b),loss(b),spend(b)];
 const conservation=(b:Branch)=>[loss(b),spend(b),counter(b),field(b)];
 const primary=mode==="surge"?pressure:mode==="stage"?staging:protection;
 return {primary,all:[primary,protection,pressure,staging,conservation,
  ...units.map(u=>(b:Branch)=>[b.m.counter[u],b.m.field[u],loss(b),spend(b)])]};
}
function retain(w:World,branches:Branch[],mode:DeploymentMode,width:number){
 const c=criteria(w,mode),out:Branch[]=[],seen=new Set<string>();
 const put=(b:Branch)=>{const k=JSON.stringify(b.intents);if(out.length<width&&!seen.has(k)){seen.add(k);out.push(b);}};
 // Multiple extrema retain non-additive setup actions (e.g. an air action
 // enabling a ground attack) even when immediate exchange is unfavorable.
 for(const f of c.all){let best=branches[0];for(const b of branches)if(lex(f(b),f(best))<0)best=b;put(best);}
 const ordered=[...branches].sort((a,b)=>lex(c.primary(a),c.primary(b)));
 for(const b of ordered){if(out.length>=width)break;put(b);}
 return out;
}
export interface WavePlan {intents:Intent[];counter:UnitCounts;targetField:UnitCounts;ownLoss:UnitCounts;spent:Resources;alternatives:number;transitions:number}
/** Search a full target-local contact package, not isolated attacks ranked
 * by immediate exchange. Original legal choices only; previews in a guessed
 * order revalidate, and the real scheduler may execute a different order.
 * Width bounds retained partial packages, not an arbitrary target shortlist. */
export function targetWave(initial:World,target:number,actors:readonly number[],protect:readonly number[],mode:DeploymentMode,width=6):WavePlan{
 if(!Number.isSafeInteger(width)||width<1||width>64)throw Error("Invalid operation beam");
 const side=initial.next,ids=[...new Set(actors)].sort((a,b)=>a-b),protectedIds=new Set(protect);
 const local=prepareLocal(initial)([target,...ids]),p=prepareOpportunity(local);
 const legal=new Map<number,Intent[]>();
 for(const id of ids){
  const candidates=p.propose(id,{targets:0,attacks:0});
  legal.set(id,[wait(id),...candidates.attackMoves.filter(m=>m.target===target).map(strike),...candidates.intents.filter(i=>i.kind==="buy")]);
 }
 let transitions=0,beam:Branch[]=[{world:local,intents:[],m:measure(local,local,target,ids,protectedIds)}];
 // Search both actual order hypotheses at the campaign level; these
 // proposals model one order without pretending it is known execution.
 const order=mode==="surge"?[...ids].reverse():ids;
 for(const id of order){
  const next:Branch[]=[];
  for(const b of beam)for(const i of legal.get(id)??[]){
   const r=resolveIntent(b.world,i);transitions++;
   if(r.status!=="executed"&&r.status!=="wait")continue;
   if((mode==="hold"||mode==="rotate")&&i.kind==="attack"){
    const original=b.world.fronts.find(f=>f.id===i.war),after=r.world.fronts.find(f=>f.id===i.war);
    if(original?.status==="active"&&after?.status==="won"&&after.winner===id){
     const before=nation(b.world,target),victim=nation(r.world,target);
     // Rotation hypothesis: finish only when the surviving actual sibling
     // wars can span the newly created protection interval, and do not
     // extend an existing protection window just to win another war.
     // This is an experimental strategy contrasted with unrestricted
     // completion, not a legality predicate or universal officer advice.
     const until=victim.beigeUntil??r.world.turn;
     const overlap=r.world.fronts.some(f=>f.status==="active"&&(f.a===target||f.b===target)&&f.expires>until);
     if(mode==="hold"||!overlap||(before.beigeUntil??0)>b.world.turn&&until>(before.beigeUntil??0))continue;
    }
   }
   next.push({world:r.world,intents:[...b.intents,i],m:measure(local,r.world,target,ids,protectedIds)});
  }
  beam=retain(local,next,mode,width);
 }
 // Execute retained packages against actual opposing choices from the
 // original observation, in both initiative orders. No target-specific
 // score based solely on having obtained a flag, landed more damage, or
 // declared. Candidate response knows no guessed own actions.
 const opposed={...local,next:opposite(side),campaign:local.campaign&&{...local.campaign,declarations:false}};
 const replies=[localReply(opposed,target,"pressure"),recoveryReply(opposed,target)];
 const reference=measure(local,local,target,ids,protectedIds);
 const results=beam.map(b=>{
  const trials:Measures[]=[],hostileDamage:number[]=[];
  for(const [replyIndex,response] of replies.entries())for(const first of [true,false]){
   let state=local,inflicted=0;
   const apply=(i:Intent)=>{
    const f=i.kind==="attack"?state.fronts.find(f=>f.id===i.war):undefined;
    const victim=f&&(f.a===i.actor?f.b:f.a);
    const r=resolveIntent(state,i);transitions++;state=r.world;
    if(i.actor===target&&r.resolved&&victim!==undefined&&(!protectedIds.size||protectedIds.has(victim)))inflicted+=forceValue(r.resolved.targetLosses,local.prices);
   };
   const wave=(own:readonly Intent[],foe:Intent)=>{
    if(first)apply(foe);for(const i of own)apply(i);if(!first)apply(foe);
   };
   wave(b.intents,response);
   // Use the actual shared clock law for a second exercise. Explicitly
   // no coalition transfer/automatic refill hypothesis on this partial
   // world. Elective recovery is still a real action; full campaign
   // evaluation applies actual modeled bank and procurement transitions.
   if(state.turn+1<state.endTurn){
    state=advanceClock(state);
    const next={...state,campaign:state.campaign&&{...state.campaign,declarations:false}};
    const own=ids.map(id=>mode==="stage"?recoveryReply(next,id):localReply(next,id,"field-trade"));
    const foe=replyIndex===0?localReply(next,target,"pressure"):recoveryReply(next,target);
    wave(own,foe);
   }
   trials.push(measure(local,state,target,ids,protectedIds));hostileDamage.push(inflicted);
  }
  const ownLoss=Math.max(...trials.map(m=>forceValue(m.loss,local.prices)));
  const pressure=trials.reduce((v,m)=>v+forceValue(m.field,local.prices),0);
  const opposedUse=trials.reduce((v,m)=>v+forceValue(m.counter,local.prices),0);
  const future=Math.min(...trials.map(m=>forceValue(m.nextStrike,local.prices)));
  const spent=Math.max(...trials.map(m=>stocksValue(m.spend,local.prices)));
  const protects=Math.max(...trials.map(m=>forceValue(m.protectedLoss,local.prices)));
  const pairedProtected=trials.reduce((v,m)=>v+forceValue(m.protectedLoss,local.prices),0);
  return {b,ownLoss,pressure,opposedUse,future,spent,protects,pairedProtected,hostileDamage:hostileDamage.reduce((v,x)=>v+x,0)};
 });
 // Rebuilding branch requires an actual purchased unit that supports
 // a stronger available follow-up. Merely waiting to retain MAP would
 // otherwise indefinitely win the next-action proxy.
 const prepared=mode==="stage"?results.filter(r=>r.b.intents.some(i=>i.kind==="buy")&&r.future>forceValue(reference.nextStrike,local.prices)):[];
 const rank=(r:typeof results[number])=>mode==="surge"?[r.pressure,r.hostileDamage,r.opposedUse,r.ownLoss,r.spent]:
  prepared.length?[-r.future,r.protects,r.spent]:[r.hostileDamage,r.opposedUse,r.pairedProtected,r.pressure,r.ownLoss,r.spent];
 const pool=prepared.length?prepared:results;
 const best=pool.sort((a,b)=>lex(rank(a),rank(b)))[0].b;
 return {intents:best.intents,counter:best.m.counter,targetField:best.m.field,ownLoss:best.m.loss,spent:best.m.spend,alternatives:beam.length,transitions};
}

/** Resolve a feasible allocation into a bounded next-contact exercise.
 * The declaration itself does not count as a useful outcome. A matching
 * whose members cannot prosecute its wars can be replaced by a different
 * matching, including displacement along alternating paths. The local
 * experiment assumes one subsequent contact per participant, no bank
 * refill, no clairvoyance about initiative, and only current participants.
 * The full campaign study tests these nominations on different schedules. */
export function selectDeployment(w:World,ready:readonly number[],demand:ReadonlyMap<number,number>,protect:readonly number[],mode:DeploymentMode,warType:War["type"]="ORDINARY",repairs=2):MatchResult {
 const idx=declarationIndex(w),local=prepareLocal(w),protectedIds=new Set(protect);
 const base=matchDeployment(w,ready,demand,new Set(),idx);
 if(!base.pairs.length||repairs===0||w.turn+1>=w.endTurn)return base;
 const cache=new Map<string,{own:number;foe:number;spent:number;loss:number;available:number}>();
 function evaluate(target:number,actors:number[]){
  const key=target+":"+actors.sort((a,b)=>a-b).join(",");
  const old=cache.get(key);if(old)return old;
  let s=local([target,...actors]);
  for(const actor of actors)s=resolveIntent(s,{kind:"declare",actor,target,type:warType}).world;
  s=advanceClock(s);
  s={...s,next:w.next,campaign:s.campaign&&{...s.campaign,declarations:false}};
  const choices=actors.map(a=>{
   // This is a named-target exercise, not the ordinary actor's preferred
   // action anywhere else. Do not exclude a useful attack just because it
   // loses more replacement value on its first exchange.
   const legal=moves(s,w.next,a).filter(m=>m.target===target);
   legal.sort((x,y)=>forceValue(y.outcome.targetLosses,w.prices)-forceValue(x.outcome.targetLosses,w.prices)
    ||forceValue(x.outcome.actorLosses,w.prices)-forceValue(y.outcome.actorLosses,w.prices));
   return legal.length&&forceValue(legal[0].outcome.targetLosses,w.prices)>0?strike(legal[0]):wait(a);
  });
  const foe=localReply(s,target,"pressure");
  let our=0,theirs=0,spent=0,loss=0;
  for(const first of [true,false]){
   let future=s,hit=0,received=0;
   for(const i of first?[foe,...choices]:[...choices,foe]){
    const r=resolveIntent(future,i);future=r.world;
    if(r.resolved){
     if(i.actor===target){
      const f=s.fronts.find(f=>i.kind==="attack"&&f.id===i.war);
      const victim=f&&(f.a===target?f.b:f.a);
      if(victim!==undefined&&(!protectedIds.size||protectedIds.has(victim)))received+=forceValue(r.resolved.targetLosses,w.prices);
     }else hit+=forceValue(r.resolved.targetLosses,w.prices);
    }
   }
   our+=hit;theirs+=received;
   const m=measure(s,future,target,actors,protectedIds);
   loss=Math.max(loss,forceValue(m.loss,w.prices));spent=Math.max(spent,stocksValue(m.spend,w.prices));
  }
  // Include the actual newly engaged opponent's ability to attack even
  // if the protection objective does not name the new combatants.
  const available=actors.filter(a=>moves(s,w.next,a).some(m=>m.target===target&&units.some(u=>m.outcome.targetLosses[u]>0))).length;
  const q={own:our,foe:theirs,spent,loss,available};cache.set(key,q);return q;
 }
 const characterize=(m:MatchResult)=>{
  const groups=new Map<number,number[]>();
  for(const p of m.pairs){const row=groups.get(p.target)??[];row.push(p.actor);groups.set(p.target,row);}
  const rows=[...groups].map(([t,a])=>evaluate(t,a));
  const own=rows.reduce((v,r)=>v+r.own,0),foe=rows.reduce((v,r)=>v+r.foe,0),
   loss=rows.reduce((v,r)=>v+r.loss,0),spent=rows.reduce((v,r)=>v+r.spent,0);
  // Unfilled requests are not themselves defeats; examine alternative
  // allocations with the same feasible coverage and compare exercised
  // effects, including completely empty military contributions.
  const rank=mode==="surge"?[-own,foe,loss,spent]:[foe,-own,loss,spent];
  return {rank,rows};
 };
 let best=base,bestRank=characterize(base).rank;
 const suspects=base.pairs.map(p=>({p,q:evaluate(p.target,[p.actor])})).sort((a,b)=>
  a.q.available-b.q.available||a.q.own-b.q.own||b.q.loss-a.q.loss||a.p.actor-b.p.actor);
 const explored=new Set<string>();
 for(const {p} of suspects.slice(0,repairs)){
  const k=pairKey(p);if(explored.has(k))continue;explored.add(k);
  const alt=matchDeployment(w,ready,demand,new Set([k]),idx);
  if(alt.pairs.length!==base.pairs.length||alt.pairs.every(a=>base.pairs.some(b=>pairKey(a)===pairKey(b))))continue;
  const score=characterize(alt).rank;
  if(lex(score,bestRank)<0){best=alt;bestRank=score;}
 }
 return best;
}

/** Active commitments overlap. Do not consume a multiply-engaged actor's
 * contact simply because the first target has a higher threat. Reassign a
 * bounded number of competing contacts, recompute both complete target
 * packages, and exercise the whole affected root against shared state.
 * This also lets an actor initially asked to wait act in a second war.
 * A separate campaign experiment must test the later consequences. */
function allocateActive(w:World,ready:ReadonlySet<number>,priority:readonly number[],active:ReadonlyMap<number,number[]>,protect:readonly number[],mode:DeploymentMode,width:number,modeFor:(t:number)=>DeploymentMode=()=>mode):Intent[]{
 const targets=new Map<number,number[]>();
 for(const t of priority)for(const a of active.get(t)??[])if(ready.has(a)){
  const row=targets.get(a)??[];row.push(t);targets.set(a,row);
 }
 const own=[...targets.keys()],assigned=new Map(own.map(a=>[a,targets.get(a)![0]])),local=prepareLocal(w);
 const cache=new Map<string,Intent[]>();
 const assemble=(assignment:ReadonlyMap<number,number>)=>{
  const groups=new Map<number,number[]>();
  for(const [a,t] of assignment){const row=groups.get(t)??[];row.push(a);groups.set(t,row);}
  return [...groups].flatMap(([t,as])=>{
   const key=t+":"+as.sort((a,b)=>a-b).join(",");
   let intents=cache.get(key);
   if(!intents){intents=targetWave(local([t,...as]),t,as,protect,modeFor(t),width).intents;cache.set(key,intents);}
   return intents;
  });
 };
 let best=assemble(assigned);
 const conflicts=own.filter(a=>targets.get(a)!.length>1);
 if(!conflicts.length)return best;
 // Only the touched connected active subgraph is needed for the comparison.
 // All root actions and target replies see one original snapshot.
 const links=new Map<number,number[]>();
 for(const f of w.fronts)if(f.status==="active")for(const [a,b] of [[f.a,f.b],[f.b,f.a]]){
  const row=links.get(a)??[];row.push(b);links.set(a,row);
 }
 const componentCache=new Map<number,Set<number>>(),protectedIds=new Set(protect),enemiesSet=new Set(own.flatMap(a=>targets.get(a)!));
 const component=(root:number)=>{
  const old=componentCache.get(root);if(old)return old;
  const ids=new Set([root]),queue=[root];
  for(let i=0;i<queue.length;i++)for(const other of links.get(queue[i])??[])if(!ids.has(other)){ids.add(other);queue.push(other);}
  for(const id of ids)componentCache.set(id,ids);return ids;
 };
 const measurePlan=(plan:Intent[],ids:ReadonlySet<number>)=>{
  const scope=local([...ids]),enemies=[...ids].filter(id=>enemiesSet.has(id)),intents=plan.filter(i=>ids.has(i.actor));
  let damage=0,inflicted=0,loss=0,opposed=0;
  const obs={...scope,campaign:scope.campaign&&{...scope.campaign,declarations:false}};
  for(const recovery of [false,true])for(const first of [true,false]){
   const replies=enemies.map(t=>recovery?recoveryReply(obs,t):localReply(obs,t,"pressure"));
   let state=scope;
   for(const i of first?[...replies,...intents]:[...intents,...replies]){
    const f=i.kind==="attack"?state.fronts.find(f=>f.id===i.war):undefined,victim=f&&(f.a===i.actor?f.b:f.a);
    const r=resolveIntent(state,i);state=r.world;
    if(r.resolved&&victim!==undefined){
     if(nation(scope,i.actor).side===w.next){inflicted+=forceValue(r.resolved.targetLosses,w.prices);loss+=forceValue(r.resolved.actorLosses,w.prices);}
     else if(!protectedIds.size||protectedIds.has(victim))damage+=forceValue(r.resolved.targetLosses,w.prices);
    }
   }
   for(const foe of enemies)opposed+=Math.max(0,...moves(state,opposite(w.next),foe).filter(m=>!protectedIds.size||protectedIds.has(m.target)).map(m=>forceValue(m.outcome.targetLosses,w.prices)));
  }
  return mode==="surge"?[-inflicted,damage,opposed,loss]:[damage,opposed,loss,-inflicted];
 };
 let attempts=0;
 // Revisit actors currently wasting a contact first, then alternate
 // assignments. Bound real joint exercises, not legal-target retrieval.
 conflicts.sort((a,b)=>Number(best.find(i=>i.actor===b)?.kind==="wait")-Number(best.find(i=>i.actor===a)?.kind==="wait")||a-b);
 for(const a of conflicts)for(const t of targets.get(a)!.slice(1)){
  if(attempts++>=3)return best;
  const alt=new Map(assigned);alt.set(a,t);
  const plan=assemble(alt),ids=component(a);
  if(lex(measurePlan(plan,ids),measurePlan(best,ids))<0){best=plan;assigned.set(a,t);}
 }
 return best;
}

/** Target-side coordination and dynamic substitution. At every observed
 * opportunity recompute reachable contacts, reassign alternatives and
 * only submit original legal intents. Scope of intended opponents never
 * changes just because a candidate has inflicted extra damage. */
export function deploymentController(mission:OperationIntent,mode:DeploymentMode,width=6,warType:War["type"]="ORDINARY",renewal=false):Controller{
 return (w,ready,context)=>{
  if(w.next!==mission.side||w.turn>mission.until)return dispatchBaseline(w,ready,context);
  const targets=new Set(mission.targets),remaining=new Set(ready),out:Intent[]=[];
  const active=new Map<number,number[]>();
  for(const f of w.fronts)if(f.status==="active")for(const [t,a] of [[f.a,f.b],[f.b,f.a]])if(targets.has(t)&&remaining.has(a)){
   const row=active.get(t)??[];row.push(a);active.set(t,row);
  }
  const index=declarationIndex(w),local=prepareLocal(w);
  const modeFor=(t:number):DeploymentMode=>renewal?(nation(w,t).beigeUntil??0)>w.turn?"rotate":index.targetAvailable(t)?"surge":"contest":mode;
  // With scarce participants, nominations for the currently exposed
  // protected cohort precede quiet targets. Use actual legal counterattacks,
  // not a fixed target-city or military-strength band.
  const protect=new Set(mission.protect);
  const threat=(t:number)=>Math.max(0,...moves(local([t]),opposite(w.next),t)
   .filter(m=>!protect.size||protect.has(m.target)).map(m=>forceValue(m.outcome.targetLosses,w.prices)));
  const priority=mission.targets.map(t=>({t,threat:threat(t),actors:active.get(t)?.length??0})).sort((a,b)=>b.threat-a.threat||a.actors-b.actors||a.t-b.t);
  // A surge may allocate several new contacts to one target, the contest
  // alternative opens a single wave per target, and hold/stage prioritize
  // incumbent actions before requesting additional contacts.
  function deploy(){
   if(!remaining.size)return;
   const demands=new Map(priority.map(({t})=>[t,modeFor(t)==="surge"?index.defensiveRoom(t):1] as const));
   const matching=selectDeployment(w,[...remaining],demands,mission.protect,mode,warType);
   for(const p of matching.pairs){
    out.push({kind:"declare",actor:p.actor,target:p.target,type:warType});remaining.delete(p.actor);
   }
  }
  // Do not take an active actor away from an operation for the sake of
  // an unused slot in contest/hold/stage. Surge explicitly tests that trade.
  if(mode==="surge"&&!renewal)deploy();
  for(const i of allocateActive(w,remaining,priority.map(x=>x.t),active,mission.protect,mode,width,modeFor)){
   out.push(i);remaining.delete(i.actor);
  }
  // Release or procurement can be a first-class producer for an actual
  // legal deployment instead of a fallback after all immediate attacks.
  // Only investigate currently unavailable mission edges; after this
  // producer the next observed contact rematches, it is never promised.
  if(mode==="release"||mode==="stage"){
   const open=mission.targets.filter(t=>index.targetAvailable(t));
   for(const a of [...remaining]){
    if(!open.length||index.targets(a).some(n=>targets.has(n.id)))continue;
    const scope=local([a,...open]),choices=prepareOpportunity(scope).propose(a,{targets:0,attacks:0});
    const producers=mode==="stage"?choices.intents.filter(i=>i.kind==="buy"):choices.attackMoves.map(strike);
    for(const i of producers){
     const r=resolveIntent(scope,i);if(r.status!=="executed")continue;
     if(mode==="release"&&i.kind==="attack"&&r.world.fronts.find(f=>f.id===i.war)?.winner!==a)continue;
     if(!open.some(t=>canDeclare(r.world,nation(r.world,a),nation(r.world,t))))continue;
     out.push(i);remaining.delete(a);break;
    }
   }
  }
  if(mode!=="surge"||renewal)deploy();
  // Unrelated commitments continue under the existing reference. Prevent
  // a fallback from consuming a reserved target slot in the same group.
  for(const i of remaining.size?dispatchBaseline(w,[...remaining],context):[])
   if(i.kind!=="declare"||!targets.has(i.target))out.push(i);
  return out;
 };
}

/** Common, observable event-derived comparison window. Extend beyond the
 * first relevant release/protection/lockout or reset to exercise another
 * opportunity after protection and a purchase reset. Explicit scenario
 * horizon still bounds the experiment; not a predicted optimal war length. */
export function operationWindow(w:World,targets:readonly number[]){
 const cohort=new Set(targets),events:{turn:number;kind:string;subject:number}[]=[];
 for(const n of w.nations)if(cohort.has(n.id)){
  if((n.beigeUntil??0)>w.turn)events.push({turn:n.beigeUntil!,kind:"protection ends",subject:n.id});
  if((n.vacationUntil??0)>w.turn)events.push({turn:n.vacationUntil!,kind:"vacation ends",subject:n.id});
 }
 for(const f of w.fronts)if(cohort.has(f.a)||cohort.has(f.b)){
  const turn=f.status==="active"?f.expires:(f.endedAt??-Infinity)+SAME_PAIR_LOCKOUT_TURNS;
  if(turn>w.turn)events.push({turn,kind:f.status==="active"?"war expires":"pair lockout ends",subject:f.id});
 }
 events.sort((a,b)=>a.turn-b.turn||a.subject-b.subject);
 const transition=events[0]?.turn??w.turn+(DAILY_RESET_TURNS-w.turn%DAILY_RESET_TURNS);
 // 24 turns of possible victory protection, then at least one daily reset.
 const after=transition+WAR_PROTECTION_TURNS,cutoff=Math.min(w.endTurn-1,after+(DAILY_RESET_TURNS-after%DAILY_RESET_TURNS));
 return {transition,cutoff,events,truncated:cutoff<after+(DAILY_RESET_TURNS-after%DAILY_RESET_TURNS)};
}
/** Multi-round program: an ended war changes which target is currently
 * accessible, not a fixed phase number. Compare maintenance during actual
 * protected windows with immediate renewed pressure after legal re-entry.
 * No future contact, sampled loss or expiry outcome is revealed. */
export function roundController(mission:OperationIntent,width=6,renew:"rotate"|"surge"="rotate"):Controller{
 // Mixed cohorts keep independent phase context; one protected target
 // must not force the rest of the coalition into a holding posture.
 return deploymentController(mission,renew,width,"ORDINARY",true);
}

export interface OperationCase {name:string;world:World;contacts:readonly Contact[];opponent:Controller;options?:ContactRunOptions}
type OperationCheckpoint={turn:number;reason:string;own:PhysicalOutcome["own"];enemy:PhysicalOutcome["enemy"];cohortField:UnitCounts;protectedField:UnitCounts;targetWars:number;targetProtected:number};
type OperationOutcome={timeline:OperationCheckpoint[];physical:PhysicalOutcome;protectedLoss:UnitCounts;protectedLossAtWindow:UnitCounts;protectedField:UnitCounts;cohortLoss:UnitCounts;cohortField:UnitCounts;cohortInflicted:UnitCounts;cohortInflictedAtWindow:UnitCounts;protectedInfraLost:number;
 declarations:{actor:number;target:number;turn:number}[];laterDeclarations:{actor:number;target:number;turn:number}[];invalid:number;atWindow:{cohortField:UnitCounts;protectedField:UnitCounts;turn:number};end:World};
export interface OperationAlternative {name:string;cases:{name:string;outcome:OperationOutcome}[]}
const aggregate=(w:World,ids:ReadonlySet<number>)=>{const a=zeroUnits();for(const n of w.nations)if(ids.has(n.id))for(const u of units)a[u]+=n.units[u];return a;};
function outcome(start:World,end:World,trace:ReturnType<typeof runContacts>["trace"],mission:OperationIntent,windowEnd:World,timeline:OperationCheckpoint[]):OperationOutcome{
 const protect=new Set(mission.protect),targets=new Set(mission.targets),before=new Map(start.nations.map(n=>[n.id,n]));
 const protectedLoss=zeroUnits(),cohortLoss=zeroUnits(),cohortInflicted=zeroUnits(),cohortInflictedAtWindow=zeroUnits(),protectedLossAtWindow=zeroUnits();let protectedInfraLost=0;
 for(const n of end.nations){const a=before.get(n.id)!;for(const [set,row] of [[protect,protectedLoss],[targets,cohortLoss]] as const)
  if(set.has(n.id))for(const u of units)row[u]+=n.loss[u]-a.loss[u];
  if(protect.has(n.id))protectedInfraLost+=a.cityInfra.reduce((s,x,i)=>s+x-n.cityInfra[i],0);
 }
 for(const n of windowEnd.nations)if(protect.has(n.id)){const a=before.get(n.id)!;for(const u of units)protectedLossAtWindow[u]+=n.loss[u]-a.loss[u];}
 const declarations:OperationOutcome["declarations"]=[];
 for(const e of trace)if(e.status==="executed"){
  if(e.intent.kind==="declare"&&targets.has(e.intent.target))declarations.push({actor:e.actor,target:e.intent.target,turn:e.turn});
  if(e.resolved&&targets.has(e.actor))for(const u of units){cohortInflicted[u]+=e.resolved.targetLosses[u];if(e.turn<=mission.until)cohortInflictedAtWindow[u]+=e.resolved.targetLosses[u];}
 }
 return {timeline,physical:physicalOutcome(start,end,mission.side),protectedLoss,protectedLossAtWindow,protectedField:aggregate(end,protect),cohortLoss,cohortField:aggregate(end,targets),cohortInflicted,cohortInflictedAtWindow,protectedInfraLost,
  declarations,laterDeclarations:declarations.filter(d=>d.turn>mission.until),
  invalid:trace.filter(e=>e.status==="invalid").length,atWindow:{cohortField:aggregate(windowEnd,targets),protectedField:aggregate(windowEnd,protect),turn:windowEnd.turn},end};
}
/** An actual whole-operation policy across multiple opponent and activity
 * hypotheses. No candidate-specific future contacts or random draws, no
 * arbitrary weighted aggregate to select the "best" campaign. */
export function evaluateDeployment(cases:readonly OperationCase[],mission:OperationIntent,width=6,chronology=false):OperationAlternative[]{
 if(!cases.length||!mission.targets.length||!mission.protect.length)throw Error("Specify operation and cases");
 const candidates:{name:string;controller:Controller}[]=[
  {name:"standing exchange",controller:dispatchBaseline},
  ...(["contest","hold","surge","stage","release","rotate"] as const).map(mode=>({name:mode,controller:deploymentController(mission,mode,width)})),
  {name:"attrition surge",controller:deploymentController(mission,"surge",width,"ATTRITION")},
  {name:"renewed surge",controller:roundController(mission,width,"surge")}
 ];
 return candidates.map(c=>({name:c.name,cases:cases.map(s=>{
  if(mission.targets.some(id=>nation(s.world,id).side===mission.side)||mission.protect.some(id=>nation(s.world,id).side!==mission.side))throw Error("Operation cohort on wrong side");
  const controllers:[Controller,Controller]=mission.side===0?[c.controller,s.opponent]:[s.opponent,c.controller];
  let checkpoint=s.world,previous="";
  const timeline:OperationCheckpoint[]=[],targets=new Set(mission.targets),protect=new Set(mission.protect);
  const capture=(w:World)=>{
   if(w.turn<=mission.until)checkpoint=w;
   if(!chronology)return;
   const current=w.fronts.filter(f=>f.status==="active"&&(targets.has(f.a)||targets.has(f.b)));
   const protectedTargets=w.nations.filter(n=>targets.has(n.id)&&(n.beigeUntil??0)>w.turn);
   const signature=current.map(f=>f.id).join(",")+"/"+protectedTargets.map(n=>n.id+":"+n.beigeUntil).join(",");
   const reason=signature!==previous?"target war/protection change":w.turn===mission.until?"operation deadline":w.turn%DAILY_RESET_TURNS===0?"after reset":w.turn===w.endTurn-1?"last modeled turn":"";
   previous=signature;if(!reason)return;
   const p=physicalOutcome(s.world,w,mission.side);
   timeline.push({turn:w.turn,reason,own:p.own,enemy:p.enemy,cohortField:aggregate(w,targets),protectedField:aggregate(w,protect),targetWars:current.length,targetProtected:protectedTargets.length});
  };
  const r=runContacts(s.world,s.contacts,controllers,s.options,undefined,capture);
  // Exact end of the named modeled turn, before calendar transition.
  return {name:s.name,outcome:outcome(s.world,r.end,r.trace,mission,checkpoint,timeline)};
 })}));
}
