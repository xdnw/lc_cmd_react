/** S3 diagnostic decision tree: an observed disruption nominates an officer
 * task (protect a specific usable combat role, or deny a specific hostile
 * use). It tests actual adaptive contact windows through the next boundary
 * and recovery when relevant. It is not a general campaign objective.
 *
 * Unlike S2, no named primitive is required in a reached state; the victim
 * may retarget, the opponent may pursue a different target or purchase,
 * and the last common contacts actually exercise the contested role. */
import {resolveIntent,strike,type Controller,type Intent} from "./contact-scheduler.ts";
import {localReply} from "./routine-policy.ts";
import {recoveryReply} from "./contest-policy.ts";
import {prepareOpportunity} from "./opportunity.ts";
import {activeFor,advanceCalendar,buyable,canAct,forceValue,moves,nation,resources,units,unitValue,zeroUnits,zeroResources,view,
 type Move,type World,type Unit,type Resources} from "./world.ts";
import type {UnitCounts} from "./kernel.ts";

type Role="ground"|"air"|"naval";
type Attack=Extract<Intent,{kind:"attack"}>;
type Buy=Extract<Intent,{kind:"buy"}>;
type Threat={
 foe:number;victim:number;lane:Unit;hostileRole:Role;role:Role;
 hostileActors:number[]; source:string; turn:number;
 expectedAttack:Attack;before?:Attack;after?:Attack;
 /** Concrete change in attack exchange after the hypothetical enemy strike.
  * Only used for TASK DISCOVERY within an existing contact, not as a
  * campaign reward or proof of an impending real opponent decision. */
 beforeExchange:number;afterExchange:number;hurt:number;
};
export type OperationMission=
 | {kind:"relief"|"denial";threat:Threat}
 | {kind:"uncommitted"};
export interface OperationOptions{
 candidates?:number;maxFoes?:number;maxAllies?:number;threatProbes?:number;
 /** Bounded root and continuation hypothesis. Do not know actual future
  * contacts, opponent policy, or random combat outcome. */
 rootRolls?:readonly (number|undefined)[];
 /** Cross attack/recovery posture with both initiative assumptions. The
  * cheaper default couples the two and cannot diagnose their separate
  * effects. Alternative root contact availability stays paired. */
 fullPanel?:boolean;
 /** Role-first protection vs actual later root pressure when a concrete
  * funding/recovery deadline changes which operation can be exercised. */
 posture?:"protect"|"initiative"|"balanced";
}
type Hypothesis={id:"pressure"|"recover"|"repeat"|"pressure-after"|"recover-before";foeFirst:boolean;repeat:boolean;recovery:boolean;roll?:number};
type Step={turn:number;intent:Intent;status:string;victim?:number;outcome?:Move["outcome"];exercise:boolean};
export interface OperationEvidence{
 hypothesis:Hypothesis;trace:Step[];
 victimRoleUsed:boolean;victimProductive:boolean;victimExchange:number;victimLoss:number;
 hostileLoss:UnitCounts;hostileDamage:number;finalHostileDamage:number;
 ownLoss:UnitCounts;otherOwnLoss:UnitCounts;enemyLoss:UnitCounts;ownSpend:Resources;
 victimRemaining?:number;threatRemaining?:UnitCounts;
 rootExercise:{intent?:Intent;exchange:number;inflicted:UnitCounts;loss:UnitCounts};
 rootGrants:Resources;rootPurchased:UnitCounts;rootPurchasedBeforeReset:UnitCounts;rootRemaining:UnitCounts;
 /** Actual executed later military exchanges by actor, including retargeting.
  * No role is pre-selected for the common side-wide continuation. */
 exerciseByActor:Record<number,{side:0|1;exchange:number;inflicted:UnitCounts;loss:UnitCounts}>;
 ownExercise:number;enemyExercise:number;
}
type Row={intent:Intent;evidence:OperationEvidence[]};
export interface OperationDecision{
 choice:Intent;mission:OperationMission;standing:Intent;
 alternatives:Row[];frontier:Row[];unresolved:boolean;reason:string;
 attempts:number;previews:number;threatProbes:number;externalReplies:number;
 initiativeAlternative?:Intent;protectionChoice?:Intent;
 scope:{foes:number[];friends:number[]};
}
const wait=(actor:number):Intent=>({kind:"wait",actor});
const key=(i:Intent)=>JSON.stringify(i);
const role=(a:Move["action"]):Role|undefined=>a.kind==="GROUND"?"ground":a.kind.startsWith("AIRSTRIKE")?"air":a.kind.startsWith("NAVAL")?"naval":undefined;
const unitRole=(u:Unit):Role=>u==="aircraft"?"air":u==="ships"?"naval":"ground";
const roleUnits=(r:Role):readonly Unit[]=>r==="air"?["aircraft"]:r==="ground"?["soldiers","tanks"]:["ships"];
const other=(f:{a:number;b:number},id:number)=>f.a===id?f.b:f.a;
const exchange=(w:World,m:Move)=>forceValue(m.outcome.targetLosses,w.prices)-forceValue(m.outcome.actorLosses,w.prices);
const best=<T>(values:readonly T[],rank:(v:T)=>number):T|undefined=>{let x:T|undefined,hi=-Infinity;for(const v of values){const s=rank(v);if(s>hi){hi=s;x=v}}return x};
const bounds=(x:number|undefined,d:number,min=1)=>{const y=x??d;if(!Number.isSafeInteger(y)||y<min)throw Error("Invalid operation budget");return y};
function edgeMoves(w:World,id:number):Move[]{
 const fs=activeFor(w,id),a=nation(w,id);
 return moves({...w,nations:[a,...fs.map(f=>nation(w,other(f,id)))],fronts:fs},a.side,id);
}
const productive=(w:World,ms:readonly Move[],p:Role)=>best(ms.filter(m=>role(m.action)===p&&exchange(w,m)>0),m=>exchange(w,m));
type Counts={attempts:number;previews:number;threatProbes:number;externalReplies:number;memo:WeakMap<World,Map<number,Move[]>>};
function gets(w:World,id:number,counts:Counts){
 // Snapshot-local exact previews. No caching across externally mutable
 // observations, and a changed force/front always has a new world identity.
 let row=counts.memo.get(w);if(!row){row=new Map();counts.memo.set(w,row)}
 const cached=row.get(id);if(cached)return cached;
 const ms=edgeMoves(w,id);counts.previews+=ms.length;row.set(id,ms);return ms;
}
function targetOf(w:World,i:Intent){if(i.kind==="declare")return i.target;if(i.kind!=="attack")return;const f=w.fronts.find(f=>f.id===i.war);return f&&other(f,i.actor);}
/** Discover task in the actual wait-root ADAPTIVE baseline, not by
 * hand-picking a hypothetical legal attack. This intentionally uses separate
 * pressure and recovery continuations. An enemy with no scheduled baseline
 * attack is not magically an urgent threat. Examine the victim's actual
 * preferred productive exchange before/after that resolved action, allowing
 * all modes and targets. The task still remains a hypothesis. */
function missionFrom(w:World,actor:number,group:ReturnType<typeof scopeFrom>,hypotheses:readonly Omit<Hypothesis,"roll">[],counts:Counts,limit:number):OperationMission{
 const side=nation(w,actor).side;
 const observed:Array<{before:World;after:World;intent:Attack;outcome:Move["outcome"];victim:number;source:string;step:number;later?:boolean}>=[];
 const candidates:Threat[]=[];
 for(const h of hypotheses){
  const buffer:typeof observed=[];
  const evidence=forecast(w,wait(actor),{kind:"uncommitted"},group,h,counts,(before,after,s,index)=>{
   if(s.intent.kind!=="attack"||!s.outcome||s.victim===undefined||
      nation(before,s.intent.actor).side===side||!group.friends.includes(s.victim))return;
   buffer.push({before,after,intent:s.intent,outcome:s.outcome,victim:s.victim,source:h.id,step:index});
  });
  // A role is relevant only if its owner will actually receive another
  // opportunity in this hypothesis. Still include already-inflicted harm
  // even when no subsequent contact is available.
  for(const c of buffer){c.later=evidence.trace.slice(c.step+1).some(s=>s.intent.actor===c.victim);observed.push(c)}
 }
 // Prefer real major material threats for the limited causal comparison
 // budget. This is nomination (using fixture replacement prices), not a
 // scalar campaign reward. Interleave pressure and recovery before ties.
 const bySource=hypotheses.map(h=>observed.filter(c=>c.source===h.id).sort((a,b)=>forceValue(b.outcome.targetLosses,w.prices)-forceValue(a.outcome.targetLosses,w.prices)));
 const retained:typeof observed=[];
 for(let i=0;retained.length<limit&&bySource.some(g=>g.length>i);i++)for(const g of bySource)if(g[i]&&retained.length<limit)retained.push(g[i]);
 for(const c of retained){
  const from=c.later?adaptiveAttack(c.before,c.victim,{kind:"uncommitted"},counts):undefined;
  const to=c.later?adaptiveAttack(c.after,c.victim,{kind:"uncommitted"},counts):undefined;
  counts.threatProbes++;
  const lane=best(units,u=>c.outcome.targetLosses[u]*unitValue(u,w.prices))!;
  if(!role(c.intent.action)||!c.outcome.targetLosses[lane])continue;
  candidates.push({foe:c.intent.actor,victim:c.victim,lane,role:from?role(from.action)!:unitRole(lane),hostileRole:role(c.intent.action)!,
   expectedAttack:c.intent,before:from?strike(from) as Attack:undefined,after:to?strike(to) as Attack:undefined,
   beforeExchange:from?exchange(c.before,from):0,afterExchange:to?exchange(c.after,to):0,
   hurt:c.outcome.targetLosses[lane]/Math.max(1,nation(c.before,c.victim).units[lane]),
   source:c.source,turn:c.before.turn,hostileActors:[]});
 }
 const disruptions=candidates.filter(t=>t.beforeExchange>t.afterExchange&&t.beforeExchange>0);
 // Absolute loss of the actual preferred exchange (after retargeting)
 // avoids a tiny fleet task dominating a sizeable ground/air operation
 // merely through a larger percent impairment. This is still the cheap
 // baseline's exchange denomination and may miss a qualitatively more
 // important task; disclose nomination as such.
 const contested=best(disruptions,t=>t.beforeExchange-t.afterExchange);
 const threat=contested??best(candidates,t=>t.hurt);
 if(!threat)return {kind:"uncommitted"};
 threat.hostileActors=[...new Set([threat.foe,...observed.filter(o=>o.victim===threat.victim&&o.outcome.targetLosses[threat.lane]>0).map(o=>o.intent.actor)])];
 return {kind:contested?"relief":"denial",threat};
}

function shortlist(w:World,actor:number,cap:number,counts:Counts){
 const own=gets(w,actor,counts),standing=baselineReply(w,actor,"field-trade",counts,own);
 const roots:Intent[]=[];
 const add=(i:Intent|undefined)=>{if(i&&roots.length<cap&&!roots.some(x=>key(i)===key(x)))roots.push(i)};
 add(wait(actor));add(standing);
 // Make materially different mechanisms contend BEFORE filling the
 // budget with several attack modes against the same adversary. The
 // cap still excludes candidates; it is not a tactical doctrine.
 const targets=[...new Set(own.map(m=>m.target))];
 const perFront=targets.map(id=>best(own.filter(m=>m.target===id&&m.action.kind!=="FORTIFY"),m=>exchange(w,m))).filter((m):m is Move=>!!m).map(strike);
 const prepared=prepareOpportunity(w).propose(actor,{targets:8,attacks:Math.max(12,cap)});
 counts.previews+=prepared.diagnostics.attackPreviews;
 const closing=own.filter(m=>m.outcome.targetResistanceLost>=view(w.fronts.find(f=>f.id===m.war)!,actor).targetResistance)
  .sort((a,b)=>exchange(w,b)-exchange(w,a)).map(strike);
 const fortify=own.filter(m=>m.action.kind==="FORTIFY").sort((a,b)=>view(w.fronts.find(f=>f.id===a.war)!,actor).actorResistance-view(w.fronts.find(f=>f.id===b.war)!,actor).actorResistance).map(strike);
 const lanes=["aircraft","tanks","soldiers","ships"] as const;
 const laneRows=targets.map(id=>lanes.map(lane=>best(own.filter(m=>m.target===id&&m.outcome.targetLosses[lane]>0),m=>m.outcome.targetLosses[lane])).filter((m):m is Move=>!!m).map(strike));
 const buys=prepared.intents.filter(i=>i.kind==="buy"),declares=prepared.intents.filter(i=>i.kind==="declare");
 // One useful mechanism of each kind, then distinct active fronts;
 // fill remaining room by interleaving lanes and procurement/deployment.
 for(const row of [buys,declares,closing,fortify])add(row[0]);
 for(const i of perFront)add(i);
 const groups=[...laneRows,buys,declares,closing,fortify];
 for(let k=0;roots.length<cap&&groups.some(g=>g.length>k);k++)for(const g of groups)add(g[k]);
 for(const i of prepared.intents)add(i);
 return {roots,standing};
}
function scopeFrom(w:World,actor:number,roots:readonly Intent[],maxFoes:number,maxAllies:number,counts:Counts){
 const side=nation(w,actor).side,allFoes=[...new Set([...activeFor(w,actor).map(f=>other(f,actor)),...roots.flatMap(i=>i.kind==="declare"?[i.target]:[])])];
 // Every evaluated declaration target is represented in the common contact
 // schedule (discard overflow candidates rather than invent unopposed targets).
 const foes=allFoes.slice(0,maxFoes);
 const neighbors=[...new Set(foes.flatMap(id=>activeFor(w,id).map(f=>other(f,id))))].filter(id=>id!==actor&&nation(w,id).side===side);
 // Prefer victims actually threatened by the baseline opposing attack
 // proposals, not first unrelated ally on its roster. Bound the local
 // group; larger connected components and displaced victims remain
 // an explicit limitation.
 const endangered=foes.flatMap(id=>{
  const ms=gets(w,id,counts);
  const p=best(ms,m=>forceValue(m.outcome.targetLosses,w.prices)),f=best(ms,m=>exchange(w,m));
  return [p?.target,f?.target].filter((id):id is number=>id!==undefined&&id!==actor&&nation(w,id).side===side);
 });
 const friends=[...new Set([actor,...endangered,...neighbors])].slice(0,maxAllies);
 return {foes,friends};
}
function buy(w:World,id:number,r:Role):Buy|undefined{
 const n=nation(w,id);
 const available=roleUnits(r).flatMap(unit=>{const q=Math.floor(buyable(n,unit,w,Infinity,n.desired[unit]));return q?[{kind:"buy",actor:id,unit,quantity:q} as Buy]:[]});
 // Ground purchases compete for the actual role. Prefer a larger fraction
 // of stated desired inventory; no reconstitution without a real contact.
 return best(available,b=>b.quantity/Math.max(1,n.desired[b.unit]));
}
function adaptiveAttack(w:World,id:number,mission:OperationMission,counts:Counts):Move|undefined{
 const all=gets(w,id,counts);
 const profitable=all.filter(m=>!!role(m.action)&&exchange(w,m)>0);
 if(mission.kind!=="uncommitted"){
  const t=mission.threat;
  if(id===t.victim){
   // A victim may redirect its actual role against *another* opponent.
   // Do not demand that it repeats an obsolete named attack.
   const use=productive(w,all,t.role),pivot=best(profitable,m=>exchange(w,m));
   if(use&&(!pivot||exchange(w,use)>=exchange(w,pivot)))return use;
   if(pivot)return pivot;
  }
  const task=profitable.filter(m=>t.hostileActors.includes(m.target)&&roleUnits(t.hostileRole).some(u=>m.outcome.targetLosses[u]>0));
  // Convert loss count to local replacement denomination *within the
  // hostile actor's participation role*, never to a control bonus.
  const rank=(m:Move)=>roleUnits(t.hostileRole).reduce((v,u)=>v+m.outcome.targetLosses[u]*unitValue(u,w.prices),0);
  const hit=best(task,rank);if(hit)return hit;
 }
 // Candidate exchanges are a rough primitive chooser when no task is
 // presently attainable. In final exercise use only an actual useful
 // attack, do not claim a declaration or buy as pressure.
 return best(profitable,m=>exchange(w,m));
}
/** Same direct exchange/pressure comparator as R1 for current attack
 * contacts, but enumerate once and count those previews. The independent
 * recovery/idle declaration policies still call their own helpers. Count
 * those calls separately (their transitive preview work is not included). */
function baselineReply(w:World,id:number,style:"field-trade"|"pressure",counts:Counts,known?:Move[],exercise=false):Intent{
 const all=known??gets(w,id,counts),rank=(m:Move)=>style==="pressure"?forceValue(m.outcome.targetLosses,w.prices):exchange(w,m);
 const hit=best(all,rank);
 if(hit&&rank(hit)>0)return strike(hit);
 if(exercise||!w.campaign?.declarations)return wait(id);
 counts.externalReplies++;return localReply(w,id,style);
}
function friendlyReply(w:World,id:number,mission:OperationMission,counts:Counts,recover:boolean,exercise:boolean):Intent{
 if(!canAct(w,id))return wait(id);
 const hit=adaptiveAttack(w,id,mission,counts);
 if(!exercise&&recover){
  const required=mission.kind!=="uncommitted"?(id===mission.threat.victim?mission.threat.role:role(hit?.action??{kind:"FORTIFY"})):role(hit?.action??{kind:"FORTIFY"});
  const picks=required?[buy(w,id,required)]:["air","ground","naval"].map(p=>buy(w,id,p as Role));
  for(const b of picks){
   if(!b)continue;
   // A procurement contact is only chosen when it actually improves the
   // *next available strike* within its role in the reached state.
   const r=resolveIntent(w,b);counts.attempts++;
   if(r.status!=="executed")continue;
   const next=adaptiveAttack(r.world,id,mission,counts);
   if(next&&(!hit||exchange(r.world,next)>exchange(w,hit))&&role(next.action)===unitRole(b.unit))return b;
  }
 }
 if(hit)return strike(hit);
 // Attempt only an exact currently legal declaration nominated by the
 // existing cheap baseline. No extra contacts when we open a war.
 if(!exercise&&w.campaign?.declarations){counts.externalReplies++;return localReply(w,id,"field-trade")}
 return wait(id);
}
function forecast(start:World,root:Intent,mission:OperationMission,group:ReturnType<typeof scopeFrom>,h:Hypothesis,counts:Counts,observe?:(before:World,after:World,step:Step,index:number)=>void):OperationEvidence{
 let w=start;const trace:Step[]=[];
 const side=nation(start,root.actor).side;
 const step=(intent:Intent,exercise=false,roll?:number)=>{
  const before=w,victim=targetOf(w,intent),r=resolveIntent(w,intent,roll);counts.attempts++;w=r.world;
  const event={turn:w.turn,intent,status:r.status,outcome:r.resolved,victim,exercise};
  observe?.(before,w,event,trace.length);
  trace.push(event);
 };
 const go=(t:number)=>{while(w.turn<t&&w.turn<w.endTurn)w=advanceCalendar(w)};
 step(root,false,h.roll);
 const reset=start.turn+12-start.turn%12;
 const deadline=reset-start.turn<=3&&start.campaign?.autoPurchase===false&&reset+1<start.endTurn;
 function wave(ids:readonly number[],exercise=false,recover=false){
  for(const id of ids){
   if(w.turn>=w.endTurn||!canAct(w,id))continue;
   const ours=nation(w,id).side===side;
   // Distinct adaptive opponent: pressure in first hypothesis, real
   // competitive procurement in second. Last wave always exercises
   // possible pressure rather than counting the purchased inventory.
   let i:Intent;
   if(ours)i=friendlyReply(w,id,mission,counts,recover,exercise);
   else if(!exercise&&h.recovery){counts.externalReplies++;i=recoveryReply(w,id)}
   else i=baselineReply(w,id,h.recovery?"field-trade":"pressure",counts,undefined,exercise);
   step(i,exercise);
  }
 }
 const ordered=h.foeFirst?[...group.foes,...group.friends]:[...group.friends,...group.foes];
 // One first-window contact per other participant. An extra root contact
 // exists only in the explicitly distinct repeat hypothesis.
 wave(ordered.filter(id=>id!==root.actor));
 if(deadline){
  if(h.repeat&&reset-1>start.turn){go(reset-1);wave([root.actor],false,true)}
  go(reset);wave(ordered,false,true);
  go(Math.min(start.endTurn-1,reset+1));
 }else{
  go(Math.min(start.endTurn-1,start.turn+1));
  if(w.turn>start.turn&&w.turn+1<start.endTurn&&h.repeat)wave(ordered,false,true);
  go(Math.min(start.endTurn-1,start.turn+2));
 }
 // At least one separate calendar boundary for common exercise. No free
 // repeated same-turn contact when the campaign ends at the root turn.
 if(w.turn>start.turn)wave(ordered,true);
 const hostileLoss=zeroUnits(),ownLoss=zeroUnits(),otherOwnLoss=zeroUnits(),enemyLoss=zeroUnits(),ownSpend=zeroResources();
 const task=mission.kind==="uncommitted"?undefined:mission.threat;
 let victimExchange=0,victimRoleUsed=false,victimProductive=false,hostileDamage=0,finalHostileDamage=0;
 const rootExercise:OperationEvidence["rootExercise"]={exchange:0,inflicted:zeroUnits(),loss:zeroUnits()};
 const rootPurchased=zeroUnits(),rootPurchasedBeforeReset=zeroUnits(),rootGrants=zeroResources();
 const exerciseByActor:OperationEvidence["exerciseByActor"]={};let ownExercise=0,enemyExercise=0;
 for(const s of trace)if(s.intent.actor===root.actor&&s.status==="executed"){
  if(s.intent.kind==="buy"){rootPurchased[s.intent.unit]+=s.intent.quantity;if(s.turn<reset)rootPurchasedBeforeReset[s.intent.unit]+=s.intent.quantity;}
  if(s.exercise&&s.outcome){rootExercise.intent=s.intent;rootExercise.inflicted=s.outcome.targetLosses;rootExercise.loss=s.outcome.actorLosses;
   rootExercise.exchange=forceValue(s.outcome.targetLosses,w.prices)-forceValue(s.outcome.actorLosses,w.prices)}
 }
 const beforeRoot=nation(start,root.actor),afterRoot=nation(w,root.actor);
 for(const k of resources)rootGrants[k]=afterRoot.bankNet[k]-beforeRoot.bankNet[k];
 for(const s of trace){
  if(!s.outcome||s.intent.kind!=="attack")continue;
  if(s.exercise){
   const actorSide=nation(start,s.intent.actor).side,x=forceValue(s.outcome.targetLosses,w.prices)-forceValue(s.outcome.actorLosses,w.prices);
   exerciseByActor[s.intent.actor]={side:actorSide,exchange:x,inflicted:s.outcome.targetLosses,loss:s.outcome.actorLosses};
   // The opposed later exercise is not a hypothetical availability bonus.
   if(actorSide===side)ownExercise+=x;else enemyExercise+=x;
  }
  if(task&&s.exercise&&s.intent.actor===task.victim){
   const x=forceValue(s.outcome.targetLosses,w.prices)-forceValue(s.outcome.actorLosses,w.prices);
   victimExchange=x;victimProductive=x>0;victimRoleUsed=x>0&&role(s.intent.action)===task.role;
  }
  if(task&&task.hostileActors.includes(s.intent.actor)&&s.victim!==undefined&&nation(start,s.victim).side===side){
   // Include pivots to another ally. Do not "protect" the named victim
   // merely by allowing this foe to focus another member instead.
   for(const u of units)hostileLoss[u]+=s.outcome.targetLosses[u];
   const v=s.outcome.targetLosses[task.lane];
   hostileDamage+=v;if(s.exercise)finalHostileDamage+=v;
  }
 }
 const ending=new Map(w.nations.map(n=>[n.id,n]));
 for(const n of start.nations){
  const after=ending.get(n.id)!,own=n.side===side;
  for(const u of units){
   const loss=after.loss[u]-n.loss[u];
   (own?ownLoss:enemyLoss)[u]+=loss;
   if(own&&n.id!==task?.victim)otherOwnLoss[u]+=loss;
  }
  if(own)for(const k of resources)ownSpend[k]+=after.spent[k]-n.spent[k];
 }
 const victim=task?nation(w,task.victim):undefined,threat=task?nation(w,task.foe):undefined;
 return {hypothesis:h,trace,victimRoleUsed,victimProductive,victimExchange,victimLoss:victim&&task?victim.loss[task.lane]-nation(start,task.victim).loss[task.lane]:0,
  hostileLoss,hostileDamage,finalHostileDamage,ownLoss,otherOwnLoss,enemyLoss,ownSpend,
  victimRemaining:victim&&task?victim.units[task.lane]:undefined,
  threatRemaining:threat?.units,rootExercise,rootPurchased,rootPurchasedBeforeReset,rootGrants,rootRemaining:afterRoot.units,exerciseByActor,ownExercise,enemyExercise};
}
function dominates(a:Row,b:Row,mission:OperationMission,common=false){
 let strict=false;
 for(let i=0;i<a.evidence.length;i++){
  const x=a.evidence[i],y=b.evidence[i];
  const task=mission.kind==="relief"?[Number(x.victimProductive)-Number(y.victimProductive),x.victimExchange-y.victimExchange,y.victimLoss-x.victimLoss]:
   mission.kind==="denial"?[y.hostileDamage-x.hostileDamage,y.finalHostileDamage-x.finalHostileDamage]:[];
  const diffs=[...task,...(common?[x.ownExercise-y.ownExercise,y.enemyExercise-x.enemyExercise]:[]),...units.flatMap(u=>[y.ownLoss[u]-x.ownLoss[u],x.enemyLoss[u]-y.enemyLoss[u]]),...resources.map(r=>y.ownSpend[r]-x.ownSpend[r])];
  if(diffs.some(d=>d<0))return false;strict||=diffs.some(d=>d>0);
 }
 return strict;
}
const worstLoss=(xs:Row,metric:(e:OperationEvidence)=>number)=>Math.max(...xs.evidence.map(metric));
const floor=(xs:Row,metric:(e:OperationEvidence)=>number)=>Math.min(...xs.evidence.map(metric));
/** Explicit role-first decision tree. A named threatened task is allowed to
 * take priority over cheaper unrelated exchanges, not silently trade all
 * the objectives in one number. Corresponding incurred physical/economic
 * tradeoffs stay in the frontier/report. */
function choose(w:World,mission:OperationMission,frontier:Row[],standing:Intent){
 const costs=(r:Row)=>worstLoss(r,e=>forceValue(e.ownLoss,w.prices));
 const stand=frontier.find(r=>key(r.intent)===key(standing));
 const by=(cmp:(a:Row,b:Row)=>number)=>[...frontier].sort((a,b)=>cmp(a,b)||costs(a)-costs(b)||Number(key(b.intent)===key(standing))-Number(key(a.intent)===key(standing)))[0];
 if(mission.kind==="relief"){
  // First keep an actually demonstrated productive secondary contact
  // viable (not merely hold military). Once preserved, minimize concrete
  // cumulative harm to its participation lane, including self casualties.
  const hasExercise=frontier.some(r=>r.evidence.some(e=>e.trace.some(s=>s.exercise&&s.intent.actor===mission.threat.victim)));
  if(hasExercise){
   const row=by((a,b)=>floor(b,e=>Number(e.victimProductive))-floor(a,e=>Number(e.victimProductive))||
    worstLoss(a,e=>e.victimLoss)-worstLoss(b,e=>e.victimLoss)||
    worstLoss(a,e=>e.hostileDamage)-worstLoss(b,e=>e.hostileDamage)||
    floor(b,e=>e.victimExchange)-floor(a,e=>e.victimExchange));
   return {row,reason:"preserve actual productive victim role through common later contact; then reduce its realized losses"};
  }
 }
 if(mission.kind!=="uncommitted"){
  // Minimize hostile use after competing contact and procurement. Use
  // all-the-window damage before the last particular contact: finishing
  // a war or spending MAP cannot hide the pressure already inflicted.
  const row=by((a,b)=>worstLoss(a,e=>e.hostileDamage)-worstLoss(b,e=>e.hostileDamage)||
    worstLoss(a,e=>e.finalHostileDamage)-worstLoss(b,e=>e.finalHostileDamage)||
    worstLoss(a,e=>e.victimLoss)-worstLoss(b,e=>e.victimLoss));
  return {row,reason:"deny concrete hostile use including changed targets and later exercise"};
 }
 // There is no observed task that warrants overriding the exchange
 // baseline. Prefer it only if still nondominated. Don't promote a fixed
 // war-state reward or invented global strategy to break the tie.
 return {row:stand??by(()=>0),reason:"no observed threatened attack role; keep surviving direct comparator or cheaper nondominated alternative"};
}
export function decideOperation(w:World,actor:number,options:OperationOptions={}):OperationDecision{
 const cap=bounds(options.candidates,12,2),maxFoes=bounds(options.maxFoes,9),maxAllies=bounds(options.maxAllies,3,2),probe=bounds(options.threatProbes,8);
 const counts:Counts={attempts:0,previews:0,threatProbes:0,externalReplies:0,memo:new WeakMap()};
 if(!canAct(w,actor)||w.turn>=w.endTurn)return {choice:wait(actor),mission:{kind:"uncommitted"},standing:wait(actor),alternatives:[],
  frontier:[],unresolved:false,reason:"inactive",attempts:0,previews:0,threatProbes:0,externalReplies:0,scope:{foes:[],friends:[]}};
 const {roots,standing}=shortlist(w,actor,cap,counts);
 const rolls=options.rootRolls??[undefined];
 if(!rolls.length||rolls.some(x=>x!==undefined&&(!Number.isFinite(x)||x<0||x>=1)))throw Error("Invalid root roll");
 const near=12-w.turn%12<=3&&w.campaign?.autoPurchase===false;
 const hs:Omit<Hypothesis,"roll">[]=[{id:"pressure",foeFirst:true,recovery:false,repeat:false},{id:"recover",foeFirst:false,recovery:true,repeat:false}];
 if(options.fullPanel)hs.push({id:"pressure-after",foeFirst:false,recovery:false,repeat:false},{id:"recover-before",foeFirst:true,recovery:true,repeat:false});
 if(near)hs.push({id:"repeat",foeFirst:true,recovery:true,repeat:true});
 const group=scopeFrom(w,actor,roots,maxFoes,maxAllies,counts);
 // The balanced comparator uses the SAME independent friendly continuation
 // after every candidate. Do not bias its opponent selection or friendly
 // follow-up toward a single task mined from the wait trajectory.
 const mission:OperationMission=options.posture==="balanced"?{kind:"uncommitted"}:missionFrom(w,actor,group,hs,counts,probe);
 const alternatives=roots.filter(i=>i.kind!=="declare"&&i.kind!=="attack"||group.foes.includes(targetOf(w,i)!)).map(intent=>({intent,evidence:rolls.flatMap(roll=>hs.map(h=>forecast(w,intent,mission,group,{...h,roll},counts)))}));
 const frontier=alternatives.filter(b=>!alternatives.some(a=>a!==b&&dominates(a,b,mission,options.posture==="balanced")));
 const protection=choose(w,mission,frontier,standing);
 // Separate initiative objective. Only nominate when an actual changed
 // procurement/funding consequence produces a stronger later executed
 // root exchange on at least one matched hypothesis, none worse. Extra
 // stock, purchase or access flags alone do not get credit.
 const initiativeAgainst=(base:Row)=>{
  const feasible=frontier.filter(r=>r.evidence.some((e,i)=>{
   const b=base.evidence[i];
   return resources.some(k=>e.rootGrants[k]>b.rootGrants[k])||units.some(u=>e.rootPurchased[u]>b.rootPurchased[u]);
  })&&r.evidence.every((e,i)=>e.rootExercise.exchange>=base.evidence[i].rootExercise.exchange&&
   e.rootExercise.intent!==undefined&&
   (!base.evidence[i].victimProductive||e.victimProductive))&&
   r.evidence.some((e,i)=>e.rootExercise.exchange>base.evidence[i].rootExercise.exchange));
  return best(feasible,r=>floor(r,e=>e.rootExercise.exchange));
 };
 const incentive=initiativeAgainst(protection.row),direct=frontier.find(r=>key(r.intent)===key(standing));
 // Balanced is a reference for a stated *military initiative without
 // conceding immediate net military exchange* objective, not a general
 // campaign value. Evaluate common later actual group use, not the loss
 // of a nominated role. Tradeoffs stay unresolved instead of converting
 // a ship lane or inventory flag into artificial campaign points.
 const directRow=alternatives.find(r=>key(r.intent)===key(standing));
 let balanced=protection;
 if(directRow){
  const net=(e:OperationEvidence)=>forceValue(e.enemyLoss,w.prices)-forceValue(e.ownLoss,w.prices);
  const improvements=frontier.filter(r=>r!==directRow&&r.evidence.every((e,i)=>{
   const b=directRow.evidence[i];
   return e.ownExercise>=b.ownExercise&&e.enemyExercise<=b.enemyExercise&&net(e)>=net(b);
  })&&r.evidence.some((e,i)=>{
   const b=directRow.evidence[i];return e.ownExercise>b.ownExercise||e.enemyExercise<b.enemyExercise;
  }));
  const worstLaterGain=(r:Row)=>floor(r,e=>e.ownExercise-e.enemyExercise);
  // An expiring procurement opportunity is not another bonus: compare
  // actual purchased inventory across the reset, then actual use by every
  // participant. Will earlier procurement improve the later operation
  // without impairing ANY other exercised friendly contact or allowing a
  // better opposing one? Unlike the non-deadline branch this can accept
  // a worse earlier exchange for a real, non-recoverable later option.
  const deadline=frontier.filter(r=>r.intent.kind==="buy"&&r.evidence.some((e,i)=>
   e.trace.some(t=>t.exercise&&t.turn>=w.turn+12-w.turn%12)&&units.some(u=>e.rootPurchasedBeforeReset[u]>directRow.evidence[i].rootPurchasedBeforeReset[u]&&e.rootPurchased[u]>directRow.evidence[i].rootPurchased[u]))&&r.evidence.every((e,i)=>{
    const b=directRow.evidence[i];
    return group.friends.every(id=>(e.exerciseByActor[id]?.exchange??0)>=(b.exerciseByActor[id]?.exchange??0))&&
     group.foes.every(id=>(e.exerciseByActor[id]?.exchange??0)<=(b.exerciseByActor[id]?.exchange??0));
   })&&r.evidence.some((e,i)=>e.ownExercise>directRow.evidence[i].ownExercise));
  const expiry=near&&best(deadline,worstLaterGain)||undefined;
  const row=expiry??best(improvements,worstLaterGain)??best(frontier.filter(r=>dominates(r,directRow,mission,true)),worstLaterGain);
  balanced=row?{row,reason:expiry?"use a purchase before reset that the standing continuation does not recover; later actual group exercise improves with no participant's exercised role displaced (earlier trade and spend remain explicit costs)":"actual opposed later group exercise or physical outcome improves without conceding the paired military tradeoff"}:
   direct?{row:direct,reason:"no demonstrated group-wide later opportunity improvement without conceding observed military trade; retain standing comparator"}:protection;
 }
 const selected=options.posture==="balanced"?balanced:
  options.posture==="initiative"&&incentive?{row:incentive,reason:"actual funding/recovery enables a stronger later executed root exchange; separate initiative posture"}:protection;
 return {choice:selected.row.intent,mission,standing,alternatives,frontier,unresolved:frontier.length>1,reason:selected.reason,attempts:counts.attempts,previews:counts.previews,threatProbes:counts.threatProbes,externalReplies:counts.externalReplies,scope:group,
  protectionChoice:protection.row.intent,initiativeAlternative:incentive?.intent};
}
export const operationController=(options:OperationOptions={}):Controller=>(w,ready)=>{
 // Coordinate same-group only by an explicitly hypothetical own plan.
 // The final submitted intents must be legal in the original observation.
 let plan=w;
 return ready.map(id=>{
  let i=decideOperation(plan,id,options).choice;
  const r=resolveIntent(w,i);
  if(r.status!=="executed"&&r.status!=="wait")i=decideOperation(w,id,options).choice;
  plan=resolveIntent(plan,i).world;return i;
 });
};
