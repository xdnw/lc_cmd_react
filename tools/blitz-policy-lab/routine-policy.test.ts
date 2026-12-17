import test from "node:test";
import assert from "node:assert/strict";
import {decideRoutine,routineController,localController} from "./routine-policy.ts";
import {fixture} from "./scenarios.ts";
import {rangeFixture,rangeLossFixture} from "./campaign-operations.ts";
import {runContacts,resolveIntent} from "./contact-scheduler.ts";
import {nation} from "./world.ts";

test("routine forecasts equal opportunities per hypothesis and guards root intents",()=>{
 const w=fixture("shared-air-control",4),r=decideRoutine(w,1);
 assert.ok(r.alternatives.some(a=>a.intent.kind==="wait"));
 assert.ok(r.alternatives.some(a=>a.intent.kind==="attack"&&a.intent.action.kind==="AIRSTRIKE_AIRCRAFT"));
 assert.ok(r.scope.friends.includes(2)&&r.scope.foes.includes(3));
 const actual=(a:typeof r.alternatives[number])=>a.forecasts.map(f=>f.outcome.trace.map(t=>[t.turn,t.intent.actor]));
 const patterns=actual(r.alternatives[0]);
 for(const a of r.alternatives)assert.deepEqual(actual(a),patterns);
 for(const a of r.alternatives)assert.ok(["wait","executed"].includes(resolveIntent(w,a.intent).status));
 const x=runContacts(w,[{turn:23,offset:0,actor:1,initiative:0},{turn:23,offset:0,actor:2,initiative:1},
  {turn:23,offset:0,actor:3,initiative:2}],[routineController(),localController("pressure")],{combatSeed:42});
 assert.equal(x.trace.length,3);assert.ok(x.trace.every(e=>e.intent.actor===e.actor));
});

test("prospective scope discovers both legal range gain and loss without a nominated ally",()=>{
 const open=rangeFixture("strong",true,4),close=rangeLossFixture("strong",4);
 nation(close,3).inactiveTurns=[];
 const a=decideRoutine(open,1),b=decideRoutine(close,1);
 assert.ok(a.scope.links.some(l=>l.actor===3&&l.target===4&&l.change==="open"));
 assert.ok(b.scope.links.some(l=>l.actor===3&&l.target===4&&l.change==="close"));
 assert.ok(a.scope.friends.includes(3)&&b.scope.friends.includes(3));
});

test("selective continuation evaluates actual reentry AND later actions at a common cutoff, not just protection count",()=>{
 const w=fixture("hold-rebuild",36),a=decideRoutine(w,1),b=decideRoutine(w,1,{refine:true});
 assert.ok(!a.refinement);
 const r=b.refinement!;
 assert.ok(!r.truncated&&r.cutoff>=w.turn+24);
 assert.ok(r.alternatives.some(a=>a.intent.kind==="wait"));
 const actual=r.alternatives.find(a=>a.intent.kind==="attack"&&a.intent.action.kind==="AIRSTRIKE_AIRCRAFT")!;
 assert.ok(actual.forecasts.some(f=>f.outcome.trace.some(t=>t.executed&&t.turn>=w.turn+24&&t.intent.kind==="declare")));
 assert.ok(actual.forecasts.some(f=>f.outcome.trace.some(t=>t.executed&&t.turn>w.turn+24&&t.intent.kind==="attack")));
 const times=r.alternatives[0].forecasts.map(f=>f.outcome.trace.map(t=>[t.turn,t.intent.actor]));
 for(const x of r.alternatives)assert.deepEqual(x.forecasts.map(f=>f.outcome.trace.map(t=>[t.turn,t.intent.actor])),times);
 // Log the actual reversal rather than declaring a particular first
 // action the correctness criterion.
 console.log("contested cutoff",JSON.stringify(a.choice),"=>",JSON.stringify(b.choice),"contacts",r.cutoff);
});
