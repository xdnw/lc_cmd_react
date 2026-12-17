/** Bounded causal candidate retrieval, not a policy value or second engine.
 * Compare one actual root against holding, then compare the SAME consumer
 * in reached states. The clock step is a candidate event, not a guarantee
 * of player activity. The caller must exercise a later contact in own
 * continuation, including competing responses, and test consumer alone. */
import { resolveIntent,type Intent } from "./contact-scheduler.ts";
import {compareAffectedStrikes,inspectStrike,prepareOpportunity,type StrikeInspection} from "./opportunity.ts";
import {advanceCalendar,buyable,declarationIndex,inspectDeclaration,inspectPurchase,inspectFundingAccess,score,nation,units,resources, type DeclarationFailure,type PurchaseFailure,type FundingAccessFailure,type FundingPlan,type Resources,type World} from "./world.ts";

type Operation=Exclude<Intent,{kind:"wait"}>;
export type OperationInspection=StrikeInspection
 | {status:"legal"}
 | {status:"blocked";failures:DeclarationFailure[]|PurchaseFailure[]};
function inspect(w:World,op:Operation):OperationInspection{
 if(op.kind==="attack")return inspectStrike(w,op);
 const actor=nation(w,op.actor);
 const failures=op.kind==="declare"?inspectDeclaration(w,actor,nation(w,op.target)):
  inspectPurchase(w,actor,op.unit,op.quantity);
 return failures.length?{status:"blocked",failures}:{status:"legal"};
}
export interface ConsumerContrast {
 consumer:Operation;moment:"same-window"|"next-boundary";change:"enabled"|"disabled"|"changed";
 /** Original observation and actual matched holding alternative. */
 before:OperationInspection;baseline:OperationInspection;
 /** With producer only and with producer plus necessary calendar step. */
 afterProducer:OperationInspection;after:OperationInspection;
 /** Neither root nor calendar alone enables the same originally blocked operation. */
 jointlyEnabled:boolean;
}
export interface FundingContrast {
 actor:number;beforeAccess:FundingAccessFailure[];afterAccess:FundingAccessFailure[];
 baselineTransfer:Resources;afterTransfer:Resources;
}
export interface ContactConsequences {
 producer:Operation;consumers:ConsumerContrast[];funding:FundingContrast[];
 fundingAffected:number;
}
export interface RetrievalOptions {
 /** Explicit root proposals optional (e.g. incumbent branch). Never nominate
  * consumers here. All root intents are revalidated against the real snapshot. */
 producers?:readonly Intent[];
 producerLimit?:number;consumerLimit?:number;pairLimit?:number;
 /** Same actual funding orders in both branches; omitted = reserve policy. */
 funding?:FundingPlan;
}
function bounded(value:number|undefined,fallback:number){
 if(value===undefined)return fallback;
 if(!Number.isSafeInteger(value)||value<0)throw Error("Invalid investigation budget");
 return value;
}
function interleave<T>(groups:readonly T[][],limit:number):T[]{
 const out:T[]=[];
 for(let i=0;out.length<limit&&groups.some(g=>g.length>i);i++)for(const g of groups)if(g[i]){
  out.push(g[i]);if(out.length===limit)return out;
 }
 return out;
}
function rootParticipants(w:World,producer:Operation):number[]{
 if(producer.kind==="declare")return [producer.actor,producer.target];
 if(producer.kind==="attack"){
  const f=w.fronts.find(f=>f.id===producer.war)!;return [f.a,f.b];
 }
 return [producer.actor];
}
function transferDelta(before:World,after:World){
 const initial=new Map(before.nations.map(n=>[n.id,n.bankNet]));
 return new Map(after.nations.map(n=>[n.id,Object.fromEntries(resources.map(r=>[r,n.bankNet[r]-initial.get(n.id)![r]])) as Resources]));
}
function fundingContrasts(w:World,produced:World,baseline:World,after:World,limit:number){
 const bt=transferDelta(w,baseline),at=transferDelta(produced,after);
 const changed=produced.nations.filter(n=>resources.some(r=>bt.get(n.id)![r]!==at.get(n.id)![r]));
 // Count every affected transfer in O(N); inspect access only for the
 // retained distributed recipients, not O(changedRecipients * W).
 const count=Math.min(changed.length,limit);
 const sampled=Array.from({length:count},(_,i)=>changed[Math.round(i*(changed.length-1)/Math.max(1,count-1))]);
 const initial=new Map(w.nations.map(n=>[n.id,n]));
 const entries:FundingContrast[]=sampled.map(n=>({actor:n.id,baselineTransfer:bt.get(n.id)!,afterTransfer:at.get(n.id)!,
  beforeAccess:inspectFundingAccess(w,initial.get(n.id)!),afterAccess:inspectFundingAccess(produced,n)}));
 return {total:changed.length,entries};
}
type Pair=Extract<Operation,{kind:"declare"}>;
type Buy=Extract<Operation,{kind:"buy"}>;
/** Actual directional eligibility contrasts. Most attacks or purchases
 * change score but do not release a slot/protection; then compare only the
 * crossed directional score endpoints, O(log N + crossed) per actor,
 * rather than enumerating all currently in-range links. Actual availability
 * changes can affect the whole interval; inspect the actual eligible range
 * on the available side in that case. Pairs of changed participants are
 * checked explicitly because both scores may move at once.
 *
 * This retrieves *changed legal operations* in the two reached states.
 * Unchanged-but-blocked declarations still depend on other producers beyond
 * this bounded comparison; no inference that they cannot become useful. */
function declarationConsumers(before:World,after:World,affected:readonly number[],cap:number,bi:ReturnType<typeof declarationIndex>,ai:ReturnType<typeof declarationIndex>):Pair[]{
 if(!cap||!before.campaign?.declarations)return [];
 const bm=new Map(before.nations.map(n=>[n.id,n])),am=new Map(after.nations.map(n=>[n.id,n]));
 const pairs=new Map<string,Pair>(),groups:Pair[][]=[];
 const pair=(actor:number,target:number):Pair=>({kind:"declare",actor,target,type:"ORDINARY"});
 const changed=(p:Pair)=>!!bi.inspect(p.actor,p.target).length!==!!ai.inspect(p.actor,p.target).length;
 function retain(candidates:Pair[]){
  const unique=[...new Map(candidates.map(p=>[p.actor+":"+p.target,p])).values()].filter(changed);
  const count=Math.min(unique.length,cap);
  if(count)groups.push(Array.from({length:count},(_,i)=>unique[Math.round(i*(unique.length-1)/Math.max(1,count-1))]));
 }
 function examine(id:number,role:"actor"|"target"){
  const a=bm.get(id)!,b=am.get(id)!;
  if(a.baseScore===undefined||b.baseScore===undefined)return;
  const make=(other:number)=>role==="actor"?pair(id,other):pair(other,id);
  const priorOpen=role==="actor"?bi.actorAvailable(id):bi.targetAvailable(id);
  const afterOpen=role==="actor"?ai.actorAvailable(id):ai.targetAvailable(id);
  if(!priorOpen&&!afterOpen)return;
  if(priorOpen!==afterOpen){
   const idx=afterOpen?ai:bi;
   retain((role==="actor"?idx.targets(id):idx.declarers(id)).map(n=>make(n.id)));
   return;
  }
  const from=score(a),to=score(b);
  if(from===to)return;
  const delta=role==="actor"?bi.forwardRangeDelta(from,to,a.side):bi.rangeDelta(from,to,a.side);
  retain(interleave([delta.opened,delta.lost],delta.opened.length+delta.lost.length).map(n=>make(n.id)));
 }
 // Both endpoints changed, or a pair active/closed: the single-score
 // interval differences above need not discover this exact edge.
 const cross:Pair[]=[];
 for(const a of affected)for(const d of affected)if(bm.get(a)!.side!==bm.get(d)!.side)cross.push(pair(a,d));
 retain(cross);
 for(const id of affected){examine(id,"actor");examine(id,"target")}
 // Round-robin over independently affected directions; do not spend all
 // pair budget on a dense switched interval.
 for(let i=0;groups.some(g=>g.length>i);i++)for(const group of groups)if(group[i]){
  const p=group[i],key=p.actor+":"+p.target;
  pairs.set(key,p);if(pairs.size===cap)return [...pairs.values()];
 }
 return [...pairs.values()];
}
/** Exact quantities around actually changed affordable capacity, not fixed
 * fractions of a purchase. A legal quantity is still rechecked at execution. */
function purchaseConsumers(before:World,after:World,ids:readonly number[]):Buy[]{
 const out:Buy[]=[];
 for(const actor of ids){
  const a=nation(before,actor),b=nation(after,actor);
  for(const unit of units){
   const q0=Math.floor(buyable(a,unit,before,Infinity,a.capacity?.[unit]??a.desired[unit]));
   const q1=Math.floor(buyable(b,unit,after,Infinity,b.capacity?.[unit]??b.desired[unit]));
   // Availability can change independently of qty bounds (actual contact).
   for(const quantity of new Set([1,q0,q1]))if(quantity>0)out.push({kind:"buy",actor,unit,quantity});
  }
 }
 return out;
}
function comparisons(original:World,produced:World,baseline:World,reached:World,ids:readonly number[],moment:ConsumerContrast["moment"],limit:number,pairLimit:number,preparedBaseline?:ReturnType<typeof declarationIndex>){
 const strikes:ConsumerContrast[]=[],declares:ConsumerContrast[]=[],buys:ConsumerContrast[]=[];
 function add(bucket:ConsumerContrast[],consumer:Operation,base:OperationInspection,after:OperationInspection,change:ConsumerContrast["change"]){
  const before=moment==="same-window"?base:inspect(original,consumer);
  const afterProducer=moment==="same-window"?after:inspect(produced,consumer);
  bucket.push({consumer,moment,change,before,baseline:base,afterProducer,after,
   jointlyEnabled:moment==="next-boundary"&&before.status==="blocked"&&base.status==="blocked"&&afterProducer.status==="blocked"&&after.status==="legal"});
 }
 for(const diff of compareAffectedStrikes(baseline,reached,ids,limit))add(strikes,diff.consumer,diff.before,diff.after,diff.change);
 if(pairLimit&&baseline.campaign?.declarations){
  const bi=preparedBaseline??declarationIndex(baseline),ai=declarationIndex(reached);
  const check=(idx:typeof bi,c:Pair):OperationInspection=>{
   const failures=idx.inspect(c.actor,c.target);
   return failures.length?{status:"blocked",failures}:{status:"legal"};
  };
  for(const consumer of declarationConsumers(baseline,reached,ids,pairLimit,bi,ai)){
   const base=check(bi,consumer),after=check(ai,consumer);
   if(base.status!==after.status)add(declares,consumer,base,after,after.status==="legal"?"enabled":"disabled");
  }
 }
 for(const consumer of purchaseConsumers(baseline,reached,ids)){
  const base=inspect(baseline,consumer),after=inspect(reached,consumer);
  if(base.status!==after.status)add(buys,consumer,base,after,after.status==="legal"?"enabled":"disabled");
 }
 // Multiple compatible blockers cleared by actual composed steps should not
 // disappear behind a dozen changed attack variants. Distinct families
 // still compete for bounded output; no reward for number of witnesses.
 for(const bucket of [strikes,declares,buys])bucket.sort((a,b)=>Number(b.jointlyEnabled)-Number(a.jointlyEnabled));
 return interleave([strikes,declares,buys],limit);
}
export function discoverContactConsequences(w:World,actor:number,options:RetrievalOptions={}):ContactConsequences[]{
 const rootLimit=bounded(options.producerLimit,12),consumerLimit=bounded(options.consumerLimit,18),pairLimit=bounded(options.pairLimit,12);
 if(!rootLimit||!consumerLimit)return [];
 const proposals=(options.producers??prepareOpportunity(w).propose(actor).intents).filter((p):p is Operation=>p.kind!=="wait"&&p.actor===actor);
 const roots=interleave<Operation>([proposals.filter(p=>p.kind==="attack"),proposals.filter(p=>p.kind==="buy"),proposals.filter(p=>p.kind==="declare")],rootLimit);
 const calendar=w.turn+1<w.endTurn?advanceCalendar(w,options.funding):undefined;
 const index=w.campaign?.declarations&&pairLimit?declarationIndex(w):undefined;
 const calendarIndex=calendar&&w.campaign?.declarations&&pairLimit?declarationIndex(calendar):undefined;
 const out:ContactConsequences[]=[];
 for(const producer of roots){
  const resolved=resolveIntent(w,producer);if(resolved.status!=="executed")continue;
  const produced=resolved.world,affected=rootParticipants(w,producer);
  const same=comparisons(w,produced,w,produced,affected,"same-window",consumerLimit,pairLimit,index);
  let boundary:ConsumerContrast[]=[],funding:FundingContrast[]=[],fundingAffected=0;
  if(calendar){
   const reached=advanceCalendar(produced,options.funding);
   const changed=fundingContrasts(w,produced,calendar,reached,consumerLimit);
   fundingAffected=changed.total;funding=changed.entries;
   // Shared coalition bank can couple disjoint incident graphs. Include
   // actual changed transfer recipients even if no shared military contact.
   const withFunding=[...new Set([...affected,...funding.map(c=>c.actor)])];
   boundary=comparisons(w,produced,calendar,reached,withFunding,"next-boundary",consumerLimit,pairLimit,calendarIndex);
  }
  out.push({producer,consumers:interleave([same,boundary],consumerLimit),funding,fundingAffected});
 }
 return out;
}
