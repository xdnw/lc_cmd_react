/** Boundary-to-contact proposals. A real transfer is only valuable insofar as
 * subsequent actions matter; these candidates are not support rankings.
 * No future contacts or opponent purchases assumed known. */
import {attackConsumption,attackTemplates,inspectAttack} from "./kernel.ts";
import {advanceCalendar,fighterAvailable,inspectFundingAccess,inspectPurchase,nation,purchaseCost,purchaseLimits,resources,units,view,zeroResources,
 type FundingPlan,type Resources,type Side,type World} from "./world.ts";
import {type Intent} from "./contact-scheduler.ts";
export interface FundingOpportunity {
 turn:number; orders:FundingPlan; consumer:Extract<Intent,{kind:"buy"|"attack"}>;
}
const noOrders=(w:World):FundingPlan=>Object.fromEntries(w.nations.map(n=>[n.id,{}]));
function deficit(w:World,side:Side,id:number,onHand:Resources,cost:Partial<Resources>):FundingPlan|undefined {
 const bank=w.banks?.[side],request=zeroResources();
 for(const r of resources)request[r]=Math.max(0,(cost[r]??0)-onHand[r]);
 return !resources.some(r=>request[r]>0)||bank&&resources.some(r=>request[r]>bank[r]+1e-9)?undefined:{[id]:{request}};
}
function failures(w:World,c:FundingOpportunity['consumer']){
 const n=nation(w,c.actor);
 if(c.kind==='buy')return inspectPurchase(w,n,c.unit,c.quantity);
 const f=w.fronts.find(f=>f.id===c.war&&f.status==='active'&&(f.a===c.actor||f.b===c.actor));
 return f?inspectAttack(n,view(f,c.actor),c.action):undefined;
}
/** Re-quote a nominated use against the boundary actually observed, not the
 * stock, capacity or blockade of a discovery trajectory. An already legal,
 * inaccessible or otherwise impossible use gets no special grant. */
export function quoteSupport(w:World,side:Side,c:FundingOpportunity['consumer']):FundingPlan|undefined{
 return quoteSupportPortfolio(w,side,[c]);
}
/** Quote a conditional whole-side package. Each recipient has one named
 * next contact, so stock demands cannot be double counted. Already legal
 * consumers need no grant; unavailable consumers are skipped, not funded.
 * If the rest compete for insufficient reserve, reject the package rather
 * than rationing every use below its actual executable threshold. */
export function quoteSupportPortfolio(w:World,side:Side,cs:readonly FundingOpportunity['consumer'][]):FundingPlan|undefined{
 if(w.turn+1>=w.endTurn||w.campaign?.autoPurchase!==false||new Set(cs.map(c=>c.actor)).size!==cs.length)return;
 const empty=noOrders(w),base=advanceCalendar(w,empty),orders:Record<number,FundingPlan[number]>={},required:FundingOpportunity['consumer'][]=[];
 const bank=w.banks?.[side],total=zeroResources();
 for(const c of cs){
  const old=nation(w,c.actor);if(old.side!==side||inspectFundingAccess(w,old).length)continue;
  const n=nation(base,c.actor),blocked=failures(base,c);
  if(!fighterAvailable(n,base.turn)||!blocked?.length||blocked.some(f=>f.constraint!=='stock'))continue;
  const order=deficit(w,side,n.id,n.stocks,c.kind==='buy'?purchaseCost(c.unit,c.quantity):attackConsumption(n,c.action));
  if(!order)continue;
  orders[n.id]=order[n.id];required.push(c);
  for(const r of resources)total[r]+=orders[n.id].request?.[r]??0;
 }
 if(!required.length||bank&&resources.some(r=>total[r]>bank[r]+1e-9))return;
 const funded=advanceCalendar(w,{...empty,...orders});
 return required.every(c=>failures(funded,c)?.length===0)?orders:undefined;
}
/** At most limit distinct funding/consumer pairs. Sample ordinary recovery and
 * actual stock-only blocked combat, including smaller feasible buys. Evaluate
 * next calendar with no transfers first (no false new daily allowance).
 * Exact verification is limited to retained proposals. Candidate discovery
 * visits nations + active front incidence and a fixed set of attack templates;
 * each verified proposal advances a real full boundary. */
export function fundingOpportunities(w:World,side:Side,limit=8):FundingOpportunity[]{
 if(!Number.isInteger(limit)||limit<1||w.turn+1>=w.endTurn||w.campaign?.autoPurchase!==false)return [];
 const bank=w.banks?.[side];
 if(bank&&resources.every(r=>bank[r]<=0))return [];
 const noGrants=noOrders(w);
 const base=advanceCalendar(w,noGrants);
 const incidence=(state:World)=>{
  const m=new Map<number,typeof state.fronts>();
  for(const f of state.fronts)if(f.status==="active")for(const id of [f.a,f.b]){
   const row=m.get(id)??[];row.push(f);m.set(id,row);
  }
  return m;
 };
 const afterIncidence=incidence(base),beforeIncidence=incidence(w),beforeById=new Map(w.nations.map(n=>[n.id,n]));
 const queues:FundingOpportunity[][]=[];
 for(const n of base.nations){
  if(n.side!==side||!fighterAvailable(n,base.turn))continue;
  const old=beforeById.get(n.id)!;
  // Includes current access and other blockaders; no promise that a later
  // purchase remains legal when the real opponent acts.
  if(inspectFundingAccess(w,old,beforeIncidence.get(n.id)??[]).length)continue;
  const candidates:FundingOpportunity[]=[],seen=new Set<string>();
  const add=(consumer:FundingOpportunity["consumer"],cost:Partial<Resources>)=>{
   const orders=deficit(w,side,n.id,n.stocks,cost);if(!orders)return;
   const key=JSON.stringify(consumer);
   if(seen.has(key))return;seen.add(key);
   candidates.push({turn:w.turn,orders,consumer});
  };
  // Same-lane consumption is shared across different attack types; preserve
  // different actual consumers (one per lane/front initially).
  for(const f of afterIncidence.get(n.id)??[]){
   const lanes=new Set<string>();
   for(const a of attackTemplates()){
    const fails=inspectAttack(n,view(f,n.id),a);
    if(!fails.length||fails.some(f=>f.constraint!=="stock"))continue;
    const lane=a.kind.startsWith("AIRSTRIKE")?"air":a.kind.startsWith("NAVAL")?"navy":a.groundForce??a.kind;
    if(lanes.has(lane))continue;lanes.add(lane);
    add({kind:"attack",actor:n.id,war:f.id,action:a},attackConsumption(n,a));
   }
  }
  const local={...base,nations:[n],fronts:afterIncidence.get(n.id)??[]};
  for(const unit of units){
   const limits=purchaseLimits(n,unit,local,n.capacity?.[unit]??n.desired[unit]);
   const physical=Math.min(...limits.filter(l=>l.constraint!=="stock").map(l=>l.available));
   const per=purchaseCost(unit,1);
   const affordable=Math.floor(Math.min(physical,...resources.filter(r=>per[r]>0).map(r=>
    (n.stocks[r]+(bank?.[r]??Infinity))/per[r])));
   if(affordable<1||!Number.isFinite(affordable))continue;
   const usefulMin=Math.max(1,({soldiers:50,aircraft:3,tanks:1,ships:1}[unit])-n.units[unit]);
   const restore=Math.max(0,n.desired[unit]-n.units[unit]);
   for(const q of new Set([Math.min(affordable,usefulMin),Math.min(affordable,restore),affordable])){
    if(q<1||!inspectPurchase(local,n,unit,q).some(f=>f.constraint==="stock"))continue;
    add({kind:"buy",actor:n.id,unit,quantity:q},purchaseCost(unit,q));
   }
  }
  if(candidates.length)queues.push(candidates);
 }
 const out:FundingOpportunity[]=[];
 // Bounded actual calendar materializations. Each variant competes for the
 // entire side's support at this boundary. The held alternative is separate.
 let probes=0;const probeLimit=limit*3;
 for(let i=0;i<Math.max(0,...queues.map(q=>q.length))&&out.length<limit&&probes<probeLimit;i++){
  for(const q of queues){
   const c=q[i];if(!c)continue;if(probes++>=probeLimit)break;
   const funded=advanceCalendar(w,{...noGrants,...c.orders});
   if(failures(funded,c.consumer)?.length===0)out.push(c);
   if(out.length>=limit)break;
  }
 }
 return out;
}
