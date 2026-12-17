/** Offline coalition reference. A contact board is assigned once, then a
 * bounded number of COMPLETE joint alternatives share opposed continuations.
 * No hidden future contacts, actor-by-actor nested search, slot/flag bonuses,
 * or claim that the finite panel is the actual opponent's strategy. */
import {resolveIntent,strike,type Controller,type Intent} from './contact-scheduler.ts';
import {prepareOpportunity} from './opportunity.ts';
import {localReply} from './routine-policy.ts';
import {recoveryReply} from './contest-policy.ts';
import {activeFor,advanceCalendar,canAct,forceValue,moves,nation,opposite,stocksValue,units,zeroUnits,type Side,type World} from './world.ts';
import type {UnitCounts} from './kernel.ts';

/** Explicit experimental order. A cohort stays fixed across all alternatives.
 * Without an order the policy is a military-exchange reference only. */
export type DispatchOrder={kind:'protect'|'suppress';cohort:readonly number[];until:number};
export interface DispatchOptions{
 repairs?:number;futureTurns?:number;activityPanel?:boolean;order?:DispatchOrder;
 /** Number of primitive opportunities in an assumed attended session.
  * 1 retains the separate-contact comparator. No extra MAP or daily buys. */
 sessionRounds?:number;
 /** How many of the current session opportunities remain at its root. */
 rootRounds?:number;
 /** Pure, replaceable opposing reference policies used on the same calendar. */
 replies?:readonly {name:string;controller:Controller}[];
 /** Optional chronological evidence for workshop inspection only. */
 captureExercise?:boolean;
}
type Packet={intent:Intent;value:number;target?:number};
type Exercise={turn:number;round:number;actor:number;target:number;kind:'declare'|'attack';war?:number;loss?:UnitCounts};
type Evidence={reply:string;foeFirst:boolean;cadence:'dense'|'own-sparse';ownLoss:UnitCounts;enemyLoss:UnitCounts;ownSpent:number;enemySpent:number;cohortLoss:UnitCounts;cohortField:UnitCounts;cohortFieldAtWindowEnd:UnitCounts;cohortWindowThrough:number;cohortLaterInflicted:UnitCounts;cohortPostWindowInflicted:UnitCounts;laterOwn:number;laterEnemy:number;invalid:number;exercise:Exercise[];end:World};
type Alternative={intents:Intent[];evidence:Evidence[];changed:string};
export type DispatchResult={intents:Intent[];baseline:Alternative;selected:Alternative;alternatives:Alternative[];unresolved:boolean;transitions:number;repairs:number;reason:string};
const wait=(actor:number):Intent=>({kind:'wait',actor});
const key=(i:Intent)=>JSON.stringify(i);
const net=(w:World,o:NonNullable<ReturnType<typeof resolveIntent>['resolved']>)=>forceValue(o.targetLosses,w.prices)-forceValue(o.actorLosses,w.prices);
function target(w:World,i:Intent){if(i.kind==='declare')return i.target;if(i.kind==='attack'){const f=w.fronts.find(f=>f.id===i.war);return f&&(f.a===i.actor?f.b:f.a);}}
/** Actual enemies relevant to a fixed suppression or protection order.
 * Protection follows current threats to the protected members; it does
 * not assume that every hostile nation will attack them. */
function objectives(w:World,order?:DispatchOrder):Set<number>|undefined{
 if(!order||w.turn>order.until)return;
 const cohort=new Set(order.cohort);
 if(order.kind==='suppress')return cohort;
 const threats=new Set<number>();
 for(const f of w.fronts)if(f.status==='active'){
  if(cohort.has(f.a))threats.add(f.b);
  if(cohort.has(f.b))threats.add(f.a);
 }
 return threats;
}
function packets(w:World,ready:readonly number[],focus?:ReadonlySet<number>){
 const p=prepareOpportunity(w),direct=new Map<number,Packet[]>();
 // The shared board already computes exact local attack previews for
 // each ready actor. Do not run a second full-side combat enumeration.
 for(const id of ready){
  const proposed=p.propose(id,{targets:8,attacks:0,focusTargets:focus});
  const attacks=proposed.attackMoves.map(m=>({intent:strike(m),value:net(w,m.outcome),target:m.target})).sort((a,b)=>b.value-a.value||key(a.intent).localeCompare(key(b.intent)));
  const other=proposed.intents.filter(i=>i.kind!=='attack');
  const fallback=attacks.some(a=>a.value>0)?undefined:localReply(w,id,'field-trade');
  const selected=new Map<string,Packet>();
  const put=(a:Packet)=>selected.set(key(a.intent),a);
  // Preserve both good immediate exchanges and different actual targets /
  // attack modes. Keep quantity variants from the shared proposal retrieval.
  for(const a of attacks)put(a);
  for(const i of other)put({intent:i,value:0,target:target(w,i)});
  if(fallback&&fallback.kind!=='wait')put({intent:fallback,value:0,target:target(w,fallback)});
  direct.set(id,[...selected.values()]);
 }
 return direct;
}
/** Allocate scarce contacts first where there is no equivalent second target.
 * Re-evaluate actual attacks on the evolving hypothetical shared state;
 * submitted instructions must already be legal on the common observation. */
function allocate(w:World,ready:readonly number[],board:Map<number,Packet[]>,forced:ReadonlyMap<number,Intent>=new Map(),focus?:ReadonlySet<number>){
 let state=w;const chosen:Intent[]=[];
 const preference=(p:Packet[])=>{const a=p.filter(x=>x.intent.kind==='attack'&&x.value>0);const best=a[0];const next=a.find(x=>x.target!==best?.target);return (best?.value??0)-(next?.value??0)};
 const order=[...ready].sort((a,b)=>Number(forced.has(b))-Number(forced.has(a))||preference(board.get(b)??[])-preference(board.get(a)??[])||a-b);
 for(const id of order){
  const items=board.get(id)??[];let picked=forced.get(id),best=0;
  if(!picked){
   picked=wait(id);
   const actor=nation(state,id),incident=activeFor(state,id);
   const local={...state,next:actor.side,nations:[actor,...new Set(incident.map(f=>nation(state,f.a===id?f.b:f.a)))],fronts:incident};
   const original=new Set(items.map(p=>key(p.intent)));
   const attacks=moves(local,actor.side,id).filter(r=>original.has(key(strike(r))));
   for(const r of attacks){const score=net(state,r.outcome);if(score>best){best=score;picked=strike(r);}}
   // A directed plan can displace a profitable unrelated exchange. It must
   // name a real target and a plausible actual attack, not merely open a war.
   if(focus?.size){
    let focused=0;
    for(const r of attacks)if(focus.has(r.target)&&net(state,r.outcome)>focused){focused=net(state,r.outcome);picked=strike(r);}
    if(!focused){
     let deployment:Intent|undefined,benefit=0;
     // Bound expensive hypothetical declarations to one type per retained
     // target (ordinary is the continuation reference; root repairs retain all).
     for(const p of items)if(p.intent.kind==='declare'&&p.intent.type==='ORDINARY'&&focus.has(p.intent.target)){
      const after=resolveIntent(state,p.intent);if(after.status!=='executed')continue;
      const f=after.world.fronts.at(-1)!;
      for(const m of moves({...after.world,nations:[nation(after.world,id),nation(after.world,p.intent.target)],fronts:[f]},actor.side,id)){
       const score=net(after.world,m.outcome);if(score>benefit){benefit=score;deployment=p.intent;}
      }
     }
     if(deployment)picked=deployment;
    }
   }
   if(picked.kind==='wait'){
    const recovery=recoveryReply(state,id);
    if(recovery.kind==='buy'&&items.some(p=>key(p.intent)===key(recovery)))picked=recovery;
    else {const declaration=localReply(state,id,'field-trade');if(declaration.kind==='declare'&&items.some(p=>key(p.intent)===key(declaration)))picked=declaration;}
   }
  }
  // No declaration/purchase enabled solely in our guessed same-time order.
  if(picked.kind!=='wait'&&!items.some(p=>key(p.intent)===key(picked!)))picked=wait(id);
  chosen.push(picked);state=resolveIntent(state,picked).world;
 }
 return chosen.sort((a,b)=>a.actor-b.actor);
}
function summarize(start:World,end:World,cohort:Set<number>,side:Side){
 const initial=new Map(start.nations.map(n=>[n.id,n]));
 const own={loss:zeroUnits(),spent:0},enemy={loss:zeroUnits(),spent:0},cohortLoss=zeroUnits(),cohortField=zeroUnits();
 for(const n of end.nations){
  const a=initial.get(n.id)!, row=n.side===side?own:enemy;
  const member=cohort.has(n.id);
  for(const u of units){
   const l=n.loss[u]-a.loss[u];row.loss[u]+=l;
   if(member){cohortLoss[u]+=l;cohortField[u]+=n.units[u];}
  }
  row.spent+=stocksValue(n.spent,start.prices)-stocksValue(a.spent,start.prices);
 }
 return {own,enemy,cohortLoss,cohortField};
}
function forecast(start:World,root:Intent[],reply:{name:string;controller:Controller},foeFirst:boolean,cadence:Evidence['cadence'],options:DispatchOptions,counter:{n:number}):Evidence{
 let w=start,invalid=0,laterOwn=0,laterEnemy=0;
 const exercise:Exercise[]=[],cohort=new Set(options.order?.cohort??[]),cohortLaterInflicted=zeroUnits(),cohortPostWindowInflicted=zeroUnits();
 let atWindowEnd:World|undefined;
 const side=start.next,own=new Set(start.nations.filter(n=>n.side===side).map(n=>n.id)),enemy=new Set(start.nations.filter(n=>n.side!==side).map(n=>n.id));
 const rounds=options.sessionRounds??1;
 // At each opportunity both parties choose from the same pre-wave state,
 // then resolve in the given initiative order. Subsequent rounds reobserve.
 const apply=(intents:Intent[],round:number,later:boolean)=>{
  for(const i of intents){
   const t=options.captureExercise?target(w,i):undefined,r=resolveIntent(w,i);counter.n++;w=r.world;
   if(r.status==='invalid')invalid++;
   if(options.captureExercise&&r.status==='executed'&&t!==undefined&&(i.kind==='attack'||i.kind==='declare'))exercise.push({turn:w.turn,round,actor:i.actor,target:t,kind:i.kind,war:i.kind==='attack'?i.war:w.fronts.at(-1)?.id,loss:r.resolved?.targetLosses});
   if(later&&r.resolved){if(own.has(i.actor))laterOwn+=net(w,r.resolved);else laterEnemy+=net(w,r.resolved);if(cohort.has(i.actor)){const impact=w.turn<=(options.order?.until??Infinity)?cohortLaterInflicted:cohortPostWindowInflicted;for(const u of units)impact[u]+=r.resolved.targetLosses[u];}}
  }
 };
 const foe=(s:World,round:number)=>{
  const observation={...s,next:opposite(side)};
  const ids=[...enemy].filter(id=>canAct(s,id)).sort((a,b)=>a-b);
  const intents=reply.controller(observation,ids,{turn:s.turn,offset:round});
  if(new Set(intents.map(i=>i.actor)).size!==intents.length||intents.some(i=>!ids.includes(i.actor)))throw Error('Reply exceeds forecast contact scope');
  return intents;
 };
 const ownWave=(ids:number[])=>{
  const observation={...w,next:side},focus=objectives(observation,options.order);
  return allocate(observation,ids,packets(observation,ids,focus),new Map(),focus);
 };
 const wave=(a:Intent[],b:Intent[],round:number,later:boolean)=>{if(foeFirst){apply(b,round,later);apply([...a].reverse(),round,later);}else{apply(a,round,later);apply([...b].reverse(),round,later);}};
 wave(root,foe(w,0),0,false);
 // Root participants may perform another legal action while still active.
 // No assumed contacts for absent friendly participants in this session.
 const firstIds=root.map(i=>i.actor).filter(id=>canAct(w,id));
 for(let round=1;round<(options.rootRounds??rounds);round++)wave(ownWave(firstIds),foe(w,round),round,true);
 // The mission deadline ends directed behavior, not the scenario.
 // Compare the achieved window and actual subsequent consequences.
 const cutoff=Math.min(start.endTurn-1,start.turn+(options.futureTurns??2));
 while(w.turn<cutoff){
  if(w.turn===options.order?.until)atWindowEnd=w;
  w=advanceCalendar(w);
  const friends=cadence==='own-sparse'&&(w.turn-start.turn)%2!==0?[]:[...own].filter(id=>canAct(w,id));
  for(let round=0;round<rounds;round++)wave(ownWave(friends),foe(w,round),round,true);
 }
 const end=summarize(start,w,cohort,side);
 const window=atWindowEnd?summarize(start,atWindowEnd,cohort,side):end;
 return {reply:reply.name,foeFirst,cadence,ownLoss:end.own.loss,enemyLoss:end.enemy.loss,
  ownSpent:end.own.spent,enemySpent:end.enemy.spent,cohortLoss:end.cohortLoss,cohortField:end.cohortField,
  cohortFieldAtWindowEnd:window.cohortField,cohortWindowThrough:(atWindowEnd??w).turn,
  cohortLaterInflicted,cohortPostWindowInflicted,laterOwn,laterEnemy,invalid,exercise,end:w};
}
function metrics(w:World,e:Evidence,order?:DispatchOrder){
 const own=forceValue(e.ownLoss,w.prices),foe=forceValue(e.enemyLoss,w.prices);
 if(!order)return [foe-own,e.laterOwn,-e.laterEnemy];
 // A cohort with many casualties may have rebuilt or redirected and
 // still influence the conflict. Compare actual subsequent inflicted
 // losses and remaining forces separately by unit lane, not a casualty
 // price target. Keep adverse side-wide exchange visible as a constraint.
 // These strict partial-order comparisons are intentionally unresolved
 // when objectives trade off; they do not settle the campaign objective.
 const direction=order.kind==='protect'?1:-1;
 return [...units.map(u=>direction*e.cohortLaterInflicted[u]),
         ...units.map(u=>direction*e.cohortFieldAtWindowEnd[u]),
         foe-own,e.laterOwn,-e.laterEnemy];
}
function better(w:World,a:Alternative,b:Alternative,order?:DispatchOrder){
 let strict=false;for(let i=0;i<a.evidence.length;i++){const x=metrics(w,a.evidence[i],order),y=metrics(w,b.evidence[i],order);if(x.some((v,j)=>v<y[j]))return false;strict||=x.some((v,j)=>v>y[j]);}return strict;
}
export function decideDispatch(w:World,ready:readonly number[],options:DispatchOptions={}):DispatchResult{
 const n=options.repairs??8,span=options.futureTurns??2,rounds=options.sessionRounds??1;
 if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(span)||span<0||span>120||!Number.isSafeInteger(rounds)||rounds<1||rounds>12||options.rootRounds!==undefined&&(!Number.isSafeInteger(options.rootRounds)||options.rootRounds<1||options.rootRounds>rounds))throw Error('Invalid dispatch budget');
 const side=w.next,ids=[...new Set(ready)].sort((a,b)=>a-b);
 if(ids.length!==ready.length||ids.some(id=>nation(w,id).side!==side))throw Error('Invalid ready cohort');
 const order=options.order&&options.order.until>=w.turn?options.order:undefined;
 if(order&&(!order.cohort.length||order.cohort.some(id=>nation(w,id).side!==(order.kind==='protect'?side:opposite(side)))))throw Error('Order cohort on wrong side');
 const active={...options,order},focus=objectives(w,order),board=packets(w,ids,focus),root=allocate(w,ids,board),counter={n:0};
 const replies=options.replies??[{name:'pressure',controller:(s:World,ready:readonly number[])=>ready.map(id=>localReply(s,id,'pressure'))},{name:'recovery',controller:(s:World,ready:readonly number[])=>ready.map(id=>recoveryReply(s,id))}];
 if(!replies.length||new Set(replies.map(r=>r.name)).size!==replies.length)throw Error('Invalid reply panel');
 const evaluate=(intents:Intent[],changed:string):Alternative=>({intents,changed,evidence:(options.activityPanel?['dense','own-sparse'] as const:['dense'] as const).flatMap(cadence=>replies.flatMap(reply=>[true,false].map(foeFirst=>forecast(w,intents,reply,foeFirst,cadence,active,counter))))});
 const baseline=evaluate(root,'standing joint plan'),alternatives=[baseline],seen=new Set([JSON.stringify(root)]);
 // Candidate repairs begin with real impaired or invalid baseline contacts,
 // then diversify across actors, operation modes and target alternatives.
 // Round-robin repair slots, not a forecast for every candidate of every actor.
 const invalid=new Set<number>();let state=w;
 for(const i of root){const r=resolveIntent(state,i);const initial=resolveIntent(w,i);if(r.status==='invalid'||r.resolved&&initial.resolved&&net(w,r.resolved)<net(w,initial.resolved))invalid.add(i.actor);state=r.world;}
 const priority=[...ids].sort((a,b)=>Number(invalid.has(b))-Number(invalid.has(a))||a-b);
 // An explicit operation gets a joint targeted package, not one
 // arbitrary attack assigned a bonus. Evaluate the whole reached sequence.
 const addPlan=(plan:Intent[],name:string)=>{
  const sig=JSON.stringify(plan);
  if(alternatives.length>n||seen.has(sig))return;
  seen.add(sig);alternatives.push(evaluate(plan,name));
 };
 if(focus?.size)addPlan(allocate(w,ids,board,new Map(),focus),'directed cohort deployment');
 const category=(id:number)=>{
  const chosen=root.find(i=>i.actor===id)!;
  const p=(board.get(id)??[]).filter(p=>key(p.intent)!==key(chosen));
  const targeted=(x:Packet)=>Number(focus?.has(x.target??-1)??false);
  const ranked=(xs:Packet[])=>xs.sort((a,b)=>targeted(b)-targeted(a)||b.value-a.value);
  return [
   ranked(p.filter(x=>x.intent.kind==='buy')),
   ranked(p.filter(x=>x.intent.kind==='declare')),
   ranked(p.filter(x=>x.intent.kind==='attack'&&x.intent.action.kind!=='FORTIFY'&&x.target!==target(w,chosen))),
   p.filter(x=>x.intent.kind==='wait'),
   ranked(p.filter(x=>x.intent.kind==='attack'&&x.intent.action.kind==='FORTIFY')),
   ranked(p.filter(x=>x.intent.kind==='attack'&&x.intent.action.kind!=='FORTIFY'&&x.target===target(w,chosen)))
  ];
 };
 const categories=priority.map(category);
 // First use a different mechanism whenever one exists; then revisit
 // more actors and quantities. Empty families cannot starve a different
 // actor's recovery/deployment alternatives. Fixed cap on full rollouts.
 const families=6;
 const queues=Array.from({length:families},(_,family)=>{
  const rows=categories.map((_,offset)=>categories[(offset+family)%priority.length][family]);
  const queue:Packet[]=[];
  for(let variant=0;rows.some(r=>r.length>variant);variant++)
   for(const row of rows)if(row[variant])queue.push(row[variant]);
  return queue;
 });
 for(let k=0;queues.some(q=>q.length>k)&&alternatives.length<=n;k++)
  for(let family=0;family<families&&alternatives.length<=n;family++){
   const p=queues[(family+(w.turn%12===11?0:2))%families][k];if(!p)continue;
   const i=p.intent;addPlan(allocate(w,ids,board,new Map([[i.actor,i]])),`reassign ${i.actor} (${i.kind})`);
  }
 let selected=baseline;for(const a of alternatives.slice(1))if(better(w,a,selected,order))selected=a;
 const frontier=alternatives.filter(a=>!alternatives.some(b=>a!==b&&better(w,b,a,order)));
 return {intents:selected.intents,baseline,selected,alternatives,unresolved:frontier.length>1,transitions:counter.n,repairs:alternatives.length-1,reason:selected===baseline?'No matched joint alternative clearly improves the stated intent':'Reallocated actual joint contacts; improved stated intent across matched replies'};
}
/** Cheap joint allocation used as a continuation, not a strategic oracle.
 * Avoid all opposed forecasts when the caller only needs the baseline. */
export const dispatchBaseline:Controller=(w,ready)=>allocate(w,ready,packets(w,ready));
/** Executable directed continuation, useful as an independently replaceable
 * policy, not just a hypothetical follower inside a repair forecast. */
export const directedController=(order:DispatchOrder):Controller=>(w,ready)=>{
 const focus=objectives(w,order);
 return allocate(w,ready,packets(w,ready,focus),new Map(),focus);
};
/** Disconnected active fronts really are independent only when new wars
 * are disabled and no shared finite bank constrains their recovery. Do not
 * pretend they are independent in an opening or finite-support campaign.
 * Share the fixed repair budget across components; cheap allocation handles
 * the remainder. This changes the search neighborhood, not game rules. */
function independentGroups(w:World,ready:readonly number[]){
 if(w.campaign?.declarations||w.banks?.some(b=>b!==null))return undefined;
 const parent=new Map(w.nations.map(n=>[n.id,n.id]));
 const root=(x:number):number=>{let a=x;while(parent.get(a)!==a)a=parent.get(a)!;while(parent.get(x)!==x){const y=parent.get(x)!;parent.set(x,a);x=y;}return a;};
 for(const f of w.fronts)if(f.status==='active')parent.set(root(f.a),root(f.b));
 const groups=new Map<number,{world:World;ready:number[]}>();
 for(const id of ready){const k=root(id);let group=groups.get(k);if(!group)groups.set(k,group={world:{...w,nations:[],fronts:[]},ready:[]});group.ready.push(id);}
 for(const n of w.nations)groups.get(root(n.id))?.world.nations.push(n);
 for(const f of w.fronts)if(f.status==='active')groups.get(root(f.a))?.world.fronts.push(f);
 return [...groups.values()];
}
export const dispatchController=(options:DispatchOptions={}):Controller=>(w,ready,context)=>{
 const active={...options,rootRounds:options.rootRounds??(options.sessionRounds!==undefined&&Number.isInteger(context.offset)&&context.offset>=0&&context.offset<options.sessionRounds?options.sessionRounds-context.offset:1)};
 const groups=options.order?undefined:independentGroups(w,ready);
 if(!groups||groups.length<=1)return decideDispatch(w,ready,active).intents;
 const budget=options.repairs??8;
 if(!Number.isSafeInteger(budget)||budget<0)throw Error('Invalid dispatch budget');
 // Repair the components whose standing contacts interfere, then the more
 // contested components. This is just a compute schedule, not a reward.
 const boards=groups.map(g=>{const base=dispatchBaseline(g.world,g.ready,context);let state=g.world,interference=0;for(const i of base){const initial=resolveIntent(g.world,i),actual=resolveIntent(state,i);if(initial.resolved&&(!actual.resolved||net(g.world,actual.resolved)<net(g.world,initial.resolved)))interference++;state=actual.world;}return {...g,base,interference};}).sort((a,b)=>b.interference-a.interference||b.ready.length-a.ready.length||Math.min(...a.ready)-Math.min(...b.ready));
 return boards.flatMap((g,i)=>{const repairs=Math.floor(budget/boards.length)+(i<budget%boards.length?1:0);return repairs?decideDispatch(g.world,g.ready,{...active,repairs}).intents:g.base;}).sort((a,b)=>a.actor-b.actor);
};
