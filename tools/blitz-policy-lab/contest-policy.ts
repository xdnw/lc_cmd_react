/** Hand-written contact comparator S2: compare demonstrated uses of specific
 * forces, not end-of-window field prices. Deliberately bounded; common packets
 * are possible contacts, never a prediction of the actual login schedule.
 * R1 and the weak exchange baselines remain independent comparators. */
import {resolveIntent,strike,type Controller,type Intent} from "./contact-scheduler.ts";
import {localReply} from "./routine-policy.ts";
import {prepareOpportunity} from "./opportunity.ts";
import {activeFor,advanceCalendar,buyable,canAct,forceValue,moves,nation,resources,resolveMove,unitValue,units,view,zeroResources,zeroUnits,type Move,type Unit,type World,type Resources} from "./world.ts";
import {type UnitCounts} from "./kernel.ts";

type Attack = Extract<Intent,{kind:"attack"}>;
type Buy = Extract<Intent,{kind:"buy"}>;
type Use = {intent:Attack; target:number; lane:Unit; benchmark:Move["outcome"]};
/** Each packet compares the same actual consumer intent for every root;
 * root's unimpeded, contested, and substituted uses stay distinguishable. */
export type ContestPacket = {
 kind:"interruption"|"handoff"|"self-repeat";
 foe:Use; friendly:Use; delay:number;
}|{
 kind:"combined"; support:Use; foes:Use[]; friendly:Use;
}|{
 kind:"reset";
 buy:Buy; replyActor:number; friendly:Use; reset:number; repeat:boolean;
 foe?:Use; allied?:Use;
};
type UseResult={attempted:Attack;executed?:Attack;target:number;lane:Unit;damage:number;ownLoss:UnitCounts};
type Step={turn:number;intent:Intent;executed:boolean;target?:number;targetLoss?:UnitCounts;actorLoss?:UnitCounts};
export interface PacketEvidence{
 packet:number;rootRoll?:number;friendlyDamage:number;
 friendly:UseResult;opposing?:UseResult;opposedUses:UseResult[];companions:UseResult[];companionDamage:number[];field:Record<number,UnitCounts>;
 friendlyStock:Resources;friendlyLoss:UnitCounts;oldDayBought?:number;postResetBought?:number;
 steps:Step[];
}
export interface ContestRow{intent:Intent;evidence:PacketEvidence[];lostUses:number[]}
export interface ContestDecision{
 choice:Intent;standing:Intent;packets:ContestPacket[];evaluated:ContestRow[];frontier:ContestRow[];
 clean:PacketEvidence[];interrupted:PacketEvidence[];unresolved:boolean;transitions:number;
}
export interface ContestOptions{candidates?:number;packets?:number;rootRolls?:readonly (number|undefined)[]}
const wait=(actor:number):Intent=>({kind:"wait",actor});
const key=(i:Intent)=>JSON.stringify(i);
const other=(f:{a:number;b:number},id:number)=>f.a===id?f.b:f.a;
const sumUnits=(a:UnitCounts,b:UnitCounts)=>{for(const u of units)a[u]+=b[u];};
// Concrete attack previews read one incident edge, two national forces,
// one clock and their stocks. Reconciled war flags are already in state;
// do not scan other wars' menus for this named consumer.
function edgeMoves(w:World,id:number,target:number):Move[]{
 const f=activeFor(w,id).find(f=>other(f,id)===target);if(!f)return [];
 const a=nation(w,id),d=nation(w,target);
 return moves({...w,nations:[a,d],fronts:[f]},a.side,id);
}
const quantities=(w:World,id:number,desiredOnly=false):Buy[]=>{
 const n=nation(w,id);
 return units.flatMap(unit=>{
  const quantity=Math.floor(buyable(n,unit,w,Infinity,desiredOnly?n.desired[unit]:n.capacity?.[unit]??n.desired[unit]));
  return quantity>0?[{kind:"buy",actor:id,unit,quantity}]:[];
 });
};
/** A materially different adversary hypothesis: explicit purchase contacts
 * to restore its supplied desired inventory. Choosing which lane to restore
 * uses observed actual incoming attacks; if none are actionable, restore the
 * largest relative missing share. This is a *recovery posture*, not optimal
 * response or free normalization. It can intentionally defer an attack. */
export function recoveryReply(w:World,id:number):Intent{
 if(!canAct(w,id)||w.turn>=w.endTurn)return wait(id);
 const n=nation(w,id),q=quantities(w,id,true);
 if(!q.length)return localReply(w,id,"field-trade");
 const threatened=new Set<Unit>();
 for(const f of activeFor(w,id)){
  const foe=other(f,id);
  for(const m of edgeMoves(w,foe,id))
   for(const u of units)if(m.outcome.targetLosses[u]>0)threatened.add(u);
 }
 const viable=q.filter(b=>threatened.has(b.unit));const options=viable.length?viable:q;
 options.sort((a,b)=>b.quantity/Math.max(1,n.desired[b.unit])-a.quantity/Math.max(1,n.desired[a.unit]));
 return options[0];
}
export const recoveryController:Controller=(w,ready)=>ready.map(id=>recoveryReply(w,id));

function asUse(m:Move,lane:Unit):Use{return {intent:strike(m) as Attack,target:m.target,lane,benchmark:m.outcome};}
function best<T>(xs:readonly T[],metric:(x:T)=>number):T|undefined{
 let winner:T|undefined,hi=-Infinity;
 for(const x of xs){const v=metric(x);if(v>hi){hi=v;winner=x;}}
 return winner;
}
type Participation="ground"|"air"|"naval";
const participation=(a:Attack["action"]):Participation|undefined=>a.kind==="GROUND"?"ground":a.kind.startsWith("AIRSTRIKE")?"air":a.kind.startsWith("NAVAL")?"naval":undefined;
const laneFor=(p:Participation):readonly Unit[]=>p==="ground"?["soldiers","tanks"]:p==="air"?["aircraft"]:["ships"];
function forUse(w:World,id:number,target:number,lanes:readonly Unit[]=units,p?:Participation):Use|undefined{
 return selectUse(w,edgeMoves(w,id,target),lanes,p);
}
function selectUse(w:World,edge:readonly Move[],lanes:readonly Unit[]=units,p?:Participation):Use|undefined{
 const ms=p?edge.filter(m=>participation(m.action)===p):edge;
 // This price is used only to choose a representative actual effect within
 // the named edge. Final comparisons never trade ships against planes.
 const pairs=ms.flatMap(m=>lanes.flatMap(lane=>m.outcome.targetLosses[lane]>0?[{m,lane}]:[]));
 const good=pairs.filter(({m})=>forceValue(m.outcome.targetLosses,w.prices)>=forceValue(m.outcome.actorLosses,w.prices));
 const r=best(good.length?good:pairs,({m,lane})=>unitValue(lane,w.prices)*m.outcome.targetLosses[lane]);
 return r&&asUse(r.m,r.lane);
}
/** Discover actual deteriorated uses. For one incident edge enumerate at
 * most one opposing move per affected military lane plus control variants;
 * run those producers once each and replay specific attack consumers.
 * Relative changes allocate a packet budget, not a war objective. */
function threatenedPairs(w:World,foe:number,ally:number){
 const proposals:Use[]=[],threats:Move[]=[];
 const ms=edgeMoves(w,foe,ally);
 const add=(m:Move|undefined)=>{if(m&&!threats.includes(m))threats.push(m)};
 for(const u of units)add(best(ms,m=>m.outcome.targetLosses[u]));
 for(const k of ["AIRSTRIKE_AIRCRAFT","NAVAL","GROUND"] as const)add(best(ms.filter(m=>m.action.kind===k),m=>m.outcome.odds[3]));
 const allyMoves=edgeMoves(w,ally,foe);
 for(const p of ["ground","air","naval"] as const){
  const use=selectUse(w,allyMoves,units,p);if(use)proposals.push(use);
 }
 const out:Array<{foe:Use;friendly:Use;impact:number;class:Participation}>=[];
 const reached=new Map(threats.map(m=>[m,resolveIntent(w,strike(m)).world]));
 for(const u of proposals){
  const p=participation(u.intent.action)!;
  const candidates=threats.flatMap(m=>{
   const lane=best(laneFor(p),l=>m.outcome.targetLosses[l]);
   if(!lane)return [];
   const state=reached.get(m)!;
   const after=resolveMove(state,u.intent.actor,u.intent.war,u.intent.action)?.outcome;
   const loss=after?Math.max(0,u.benchmark.targetLosses[u.lane]-after.targetLosses[u.lane])/Math.max(1,u.benchmark.targetLosses[u.lane]):1;
   const counter=after?Math.max(0,...units.map(k=>(after.actorLosses[k]-u.benchmark.actorLosses[k])/Math.max(1,nation(w,ally).units[k]))):0;
   const hurt=m.outcome.targetLosses[lane]/Math.max(1,nation(w,ally).units[lane]);
   // Observe actual use even when the enemy's threat works through
   // control (e.g. diminished ground strength) rather than direct losses.
   return hurt>0||loss>0||counter>0?[{foe:asUse(m,lane),friendly:u,impact:Math.max(loss,counter,hurt),class:p}]:[];
  });
  const row=best(candidates,c=>c.impact);if(row)out.push(row);
 }
 return out.sort((a,b)=>b.impact-a.impact);
}
function advanceTo(w:World,turn:number){while(w.turn<turn&&w.turn<w.endTurn)w=advanceCalendar(w);return w;}
function packets(w:World,actor:number,choices:readonly Intent[],limit:number):ContestPacket[]{
 const foes=[...new Set(activeFor(w,actor).map(f=>other(f,actor)))];
 const side=nation(w,actor).side;
 // First cover actual opposing interventions on allies and the root.
 // No per-war drain, no extra contacts merely because a root declares.
 const interruptions:ContestPacket[]=[],handoffs:ContestPacket[]=[],self:ContestPacket[]=[],combined:ContestPacket[]=[],otherUses:ContestPacket[]=[];
 const pairs:Array<ReturnType<typeof threatenedPairs>[number]>=[];
 // Bound expensive discovery by affected directed edges, not roster size.
 // Select distinct foe edges in round-robin order. MAP, active contact and
 // current actor legality reject unavailable edges before combat previews.
 const edgeRows=foes.map(foe=>activeFor(w,foe).filter(edge=>{
  const ally=other(edge,foe);
  return nation(w,ally).side===side&&view(edge,foe).actorMaps>=3&&canAct(w,foe)&&canAct(w,ally);
 }).map(edge=>({foe,ally:other(edge,foe)})));
 const edges:Array<{foe:number;ally:number}>=[];
 for(let i=0;i<Math.max(0,...edgeRows.map(es=>es.length))&&edges.length<12;i++)
  for(const es of edgeRows)if(es[i]&&edges.length<12)edges.push(es[i]);
 for(const {foe,ally} of edges){
   const related=threatenedPairs(w,foe,ally),first=related[0];
   if(!first)continue;
   pairs.push(...related);
   const item:ContestPacket={kind:ally===actor?"self-repeat":"interruption",foe:first.foe,friendly:first.friendly,delay:0};
   if(ally===actor)self.push(item);else{
    interruptions.push(item);handoffs.push({...item,kind:"handoff"});
   }
   // An army depleted contesting one opponent may be needed against
   // another one, even when that opponent lacks any MAP right now.
   const remaining=related.slice(1);
   for(const r of remaining)otherUses.push({kind:ally===actor?"self-repeat":"interruption",foe:r.foe,friendly:r.friendly,delay:0});
   for(const d of foes.filter(d=>d!==foe)){
    const use=forUse(w,actor,d,units,first.class);
    if(use)self.push({kind:"self-repeat",foe:first.foe,friendly:use,delay:1});
   }
 }
 // Two opposing uses on the same army in one contact window, with an
 // actually available allied intervention ahead of them. Compare both
 // initiatives in matched programs; no presumption that the ally covers
 // its target or that mere concentration is beneficial.
 for(const row of pairs){
  if(row.friendly.intent.actor===actor)continue;
  const mate=pairs.find(x=>x.friendly.intent.actor===row.friendly.intent.actor&&x.class===row.class&&x.foe.intent.actor!==row.foe.intent.actor&&x.foe.lane===row.foe.lane);
  if(!mate)continue;
  const rivals=[row.foe,mate.foe];
  if(combined.some(p=>p.kind==="combined"&&p.friendly.intent.actor===row.friendly.intent.actor&&p.foes.some(f=>f.intent.actor===row.foe.intent.actor)&&p.foes.some(f=>f.intent.actor===mate.foe.intent.actor)&&p.foes[0].lane===row.foe.lane))continue;
  const supporters:Use[]=[];
  for(const u of rivals)for(const edge of activeFor(w,u.intent.actor)){
   const id=other(edge,u.intent.actor);if(id===actor||id===row.friendly.intent.actor||nation(w,id).side!==side)continue;
   const mode=participation(u.intent.action);
   if(!mode)continue;
   const support=forUse(w,id,u.intent.actor,laneFor(mode));if(support)supporters.push(support);
  }
  const support=supporters[0];if(!support)continue;
  combined.push({kind:"combined",support,foes:rivals,friendly:row.friendly});
  combined.push({kind:"combined",support,foes:[...rivals].reverse(),friendly:row.friendly});
 }
 // One further hypothesis contains no root contact until the reset; the
 // opposite tests an additional pre-reset contact. A BUY is examined only
 // when an actual post-purchase attack can be exercised. No reward for
 // points of capacity or planned future inventory.
 const resets:ContestPacket[]=[];
 const reset=w.turn+12-w.turn%12;
 if(w.campaign?.autoPurchase===false&&reset-w.turn<=3&&reset+4<w.endTurn&&foes.length){
  const resetState=advanceTo(w,reset);
  for(const buy of choices.filter((i):i is Buy=>i.kind==="buy")){
   const max=quantities(w,actor).find(b=>b.unit===buy.unit);
   if(!max||buy.quantity!==max.quantity)continue;
   const early=resolveIntent(w,buy);if(early.status!=="executed")continue;
   const after=advanceTo(early.world,reset);
   const second=quantities(after,actor).find(b=>b.unit===buy.unit);
   if(!second)continue;
   const rebuilt=resolveIntent(after,second).world;
   const mode:Participation=buy.unit==="aircraft"?"air":buy.unit==="ships"?"naval":"ground";
   const uses=foes.flatMap(foe=>{const use=forUse(rebuilt,actor,foe,laneFor(mode),mode);return use?[use]:[];});
   // Select task against one actual nearby opponent; if buy doesn't change
   // a legal exchange at all there's no concrete procurement consumer.
   const comparable=uses.filter(use=>{
    const before=forUse(resetState,actor,use.target,[use.lane],mode);
    return !before||use.benchmark.targetLosses[use.lane]>before.benchmark.targetLosses[use.lane]||
      units.some(u=>use.benchmark.actorLosses[u]<before.benchmark.actorLosses[u]);
   });
   const use=comparable[0];if(!use)continue;
   const foe=use.target;
   const atReply=advanceTo(rebuilt,reset+2);
   const neighbor=activeFor(atReply,foe).find(f=>other(f,foe)!==actor&&nation(atReply,other(f,foe)).side===side);
   const opponent=neighbor&&forUse(atReply,foe,other(neighbor,foe),units,mode);
   const allied=neighbor&&forUse(atReply,other(neighbor,foe),foe,units,mode);
   resets.push({kind:"reset",buy,replyActor:foe,friendly:use,foe:opponent,allied,reset,repeat:false});
   if(reset-w.turn>1)resets.push({kind:"reset",buy,replyActor:foe,friendly:use,foe:opponent,allied,reset,repeat:true});
  }
 }
 // Round-robin distinct intervention classes, not a strategic reward.
 const out:ContestPacket[]=[];
 // Prioritize different joint affected lanes before duplicating initiative.
 // A real competing root contact is valuable even when only peers/friends
 // are being attacked. Distinct reset activity hypotheses remain adjacent.
 const forward=combined.filter((_,i)=>i%2===0),reverse=combined.filter((_,i)=>i%2===1);
 if(forward.length){
  for(const p of [...resets.slice(0,1),...forward,...self.slice(0,1),...reverse,...resets.slice(1),...interruptions,...otherUses])
   if(out.length<limit)out.push(p);
 }else{
  const classes=[interruptions,resets,self,otherUses,handoffs];
  for(let i=0;i<Math.max(0,...classes.map(c=>c.length))&&out.length<limit;i++)
   for(const c of classes)if(c[i]&&out.length<limit)out.push(c[i]);
 }
 return out;
}
function rootCandidates(w:World,actor:number,cap:number){
 const standing=localReply(w,actor,"field-trade");
 const roots:Intent[]=[];
 const add=(i:Intent|undefined)=>{
  if(i&&roots.length<cap&&!roots.some(x=>key(x)===key(i)))roots.push(i);
 };
 add(wait(actor));add(standing);
 const all=moves(w,nation(w,actor).side,actor);
 const foes=[...new Set(all.map(m=>m.target))];
 // A peer's aircraft use must not be crowded out by ten variants of a
 // weak target. Multiple lanes share participation and stocks but retain
 // distinct effects; no universal aircraft preference in the comparison.
 for(const foe of foes){
  const ms=all.filter(m=>m.target===foe);
  const air=best(ms.filter(m=>m.action.kind==="AIRSTRIKE_AIRCRAFT"),m=>m.outcome.targetLosses.aircraft);
  add(air&&strike(air));
 }
 for(const buy of quantities(w,actor))add(buy);
 for(const foe of foes){const m=best(all.filter(m=>m.target===foe),m=>forceValue(m.outcome.targetLosses,w.prices)-forceValue(m.outcome.actorLosses,w.prices));add(m&&strike(m));}
 for(const i of prepareOpportunity(w).propose(actor,{targets:3,attacks:18}).intents)add(i);
 return {roots,standing};
}
function substitute(w:World,use:Use):Attack{
 // The consumer operates on its named target/lane. It can use another
 // legal primitive if that actually preserves the exchange; no unrelated
 // attack counts and no free contact for some unobserved substitute ally.
 const fixed=resolveMove(w,use.intent.actor,use.intent.war,use.intent.action);
 const acceptable=(m:Move,target:Move["outcome"])=>m.outcome.targetLosses[use.lane]>=target.targetLosses[use.lane]&&
  units.every(u=>m.outcome.actorLosses[u]<=target.actorLosses[u])&&
  (["gasoline","munitions","money"] as const).every(r=>m.outcome.consumption[r]<=target.consumption[r]);
 if(fixed&&acceptable(fixed,use.benchmark))return use.intent;
 const all=edgeMoves(w,use.intent.actor,use.target);
 const target=fixed?.outcome??use.benchmark;
 const alternatives=all.filter(m=>acceptable(m,target));
 const chosen=best(alternatives,m=>m.outcome.targetLosses[use.lane]);
 return chosen?strike(chosen) as Attack:use.intent;
}
function runPacket(start:World,root:Intent,p:ContestPacket,index:number,clean=false,rootRoll?:number):PacketEvidence{
 let w=start;const steps:Step[]=[];
 const execute=(i:Intent,roll?:number)=>{
  const r=resolveIntent(w,i,roll);w=r.world;
  const target=i.kind==="attack"?other(w.fronts.find(f=>f.id===i.war)!,i.actor):undefined;
  steps.push({turn:w.turn,intent:i,executed:r.status==="executed",target,targetLoss:r.resolved?.targetLosses,actorLoss:r.resolved?.actorLosses});
  return r.resolved;
 };
 const consume=(u:Use):UseResult=>{
  const alt=substitute(w,u),r=execute(alt);
  return {attempted:u.intent,executed:r?alt:undefined,target:u.target,lane:u.lane,damage:r?.targetLosses[u.lane]??0,ownLoss:r?.actorLosses??zeroUnits()};
 };
 const rootBuy=(b:Buy,desired=false)=>{
  const actual=quantities(w,b.actor,desired).find(i=>i.unit===b.unit);
  if(actual){const qty=actual.quantity;
   execute({...actual,quantity:qty});
   return steps.at(-1)!.executed?qty:0;
  }
  return 0;
 };
 const side=nation(w,root.actor).side;
 execute(root,rootRoll);
 let opposing:UseResult|undefined,friendly:UseResult,oldDayBought:number|undefined,postResetBought:number|undefined;
 const companions:UseResult[]=[],companionUses:Use[]=[],opposedUses:UseResult[]=[];
 if(p.kind==="reset"){
  oldDayBought=nation(w,root.actor).boughtToday[p.buy.unit]-nation(start,root.actor).boughtToday[p.buy.unit];
  if(p.repeat){
   // Same remaining pre-reset contact for every branch: try the purchase
   // if useful amount remains; else the named follow-up attack.
   w=advanceTo(w,p.reset-1);
   const extra=rootBuy(p.buy);oldDayBought+=extra;
   if(!extra)consume(p.friendly);
  }
  w=advanceTo(w,p.reset);
  if(!clean)execute(recoveryReply(w,p.replyActor));
  w=advanceTo(w,p.reset+1);
  postResetBought=rootBuy(p.buy);
  if(p.foe&&!clean){w=advanceTo(w,p.reset+2);opposing=consume(p.foe);}
  if(p.allied){w=advanceTo(w,p.reset+3);companions.push(consume(p.allied));companionUses.push(p.allied);}
  w=advanceTo(w,p.reset+4);
  friendly=consume(p.friendly);
 }else if(p.kind==="combined"){
  companions.push(consume(p.support));companionUses.push(p.support);
  if(!clean)for(const foe of p.foes){const r=consume(foe);opposedUses.push(r);}
  friendly=consume(p.friendly);
 }else{
  if(p.kind==="handoff"){friendly=consume(p.friendly);if(p.delay)w=advanceTo(w,w.turn+p.delay);if(!clean)opposing=consume(p.foe);}
  else {if(!clean)opposing=consume(p.foe);if(p.delay)w=advanceTo(w,w.turn+p.delay);friendly=consume(p.friendly);}
 }
 // Earlier execution of the exact target/lane is a demonstrated substitute
 // for the later use. Don't double-credit a theoretical available option.
 const achieved=(u:Use)=>steps.filter(s=>s.target===u.target&&nation(start,s.intent.actor).side===side)
  .reduce((total,s)=>total+(s.targetLoss?.[u.lane]??0),0);
 const friendlyDamage=achieved(p.friendly),companionDamage=companionUses.map(achieved);
 if(opposing)opposedUses.push(opposing);
 const friendlyLoss=zeroUnits(),friendlyStock=zeroResources();
 // Ledger covers actual contacts/affected participants, not a hidden
 // whole-roster scan. Calendar effects on unrelated members are outside
 // this local comparator, including finite-bank competition.
 const touched=new Set(steps.flatMap(s=>s.target===undefined?[s.intent.actor]:[s.intent.actor,s.target]));
 for(const id of touched){
  const n=nation(start,id);if(n.side!==side)continue;
  const after=nation(w,id);
  const diff=Object.fromEntries(units.map(u=>[u,after.loss[u]-n.loss[u]])) as UnitCounts;
  sumUnits(friendlyLoss,diff);for(const r of resources)friendlyStock[r]+=after.spent[r]-n.spent[r];
 }
 return {packet:index,rootRoll,friendlyDamage,friendly,opposing,opposedUses,companions,companionDamage,field:Object.fromEntries([...touched].map(id=>[id,nation(w,id).units])),friendlyStock,friendlyLoss,oldDayBought,postResetBought,steps};
}
// Separate named effects from cumulative harm on that target. An earlier
// strike may be repaired before the later contact. Opposing uses can
// concern different lanes or nations: don't sum their unit counts.
function operationOrder(x:PacketEvidence,y:PacketEvidence):number{
 const losses=(u:UnitCounts,v:UnitCounts)=>units.map(k=>v[k]-u[k]);
 const ds=[x.friendly.damage-y.friendly.damage,x.friendlyDamage-y.friendlyDamage,
  ...losses(x.friendly.ownLoss,y.friendly.ownLoss),
  ...x.opposedUses.map((u,j)=>y.opposedUses[j].damage-u.damage),
  ...x.companionDamage.map((v,j)=>v-y.companionDamage[j]),
  ...x.companions.flatMap((c,j)=>[c.damage-y.companions[j].damage,...losses(c.ownLoss,y.companions[j].ownLoss)])];
 return ds.some(v=>v<0)?-1:ds.some(v=>v>0)?1:0;
}
function better(a:ContestRow,b:ContestRow):boolean{
 let strict=false;
 for(let i=0;i<a.evidence.length;i++){
  const x=a.evidence[i],y=b.evidence[i],order=operationOrder(x,y);
  // Whole relevant losses and spending are actual tradeoffs even if some
  // named use improves. Keep both options if costs differ unfavorably.
  if(order<0||units.some(u=>x.friendlyLoss[u]>y.friendlyLoss[u])||resources.some(r=>x.friendlyStock[r]>y.friendlyStock[r]))return false;
  strict ||= order>0||units.some(u=>x.friendlyLoss[u]<y.friendlyLoss[u])||resources.some(r=>x.friendlyStock[r]<y.friendlyStock[r]);
 }
 return strict;
}
/** Explicit posture: contest demonstrated existing commitments. It may
 * spend supplies to improve the named exchanges, but cannot pretend that
 * losses on unlike targets offset one another. Unresolved choices return
 * the surviving standing reply, or a reproducible surviving alternative.
 * This is a local modal comparator, not a general strategic objective. */
export function decideContest(w:World,actor:number,options:ContestOptions={}):ContestDecision{
 const cap=options.candidates??16,maxPackets=options.packets??6;
 if(!Number.isSafeInteger(cap)||cap<2||!Number.isSafeInteger(maxPackets)||maxPackets<1)throw Error("Invalid contest budget");
 if(!canAct(w,actor)||w.turn>=w.endTurn)return {choice:wait(actor),standing:wait(actor),packets:[],evaluated:[],frontier:[],clean:[],interrupted:[],unresolved:false,transitions:0};
 const {roots,standing}=rootCandidates(w,actor,cap),ps=packets(w,actor,roots,maxPackets);
 const rolls=options.rootRolls??[undefined];
 if(!rolls.length||rolls.some(x=>x!==undefined&&(!Number.isFinite(x)||x<0||x>=1)))throw Error("Invalid contest root roll");
 const workload=rolls.flatMap(rootRoll=>ps.map((p,i)=>({p,i,rootRoll})));
 const clean=workload.map(({p,i,rootRoll})=>runPacket(w,wait(actor),p,i,true,rootRoll));
 const evaluated=roots.map(intent=>({intent,evidence:workload.map(({p,i,rootRoll})=>runPacket(w,intent,p,i,false,rootRoll)),lostUses:[] as number[]}));
 const base=evaluated.find(r=>key(r.intent)===key(standing))!,interrupted=evaluated[0].evidence;
 for(const row of evaluated)
  row.lostUses=row.evidence.flatMap((e,i)=>ps[e.packet].kind!=="self-repeat"&&clean[i].friendly.damage>0&&base.evidence[i].friendly.damage>0&&e.friendly.damage===0?[i]:[]);
 // Missing a named use is diagnostic, not automatic inadmissibility.
 // Another actual operation may be more consequential.
 const frontier=evaluated.filter(b=>!evaluated.some(a=>a!==b&&better(a,b)));
 const incumbent=frontier.find(r=>key(r.intent)===key(standing));
 const pressure=localReply(w,actor,"pressure");
 const urgent=frontier.find(r=>r.intent.kind!=="wait"&&key(r.intent)===key(pressure));
 // If the standing reply was displaced, prefer a surviving actual
 // additional contested effect over waiting. Do not choose by number of
 // benefits: incomparable localized effects are unresolved.
 const improves=(r:ContestRow)=>r.evidence.some((e,i)=>e.friendly.damage>interrupted[i].friendly.damage||e.friendlyDamage>interrupted[i].friendlyDamage||
  e.opposedUses.some((u,j)=>u.damage<interrupted[i].opposedUses[j].damage)||e.companionDamage.some((v,j)=>v>interrupted[i].companionDamage[j]));
 const useful=frontier.find(r=>r.intent.kind!=="wait"&&improves(r));
 const selected=incumbent??urgent??useful??frontier.find(r=>r.intent.kind==="wait")??frontier[0]??base;
 return {choice:selected.intent,standing,packets:ps,evaluated,frontier,clean,interrupted,
  unresolved:frontier.length>1,transitions:[...clean,...evaluated.flatMap(r=>r.evidence)].reduce((n,r)=>n+r.steps.length,0)};
}
/** Coordinate same-time own proposals only against a private hypothetical
 * plan; each submitted intent must still be legal from the original common
 * observation. Neither the actual initiative nor combat outcome is known. */
export const contestController=(options:ContestOptions={}):Controller=>(w,ready)=>{
 let plan=w;const out:Intent[]=[];
 for(const actor of ready){
  let i=decideContest(plan,actor,options).choice;
  const r=resolveIntent(w,i);
  if(r.status!=="executed"&&r.status!=="wait")i=decideContest(w,actor,options).choice;
  out.push(i);plan=resolveIntent(plan,i).world;
 }
 return out;
};

