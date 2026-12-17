import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {activeFor,advanceCalendar,indexWorld,nation,score,canDeclare,zeroUnits,type World} from "./world.ts";
import {runContacts,resolveIntent,type Contact,type Controller} from "./contact-scheduler.ts";
import {allocateCampaign} from "./campaign-allocation.ts";
import {capabilityWitnesses,cohortPressure} from "./campaign-capabilities.ts";
import {recoveryExercise,recoveryScope} from "./recovery-exercise.ts";
import {campaignProgram,repairCampaign,type CampaignGoal,type Job} from "./campaign-repair.ts";
import {manualCommander} from "./operational-doctrine.ts";
import {localController} from "./routine-policy.ts";

test("automatic purchases cannot modify an earlier checkpoint or sibling branch",()=>{
 const w=fixture("hold-covered",60);
 nation(w,2).boughtToday=zeroUnits();
 const pristine=structuredClone(w);indexWorld(w);
 const a=advanceCalendar(w,{1:{},2:{},3:{}});
 assert.ok(nation(a,2).units.aircraft>nation(w,2).units.aircraft);
 assert.deepEqual(w,pristine);
 const b=advanceCalendar(w,{1:{},2:{},3:{}});
 assert.deepEqual(a,b);
 assert.deepEqual(w,pristine);
});
test("indexed sibling snapshots keep declaration membership and exact calendar outcomes",()=>{
 const root=fixture("declare-window",40);nation(root,2).beigeUntil=0;indexWorld(root);
 const open=resolveIntent(root,{kind:"declare",actor:1,target:2,type:"ORDINARY"});
 assert.equal(open.status,"executed");
 assert.equal(activeFor(root,1).length,0);assert.equal(activeFor(open.world,1).length,1);
 const move={kind:"attack",actor:1,war:open.world.fronts[0].id,action:{kind:"AIRSTRIKE_AIRCRAFT"}} as const;
 const first=resolveIntent(open.world,move);
 const reference=resolveIntent(structuredClone(open.world),move);
 assert.deepEqual(first,reference);
 assert.deepEqual(advanceCalendar(first.world),advanceCalendar(structuredClone(first.world)));
 assert.equal(activeFor(open.world,1).length,1);
});
const wait:Controller=()=>[];
test("conditional allocation substitutes the actually ready actor after protection, not a preset slot reservation",()=>{
 const w=fixture("declare-window",30);w.nations.push({...structuredClone(w.nations[0]),id:4});
 const jobs:Job[]=[{kind:"interdict",target:2,victim:1,lane:"aircraft",from:23,until:27,commitments:1}];
 const contacts:Contact[]=[{turn:23,offset:0,actor:1,initiative:0},{turn:24,offset:0,actor:4,initiative:0},{turn:24,offset:1,actor:4,initiative:0},{turn:25,offset:0,actor:1,initiative:0}];
 const r=runContacts(w,contacts,[campaignProgram(wait,jobs),wait]);
 assert.equal(r.trace[0].status,"wait");
 assert.equal(r.trace[1].intent.kind,"declare");assert.equal(r.trace[1].status,"executed");
 assert.equal(r.trace[2].intent.kind,"attack");assert.equal(r.trace[2].status,"executed");
 assert.equal(r.trace[3].intent.kind,"wait");
});
test("full trajectory search respects budget and constraints across independent response cases",()=>{
 const w=fixture("hold-covered",60);
 const calendar=(p:number)=>Array.from({length:60},(_,i)=>i+w.turn).flatMap(t=>w.nations.filter(n=>(t-w.turn)%(n.side===0?2:p)===0).map((n,i)=>({turn:t,offset:0,actor:n.id,initiative:i})));
 const goal:CampaignGoal={side:0,protected:[1,3],lane:"aircraft",decisionUntil:58,maxExtraLoss:0,maxExtraSpend:0,maxFieldReduction:0};
 const cases=[{name:"pressure",world:w,contacts:calendar(2),controllers:[manualCommander,localController("pressure")] as const},{name:"trade",world:w,contacts:calendar(3),controllers:[manualCommander,localController("field-trade")] as const}];
 const r=repairCampaign(cases,goal,5,2);
 assert.ok(r.evaluated.length>1&&r.evaluated.length<=5);
 assert.equal(r.rollouts,r.evaluated.length*2);
 assert.ok(r.best.feasible);
 for(const p of r.evaluated)for(const c of p.cases)assert.equal(c.end.turn,w.endTurn);
 assert.ok(r.best.jobs.every(j=>j.until<=goal.decisionUntil));
 assert.ok(Math.max(...r.best.cases.map(c=>c.protectedLoss))<=Math.max(...r.baseline.cases.map(c=>c.protectedLoss)));
});

test("joint allocation uses the scarce matchup rather than consuming the flexible contact first",()=>{
 const w=fixture("declare-window",30);nation(w,2).beigeUntil=0;
 w.nations.push({...structuredClone(nation(w,1)),id:4},{...structuredClone(nation(w,1)),id:5});
 w.campaign!.autoPurchase=false;
 for(const [id,s,air] of [[1,2000,1350],[4,1000,1350],[5,3500,200],[2,1500,750],[3,4500,750]]){
  const n=nation(w,id);n.units.aircraft=air;n.desired={...n.units};n.baseScore=0;n.cityInfra=[];n.baseScore=s-score(n);
 }
 indexWorld(w);
 assert.ok(canDeclare(w,nation(w,1),nation(w,2)));
 assert.ok(canDeclare(w,nation(w,1),nation(w,3)));
 assert.ok(canDeclare(w,nation(w,4),nation(w,2)));
 assert.ok(!canDeclare(w,nation(w,4),nation(w,3)));
 const jobs:Job[]=[2,3].map(target=>({kind:"interdict",target,victim:5,lane:"aircraft",from:w.turn,until:w.endTurn-1,commitments:1}));
 const expected=[{kind:"declare",actor:1,target:3,type:"ORDINARY"},{kind:"declare",actor:4,target:2,type:"ORDINARY"}];
 for(const j of [jobs,[...jobs].reverse()]){
  const a=allocateCampaign(w,[1,4],new Map(),j,12);
  assert.deepEqual(a.intents,expected);
  assert.ok(a.exercises<=26);
 }
});
test("conditional recovery advances beyond protection with real holdings, distinct responses and no grants",()=>{
 const w=fixture("hold-covered",60),scope=recoveryScope(w,2,[1,3]);
 const pristine=structuredClone(w),p=recoveryExercise(w,scope,"pressure"),r=recoveryExercise(w,scope,"recovery");
 assert.equal(p.at.turn,Math.min(w.endTurn,w.turn+36));
 assert.equal(r.at.turn,p.at.turn);
 assert.ok(p.actions>0&&r.actions>0);
 assert.deepEqual(w,pristine);
 for(const n of p.at.nations)assert.deepEqual(n.bankNet,nation(w,n.id).bankNet);
 assert.ok(p.victimLoss>=0&&r.victimLoss>=0);
});
test("proactive witnesses are retrieved without an actual enemy attack and directed pressure substitutes independently",()=>{
 const w=fixture("hold-covered",60);
 const witnesses=capabilityWitnesses(w,0,[1,3],"aircraft");
 assert.ok(witnesses.length>0);
 assert.ok(witnesses.some(x=>x.source==="recovery"&&x.turn>w.turn));
 const r=runContacts(w,[{turn:w.turn,offset:0,actor:2,initiative:0}],[wait,cohortPressure([1,3],"aircraft")]);
 assert.ok(r.trace.some(e=>e.status==="executed"&&e.intent.kind==="attack"));
});
test("a future officer requirement generates an operation even when no hostile action occurred",()=>{
 const w=fixture("declare-window",35);nation(w,2).beigeUntil=0;w.campaign!.autoPurchase=false;
 const contacts=Array.from({length:20},(_,i)=>({turn:w.turn+i,offset:0,actor:1,initiative:0}));
 const requirement={target:2,lane:"aircraft" as const,due:w.turn+14,ceiling:200};
 const goal:CampaignGoal={side:0,protected:[1],lane:"aircraft",maxExtraLoss:1e10,maxExtraSpend:1e10,maxFieldReduction:1e10,decisionUntil:requirement.due,requirements:[requirement]};
 const r=repairCampaign([{name:"idle",world:w,contacts,controllers:[wait,wait]}],goal,5,2);
 assert.equal(r.baseline.cases[0].witnesses.length,0);
 assert.equal(r.baseline.cases[0].requirements[0].actual,450);
 assert.ok(r.best.jobs.some(j=>j.kind==="contest"));
 assert.ok(r.best.cases[0].requirements[0].actual<=requirement.ceiling);
 assert.ok(r.best.cases[0].trace.some(e=>e.status==="executed"&&e.intent.kind==="attack"));
});
