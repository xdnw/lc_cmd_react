import test from 'node:test';
import assert from 'node:assert/strict';
import {searchPolicy, type ScenarioCase} from './policy-search.ts';
import {fixture} from './scenarios.ts';
import {rangeFixture,rangeLossFixture} from './campaign-operations.ts';
import {proposeIntents} from './opportunity.ts';
import {moves,nation,forceValue,declarationIndex,type World} from './world.ts';
import {strike,type Contact,type Controller,type Intent} from './contact-scheduler.ts';
const wait:Controller=()=>[];
const propose=(w:World,id:number)=>proposeIntents(w,id,{targets:6,attacks:18});
// Independent actor-local direct trade policy. No target nomination, contact
// chaining, future range/slot score, or war-flag reward.
const direct:Controller=(w,ids)=>ids.map(actor=>{
 const options=moves(w,nation(w,actor).side,actor),side=nation(w,actor).side;
 const value=(m:typeof options[number])=>forceValue(m.outcome.targetLosses,w.prices)-forceValue(m.outcome.actorLosses,w.prices);
 options.sort((a,b)=>value(b)-value(a));
 if(options[0]&&value(options[0])>0)return strike(options[0]);
 const target=declarationIndex(w).targets(actor)[0];
 return target?{kind:'declare',actor,target:target.id,type:'ORDINARY'}:{kind:'wait',actor};
});
const contacts=(w:World,steps:readonly (readonly [number,number])[]):Contact[]=>steps.map(([turn,actor],offset)=>({turn:w.turn+turn,offset,actor,initiative:0}));
const row=(name:string,world:World,steps:readonly (readonly [number,number])[],controllers:readonly [Controller,Controller]=[direct,direct]):ScenarioCase=>({name,world,contacts:contacts(world,steps),controllers});

test('same guarded program across scenario panel, strict full-continuation budget',()=>{
 const a=rangeFixture('strong',true,2),b=rangeFixture('weak',false,2);
 const c=[row('conditional range',a,[[0,1],[0,3],[0,4],[1,3],[1,4]]),row('weak/no crossing',b,[[0,1],[0,3],[0,4],[1,3],[1,4]])];
 const r=searchPolicy(c,propose,{side:0,budget:39,proposalLimit:20,preset:{kind:'preserve'}});
 assert.equal(r.continuations,2*r.evaluated.length);assert.ok(r.continuations<=39);assert.ok(r.roots>0&&r.pairs>0);
 assert.ok(r.evaluated.every(p=>p.cases.length===2&&p.edits.length<=2));
 assert.ok(r.evaluated.filter(p=>p.edits.length===2).every(p=>p.edits[1].offset>p.edits[0].offset||p.edits[1].turn>p.edits[0].turn));
 assert.ok(r.evaluated.some(p=>p.cases.some(c=>c.applied>0)));
 assert.ok(r.evaluated.some(p=>p.cases.some(c=>c.fallbacks>0)));
 assert.ok(r.evaluated.every(p=>p.cases.every(c=>c.trace.length===5)));
 assert.ok(r.frontier.length>=1);
 for(const p of r.evaluated)for(const c of p.cases){assert.ok(c.outcome.own.lossValue>=0&&c.outcome.enemy.fieldValue>=0);assert.ok(c.applied+c.fallbacks<=p.edits.length)}
});

test('new declare opportunity on changed trajectory is discovered without nominated target',()=>{
 const w=rangeFixture('strong',true,2);
 const r=searchPolicy([row('crossing',w,[[0,1],[0,3],[0,4],[1,3],[1,4]],[wait,direct])],propose,{side:0,budget:140,proposalLimit:32,preset:{kind:'preserve'}});
 const found=r.evaluated.filter(p=>p.edits[0]?.intent.kind==='attack'&&p.edits[0].intent.action.kind==='AIRSTRIKE_INFRA'&&p.cases[0].trace.some(e=>e.actor===3&&e.intent.kind==='declare'&&e.status==='executed'));
 assert.ok(found.some(p=>p.edits[1]?.intent.kind==='declare'),'explicit infra branch should yield a paired actual declaration');
 assert.ok(!r.baseline.cases[0].opportunities.find(o=>o.actor===3&&o.turn===w.turn)?.offered.some(k=>k.includes(':declare:')),'baseline trace must not offer the declaration at the earlier contact');
 assert.equal(r.continuations,r.evaluated.length);
 assert.ok(r.transfers>0);
 assert.ok(r.evaluated.some(p=>p.edits.length===1&&p.edits[0].afterContact&&
  r.evaluated.some(pair=>pair.edits.length===2&&JSON.stringify(pair.edits[1])===JSON.stringify(p.edits[0]))));
 console.log('crossing: roots/pairs',r.roots,r.pairs,'discovered infra/declaration trajectories',found.length,'paired declare edits',found.filter(p=>p.edits[1]?.intent.kind==='declare').length,'winning edits',JSON.stringify(r.best.edits));
});

test('guarded attack semantic target survives differing numeric war IDs; mirror evaluated without mission',()=>{
 const a=fixture('shared-air-control',1),b=structuredClone(a);b.fronts.forEach(f=>f.id+=100);
 const c=[row('shared',a,[[0,1],[0,3],[0,2],[0,1]]),row('renumbered',b,[[0,1],[0,3],[0,2],[0,1]])];
 const r=searchPolicy(c,propose,{side:0,budget:80,proposalLimit:18,preset:{kind:'attrition',maxExtraLoss:0,maxExtraSpend:0,maxFieldReduction:0,maxExtraDefeats:0}});
 assert.ok(r.evaluated.some(p=>p.edits[0]?.intent.kind==='attack'&&p.cases.every(c=>c.applied>=1)));
 assert.ok(r.evaluated.every(p=>JSON.stringify(p.cases[0].outcome)===JSON.stringify(p.cases[1].outcome)), 'semantic edits must be independent of synthetic war ID');
 assert.ok(r.best.feasible);assert.ok(r.evaluated.some(p=>!p.feasible));
 console.log('coordination: roots/pairs',r.roots,r.pairs,'feasible',r.evaluated.filter(p=>p.feasible).length,'winning edits',JSON.stringify(r.best.edits));
});

test('same plan faces opposite score-interval consequences without a designated mission',()=>{
 const open=rangeFixture('strong',true,2),close=rangeLossFixture('strong',2);
 // Match availability at the declaration contact to isolate the actual score
 // interval reversal. No designated unit/mission is supplied to search.
 nation(close,3).inactiveTurns=[];
 const steps=[[0,1],[0,3],[0,4],[1,3],[1,4]] as const;
 const r=searchPolicy([row('opens range',open,steps,[wait,direct]),row('closes range',close,steps,[wait,direct])],propose,{side:0,budget:220,proposalLimit:32,preset:{kind:'preserve'}});
 const divergent=r.evaluated.filter(p=>p.edits[0]?.intent.kind==='attack'&&p.edits[0].intent.action.kind==='AIRSTRIKE_INFRA'&&p.edits[1]?.intent.kind==='declare'&&p.cases[0].applied===2&&p.cases[1].fallbacks>=1);
 assert.ok(divergent.length>0,'a single paired edit must be revalidated and can fail in the opposite scenario');
 console.log('range mirror: divergent guarded policies',divergent.length,'winning edits',JSON.stringify(r.best.edits));
});

/** Gateway's contested-slot assignment example, exact score graph, no
 * reward for a declaration itself. X/Y each have one free defensive slot. */
test("same-contact assignment search considers a coordinated substitution instead of independent double commitment",()=>{
 const w=fixture("declare-window",2),template=structuredClone(nation(w,1));
 w.nations=[];w.fronts=[];
 for(const [id,side,total] of [[1,0,1000],[2,0,1400],[3,0,500],[4,1,1000],[5,1,1400]] as const){
  const n=structuredClone(template);n.id=id;n.side=side;n.cityInfra=Array(10).fill(1000);
  n.units={soldiers:20000,tanks:0,aircraft:40,ships:0};n.desired={...n.units};
  n.baseScore=total-270;n.beigeUntil=0;n.outsideDef=side===1?2:0;
  n.reserve=undefined;w.nations.push(n);
 }
 assert.deepEqual(declarationIndex(w).targets(1).map(n=>n.id),[4,5]);
 assert.deepEqual(declarationIndex(w).targets(2).map(n=>n.id),[5]);
 const choose:Controller=(obs,ids)=>ids.map(actor=>{
  const choices=declarationIndex(obs).targets(actor);
  const d=choices.find(n=>n.id===5)??choices[0];
  return d?{kind:"declare",actor,target:d.id,type:"ORDINARY"}:{kind:"wait",actor};
 });
 const c:ScenarioCase={name:"contested slot",world:w,contacts:[
  {turn:23,offset:0,initiative:0,actor:1},{turn:23,offset:0,initiative:1,actor:2},
  {turn:24,offset:0,initiative:0,actor:1},{turn:24,offset:0,initiative:1,actor:2}
 ],controllers:[choose,wait]};
 const r=searchPolicy([c],propose,{side:0,budget:80,proposalLimit:20,preset:{kind:"preserve"}});
 assert.equal(r.baseline.cases[0].trace[1].status,"invalid");
 assert.ok(r.assignments>0);
 const bundle=r.evaluated.find(p=>p.edits.length===2&&p.edits.every(e=>e.turn===23&&e.offset===0)&&
  p.cases[0].trace.slice(0,2).every(e=>e.status==="executed"&&e.intent.kind==="declare"));
 assert.ok(bundle,"same observation must admit an actually executable two-actor allocation");
 assert.equal(bundle.cases[0].applied,2);
 // There is no assertion that declaring twice must beat all alternatives:
 // this is a structural assignment failure, not a war-count objective.
});


test("same already-legal downstream operation is exercised after competing roots and without producer",()=>{
 const w=fixture("shared-air-control",1);
 // Each participant has one actual contact; no hypothetical bonus contact
 // or declaration eligibility change is required to retrieve a consumer.
 const c=row("shared battlefield",w,[[0,1],[0,2],[0,3]],[wait,wait]);
 const r=searchPolicy([c],propose,{side:0,budget:160,proposalLimit:32,preset:{kind:"preserve"}});
 assert.ok(r.changedEffectPairs>0,"retrieve attacks whose actual outcomes changed even if legal in both states");
 assert.ok(r.crossTransfers>0,"a second producer must exercise the same consumer");
 const witnesses=r.evaluated.filter(p=>p.edits.length===2&&p.edits[1].intent.actor===2&&p.edits[1].intent.kind==="attack");
 const matched=witnesses.find(p=>{
  const key=JSON.stringify(p.edits[1]);
  const solo=r.evaluated.find(q=>q.edits.length===1&&JSON.stringify(q.edits[0])===key);
  const other=witnesses.find(q=>q!==p&&JSON.stringify(q.edits[1])===key&&JSON.stringify(q.edits[0])!==JSON.stringify(p.edits[0]));
  if(!solo||!other)return false;
  const effects=[p,other,solo].map(q=>q.cases[0].trace.find(e=>e.actor===2)?.resolved);
  return effects.every(Boolean)&&new Set(effects.map(x=>JSON.stringify(x))).size>1;
 });
 assert.ok(matched,"one common executable attack, in three actually reached positions, has different effects");
 const key=JSON.stringify(matched.edits[1]);
 console.log("common consumer",key,"physical effects",JSON.stringify(
  r.evaluated.filter(q=>JSON.stringify(q.edits.at(-1))===key).slice(0,3).map(q=>({root:q.edits.length===1?"incumbent":q.edits[0].intent,
   effect:q.cases[0].trace.find(e=>e.actor===2)?.resolved}))));
 assert.equal(r.continuations,r.evaluated.length);
});

test("common subsequent exercise uses reached inventory and actual later opponent, not terminal readiness credit",()=>{
 const w=fixture("reset-near",1);
 // Same later schedule and recovery choice across roots. In this fixture
 // the first calendar restores enemy aircraft but stock/caps and war state
 // reflect actual previous action. No fictional restored-force score.
 const c=row("next opposed exchange",w,[[0,1]],[wait,wait]);
 c.examination={endTurn:w.endTurn+2,contacts:[
  {turn:w.endTurn,offset:0,actor:2,initiative:0},
  {turn:w.endTurn,offset:1,actor:1,initiative:0},
  {turn:w.endTurn+1,offset:0,actor:2,initiative:0},
  {turn:w.endTurn+1,offset:1,actor:1,initiative:0}
 ],controllers:[direct,direct]};
 const r=searchPolicy([c],propose,{side:0,budget:28,preset:{kind:"preserve"}});
 assert.ok(r.evaluated.length>2);
 assert.ok(r.evaluated.every(p=>p.cases[0].examination?.trace.length===4));
 assert.ok(r.evaluated.some(p=>p.cases[0].examination?.trace.some(e=>e.status==="executed")));
 const a=r.baseline.cases[0],b=r.evaluated.find(p=>p.cases[0].examination?.during.own.lossValue!==a.examination?.during.own.lossValue)?.cases[0];
 assert.ok(b,"the same subsequent exercise should reveal different realized attrition");
 for(const p of r.evaluated){
  const c=p.cases[0],x=c.examination!;
  for(const u of ["soldiers","tanks","aircraft","ships"] as const)
   assert.equal(c.outcome.own.loss[u],x.before.own.loss[u]+x.during.own.loss[u]);
 }
 console.log("common tail: initial/next own losses",a.examination?.before.own.lossValue,a.examination?.during.own.lossValue,
  b.examination?.before.own.lossValue,b.examination?.during.own.lossValue);
});

test("three linked relocations recover a declaration assignment that no pair substitution can",()=>{
 const w=fixture("declare-window",3),template=structuredClone(nation(w,1));
 w.nations=[];w.fronts=[];
 // A: X/Y, B:Y/Z, C:Z/T, D:X only. X/Y/Z/T each one free slot.
 for(const [id,side,total] of [[1,0,1000],[2,0,2100],[3,0,4400],[4,0,500],[5,1,1000],[6,1,2400],[7,1,5000],[8,1,10000]] as const){
  const n=structuredClone(template);n.id=id;n.side=side;n.cityInfra=Array(10).fill(1000);
  n.units={soldiers:20000,tanks:0,aircraft:40,ships:0};n.desired={...n.units};n.baseScore=total-270;
  n.beigeUntil=0;n.outsideDef=side===1?2:0;n.reserve=undefined;
  w.nations.push(n);
 }
 assert.deepEqual([1,2,3,4].map(a=>declarationIndex(w).targets(a).map(n=>n.id)),[[5,6],[6,7],[7,8],[5]]);
 const declareFirst:Controller=(obs,ids)=>ids.flatMap(actor=>{
  const t=declarationIndex(obs).targets(actor)[0];
  return t?[{kind:"declare" as const,actor,target:t.id,type:"ORDINARY" as const}]:[];
 });
 const choices=(obs:World,actor:number):Intent[]=>declarationIndex(obs).targets(actor).map(t=>({kind:"declare",actor,target:t.id,type:"ORDINARY"}));
 const contacts=[1,2,3,4].map((actor,initiative)=>({turn:23,offset:0,actor,initiative}));
 const c:ScenarioCase={name:"four claimants",world:w,contacts,controllers:[declareFirst,wait]};
 const r=searchPolicy([c],choices,{side:0,budget:60,proposalLimit:12,preset:{kind:"preserve"}});
 assert.equal(r.baseline.cases[0].trace[3].status,"invalid");
 const chain=r.evaluated.find(p=>p.edits.length>=3&&p.cases[0].trace.every(e=>e.status==="executed"&&e.intent.kind==="declare"));
 assert.ok(chain,"chain must traverse two occupied alternatives to reach T, and actually execute");
 assert.deepEqual(chain.cases[0].trace.map(e=>e.intent.kind==="declare"?e.intent.target:0),[6,7,8,5]);
 assert.ok(!r.evaluated.some(p=>p.edits.length<=2&&p.cases[0].trace.every(e=>e.status==="executed"&&e.intent.kind==="declare")));
 console.log("multi-way substitution",chain.edits.map(e=>e.intent));
});

test("reverse retrieval admits a consumer absent from the generic shortlist, rechecked at an actual later contact",()=>{
 const w=fixture("supplied",2),a=nation(w,1);
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 a.units.aircraft=0;a.desired.aircraft=3;a.capacity={...a.desired};a.reserve=undefined;
 w.fronts[0].aMaps=3;
 const proposals=(obs:World,id:number):Intent[]=>id===1&&obs.turn===23?
  [{kind:"buy",actor:1,unit:"aircraft",quantity:3}]:[];
 const c=row("buy plus MAP",w,[[0,1],[1,1]],[wait,wait]);
 const result=searchPolicy([c],proposals,{side:0,budget:45,preset:{kind:"preserve"}});
 const found=result.evaluated.find(p=>p.edits.length===2&&p.edits[0].intent.kind==="buy"&&p.edits[1].intent.kind==="attack"&&
  p.cases[0].trace[1].status==="executed");
 assert.ok(result.retrievedPairs>0&&found,"actual linked operation must be tried despite no generic attack proposal");
 assert.ok(result.evaluated.some(p=>p.edits.length===1&&p.edits[0].afterContact&&p.cases[0].fallbacks>0));
});

test("bounded incumbent checkpoints skip unchanged contacts without changing actual outcomes or edit admission",()=>{
 const w=fixture("shared-air-control",6);
 const steps=Array.from({length:6},(_,t)=>[[t,1],[t,2],[t,3]] as const).flat();
 const c=row("late decision",w,steps,[direct,direct]);c.options={combatSeed:17};
 const options={side:0 as const,budget:45,proposalLimit:8,preset:{kind:"preserve" as const}};
 const full=searchPolicy([c],propose,{...options,reusePrefix:false});
 const reused=searchPolicy([c],propose,options);
 assert.ok(reused.prefixContactsReused>0);assert.equal(full.prefixContactsReused,0);
 assert.deepEqual(reused.evaluated.map(p=>({edits:p.edits,trace:p.cases[0].trace,outcome:p.cases[0].outcome})),
  full.evaluated.map(p=>({edits:p.edits,trace:p.cases[0].trace,outcome:p.cases[0].outcome})));
 console.log("prefix contacts reused",reused.prefixContactsReused,"over",reused.evaluated.length,"complete campaign comparisons");
});
