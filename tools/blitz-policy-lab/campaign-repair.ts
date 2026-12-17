/** Experimental trajectory repair. A program changes conditional decisions,
 * never the contact calendar or future rolls. All alternatives exercise the
 * full campaign using independently replaceable controllers. */
import {runContacts,resolveIntent,strike,type ContactEvent,type Controller,type Intent} from "./contact-scheduler.ts";
import {activeFor,advanceClock,buyable,canDeclare,forceValue,front,inspectDeclaration,moves,nation,units,view,zeroUnits,type Unit,type Side,type World,type Move} from "./world.ts";
import {capabilityWitnesses,type CapabilityWitness} from "./campaign-capabilities.ts";
import {allocateCampaign} from "./campaign-allocation.ts";
import {physicalOutcome,type ScenarioCase,type PhysicalOutcome} from "./policy-search.ts";

export type Job={target:number;victim:number;lane:Unit;from:number;until:number;kind:"interdict"|"retain"|"release"|"prepare"|"contest";ceiling?:number;actors?:number[];commitments:number;followTarget?:number};
/** Explicit officer requirement, not an intrinsic victory score. Evaluate
 * the actual reached field at the end of the named turn, including all
 * contacts and preceding procurement. Different windows can require different
 * targets; no reward for damage beyond the ceiling. */
export type FieldRequirement={target:number;lane:Unit;due:number;ceiling:number};
export type CampaignGoal={side:Side;protected:readonly number[];lane:Unit;maxExtraLoss:number;maxExtraSpend:number;maxFieldReduction:number;decisionUntil:number;requirements?:readonly FieldRequirement[]};
export interface CaseOutcome {name:string;physical:PhysicalOutcome;protectedLoss:number;protectedField:number;protectedByLane:ReturnType<typeof zeroUnits>;trace:ContactEvent[];end:World;witnesses:Witness[];prospects:CapabilityWitness[];requirements:{requirement:FieldRequirement;actual:number}[];finishes:Finish[];groups:Group[]}
interface Witness {actor:number;victim:number;lane:Unit;loss:number;turn:number;offset:number}
interface Finish {target:number;turn:number;actor:number}
interface Group {world:World;turn:number;offset:number}
export interface Candidate {jobs:Job[];cases:CaseOutcome[];feasible:boolean}
const targetOf=(w:World,i:Intent)=>i.kind==="declare"?i.target:i.kind==="attack"?activeFor(w,i.actor).find(f=>f.id===i.war):undefined;
const attackTarget=(w:World,i:Intent):number|undefined=>{
 const f=targetOf(w,i);return typeof f==="number"?f:f?f.a===i.actor?f.b:f.a:undefined;
};
const finish=(w:World,m:Move)=>m.outcome.targetResistanceLost>=view(front(w,m.war),m.actor).targetResistance;
/** Joint allocation competes across all active operation jobs, not target
 * order. Baseline actions remain available under explicit program guards. */
export function campaignProgram(base:Controller,jobs:readonly Job[]):Controller {
 return (w,ready,ctx)=>allocateCampaign(w,ready,new Map(base(w,ready,ctx).map(i=>[i.actor,i])),jobs).intents;
}
function simulate(c:ScenarioCase,goal:CampaignGoal,jobs:Job[]):CaseOutcome{
 const groups:Group[]=[],finishes:Finish[]=[],seen=new Set<number>(),witnesses:Witness[]=[],prospects:CapabilityWitness[]=[];
 const controllers=[...c.controllers] as [Controller,Controller];
 controllers[goal.side]=campaignProgram(controllers[goal.side],jobs);
 const progress=(w:World)=>{for(const f of w.fronts)if(f.status==="won"&&!seen.has(f.id)){
  seen.add(f.id);if(f.winner!==undefined&&nation(w,f.winner).side===goal.side)finishes.push({actor:f.winner,target:f.a===f.winner?f.b:f.a,turn:f.endedAt??w.turn});
 }};
 const sampled=new Set<number>(),requirements:CaseOutcome["requirements"]=[];
 const byDue=new Map<number,FieldRequirement[]>();
 for(const req of goal.requirements??[]){const list=byDue.get(req.due)??[];list.push(req);byDue.set(req.due,list);}
 const endTurn=(w:World)=>{progress(w);for(const req of byDue.get(w.turn)??[])requirements.push({requirement:req,actual:nation(w,req.target).units[req.lane]});};
 const r=runContacts(c.world,c.contacts,controllers,c.options,(w,t)=>{
  groups.push({world:w,...t});progress(w);
  const day=Math.floor(t.turn/12);
  if(!sampled.has(day)&&t.turn<=goal.decisionUntil){
   sampled.add(day);prospects.push(...capabilityWitnesses(w,goal.side,goal.protected,goal.lane));
  }
 },endTurn);
 let gi=0;
 for(const e of r.trace){
  while(gi+1<groups.length&&(groups[gi+1].turn<e.turn||groups[gi+1].turn===e.turn&&groups[gi+1].offset<=e.offset))gi++;
  if(e.status!=="executed"||!e.resolved||nation(c.world,e.actor).side===goal.side)continue;
  const victim=attackTarget(groups[gi].world,e.intent);
  if(victim===undefined||!goal.protected.includes(victim))continue;
  const loss=e.resolved.targetLosses[goal.lane];
  if(loss>0)witnesses.push({actor:e.actor,victim,lane:goal.lane,loss,turn:e.turn,offset:e.offset});
 }
 const loss=zeroUnits();
 let field=0;for(const a of goal.protected){const n=nation(r.end,a),initial=nation(c.world,a);for(const u of units)loss[u]+=n.loss[u]-initial.loss[u];field+=n.units[goal.lane];}
 return {name:c.name,physical:physicalOutcome(c.world,r.end,goal.side),protectedLoss:loss[goal.lane],protectedByLane:loss,protectedField:field,trace:r.trace,end:r.end,witnesses,prospects,requirements,finishes,groups};
}
export const exerciseCampaign=(case_:ScenarioCase,goal:CampaignGoal,jobs:Job[])=>simulate(case_,goal,jobs);
const key=(j:Job)=>JSON.stringify(j);
const programKey=(p:Job[])=>p.map(key).join("|");
/** Discover a full conditional intervention from an actually observed
 * detrimental contact. Look backwards to attained predecessors and
 * prior conclusions involving that opponent. Include early and later
 * intervention windows, actor substitutions and increased commitment.
 * Do not rank proposals using instantaneous exchange before rollout. */
function nominate(p:Candidate,goal:CampaignGoal):Job[][]{
 const out:Job[][]=[],unique=new Set<string>();
 const add=(...js:Job[])=>{const k=programKey(js);if(!unique.has(k)&&js.some(j=>!p.jobs.some(x=>key(x)===key(j)))){unique.add(k);out.push(js);}};
 // Proactive officer-defined future requirement: retrieve both early and
 // later legal producers even when the baseline opponent never attacked.
 // Include alternatives that combine the competing future obligations.
 const demanded:Job[]=[],lateDemanded:Job[]=[];
 for(const c of p.cases)for(const {requirement:r,actual} of c.requirements){
  if(actual<=r.ceiling)continue;
  const existing=p.jobs.filter(j=>j.kind==="contest"&&j.target===r.target&&j.lane===r.lane&&j.until===Math.min(goal.decisionUntil,r.due));
  const possible=c.groups.filter(g=>g.turn<=Math.min(r.due,goal.decisionUntil)&&g.world.nations.some(a=>a.side===goal.side&&
   (activeFor(g.world,a.id).some(f=>f.a===r.target||f.b===r.target)||canDeclare(g.world,a,nation(g.world,r.target)))));
  if(!possible.length)continue;
  const max=Math.max(1,possible[0].world.nations.filter(n=>n.side===goal.side).length);
  const job:Job={kind:"contest",target:r.target,lane:r.lane,victim:goal.protected[0],from:possible[0].turn,until:Math.min(goal.decisionUntil,r.due),ceiling:r.ceiling,
    commitments:Math.min(max,Math.max(0,...existing.map(x=>x.commitments))+1)};
  if(!demanded.some(j=>key(j)===key(job)))demanded.push(job);
  const late=possible.find(g=>g.turn>=r.due-8);
  if(late&&late.turn!==job.from)lateDemanded.push({...job,from:late.turn});
 }
 if(demanded.length>1)add(...demanded);
 for(const j of demanded)add(j);
 if(lateDemanded.length>1)add(...lateDemanded);
 for(const j of lateDemanded)add(j);
 // Interleave response cases, then different hostile actors and purchase
 // days rather than letting one high-damage contact consume the budget.
 const rows=p.cases.map(c=>{
  const distinct=<T extends Witness>(xs:readonly T[])=>{const used=new Set<string>();return [...xs].sort((a,b)=>b.loss-a.loss).filter(e=>{const k=e.actor+":"+e.victim+":"+Math.floor(e.turn/12);if(used.has(k))return false;used.add(k);return true;});};
  const observed=distinct(c.witnesses),latent=distinct(c.prospects),mixed:Witness[]=[];
  for(let i=0;i<Math.max(observed.length,latent.length);i++){
   if(observed[i])mixed.push(observed[i]);
   if(latent[i])mixed.push(latent[i]);
  }
  return mixed;
 });
 for(let q=0;q<Math.max(0,...rows.map(r=>r.length));q++)for(const [i,c] of p.cases.entries()){
  const e=rows[i][q];if(!e)continue;
  const earliest=c.groups[0]?.turn??e.turn,until=Math.min(goal.decisionUntil,e.turn+12);
  if(until<earliest)continue;
  const previous=c.finishes.filter(f=>f.target===e.actor&&f.turn<=e.turn).sort((a,b)=>b.turn-a.turn)[0];
  if(previous&&previous.turn<=until){
   // Test a real alternative to the finish and a linked suppression
   // operation across the return. Not a reward for retaining a war.
   add({kind:"retain",target:e.actor,victim:e.victim,lane:e.lane,from:Math.max(earliest,previous.turn-2),until,commitments:0});
  }
  const earlier=c.groups.filter(g=>g.turn<=Math.min(e.turn,until)&&g.turn>=Math.max(earliest,e.turn-36));
  const possible=earlier.filter(g=>g.world.nations.some(a=>a.side===goal.side&&
   (activeFor(g.world,a.id).some(f=>f.a===e.actor||f.b===e.actor)||canDeclare(g.world,a,nation(g.world,e.actor)))));
  // A full offensive slot is not an unconditional reason to wait.
  // Retrieve a concrete finish that opens the specific required pair.
  // Keep the producer and downstream operation together in the trial.
  let linked=false;
  for(const g of earlier){
   if(linked)break;
   for(const n of g.world.nations){
    if(n.side!==goal.side)continue;
    const reasons=inspectDeclaration(g.world,n,nation(g.world,e.actor));
    if(!reasons.length||reasons.some(r=>r.constraint!=="offSlots"))continue;
    const ending=moves(g.world,goal.side,n.id).find(m=>finish(g.world,m)&&m.target!==e.actor);
    if(!ending)continue;
    const r=resolveIntent(g.world,strike(ending));
    if(r.status!=="executed"||!canDeclare(r.world,nation(r.world,n.id),nation(r.world,e.actor)))continue;
    add({kind:"release",actors:[n.id],target:ending.target,followTarget:e.actor,victim:e.victim,lane:e.lane,from:g.turn,until:Math.min(until,g.turn+6),commitments:0},
      {kind:"interdict",target:e.actor,victim:e.victim,lane:e.lane,from:g.turn,until,commitments:1});
    linked=true;break;
   }
  }
  if(!possible.length)continue;
  const existing=p.jobs.filter(j=>j.kind==="interdict"&&j.target===e.actor&&j.from<=e.turn&&j.until>=e.turn);
  const count=Math.max(0,...existing.map(j=>j.commitments));
  const from=possible[0].turn;
  const maxActors=possible[0].world.nations.filter(n=>n.side===goal.side).length;
  const commitments=Math.min(maxActors,count+1);
  add({kind:"interdict",target:e.actor,victim:e.victim,lane:e.lane,from,until,commitments});
  const near=possible.find(g=>g.turn>=e.turn-6);
  if(near&&near.turn!==from)add({kind:"interdict",target:e.actor,victim:e.victim,lane:e.lane,from:near.turn,until,commitments});
  if(possible[0].world.campaign?.autoPurchase===false)add(
    {kind:"prepare",target:e.actor,victim:e.victim,lane:e.lane,from,until,commitments:0},
    {kind:"interdict",target:e.actor,victim:e.victim,lane:e.lane,from,until,commitments});
  if(count===0&&maxActors>1)add({kind:"interdict",target:e.actor,victim:e.victim,lane:e.lane,from,until,commitments:Math.min(2,maxActors)});
 }
 return out;
}
function merge(p:Job[],j:Job):Job[]{
 // Increasing commitment or widening duration replaces the overlapping
 // same operation. Separate targets and retention may coexist.
 return [...p.filter(x=>!(x.kind===j.kind&&x.target===j.target&&x.lane===j.lane&&x.victim===j.victim&&(x.kind!=="contest"||x.until===j.until)&&x.from<=j.until&&x.until>=j.from)),j];
}
function feasible(c:Candidate,b:Candidate,g:CampaignGoal){
 return c.cases.every((x,i)=>{const l=b.cases[i].physical.own,r=x.physical.own;return r.lossValue<=l.lossValue+g.maxExtraLoss&&r.spendValue<=l.spendValue+g.maxExtraSpend&&r.fieldValue>=l.fieldValue-g.maxFieldReduction;});
}
// Requirements are explicit constraints, never counted as a reward for
// simply destroying additional military. Compare worst normalized miss then
// total missed fraction only when no alternative meets them all.
const misses=(c:Candidate)=>c.cases.flatMap(x=>x.requirements.map(({requirement:r,actual})=>Math.max(0,actual-r.ceiling)/Math.max(1,r.ceiling)));
const order=(a:Candidate,b:Candidate)=>Number(b.feasible)-Number(a.feasible)||
 Math.max(0,...misses(a))-Math.max(0,...misses(b))||
 misses(a).reduce((s,n)=>s+n,0)-misses(b).reduce((s,n)=>s+n,0)||
 Math.max(...a.cases.map(c=>c.protectedLoss))-Math.max(...b.cases.map(c=>c.protectedLoss))||
 a.cases.reduce((s,c)=>s+c.protectedLoss,0)-b.cases.reduce((s,c)=>s+c.protectedLoss,0)||
 b.cases.reduce((s,c)=>s+c.protectedField,0)-a.cases.reduce((s,c)=>s+c.protectedField,0);
export function repairCampaign(cases:readonly ScenarioCase[],goal:CampaignGoal,budget=20,width=3){
 if(!cases.length||budget<1||width<1||!goal.protected.length||cases.some(c=>goal.decisionUntil<c.world.turn||goal.decisionUntil>=c.world.endTurn||goal.protected.some(id=>nation(c.world,id).side!==goal.side)||(goal.requirements??[]).some(r=>!Number.isSafeInteger(r.due)||r.due<c.world.turn||r.due>=c.world.endTurn||!Number.isSafeInteger(r.ceiling)||r.ceiling<0||!units.includes(r.lane)||nation(c.world,r.target).side===goal.side)))throw Error("Invalid campaign repair scope");
 const baseline:Candidate={jobs:[],cases:cases.map(c=>simulate(c,goal,[])),feasible:true};
 const evaluated=[baseline],expanded=new Set<string>(),seen=new Set([""]);
 let beam=[baseline];
 while(evaluated.length<budget&&beam.length){
  const next:Candidate[]=[];
  for(const p of beam){
   const pk=programKey(p.jobs);if(expanded.has(pk))continue;expanded.add(pk);
   // Share the budget between several trajectory roots. Even infeasible
   // completed intermediates can be repaired, as long as they reveal a
   // useful different downstream trajectory.
   const limit=Math.max(2,Math.ceil((budget-evaluated.length)/Math.max(1,beam.length+1)));
   let used=0;
   for(const edit of nominate(p,goal)){
    const jobs=edit.reduce(merge,p.jobs),k=programKey(jobs);if(seen.has(k))continue;
    seen.add(k);const c:Candidate={jobs,cases:cases.map(s=>simulate(s,goal,jobs)),feasible:false};
    c.feasible=feasible(c,baseline,goal);evaluated.push(c);next.push(c);
    if(++used>=limit||evaluated.length>=budget)break;
   }
   if(evaluated.length>=budget)break;
  }
  // Keep opportunity to repair an adverse but genuinely different
  // trajectory alongside the strongest feasible candidate.
  for(const p of beam)for(const c of p.cases)c.groups=[];
  const sorted=next.sort(order);
  beam=sorted.slice(0,width);
  const exploratory=sorted.find(x=>!x.feasible&&x.jobs.length>0);
  if(exploratory&&width>1&&!beam.includes(exploratory))beam[beam.length-1]=exploratory;
  for(const p of sorted)if(!beam.includes(p))for(const c of p.cases)c.groups=[];
 }
 // Stored group checkpoints are useful only while finding new jobs.
 // Retain traces for review but release heavy state references afterward.
 for(const p of evaluated)for(const c of p.cases)c.groups=[];
 return {baseline,best:[...evaluated].sort(order)[0],evaluated,rollouts:evaluated.length*cases.length};
}
