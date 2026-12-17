/** Independent hand-written tactical comparator. Root proposals and replies
 * use legal state transitions; no war-flag/resistance/slot reward.
 * Bounded local judgment, NOT a campaign endpoint evaluator. */
import {competingNextTurnStrikes,prepareOpportunity,type CompetingStrike} from "./opportunity.ts";
import {contactRoll,resolveIntent,strike,type Controller,type Intent} from "./contact-scheduler.ts";
import {activeFor,advanceCalendar,canAct,canDeclare,declarationIndex,forceValue,moves,nation,opposite,resolveMove,score,sideMetrics,slots,stocksValue,view,front,type Move,type Side,type World} from "./world.ts";

export type ReplyStyle="trade"|"pressure"|"field-trade";
export type RoutineAim="suppress"|"preserve"|"attrit";
export interface RoutineOptions {aim?:RoutineAim;candidates?:number;alliedContacts?:number;refine?:boolean;combatHypotheses?:readonly number[]}
type Step={turn:number;intent:Intent;executed:boolean;loss:number;inflicted:number};
export interface RoutineOutcome {
 ownLoss:number;enemyLoss:number;ownField:number;enemyField:number;
 ownAssets:number;enemyAssets:number;ownAircraft:number;enemyAircraft:number;trace:Step[];
}
type Forecast={order:"foe-first"|"ally-first";reply:ReplyStyle;cadence:"sparse"|"dense";seed?:number;outcome:RoutineOutcome};
export interface RoutineAlternative {intent:Intent;forecasts:Forecast[]}
export interface RoutineDecision {choice:Intent;alternatives:RoutineAlternative[];frontier:RoutineAlternative[];transitions:number;scope:{friends:number[];foes:number[];links:OpportunityLink[]};resourceConflicts:CompetingStrike[];refinement?:{cutoff:number;truncated:boolean;alternatives:RoutineAlternative[];frontier:RoutineAlternative[]}}
const wait=(actor:number):Intent=>({kind:"wait",actor});
const other=(f:{a:number;b:number},id:number)=>f.a===id?f.b:f.a;
function directScore(w:World,m:Move,style:ReplyStyle){
 const o=m.outcome,enemy=forceValue(o.targetLosses,w.prices);
 const own=forceValue(o.actorLosses,w.prices)+stocksValue(o.consumption,w.prices);
 // Distinct reply assumptions, not universal strategy.
 return style==="pressure"?enemy:style==="field-trade"?enemy-forceValue(o.actorLosses,w.prices):enemy-own+o.loot+o.moneyDestroyed;
}
function directStrike(w:World,actor:number,style:ReplyStyle,onlyWar?:number):Move|undefined{
 let best:Move|undefined,v=0;
 for(const m of moves(w,nation(w,actor).side,actor)){
  if(onlyWar!==undefined&&m.war!==onlyWar)continue;
  const x=directScore(w,m,style);
  if(x>v){v=x;best=m;}
 }
 return best;
}
/** Non-recursive fallback; considers opening favorable contact, rather
 * than getting rewarded simply for declaring. Distinct weak comparator. */
export function localReply(w:World,actor:number,style:ReplyStyle,targets?:readonly number[]):Intent{
 if(!canAct(w,actor)||w.turn>=w.endTurn)return wait(actor);
 const hit=directStrike(w,actor,style);
 if(hit)return strike(hit);
 if(!w.campaign?.declarations)return wait(actor);
 const legal=declarationIndex(w).targets(actor),available=targets?legal.filter(n=>targets.includes(n.id)):legal;
 const sample=available.length<=3?available:[available[0],available[Math.floor(available.length/2)],available.at(-1)!];
 let selected:Intent=wait(actor),best=0;
 for(const d of sample){
  const candidate:Intent={kind:"declare",actor,target:d.id,type:"ORDINARY"};
  const after=resolveIntent(w,candidate).world,war=after.fronts.at(-1)!;
  const own=directStrike(after,actor,style,war.id);
  if(!own)continue;
  const reply=directStrike(after,d.id,style,war.id);
  const score=directScore(after,own,style)-(reply?directScore(after,reply,style):0);
  if(score>best){best=score;selected=candidate;}
 }
 return selected;
}
export const localController=(style:ReplyStyle):Controller=>(w,ready)=>ready.map(actor=>localReply(w,actor,style));
function shortlist(w:World,actor:number,cap:number){
 const options=prepareOpportunity(w).propose(actor,{targets:3,attacks:18}).intents;
 const rows=["attack","declare","buy"].map(k=>options.filter(i=>i.kind===k));
 const out:Intent[]=[wait(actor)];
 for(let i=0;i<Math.max(0,...rows.map(r=>r.length))&&out.length<cap;i++)
  for(const r of rows)if(r[i]&&out.length<cap)out.push(r[i]);
 return out;
}
/** Common actor scope across candidates; never give a declaration extra
 * free opportunities. All incident foes and proposed targets can reply.
 * Nearby allies are bounded & chosen on the original observation. */
type OpportunityLink={actor:number;target:number;change:"open"|"close";producer:Intent};
function scope(w:World,actor:number,options:readonly Intent[],alliedCap:number){
 const side=nation(w,actor).side;
 const foes=[...new Set([...activeFor(w,actor).map(f=>other(f,actor)),
  ...options.flatMap(i=>i.kind==="declare"?[i.target]:[])])];
 const related=new Map<number,number>(),foeSet=new Set(foes);
 // Discover actual changed declaration prerequisites, not a score bonus.
 // The common scope contains a bounded sample of actors able to exploit
 // an opened OR preserved contact in another alternative. Search all
 // crossed endpoints until eligible, never forge a follow-on.
 const links:OpportunityLink[]=[],prospective=new Set<number>(),novelFoes=new Set<number>();
 if(w.campaign?.declarations){
  const index=declarationIndex(w),before=nation(w,actor);
  for(const i of options){
   if(i.kind==="wait"||i.kind==="declare")continue;
   const r=resolveIntent(w,i);if(r.status!=="executed")continue;
   const after=nation(r.world,actor),delta=index.forwardRangeDelta(score(before),score(after),side);
   const record=(a:number,d:number,change:"open"|"close")=>{
    if(!links.some(x=>x.actor===a&&x.target===d&&x.change===change)){
     links.push({actor:a,target:d,change,producer:i});
     if(a!==actor)prospective.add(a);if(!foeSet.has(d))novelFoes.add(d);
    }
   };
   const opened=slots(w,actor).off>slots(r.world,actor).off?index.rangeTargets(score(after),side):delta.opened;
   for(const d of opened)if(!canDeclare(w,before,d)&&canDeclare(r.world,after,nation(r.world,d.id))){record(actor,d.id,"open");break;}
   for(const d of delta.lost)if(canDeclare(w,before,d)&&!canDeclare(r.world,after,nation(r.world,d.id))){record(actor,d.id,"close");break;}
   if(i.kind==="attack"){
    const f=activeFor(w,actor).find(f=>f.id===i.war)!;
    const d=nation(w,other(f,actor)),changed=nation(r.world,d.id);
    const inverse=index.rangeDelta(score(d),score(changed),d.side);
    // Another ally's declaration can also be precluded by protection,
    // release, etc. after resolution; include actual before/after tests.
    const prospectiveLost=(changed.beigeUntil??0)>w.turn&&(d.beigeUntil??0)<=w.turn?index.declarers(d.id):inverse.lost;
    for(const a of inverse.opened)if(a.id!==actor&&!canDeclare(w,a,d)&&canDeclare(r.world,nation(r.world,a.id),changed)){record(a.id,d.id,"open");break;}
    for(const a of prospectiveLost)if(a.id!==actor&&canDeclare(w,a,d)&&!canDeclare(r.world,nation(r.world,a.id),changed)){record(a.id,d.id,"close");break;}
   }
  }
 }
 for(const d of [...novelFoes].slice(0,3)){foes.push(d);foeSet.add(d);}

 for(const f of w.fronts)if(f.status==="active"){
  if(foeSet.has(f.a)&&nation(w,f.b).side===side&&f.b!==actor)related.set(f.b,(related.get(f.b)??0)+1);
  if(foeSet.has(f.b)&&nation(w,f.a).side===side&&f.a!==actor)related.set(f.a,(related.get(f.a)??0)+1);
 }
 const existing=[...related].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).map(([id])=>id);
 const novel=[...prospective],pool:number[]=[];
 for(let j=0;j<Math.max(existing.length,novel.length);j++)for(const id of [novel[j],existing[j]])if(id!==undefined&&!pool.includes(id))pool.push(id);
 const friends=[actor,...pool.slice(0,Math.max(0,alliedCap-1))];
 return {friends,foes,links};
}
function forecast(start:World,first:Intent,side:Side,group:ReturnType<typeof scope>,order:Forecast["order"],reply:ReplyStyle,cadence:Forecast["cadence"],aim:RoutineAim,cutoff=Math.min(start.endTurn,start.turn+1),seed?:number):RoutineOutcome{
 let w=start;const trace:Step[]=[];
 const doIt=(i:Intent,offset:number)=>{
  const roll=seed===undefined?undefined:contactRoll(seed,{turn:w.turn,offset,actor:i.actor,initiative:0});
  const r=resolveIntent(w,i,roll),o=r.resolved;
  trace.push({turn:w.turn,intent:i,executed:r.status==="executed",loss:o?forceValue(o.actorLosses,w.prices):0,inflicted:o?forceValue(o.targetLosses,w.prices):0});
  w=r.world;
 };
 doIt(first,0);
 // Equal opportunity and common time cutoff, not actual future activity.
 const contacts=order==="foe-first"?[...group.foes,...group.friends]:[...group.friends,...group.foes];
 const wave=(firstWave:boolean)=>{for(const id of contacts){
  if(firstWave&&cadence==="sparse"&&id===first.actor)continue;
  const own=nation(w,id).side===side;
  doIt(localReply(w,id,own?(aim==="suppress"?"field-trade":"trade"):reply,own?group.foes:group.friends),1);
 }};
 wave(true);
 while(w.turn<cutoff){
  w=advanceCalendar(w);
  // Equal calendar advancement; synthetic contact density, not the actual
  // future schedule. Both include the first next-turn contact; after that
  // dense/sparse hypotheses have different repeat intervals.
  const elapsed=w.turn-start.turn;
  if(w.turn<w.endTurn&&(elapsed===1||(elapsed-1)%(cadence==="dense"?2:4)===0))wave(false);
 }
 const a0=sideMetrics(start,side),b0=sideMetrics(start,opposite(side));
 const a=sideMetrics(w,side),b=sideMetrics(w,opposite(side));
 return {ownLoss:a.casualtyValue-a0.casualtyValue,enemyLoss:b.casualtyValue-b0.casualtyValue,
  ownField:a.military-a0.military,enemyField:b.military-b0.military,
  ownAssets:a.assets-a0.assets,enemyAssets:b.assets-b0.assets,ownAircraft:a.units.aircraft,enemyAircraft:b.units.aircraft,trace};
}
const vector=(o:RoutineOutcome)=>[o.ownLoss,-o.enemyLoss,-o.ownField,o.enemyField,-o.ownAssets,o.enemyAssets];
function dominates(a:RoutineAlternative,b:RoutineAlternative){
 let better=false;
 for(let i=0;i<a.forecasts.length;i++){
  const av=vector(a.forecasts[i].outcome),bv=vector(b.forecasts[i].outcome);
  for(let j=0;j<av.length;j++){if(av[j]>bv[j]+1e-6)return false;if(av[j]<bv[j]-1e-6)better=true;}
 }
 return better;
}
function criteria(o:RoutineOutcome,aim:RoutineAim){
 // Explicit posture choices. None sums status rewards or pretends to be
 // a generally valid measure of strategic progress.
 return aim==="preserve"?[-o.ownAssets,-o.ownField,o.enemyField,o.enemyAssets]:
  aim==="attrit"?[o.enemyAssets-o.ownAssets,o.enemyField-o.ownField,o.ownLoss]:
  [o.enemyField-o.ownField,o.enemyAssets-o.ownAssets,o.ownLoss];
}
function compare(a:RoutineAlternative,b:RoutineAlternative,aim:RoutineAim){
 const av=a.forecasts.map(f=>criteria(f.outcome,aim)),bv=b.forecasts.map(f=>criteria(f.outcome,aim));
 for(let k=0;k<av[0].length;k++){
  const x=av.map(v=>v[k]),y=bv.map(v=>v[k]);
  const score=Math.max(...x)-Math.max(...y)||x.reduce((s,v)=>s+v,0)-y.reduce((s,v)=>s+v,0);
  if(score!==0)return score;
 }
 return Number(a.intent.kind!=="wait")-Number(b.intent.kind!=="wait");
}
export function decideRoutine(w:World,actor:number,options:RoutineOptions={}):RoutineDecision{
 const cap=options.candidates??24,alliedCap=options.alliedContacts??3;
 if(!Number.isSafeInteger(cap)||cap<1||!Number.isSafeInteger(alliedCap)||alliedCap<1)throw Error("Invalid routine budget");
 const side=nation(w,actor).side,intents=shortlist(w,actor,cap);
 const resourceConflicts=options.refine?competingNextTurnStrikes(w,actor):[];
 // A real competing expenditure deserves a probe even if its direct
 // attack family was absent from the short shortlist. Wait is retained.
 if(cap>1&&resourceConflicts.length&&!intents.some(i=>JSON.stringify(i)===JSON.stringify(resourceConflicts[0].spend))){
  if(intents.length>=cap)intents.pop();
  intents.push(resourceConflicts[0].spend);
 }
 const group=scope(w,actor,intents,alliedCap);
 const aim=options.aim??"suppress";
 const evaluate=(intent:Intent,cutoff?:number):RoutineAlternative=>{
  const forecasts:Forecast[]=[];
  for(const order of ["foe-first","ally-first"] as const)for(const reply of ["trade","pressure"] as const)for(const cadence of ["sparse","dense"] as const)
   forecasts.push({order,reply,cadence,outcome:forecast(w,intent,side,group,order,reply,cadence,aim,cutoff)});
  // Inspect alternate discrete combat outcomes as well as modal. The
  // same independent synthetic draws at each contact apply to every
  // candidate, never the real execution draw. Not calibrated risk.
  for(const seed of options.combatHypotheses??[411,907])for(const order of ["foe-first","ally-first"] as const)
   forecasts.push({order,reply:"pressure",cadence:"sparse",seed,outcome:forecast(w,intent,side,group,order,"pressure","sparse",aim,cutoff,seed)});
  return {intent,forecasts};
 };
 const alternatives=intents.map(i=>evaluate(i));
 const pareto=(as:RoutineAlternative[])=>as.filter(b=>!as.some(a=>a!==b&&dominates(a,b)));
 const frontier=pareto(alternatives);
 const ordered=[...alternatives].sort((a,b)=>compare(a,b,aim));
 let choice=[...frontier].sort((a,b)=>compare(a,b,aim))[0].intent;
 let refinement:RoutineDecision["refinement"];
 // Escalate ONLY when a root can change a delayed constraint: scope
 // discovery found an actual legal link change, or the current choice
 // can settle a war and alter protection/continued contact. No points
 // for these events; merely inspect alternatives at a longer common cutoff.
 // Keep this explicitly selectable: cheap tactical replies remain cheap.
 const finishes=(i:Intent)=>{
  if(i.kind!=="attack"||!w.campaign)return false;
  const m=resolveMove(w,i.actor,i.war,i.action);
  return !!m&&m.outcome.targetResistanceLost>=view(front(w,i.war),i.actor).targetResistance;
 };
 const finish=ordered.find(a=>finishes(a.intent)),nonfinish=ordered.find(a=>!finishes(a.intent));
 const recoveryFork=w.campaign?.autoPurchase!==false&&alternatives.some(a=>a.forecasts.some(f=>
  f.outcome.ownLoss>0&&Math.abs(f.outcome.ownField)<1e-6||f.outcome.enemyLoss>0&&Math.abs(f.outcome.enemyField)<1e-6));
 if(options.refine&&w.endTurn>w.turn+2&&(finish||group.links.length||recoveryFork||resourceConflicts.length)){
  // Next reset/expiry and actual protection end matter after a closure.
  // A same-cutoff dispatch is used for each selected alternative; no
  // favorable candidate gets a longer future because it created one.
  // Leave two sparse contacts after the nominal protection boundary
  // so a declaration can actually be followed by an attack/reply.
  const requested=w.turn+(finish?34:Math.max(4,12-w.turn%12+(recoveryFork?8:1)));
  const cutoff=Math.min(w.endTurn,requested);
  const selected:Intent[]=[];
  const add=(i:Intent|undefined)=>{if(i&&!selected.some(x=>JSON.stringify(x)===JSON.stringify(i))&&selected.length<5)selected.push(i);};
  add(choice);add(finish?.intent);add(nonfinish?.intent);add(wait(actor));
  for(const l of group.links)add(l.producer);
  for(const l of resourceConflicts)add(l.spend);
  for(const a of ordered)add(a.intent);
  const extended=selected.map(i=>evaluate(i,cutoff)),extendedFrontier=pareto(extended);
  choice=[...extendedFrontier].sort((a,b)=>compare(a,b,aim))[0].intent;
  refinement={cutoff,truncated:cutoff<requested,alternatives:extended,frontier:extendedFrontier};
 }
 const transitions=[...alternatives,...(refinement?.alternatives??[])].reduce((s,a)=>s+a.forecasts.reduce((k,f)=>k+f.outcome.trace.length,0),0);
 return {choice,alternatives,frontier,scope:group,resourceConflicts,transitions,refinement};
}
/** Same-time own coordination: earlier proposed actions are private planning
 * hypotheses, not actual success. Original observation legality is also
 * checked; actual initiative is resolved by scheduler, not by this policy. */
export const routineController=(options:RoutineOptions={}):Controller=>(w,ready)=>{
 let plan=w;const intents:Intent[]=[];
 for(const id of ready){
  const i=decideRoutine(plan,id,options).choice,r=resolveIntent(w,i);
  const selected=r.status==="executed"||r.status==="wait"?i:decideRoutine(w,id,options).choice;
  intents.push(selected);plan=resolveIntent(plan,selected).world;
 }
 return intents;
};
