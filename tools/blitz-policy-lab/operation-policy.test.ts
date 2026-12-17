import test from "node:test";
import assert from "node:assert/strict";
import {decideOperation,operationController} from "./operation-policy.ts";
import {distributionFixture,deadlineFixture} from "./contest-fixtures.ts";
import {fixture} from "./scenarios.ts";
import {moves,nation} from "./world.ts";
import {runContacts,type Intent} from "./contact-scheduler.ts";
import {localController} from "./routine-policy.ts";
import {recoveryController} from "./contest-policy.ts";
const same=(a:Intent,b:Intent)=>JSON.stringify(a)===JSON.stringify(b);
const selected=(d:ReturnType<typeof decideOperation>,i=d.choice)=>d.alternatives.find(r=>same(r.intent,i))!;
const air=(war:number):Intent=>({kind:"attack",actor:1,war,action:{kind:"AIRSTRIKE_AIRCRAFT"}});
const naval:Intent={kind:"attack",actor:1,war:1,action:{kind:"NAVAL"}};
const wait:Intent={kind:"wait",actor:1};
test("observed adaptive baseline opponent shifts actual role threat and cooperative action",()=>{
 const a=distributionFixture("peers"),b=distributionFixture("weak"),copy=structuredClone(a);
 assert.deepEqual(moves(a,0,1),moves(b,0,1));
 const p=decideOperation(a,1),q=decideOperation(b,1);
 assert.equal(p.mission.kind,"relief");assert.equal(q.mission.kind,"denial");
 if(p.mission.kind==="relief"&&q.mission.kind==="denial"){
  assert.deepEqual(p.mission.threat.hostileActors,[4,5]);
  assert.deepEqual(new Set(q.mission.threat.hostileActors),new Set([6,7]));
  assert.notEqual(q.mission.threat.before?.war,q.mission.threat.after?.war);
  assert.equal(q.mission.threat.beforeExchange,q.mission.threat.afterExchange,"actual adaptive pivot preserved the useful attack");
 }
 assert.ok(p.choice.kind==="attack"&&[104,105].includes(p.choice.war));
 assert.ok(q.choice.kind==="attack"&&[106,107].includes(q.choice.war));
 const peer=selected(p),weak=selected(p,air(106));
 assert.ok(peer.evidence.every((e,i)=>e.victimLoss<weak.evidence[i].victimLoss));
 assert.ok(peer.evidence.some((e,i)=>e.ownLoss.aircraft>weak.evidence[i].ownLoss.aircraft),"protection has an explicit sacrifice");
 assert.ok(p.frontier.includes(weak));assert.deepEqual(a,copy);
});
test("balanced comparator declines a marginal named-role improvement with an actual adaptive tradeoff",()=>{
 const w=distributionFixture("peers");
 const protection=decideOperation(w,1),balanced=decideOperation(w,1,{posture:"balanced"});
 assert.ok(!same(protection.choice,balanced.choice));
 assert.deepEqual(balanced.choice,balanced.standing);
 const chosen=selected(protection),base=selected(protection,protection.standing);
 assert.ok(chosen.evidence.every((e,i)=>e.victimLoss<base.evidence[i].victimLoss));
 assert.ok(chosen.evidence.some((e,i)=>e.victimExchange<base.evidence[i].victimExchange));
 assert.ok(balanced.unresolved);
});
test("buy before reset is a separate actual initiative contender, not awarded capacity",()=>{
 const w=deadlineFixture(),p=decideOperation(w,1),i=decideOperation(w,1,{posture:"initiative"});
 assert.deepEqual(p.choice,air(103));
 assert.deepEqual(i.choice,{kind:"buy",actor:1,unit:"aircraft",quantity:240});
 assert.deepEqual(i.initiativeAlternative,i.choice);
 const x=selected(i),y=selected(i,p.choice);
 const noRepeat=x.evidence.find(e=>e.hypothesis.id==="pressure")!,press=y.evidence.find(e=>e.hypothesis.id==="pressure")!;
 const repeat=x.evidence.find(e=>e.hypothesis.id==="repeat")!,pressRepeat=y.evidence.find(e=>e.hypothesis.id==="repeat")!;
 assert.equal(noRepeat.rootPurchased.aircraft,480);assert.equal(press.rootPurchased.aircraft,240);
 assert.equal(repeat.rootPurchased.aircraft,480);assert.equal(pressRepeat.rootPurchased.aircraft,480);
 assert.ok(noRepeat.rootExercise.inflicted.aircraft>press.rootExercise.inflicted.aircraft);
 assert.ok(repeat.rootExercise.intent?.kind==="attack");
 assert.ok(pressRepeat.rootExercise.intent?.kind==="attack");
 assert.ok(press.victimLoss<noRepeat.victimLoss,"buy for future initiative sacrifices some present ally protection");
 assert.ok(x.evidence.every((e,j)=>e.rootExercise.exchange>=y.evidence[j].rootExercise.exchange));
 assert.deepEqual(x.evidence.map(e=>e.trace.filter(t=>t.intent.actor===1).map(t=>t.turn)),[[22,24,25],[22,24,25],[22,23,24,25]]);
});
test("funded starving blockade escape enables actual later pressure; rich, no-bank and second blocker do not receive the incentive",()=>{
 for(const name of ["supplied","starved","starved-no-bank","starved-second-blocker"] as const){
  const d=decideOperation(fixture(name,6),1,{posture:"initiative"}),held=selected(d,wait),nav=selected(d,naval);
  if(name==="starved"){
   assert.deepEqual(d.initiativeAlternative,naval);
   assert.deepEqual(d.choice,naval);
   assert.ok(nav.evidence.every((e,i)=>e.rootGrants.gasoline>held.evidence[i].rootGrants.gasoline&&e.rootExercise.exchange>held.evidence[i].rootExercise.exchange));
  }else{
   assert.equal(d.initiativeAlternative,undefined);
   assert.ok(nav.evidence.every((e,i)=>e.rootGrants.gasoline===held.evidence[i].rootGrants.gasoline));
  }
 }
});
test("crossed initiative and reply hypotheses expose a different weak-target denial task",()=>{
 const w=distributionFixture("weak"),cheap=decideOperation(w,1),crossed=decideOperation(w,1,{fullPanel:true});
 assert.equal(cheap.mission.kind,"denial");assert.equal(crossed.mission.kind,"denial");
 if(cheap.mission.kind==="denial"&&crossed.mission.kind==="denial"){
  assert.equal(cheap.mission.threat.lane,"aircraft");
  assert.equal(crossed.mission.threat.lane,"ships");
  assert.equal(crossed.mission.threat.beforeExchange,crossed.mission.threat.afterExchange,
   "different selected lane is not proof of an impaired operation");
 }
 for(const r of crossed.alternatives)assert.deepEqual(r.evidence.map(e=>[e.hypothesis.id,e.hypothesis.recovery,e.hypothesis.foeFirst]),
  [["pressure",false,true],["recover",true,false],["pressure-after",false,false],["recover-before",true,true]]);
 assert.ok(crossed.attempts>cheap.attempts);
});
test("bounded actor contact and paired root rolls; no extra root exercise from a terminal turn",()=>{
 const w=distributionFixture("peers");
 const d=decideOperation(w,1,{candidates:6,maxFoes:1,rootRolls:[.1,.9]});
 assert.ok(d.alternatives.every(r=>r.intent.kind!=="attack"||r.intent.war===104));
 for(const row of d.alternatives)assert.deepEqual(row.evidence.map(e=>[e.hypothesis.id,e.hypothesis.roll]),[["pressure",.1],["recover",.1],["pressure",.9],["recover",.9]]);
 const end=deadlineFixture();end.endTurn=end.turn+1;
 const term=decideOperation(end,1);
 assert.ok(term.alternatives.every(r=>r.evidence.every(e=>!e.rootExercise.intent)));
 assert.equal(term.initiativeAlternative,undefined);
});
test("independent operation and opposing recovery controllers use existing contact scheduler",()=>{
 const w=deadlineFixture();w.endTurn=26;
 const contacts=[
  {turn:22,offset:0,actor:1,initiative:0},
  {turn:24,offset:0,actor:1,initiative:1},
  {turn:24,offset:0,actor:3,initiative:0},
  {turn:25,offset:0,actor:2,initiative:0}
 ];
 for(const foe of [localController("pressure"),recoveryController]){
  const out=runContacts(w,contacts,[operationController({candidates:8,posture:"initiative"}),foe],{combatSeed:7});
  assert.equal(out.trace.length,4);
  assert.equal(out.trace[0].intent.actor,1);
  assert.equal(out.end.turn,26);
  assert.ok(out.trace.some(t=>t.actor===1&&t.status==="executed"));
  assert.ok(nation(out.end,1).stocks.aluminum>=0);
 }
});


test("common-continuation reference compares actual group uses rather than nominating a single threat lane",()=>{
 const w=deadlineFixture();
 for(const fullPanel of [false,true]){
  const d=decideOperation(w,1,{posture:"balanced",fullPanel});
  assert.deepEqual(d.mission,{kind:"uncommitted"});assert.equal(d.threatProbes,0);
  assert.deepEqual(d.choice,{kind:"buy",actor:1,unit:"aircraft",quantity:240});
  const root=selected(d),base=selected(d,d.standing);
  assert.ok(root.evidence.every((e,i)=>e.ownExercise>base.evidence[i].ownExercise&&e.enemyExercise===base.evidence[i].enemyExercise));
  assert.ok(root.evidence.some((e,i)=>e.rootPurchased.aircraft>base.evidence[i].rootPurchased.aircraft));
  assert.ok(root.evidence.every((e,i)=>(e.exerciseByActor[2]?.exchange??0)===(base.evidence[i].exerciseByActor[2]?.exchange??0)));
  assert.ok(root.evidence.some((e,i)=>e.enemyLoss.aircraft<base.evidence[i].enemyLoss.aircraft),"earlier attrition sacrifice is real, not erased");
 }
 const terminal=structuredClone(w);terminal.endTurn=23;
 const d=decideOperation(terminal,1,{posture:"balanced"});assert.ok(!d.reason.includes("purchase before reset"));
 for(const name of ["weak","peers"] as const){
  const s=distributionFixture(name),a=decideOperation(s,1,{posture:"balanced"}),b=decideOperation(s,1,{posture:"balanced",fullPanel:true});
  assert.equal(a.threatProbes,0);assert.equal(b.threatProbes,0);assert.deepEqual(a.choice,b.choice);
 }
});
