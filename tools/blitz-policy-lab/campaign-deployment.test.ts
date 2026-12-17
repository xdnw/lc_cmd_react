import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {advanceCalendar,advanceClock,nation,score,zeroUnits,type World} from "./world.ts";
import {matchDeployment,selectDeployment,targetWave,deploymentController,operationWindow,evaluateDeployment,roundController} from "./campaign-deployment.ts";
import {runContacts,resolveIntent,type Contact} from "./contact-scheduler.ts";

test("deployment repairs constrained matches without a nation-level slot cap",()=>{
 const w=fixture("declare-window",24),a=w.nations[0],d=w.nations[1];
 w.nations=[];
 for(const [id,side,total] of [[1,0,1000],[2,0,450],[3,0,2400],[4,1,1000],[5,1,2000],[6,1,2000]] as const){
  const n={...structuredClone(side===0?a:d),id,side,baseScore:0,beigeUntil:0,cityInfra:[],units:zeroUnits()};
  n.baseScore=total-score(n);w.nations.push(n);
 }
 const m=matchDeployment(w,[1,2,3],new Map([[4,1],[5,1],[6,1]]));
 assert.equal(m.pairs.length,3);
 assert.equal(m.pairs.find(p=>p.target===4)?.actor,2);
 assert.equal(new Set(m.pairs.map(p=>p.actor)).size,3);
 let actual=w;for(const p of m.pairs){const r=resolveIntent(actual,{kind:"declare",actor:p.actor,target:p.target,type:"ORDINARY"});assert.equal(r.status,"executed");actual=r.world;}
});
test("matching can replace a noncombatant after exercising actual new-war attacks",()=>{
 const w=fixture("declare-window",30);
 nation(w,2).beigeUntil=0;
 const a=nation(w,1);w.nations.push({...structuredClone(a),id:4});
 a.units=zeroUnits();a.desired=zeroUnits();
 const demand=new Map([[2,1]]);
 assert.equal(matchDeployment(w,[1,4],demand).pairs[0].actor,1);
 assert.equal(selectDeployment(w,[1,4],demand,[1,4],"surge").pairs[0].actor,4);
});
test("protection exit is rematched from observed contacts, not promised at initial declaration",()=>{
 const w=fixture("declare-window",6);w.nations.push({...structuredClone(w.nations[0]),id:4});
 const contacts:Contact[]=[{turn:23,offset:0,actor:1,initiative:0},{turn:24,offset:0,actor:4,initiative:0},{turn:24,offset:1,actor:4,initiative:0}];
 const controller=deploymentController({side:0,targets:[2],protect:[1,4],until:28},"surge",4);
 const r=runContacts(w,contacts,[controller,()=>[]]);
 assert.equal(r.trace[0].intent.kind!=="declare"||r.trace[0].intent.target!==2,true);
 assert.equal(r.trace[1].intent.kind,"declare");assert.equal(r.trace[1].status,"executed");
 assert.equal(r.trace[2].intent.kind,"attack");assert.equal(r.trace[2].status,"executed");
});
test("joint wave includes two real, legal actions using the same target state",()=>{
 const w=fixture("coordinated-boundary",25),plan=targetWave(w,3,[1,2],[1,2],"contest",6);
 assert.equal(plan.intents.length,2);assert.ok(plan.intents.every(i=>i.kind==="attack"));
 let actual=w;for(const a of plan.intents){const r=resolveIntent(actual,a);assert.equal(r.status,"executed");actual=r.world;}
 assert.ok(plan.alternatives>1);
});
test("clock-only local projection resets purchase capacity without inventing funding",()=>{
 const w=fixture("reset-near",6);w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const next=advanceClock(w);
 assert.equal(next.turn,24);assert.deepEqual(nation(next,2).boughtToday,zeroUnits());
 assert.deepEqual(nation(next,2).stocks,nation(w,2).stocks);
 const full=advanceCalendar(w,{1:{},2:{}});
 assert.deepEqual(next,full);
});
test("campaign study records the actual end of the requested window and exercises later contacts",()=>{
 const w=fixture("declare-window",7);
 const contacts:Contact[]=[{turn:24,offset:0,actor:1,initiative:0},{turn:24,offset:1,actor:1,initiative:0},{turn:26,offset:0,actor:1,initiative:0}];
 const mission={side:0 as const,targets:[2],protect:[1],until:24};
 const r=evaluateDeployment([{name:"wait foe",world:w,contacts,opponent:()=>[]}],mission,3,true);
 const surge=r.find(a=>a.name==="surge")!.cases[0].outcome;
 assert.equal(surge.atWindow.turn,24);assert.equal(surge.end.turn,30);
 assert.ok(surge.declarations.some(d=>d.turn===24));
 assert.ok(surge.timeline.some(t=>t.turn===24&&t.targetWars===1));
 assert.ok(operationWindow(w,[2]).truncated);
});

test("renewal treats available and protected targets separately",()=>{
 const w=fixture("declare-window",12);w.nations.push({...structuredClone(w.nations[0]),id:4});
 w.fronts.push({...fixture("coordinated-boundary",12).fronts[0],b:2});
 const controller=roundController({side:0,targets:[2,3],protect:[1,4],until:32},4,"surge");
 const intents=controller(w,[1,4],{turn:w.turn,offset:0});
 assert.ok(intents.some(i=>i.kind==="declare"&&i.actor===4&&i.target===3));
 assert.ok(!intents.some(i=>i.kind==="declare"&&i.target===2));
});
test("active allocation can transfer a contact from a threatening but currently unactionable war",()=>{
 const w=fixture("finish-release",35);
 w.fronts[1].b=1;w.fronts[1].aMaps=12;w.fronts[1].bMaps=0;
 w.fronts[0].bResistance=90;
 const r=deploymentController({side:0,targets:[4,3],protect:[1],until:70},"surge",6)(w,[1],{turn:23,offset:0});
 assert.equal(r.length,1);
 assert.equal(r[0].kind,"attack");
 if(r[0].kind==="attack")assert.equal(r[0].war,1);
 assert.equal(resolveIntent(w,r[0]).status,"executed");
});
