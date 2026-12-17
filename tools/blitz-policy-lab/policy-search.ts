/** Offline bounded, trace-guided policy edits. Controllers, funding and
 * observation functions must be pure in supplied inputs for prefix reuse
 * (opt out for externally reset stateful experiments). Default controllers still
 * act at all other opportunities. A candidate is ONE policy across every
 * scenario, not a set of scenario-specific actions. Neither game-law checks
 * nor actor decisions are reimplemented here. */
import {activeFor,declarationIndex,forceValue,opposite,resources,resolveMove,sideMetrics,stocksValue,units,zeroResources,zeroUnits,type Resources,type Side,type World,type FundingPlan} from './world.ts';
import {runContacts,resolveIntent,type Contact,type ContactContext,type ContactEvent,type ContactRunOptions,type Controller,type Intent} from './contact-scheduler.ts';
import type {Action,UnitCounts,War} from './kernel.ts';
import {discoverContactConsequences} from './contact-interactions.ts';
import {fundingOpportunities,quoteSupportPortfolio} from './funding-opportunities.ts';

type SemanticIntent = Exclude<Intent,{kind:'attack'}> | {kind:'attack';actor:number;target:number;type:War['type'];action:Action};
export type PolicyEdit = ContactContext & {actor:number;intent:SemanticIntent;
 /** A retrieved follow-up is a conditional operation: execute at the next
  * observed legal contact after root issuance, within this many turns.
  * No force execution at a trace-specific offset. */
 followWithinTurns?:number;afterContact?:ContactContext & {actor:number};
 /** Trigger on an actual observed calendar transition, independently of
  * whether a support producer was present or successful. */
 afterBoundary?:number};
/** Orders are a discovery witness, re-quoted from the observed state when
 * executed. Neither a fixed withdrawal nor a promise of successful funding. */
export interface FundingEdit {turn:number;orders:FundingPlan;consumers:SemanticIntent[]}
interface SupportOpportunity {funding:FundingEdit;consumers:PolicyEdit[]}
export interface ScenarioCase {name:string;world:World;contacts:readonly Contact[];controllers:readonly [Controller,Controller]; options?:ContactRunOptions;
 /** A common subsequent exercise, selected before seeing each reached world.
  * No future contacts/draws exposed during the initial campaign, no additional
  * root edits during exercise. Every candidate uses the same suffix policy. */
 examination?:{endTurn:number;contacts:readonly Contact[];controllers:readonly [Controller,Controller];options?:ContactRunOptions}}

export type ProposeIntents=(w:World,actor:number,context:ContactContext)=>readonly Intent[];
export interface SideOutcome {
 loss:UnitCounts; field:UnitCounts; spent:Resources; stocks:Resources; bankNet:Resources;
 wins:number; defeats:number; infraDestroyed:number;
 /** Replacement cost and resource denomination at the supplied scenario prices. */
 lossValue:number; fieldValue:number; spendValue:number; assetChange:number;
}
export type PhysicalOutcome={own:SideOutcome;enemy:SideOutcome};
export type Preset = {kind:'preserve'} | {kind:'attrition';maxExtraLoss:number;maxExtraSpend:number;maxFieldReduction:number;maxExtraDefeats?:number};
export interface SearchOptions {side:Side;budget:number;proposalLimit?:number;rootFraction?:number;preset:Preset;reusePrefix?:boolean;supportCandidates?:number}
interface Opportunity {turn:number;offset:number;actor:number;key:string;alternatives:PolicyEdit[];offered:string[];attackEffects:Record<string,string>;selected?:PolicyEdit;targetRoom:Record<number,number>;retrieved:PolicyEdit[]}
interface CaseRun {name:string;outcome:PhysicalOutcome;trace:ContactEvent[];opportunities:Opportunity[];applied:number;fallbacks:number;
 examination?:{before:PhysicalOutcome;during:PhysicalOutcome;trace:ContactEvent[]};
 checkpoints?:{world:World;context:ContactContext}[];reusedContacts:number;support:SupportOpportunity[]}

export interface PolicyCandidate {edits:PolicyEdit[];funding?:FundingEdit;cases:CaseRun[];feasible:boolean}
export interface PolicySearchResult {baseline:PolicyCandidate;best:PolicyCandidate;frontier:PolicyCandidate[];evaluated:PolicyCandidate[];continuations:number;roots:number;pairs:number;assignments:number;transfers:number;crossTransfers:number;changedEffectPairs:number;retrievedPairs:number;prefixContactsReused:number;supportPrograms:number}
const contactKey=({turn,offset,actor}:ContactContext&{actor:number})=>`${turn}/${offset}/${actor}`;
const semanticKey=(i:SemanticIntent)=>i.kind==='attack'?`${i.actor}:attack:${i.target}:${i.type}:${i.action.kind}:${i.action.groundForce??''}`:
 i.kind==='declare'?`${i.actor}:declare:${i.target}:${i.type}`:i.kind==='buy'?`${i.actor}:buy:${i.unit}:${i.quantity}`:`${i.actor}:wait`;
const offerKey=(e:PolicyEdit)=>`${contactKey(e)}:${semanticKey(e.intent)}`;
const editKey=(e:PolicyEdit)=>`${offerKey(e)}:${e.followWithinTurns??"exact"}:${e.afterContact?contactKey(e.afterContact):""}:${e.afterBoundary??""}`;
const after=(a:ContactContext,b:ContactContext)=>a.turn>b.turn||(a.turn===b.turn&&a.offset>b.offset);
function semantic(w:World,i:Intent):SemanticIntent|undefined {
 if(i.kind!=='attack')return i;
 const f=activeFor(w,i.actor).find(f=>f.id===i.war);
 return f?{kind:'attack',actor:i.actor,target:f.a===i.actor?f.b:f.a,type:f.type,action:i.action}:undefined;
}
function materialize(w:World,i:SemanticIntent):Intent|undefined{
 if(i.kind!=='attack')return i;
 // A changed declaration order may change numeric war IDs. Never redirect
 // an edit to an unrelated war because IDs happened to be reused.
 const f=activeFor(w,i.actor).find(f=>(f.a===i.target||f.b===i.target)&&f.type===i.type);
 return f?{kind:'attack',actor:i.actor,war:f.id,action:i.action}:undefined;
}
function sideOutcome(start:World,end:World,side:Side):SideOutcome{
 const loss=zeroUnits(),field=zeroUnits(),spent=zeroResources(),stocks=zeroResources(),bankNet=zeroResources();
 let wins=0,defeats=0,infraDestroyed=0;
 const initial=new Map(start.nations.map(n=>[n.id,n]));
 for(const n of end.nations)if(n.side===side){
  const before=initial.get(n.id)!;
  for(const u of units){loss[u]+=n.loss[u]-before.loss[u];field[u]+=n.units[u]}
  for(const r of resources){spent[r]+=n.spent[r]-before.spent[r];stocks[r]+=n.stocks[r];bankNet[r]+=n.bankNet[r]-before.bankNet[r]}
  wins+=n.wins-before.wins;defeats+=n.defeats-before.defeats;
  infraDestroyed+=before.cityInfra.reduce((s,x)=>s+x,0)-n.cityInfra.reduce((s,x)=>s+x,0);
 }
 return {loss,field,spent,stocks,bankNet,wins,defeats,infraDestroyed,lossValue:forceValue(loss,end.prices),fieldValue:forceValue(field,end.prices),spendValue:stocksValue(spent,end.prices),assetChange:sideMetrics(end,side).assets-sideMetrics(start,side).assets};
}
export const physicalOutcome=(start:World,end:World,side:Side):PhysicalOutcome=>({own:sideOutcome(start,end,side),enemy:sideOutcome(start,end,opposite(side))});
function runCase(s:ScenarioCase,side:Side,edits:readonly PolicyEdit[],propose:ProposeIntents,proposalLimit:number,collect:boolean,
 base?:CaseRun,capture=false,funding?:FundingEdit,supportLimit=0):CaseRun{
 const support:SupportOpportunity[]=[];
 const opportunities:Opportunity[]=[],byContact=new Map(edits.filter(e=>e.followWithinTurns===undefined).map(e=>[contactKey(e),e]));
 const follows=edits.filter(e=>e.followWithinTurns!==undefined),follow=follows.find(e=>e.afterBoundary===undefined);
 // A bank package may have distinct recipients and each may reach its
 // first legal contact separately. Ordinary producer/consumer search
 // still has one contact-triggered follow-up.
 let rootIssued:ContactContext|undefined;
 const followIssued=new Set<PolicyEdit>();
 const retrieved=new Map<string,{intent:SemanticIntent;earliest:number;observed?:boolean}>();
 const issued=new Map<string,PolicyEdit>(),attempted=new Set<PolicyEdit>();
 // Issuance is not execution; revalidate after other contacts in the
 // actual scheduler. A conditional follow-up can wait for a legal contact.

 const decorated:Controller=(w,ids,context)=>{
  // Same contingent consumer can be transferred onto the incumbent or a
  // changed producer state. Trigger is the observed contact, not hidden
  // proof of success; materialize/resolve from the current state.
  if(follow?.afterContact&&context.turn===follow.afterContact.turn&&context.offset===follow.afterContact.offset&&ids.includes(follow.afterContact.actor))
   rootIssued=context;
  const defaults=s.controllers[side](w,ids,context),byActor=new Map(defaults.map(i=>[i.actor,i]));
  const result=[...defaults];
  // Snapshot capacity of targets, once for this observed group, not a
  // per-actor/per-edge active-war scan. Choices are still revalidated.
  const room:Record<number,number>={};
  let capacityIndex:ReturnType<typeof declarationIndex>|undefined;
  for(const actor of ids){
   const key=contactKey({...context,actor});
   const exact=byContact.get(key);
   const followNow=follows.find(f=>{
    if(followIssued.has(f)||actor!==f.actor)return false;
    const trigger=f.afterBoundary===undefined?rootIssued:{turn:f.afterBoundary,offset:Number.MAX_SAFE_INTEGER};
    return trigger&&after(context,trigger)&&context.turn<=trigger.turn+f.followWithinTurns!;
   });
   const edit=exact??followNow;
   const fallback=byActor.get(actor)??{kind:'wait' as const,actor};
   let selected=fallback;
   if(edit){
    attempted.add(edit);
    const i=materialize(w,edit.intent),r=i&&resolveIntent(w,i);
    if(i&&(r?.status==='executed'||r?.status==='wait')){
     selected=i;issued.set(key,edit);
     if(edit===edits[0]&&!follow?.afterContact&&follow?.afterBoundary===undefined)rootIssued=context;
     if(edit.followWithinTurns!==undefined)followIssued.add(edit);
     // Only probe one actual proposed root per discovery replay. These
     // contrasts are hypotheses from the observation, never executed here.
     if(collect&&edits.length===1&&edit===edits[0]&&i.kind!=="wait"){
      for(const contrast of discoverContactConsequences(w,actor,{producers:[i],producerLimit:1,consumerLimit:6,pairLimit:6})[0]?.consumers??[]){
       const raw=contrast.consumer;
       let op=semantic(w,raw);
       if(!op&&raw.kind==="attack"&&i.kind==="declare"&&(raw.actor===i.actor||raw.actor===i.target))
        op={kind:"attack",actor:raw.actor,target:raw.actor===i.actor?i.target:i.actor,type:i.type,action:raw.action};
       if(op&&w.nations.some(n=>n.id===op!.actor&&n.side===side)){
        const k=semanticKey(op),earliest=context.turn+(contrast.moment==="next-boundary"?1:0);
        if(!retrieved.has(k)||retrieved.get(k)!.earliest>earliest)retrieved.set(k,{intent:op,earliest});
       }
      }
     }
    }
   }
   const index=result.findIndex(i=>i.actor===actor);if(index>=0)result[index]=selected;else result.push(selected);
   if(!collect)continue;
   const chosen=semantic(w,selected),seen=new Set(chosen?[semanticKey(chosen)]:[]),alternatives:PolicyEdit[]=[];
   // Preserve WAIT alongside cheap/ranked generators rather than making it
   // accidental fallout of a shortlist. Proposal order still matters.
   const wait:Intent={kind:'wait',actor};
   const buckets=new Map<Intent['kind'],PolicyEdit[]>();
   for(const raw of [wait,...propose(w,actor,context)]){
    if(raw.actor!==actor)continue;
    const i=semantic(w,raw);if(!i||seen.has(semanticKey(i)))continue;
    seen.add(semanticKey(i));
    const bucket=buckets.get(raw.kind)??[];bucket.push({...context,actor,intent:i});buckets.set(raw.kind,bucket);
   }
   const rows=[...buckets.values()];
   for(let i=0;i<Math.max(0,...rows.map(r=>r.length))&&alternatives.length<proposalLimit;i++)
    for(const row of rows)if(row[i]&&alternatives.length<proposalLimit)alternatives.push(row[i]);
   // Modal preview of admitted attack choices for retrieval only. A legal
   // attack can become different without becoming newly legal.
   const attackEffects:Record<string,string>={};
   for(const e of chosen?[{...context,actor,intent:chosen},...alternatives]:alternatives){
    if(e.intent.kind==="declare"){
     if(room[e.intent.target]===undefined)room[e.intent.target]=(capacityIndex??=declarationIndex(w)).defensiveRoom(e.intent.target);
    }
    if(e.intent.kind!=="attack")continue;
    const i=materialize(w,e.intent);
    if(i?.kind!=="attack")continue;
    const m=resolveMove(w,actor,i.war,i.action);
    if(m)attackEffects[offerKey(e)]=JSON.stringify(m.outcome);
   }
   const consumers:PolicyEdit[]=[];
   if(rootIssued&&after(context,rootIssued))for(const c of retrieved.values()){
    if(c.observed||c.intent.actor!==actor||context.turn<c.earliest)continue;
    c.observed=true;consumers.push({...context,actor,intent:c.intent});
   }
   opportunities.push({...context,actor,key,alternatives,offered:[...seen].map(i=>`${key}:${i}`),attackEffects,
    selected:chosen?{...context,actor,intent:chosen}:undefined,targetRoom:room,retrieved:consumers});
  }
  return result;
 };
 const controllers:[Controller,Controller]=side===0?[decorated,s.controllers[1]]:[s.controllers[0],decorated];
 // All edits have the same exact observation anchor through the prefix.
 // Reuse only incumbent checkpoints at or before the earliest edit/trigger,
 // never a branch with a similarly shaped but different hidden state.
 const anchors:ContactContext[]=edits.flatMap<ContactContext>(e=>e.afterContact?[e,e.afterContact]:e.afterBoundary!==undefined?
  [e,{turn:e.afterBoundary,offset:Number.MAX_SAFE_INTEGER}]:[e]);
 if(funding)anchors.push({turn:funding.turn,offset:Number.MAX_SAFE_INTEGER});
 anchors.sort((a,b)=>a.turn-b.turn||a.offset-b.offset);
 const cp=anchors.length?base?.checkpoints?.filter(c=>!after(c.context,anchors[0])).at(-1):undefined;
 const prefix=cp?base!.trace.filter(e=>after(cp.context,e)):[];
 if(cp&&collect)for(const o of base!.opportunities)if(after(cp.context,o))opportunities.push(o);
 const checkpoints:{world:World;context:ContactContext}[]=[];
 let nextCheckpoint=s.world.turn;
 const stride=Math.max(1,Math.ceil((s.world.endTurn-s.world.turn)/12));
 let options=s.options;
 if(funding||supportLimit>0){
  const previous=s.options?.funding;
  let scanned=0,nextScan=s.world.turn;
  const maxScans=Math.min(8,supportLimit),scanStride=Math.max(1,Math.ceil((s.world.endTurn-s.world.turn)/Math.max(1,maxScans)));
  const orders=(w:World):FundingPlan|undefined=>{
   if(supportLimit>support.length&&scanned<maxScans&&(w.turn>=nextScan||w.turn%12===11)){
    scanned++;nextScan=w.turn+scanStride;
    const opportunities=fundingOpportunities(w,side,supportLimit-support.length);
    const discovered=opportunities.flatMap(p=>{
     const i=semantic(w,p.consumer);return i?[{raw:p.consumer,funding:{turn:p.turn,orders:p.orders,consumers:[i]},consumers:[{turn:p.turn+1,offset:0,actor:i.actor,intent:i,
      afterBoundary:p.turn,followWithinTurns:2}]}]:[];
    });
    // Actual affordability at one common observation, not witnesses from
    // unrelated scenarios. Greedy pack distinct recipients by resource room;
    // rotate the first beneficiary to expose alternative allocations when
    // supply cannot cover everybody. Bound work by the discovery list.
    const bundles:SupportOpportunity[]=[];
    const bank=w.banks?.[side];
    for(let seed=0;seed<Math.min(2,discovered.length);seed++){
     const retained:typeof discovered=[],seen=new Set<number>(),sum=zeroResources();
     for(const p of [...discovered.slice(seed),...discovered.slice(0,seed)]){
      if(seen.has(p.raw.actor))continue;
      const request=p.funding.orders[p.raw.actor].request??{};
      if(bank&&resources.some(r=>sum[r]+(request[r]??0)>bank[r]+1e-9))continue;
      seen.add(p.raw.actor);retained.push(p);for(const r of resources)sum[r]+=request[r]??0;
     }
     if(retained.length<2)continue;
     const orders=quoteSupportPortfolio(w,side,retained.map(p=>p.raw));
     if(orders&&Object.keys(orders).length===retained.length)bundles.push({funding:{turn:w.turn,orders,consumers:retained.flatMap(p=>p.funding.consumers)},consumers:retained.flatMap(p=>p.consumers)});
    }
    support.push(...(supportLimit-support.length>=3?[...discovered.slice(0,2),...bundles,...discovered.slice(2)]:discovered).slice(0,supportLimit-support.length));
   }
   if(funding&&w.turn===funding.turn){
    const intents=funding.consumers.map(c=>materialize(w,c)).filter((i):i is Extract<Intent,{kind:'buy'|'attack'}>=>i?.kind==='buy'||i?.kind==='attack');
    const quote=quoteSupportPortfolio(w,side,intents);if(quote)return quote;
   }
   return previous?.[side]?.(w);
  };
  options={...s.options,funding:side===0?[orders,previous?.[1]]:[previous?.[0],orders]};
 }
 const r=runContacts(cp?.world??s.world,cp?s.contacts.filter(c=>!after(cp.context,c)):s.contacts,controllers,options,capture?(world,context)=>{
  if(context.turn<nextCheckpoint)return;
  checkpoints.push({world,context});nextCheckpoint=context.turn+stride;
 }:undefined);
 r.trace=[...prefix,...r.trace];
 const reuse={checkpoints:capture?checkpoints:undefined,reusedContacts:prefix.length};
 const succeeded=new Set<PolicyEdit>();
 for(const e of r.trace){
  const edit=issued.get(contactKey(e));
  if(edit&&(e.status==="executed"||e.status==="wait"))succeeded.add(edit);
 }
 const applied=succeeded.size,fallbacks=[...attempted].filter(e=>!succeeded.has(e)).length;
 const exam=s.examination;
 if(exam){
  if(!Number.isInteger(exam.endTurn)||exam.endTurn<=r.end.turn)throw Error("Invalid examination horizon");
  const tail=runContacts({...r.end,endTurn:exam.endTurn},exam.contacts,exam.controllers,exam.options??s.options);
  return {name:s.name,outcome:physicalOutcome(s.world,tail.end,side),trace:r.trace,opportunities,applied,fallbacks,support,...reuse,
   examination:{before:physicalOutcome(s.world,r.end,side),during:physicalOutcome(r.end,tail.end,side),trace:tail.trace}};
 }
 return {name:s.name,outcome:physicalOutcome(s.world,r.end,side),trace:r.trace,opportunities,applied,fallbacks,support,...reuse};
}
/** Breadth before depth: round-robin contacts and scenarios, deduplicate
 * semantic edits. This keeps dense attack menus from filling the root budget
 * before other actors/contact times get a candidate. */
function editsFrom(c:PolicyCandidate,accept:(e:PolicyEdit)=>boolean=()=>true){
 const contacts=new Map<string,Map<string,PolicyEdit>>();
 for(const run of c.cases)for(const o of run.opportunities){
  let es=contacts.get(o.key);if(!es)contacts.set(o.key,es=new Map());
  for(const e of o.alternatives)if(accept(e))es.set(editKey(e),e);
 }
 const rows=[...contacts.values()].map((es,i)=>{
  const row=[...es.values()];const rotation=i%Math.min(4,Math.max(1,row.length));return [...row.slice(rotation),...row.slice(0,rotation)];
 });
 const output:PolicyEdit[]=[];for(let i=0;i<Math.max(0,...rows.map(r=>r.length));i++)for(const r of rows)if(r[i])output.push(r[i]);
 return output;
}
/** Search actual joint assignments in the same observed group. Retrieve
 * swaps from changed target identity and known competing baseline choices,
 * not every possible pair of nations. Each bundle still replays against
 * actual opposing initiative. */
function jointAssignmentsFrom(baseline:PolicyCandidate,limit:number):PolicyEdit[][]{
 const out:PolicyEdit[][]=[],seen=new Set<string>();
 const target=(e:PolicyEdit|undefined)=>e?.intent.kind==="declare"?e.intent.target:undefined;
 // Budget actual explored displacement states as well as returned bundles.
 // A chain never recursively considers every coalition actor.
 let visits=0;const visitLimit=Math.max(96,limit*48),chainLimit=5;
 for(const run of baseline.cases){
  const groups=new Map<string,Opportunity[]>();
  for(const o of run.opportunities){
   const key=o.turn+"/"+o.offset,row=groups.get(key)??[];row.push(o);groups.set(key,row);
  }
  for(const rows of groups.values()){
   if(rows.length<2)continue;
   const original=new Map(rows.map(o=>[o.actor,o])),room=rows[0].targetRoom;
   const committed=new Map<number,number[]>();
   for(const o of rows){
    const t=target(o.selected);if(t===undefined)continue;
    const occupants=committed.get(t)??[];occupants.push(o.actor);committed.set(t,occupants);
   }
   const occupants=(t:number,changes:ReadonlyMap<number,PolicyEdit>)=>{
    // Work proportional to baseline claims for this target plus bounded
    // changed actor set, not all rows in every recursive displacement.
    const retained=(committed.get(t)??[]).filter(a=>!changes.has(a));
    for(const [a,e] of changes)if(target(e)===t)retained.push(a);
    return retained;
   };
   // First find structural target substitutions rather than spend the
   // displacement budget on three types for the identical target. Each
   // alternative type remains available as a normal root proposal.
   const destinationChoices=(row:Opportunity)=>{
    const distinct=new Map<number|undefined,PolicyEdit>();
    const originalType=row.selected?.intent.kind==="declare"?row.selected.intent.type:undefined;
    for(const e of row.alternatives){
     if(e.intent.kind==="declare"){
      const current=distinct.get(e.intent.target);
      if(!current||e.intent.type===originalType)distinct.set(e.intent.target,e);
     }else if(e.intent.kind==="wait")distinct.set(undefined,e);
    }
    return [...distinct.values()];
   };
   const emit=(changes:ReadonlyMap<number,PolicyEdit>,participants:ReadonlySet<number>)=>{
    // Keep the competing still-committed action explicit in the bundle;
    // no forcing arbitrary unrelated baseline actions.
    const bundle=[...changes.values()];
    for(const a of participants){
     if(bundle.length>=chainLimit+1)break;
     const e=original.get(a)?.selected,t=target(e);
     if(e&&t!==undefined&&!changes.has(a)&&occupants(t,changes).length<=(room[t]??0))bundle.push(e);
    }
    if(bundle.length<2)return;
    bundle.sort((a,b)=>a.actor-b.actor);const k=bundle.map(editKey).join("|");
    if(!seen.has(k)){seen.add(k);out.push(bundle);}
   };
   function displace(changes:Map<number,PolicyEdit>,claimed:number|undefined,participants:Set<number>){
    if(out.length>=limit||visits++>=visitLimit)return;
    if(claimed===undefined){emit(changes,participants);return;}
    const ids=occupants(claimed,changes),cap=room[claimed]??0;
    if(ids.length<=cap){emit(changes,participants);return;}
    if(changes.size>=chainLimit)return;
    // Keep the newly selected caller; displace only an incumbent claimant
    // which has another actual candidate or can relinquish its contact.
    for(const other of ids){
     if(changes.has(other))continue;
     const row=original.get(other)!;
     const choices=destinationChoices(row);
     const candidates=choices.filter(e=>target(e)!==undefined&&target(e)!==claimed);
     const nonDeclaration=choices.find(e=>e.intent.kind==="wait");
     for(const e of [...candidates,...(nonDeclaration?[nonDeclaration]:[])]){
      changes.set(other,e);const already=participants.has(other);participants.add(other);
      displace(changes,target(e),participants);
      changes.delete(other);if(!already)participants.delete(other);
      if(out.length>=limit||visits>=visitLimit)return;
     }
    }
   }
   // Resolve actual oversubscription first; then explore rival occupied
   // target substitutions, including actors previously doing other work.
   const overloads=[...committed.entries()].filter(([t,ids])=>ids.length>(room[t]??0));
   const urgent=new Set(overloads.flatMap(([,ids])=>ids));
   const ordered=[...rows.filter(o=>urgent.has(o.actor)),...rows.filter(o=>!urgent.has(o.actor))];
   for(const o of ordered){
    const old=target(o.selected);
    for(const e of destinationChoices(o)){
     const t=target(e);
     if(t===old||t===undefined&&!urgent.has(o.actor))continue;
     if(t===undefined&&e.intent.kind!=="wait")continue;
     if(!urgent.has(o.actor)&&!(committed.get(t!)?.length))continue;
     const participants=new Set<number>(old===undefined?[]:committed.get(old)??[]);
     if(t!==undefined)for(const a of committed.get(t)??[])participants.add(a);
     displace(new Map([[o.actor,e]]),t,participants);
     if(out.length>=limit||visits>=visitLimit)return out;
    }
   }
  }
 }
 return out;
}

function feasible(candidate:PolicyCandidate,baseline:PolicyCandidate,p:Preset){
 if(p.kind==='preserve')return true;
 return candidate.cases.every((s,j)=>{const a=s.outcome.own,b=baseline.cases[j].outcome.own;return a.lossValue<=b.lossValue+p.maxExtraLoss&&
  a.spendValue<=b.spendValue+p.maxExtraSpend&&a.fieldValue>=b.fieldValue-p.maxFieldReduction&&(p.maxExtraDefeats===undefined||a.defeats<=b.defeats+p.maxExtraDefeats)});
}
/** Pairwise worst scenario followed by aggregate; no combined loss/flag/
 * damage score. Nominal costs are at each scenario's price assumptions. */
function compare(a:PolicyCandidate,b:PolicyCandidate,p:Preset,baseline:PolicyCandidate){
 if(a.feasible!==b.feasible)return a.feasible?-1:1;
 const criteria:((o:PhysicalOutcome)=>number)[]=p.kind==='preserve'?[o=>-o.own.assetChange,o=>-o.own.fieldValue,o=>o.enemy.fieldValue,o=>o.own.lossValue]:
  [o=>o.enemy.fieldValue,o=>-o.enemy.lossValue,o=>-o.own.assetChange,o=>o.own.lossValue,o=>o.own.spendValue];
 for(const f of criteria){const as=a.cases.map((s,i)=>f(s.outcome)-f(baseline.cases[i].outcome)),bs=b.cases.map((s,i)=>f(s.outcome)-f(baseline.cases[i].outcome));
  const d=Math.max(...as)-Math.max(...bs)||as.reduce((a,b)=>a+b,0)-bs.reduce((a,b)=>a+b,0);if(d)return d;
 }
 return a.edits.length+Number(!!a.funding)-b.edits.length-Number(!!b.funding);
}
/** A deliberately broad partial order, not a claim every axis is desirable
 * at all horizons. War statuses and range/slot counts are never rewards. */
function dominates(a:PolicyCandidate,b:PolicyCandidate){
 let better=false;
 for(let i=0;i<a.cases.length;i++){
  const vectors=(o:PhysicalOutcome)=>[o.own.lossValue,-o.enemy.lossValue,-o.own.fieldValue,o.enemy.fieldValue,o.own.spendValue,-o.own.assetChange,o.enemy.assetChange];
  const av=vectors(a.cases[i].outcome),bv=vectors(b.cases[i].outcome);
  for(let j=0;j<av.length;j++){if(av[j]>bv[j])return false;if(av[j]<bv[j])better=true;}
 }
 return better;
}
export function searchPolicy(cases:readonly ScenarioCase[],propose:ProposeIntents,options:SearchOptions):PolicySearchResult{
 const {side,budget,preset}=options,proposalLimit=options.proposalLimit??8;
 if(!cases.length||!Number.isSafeInteger(budget)||budget<cases.length||!Number.isSafeInteger(proposalLimit)||proposalLimit<1)throw Error('Invalid search budget');
 if(preset.kind==='attrition'&&[preset.maxExtraLoss,preset.maxExtraSpend,preset.maxFieldReduction,...(preset.maxExtraDefeats===undefined?[]:[preset.maxExtraDefeats])].some(x=>!Number.isFinite(x)||x<0))throw Error('Invalid attrition limits');
 const evaluated:PolicyCandidate[]=[];let supportPrograms=0,continuations=0,roots=0,pairs=0,assignments=0,transfers=0,crossTransfers=0,changedEffectPairs=0,retrievedPairs=0;
 const maxCandidates=Math.floor(budget/cases.length);
 const supportLimit=options.supportCandidates??0;
 if(!Number.isSafeInteger(supportLimit)||supportLimit<0)throw Error('Invalid support budget');
 const supportBudget=Math.min(supportLimit,Math.floor((maxCandidates-1)/3));
 function evaluate(edits:PolicyEdit[],collect=edits.length<2,funding?:FundingEdit):PolicyCandidate{
  if(continuations+cases.length>budget)throw Error('Continuation budget exceeded');
  const c:PolicyCandidate={edits,funding,cases:cases.map((s,j)=>{continuations++;return runCase(s,side,edits,propose,proposalLimit,collect,
   options.reusePrefix===false?undefined:evaluated[0]?.cases[j],options.reusePrefix!==false&&!evaluated.length,funding,!evaluated.length?supportBudget:0)}),feasible:true};
  if(evaluated.length)c.feasible=feasible(c,evaluated[0],preset);
  evaluated.push(c);return c;
 }
 const baseline=evaluate([]),rootEdits=editsFrom(baseline);
 // Same transfer and downstream contact are challenged individually as
 // well as together. All scenarios run the same observed-time program.
 const supportGroups=new Map<string,SupportOpportunity>();
 for(const r of baseline.cases)for(const p of r.support){
  const key=p.funding.turn+':'+p.funding.consumers.map(semanticKey).sort().join("|");if(!supportGroups.has(key))supportGroups.set(key,p);
 }
 const seenSupport=new Set<string>();
 const trySupport=(edits:PolicyEdit[],funding?:FundingEdit)=>{
  const key=JSON.stringify({funding,edits});
  if(seenSupport.has(key))return;
  seenSupport.add(key);evaluate(edits,false,funding);supportPrograms++;
 };
 const singles=[...supportGroups.values()].filter(p=>p.consumers.length===1),bundles=[...supportGroups.values()].filter(p=>p.consumers.length>1);
 // Preserve two single-recipient controls first; spend a triple on a
 // feasible bundle if budget permits rather than enumerate subsets.
 const programs=supportBudget>=9&&bundles.length?[...singles.slice(0,2),...bundles,...singles.slice(2)]:singles;
 for(const p of programs){
  if(supportPrograms+3>supportBudget)break;
  trySupport([],p.funding);trySupport(p.consumers,p.funding);trySupport(p.consumers);
 }
 const rootStart=evaluated.length;
 const fraction=options.rootFraction??.6;
 if(!Number.isFinite(fraction)||fraction<=0||fraction>1)throw Error('Invalid root fraction');
 // One full trajectory per scenario per attempted program, never nested in
 // controller. Reserve some work for dependent sequences even if root alone
 // ranks poorly; paired prefixes have access to changed legal options.
 const rootBudget=Math.min(rootEdits.length,Math.ceil((maxCandidates-rootStart)*fraction));
 for(const e of rootEdits.slice(0,rootBudget)){evaluate([e]);roots++;}
 const attemptedRoots=evaluated.slice(rootStart);
 // Give conflict-directed same-contact packages a bounded share of the
 // remaining continuation budget; don't crowd out temporal producer edits.
 const jointBudget=Math.ceil((maxCandidates-evaluated.length)/3);
 if(jointBudget>0)for(const assignment of jointAssignmentsFrom(baseline,jointBudget)){
  evaluate(assignment,false);assignments++;
 }
 // Compare preview effects only within the same scenario/contact. A
 // changed shortlist is not itself evidence of improved operations.
 const baselineKeys=new Set(baseline.cases.flatMap(c=>c.opportunities.flatMap(o=>o.offered)));
 const profiles=(c:PolicyCandidate)=>c.cases.map(r=>new Map(r.opportunities.flatMap(o=>Object.entries(o.attackEffects))));
 const baseProfiles=profiles(baseline);
 const ordered=attemptedRoots.slice().sort((a,b)=>compare(a,b,preset,baseline));
 const mixed:PolicyCandidate[]=[];while(ordered.length){mixed.push(ordered.shift()!);if(ordered.length)mixed.push(ordered.pop()!);}
 const pending=mixed.map(c=>{
  const first=c.edits[0],p=profiles(c),next=editsFrom(c,e=>after(e,first));
  const changed=(e:PolicyEdit)=>p.some((m,j)=>{const k=offerKey(e),a=m.get(k),b=baseProfiles[j].get(k);return a!==undefined&&b!==undefined&&a!==b;});
  const nextKeys=new Set(next.map(offerKey));
  // Include a consumer from the incumbent that is absent from the changed
  // path. A failed transfer matters too; fall back at the actual contact.
  const lost=editsFrom(baseline,e=>after(e,first)&&!nextKeys.has(offerKey(e))).slice(0,proposalLimit);
  const causal=[...new Map(c.cases.flatMap(r=>r.opportunities.flatMap(o=>o.retrieved)).filter(e=>after(e,first)).map(e=>[editKey(e),e])).values()];
  return {first,causal,novel:next.filter(e=>!baselineKeys.has(offerKey(e))),changed:next.filter(e=>baselineKeys.has(offerKey(e))&&changed(e)),
   ordinary:next.filter(e=>baselineKeys.has(offerKey(e))&&!changed(e)),lost};
 });
 // Freeze a consumer including its trigger and deadline, and transfer it
 // to the incumbent and a competing intervention at the SAME root contact.
 // Do not choose a different consumer per hidden scenario.
 const known=new Set(evaluated.filter(c=>!c.funding).map(c=>c.edits.map(editKey).join("|")));
 const fullKey=(edits:PolicyEdit[])=>edits.map(editKey).join("|");
 const tryEvaluate=(edits:PolicyEdit[])=>{
  if(evaluated.length>=maxCandidates||known.has(fullKey(edits)))return false;
  known.add(fullKey(edits));evaluate(edits,false);return true;
 };
 const rootGroups=new Map<string,PolicyEdit[]>();
 for(const {first} of pending){const key=contactKey(first),row=rootGroups.get(key)??[];row.push(first);rootGroups.set(key,row);}
 const categories=['novel','changed','causal','lost','ordinary'] as const;
 const usedConsumers=new Set<string>();
 while(evaluated.length<maxCandidates&&pending.some(p=>categories.some(k=>p[k].length))){
  for(const category of categories)for(const p of pending){
   if(evaluated.length>=maxCandidates)break;
   const e=p[category].shift();if(!e)continue;
   const follow:PolicyEdit={...e,followWithinTurns:Math.max(1,e.turn-p.first.turn+1),
    afterContact:{turn:p.first.turn,offset:p.first.offset,actor:p.first.actor}};
   if(!tryEvaluate([p.first,follow]))continue;
   pairs++;if(category==="changed")changedEffectPairs++;if(category==="causal")retrievedPairs++;
   // Transfer to baseline even when already legal. Its realized effect
   // may be identical, worse or better on the baseline.
   if(!usedConsumers.has(editKey(follow))){
    usedConsumers.add(editKey(follow));
    if(tryEvaluate([follow]))transfers++;
   }
   const competitor=(rootGroups.get(contactKey(p.first))??[]).find(r=>editKey(r)!==editKey(p.first)&&!known.has(fullKey([r,follow])));
   if(competitor&&tryEvaluate([competitor,follow])){crossTransfers++;pairs++;}
  }
 }
 // If the contact sequence offered no paired alternative, spend the spare
 // budget broadening first edits instead of claiming the search exhausted.
 for(const e of rootEdits.slice(rootBudget)){if(evaluated.length>=maxCandidates)break;evaluate([e],false);roots++;}
 const frontier=evaluated.filter(b=>b.feasible&&!evaluated.some(a=>a!==b&&a.feasible&&dominates(a,b)));
 const best=evaluated.slice().sort((a,b)=>compare(a,b,preset,baseline))[0];
 const prefixContactsReused=evaluated.reduce((n,c)=>n+c.cases.reduce((x,r)=>x+r.reusedContacts,0),0);
 for(const c of baseline.cases)c.checkpoints=undefined;
 return {baseline,best,frontier,evaluated,continuations,roots,pairs,assignments,transfers,crossTransfers,changedEffectPairs,retrievedPairs,prefixContactsReused,supportPrograms};
}


