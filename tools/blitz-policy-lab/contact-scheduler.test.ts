import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {rangeLossFixture} from "./campaign-operations.ts";
import {runContacts,strike,type Controller,type Contact} from "./contact-scheduler.ts";
import {moves,nation,canDeclare,type World} from "./world.ts";

const ordered=(w:World,actors:number[]):Contact[]=>actors.map((actor,offset)=>({turn:w.turn,offset,actor,initiative:0}));
const wait:Controller=()=>[];
const crossFront:Controller=(w,ids)=>ids.map(id=>{
 const options=moves(w,0,id);
 const m=id===1&&w.fronts[0].aMaps===8?options.find(m=>m.action.kind==="AIRSTRIKE_AIRCRAFT"):
  options.find(m=>m.action.kind==="GROUND"&&m.action.groundForce==="FULL");
 return m?strike(m):{kind:"wait",actor:id};
});

test("actual contact interleaving allows X→Y→X without a per-war drain",()=>{
 const w=fixture("shared-air-control",1);
 const coordinated=runContacts(w,ordered(w,[1,2,1]),[crossFront,wait]);
 const drained=runContacts(w,ordered(w,[1,1,2]),[crossFront,wait]);
 const reversed=runContacts(w,ordered(w,[2,1,1]),[crossFront,wait]);
 assert.deepEqual(coordinated.trace.map(e=>e.actor),[1,2,1]);
 assert.ok(coordinated.trace.every(e=>e.status==="executed"));
 // Ally and first nation's ground action both have distinct actual odds,
 // without transferring forces between wars or paying for notional control.
 assert.ok(coordinated.trace[1].resolved!.odds[3]>reversed.trace[0].resolved!.odds[3]);
 assert.ok(coordinated.trace[2].resolved!.odds[3]>drained.trace[1].resolved!.odds[3]);
 assert.equal(coordinated.end.turn,w.endTurn);
 assert.equal(drained.end.turn,w.endTurn);
});

test("same-time contacts choose from one pre-action world, then re-resolve actual effects",()=>{
 const w=fixture("shared-air-control",1);
 let allyPreview=0;
 const policy:Controller=(obs,ready,context)=>{
  assert.deepEqual(ready,[1,2]);
  allyPreview=moves(obs,0,2).find(m=>m.action.kind==="GROUND"&&m.action.groundForce==="FULL")!.outcome.odds[3];
  return crossFront(obs,ready,context);
 };
 const r=runContacts(w,[{turn:23,offset:0,actor:1,initiative:0},{turn:23,offset:0,actor:2,initiative:1}],[policy,wait]);
 assert.ok(r.trace[1].resolved!.odds[3]>allyPreview);
});

test("initiative changes actual legal declaration after infra loss; invalid attempts don't get free retries",()=>{
 const w=rangeLossFixture("strong",1);nation(w,3).inactiveTurns=[];
 assert.ok(canDeclare(w,nation(w,3),nation(w,4)));
 const choose:Controller=(obs,ready)=>ready.map(id=>id===3?{kind:"declare",actor:3,target:4,type:"ORDINARY"}:
  strike(moves(obs,0,id).find(m=>m.action.kind==="AIRSTRIKE_INFRA")!));
 const a={turn:w.turn,offset:0,actor:1,initiative:0},b={...a,actor:3,initiative:1};
 const lost=runContacts(w,[a,b],[choose,wait]),kept=runContacts(w,[{...a,initiative:1},{...b,initiative:0}],[choose,wait]);
 assert.equal(lost.trace[1].status,"invalid");assert.equal(lost.trace.length,2);
 assert.equal(kept.trace[0].status,"executed");
 assert.equal(kept.end.fronts.find(f=>f.a===3&&f.b===4)?.status,"active");
});

test("policy sees estimates and present availability, not future contact truth or combat draws",()=>{
 const w=fixture("shared-air-control",3);
 nation(w,1).inactiveTurns=[24];
 const own:Controller=(obs,ids)=>{
  assert.ok(!nation(obs,1).inactiveTurns?.includes(24)||obs.turn>=24);
  assert.deepEqual(ids,[1]);
  // The estimate deliberately hides actual lack of fuel.
  const hit=moves(obs,0,1).find(m=>m.action.kind==="AIRSTRIKE_AIRCRAFT");
  return hit?[strike(hit)]:[];
 };
 nation(w,1).stocks.gasoline=0;
 const r=runContacts(w,[{turn:23,offset:0,actor:1,initiative:0},{turn:24,offset:0,actor:1,initiative:0}],[own,wait],
  {combatSeed:19,observe:(obs,side)=>{if(side===0)nation(obs,1).stocks.gasoline=10000;return obs;}});
 assert.equal(r.trace[0].status,"invalid");assert.equal(r.trace[1].status,"inactive");
 assert.equal(r.trace[0].resolved,undefined);
});

test("sampled combat tiers use a reproducible draw at the actual contact, not the modal preview",()=>{
 const w=fixture("active-threat",1);
 const choose:Controller=(obs,ids)=>ids.map(id=>strike(moves(obs,0,id).find(m=>m.target===2&&m.action.kind==="AIRSTRIKE_AIRCRAFT")!));
 const contact=[{turn:w.turn,offset:0,actor:1,initiative:0}];
 const modal=runContacts(w,contact,[choose,wait]);
 const runs=Array.from({length:12},(_,combatSeed)=>runContacts(w,contact,[choose,wait],{combatSeed}));
 const tiers=new Set(runs.map(r=>r.trace[0].resolved?.success));
 assert.ok(tiers.size>=2);
 assert.ok(runs.some(r=>r.trace[0].resolved?.success!==modal.trace[0].resolved?.success));
 assert.deepEqual(runs[5],runContacts(w,contact,[choose,wait],{combatSeed:5}));
 assert.ok(runs.every(r=>r.trace[0].status==="executed"));
});

test("boundary funding is an actual independent side policy, not a prize for a war state",()=>{
 const w=fixture("supplied",1);
 const a=nation(w,1),b=structuredClone(a);b.id=3;w.nations.push(b);
 w.fronts[0].blockade=null;w.fronts.push({...w.fronts[0],id:2,a:3});
 a.stocks.gasoline=b.stocks.gasoline=0;
 a.stocks.munitions=b.stocks.munitions=0;
 w.banks=[{money:0,gasoline:400,munitions:400,steel:0,aluminum:0},null];
 const requested=runContacts(w,[],[wait,wait],{funding:[()=>({1:{request:{gasoline:400,munitions:400}}}),undefined]});
 assert.equal(nation(requested.end,1).stocks.gasoline,400);
 assert.equal(nation(requested.end,3).stocks.gasoline,0);
 assert.equal(requested.end.banks![0]!.gasoline,0);
 assert.ok(moves({...requested.end,endTurn:requested.end.turn+1},0,1).some(m=>m.action.kind==="AIRSTRIKE_AIRCRAFT"));
 assert.throws(()=>runContacts(w,[],[wait,wait],{funding:[()=>({2:{request:{gasoline:100}}}),undefined]}));
 // Explicit deposit can move available bank stock, but changing only
 // resistance without a deposit order cannot confiscate the same money.
 const rich=fixture("supplied",1);rich.fronts[0].blockade=null;rich.fronts[0].aResistance=1;
 const money=nation(rich,1).stocks.money;
 const untouched=runContacts(rich,[],[wait,wait]);
 const deposited=runContacts(rich,[],[wait,wait],{funding:[()=>({1:{deposit:{money:1234}}}),undefined]});
 assert.equal(nation(untouched.end,1).stocks.money,money);
 assert.equal(nation(deposited.end,1).stocks.money,money-1234);
});


test("same-side ready list is independent of hidden actual initiative order",()=>{
 const w=fixture("shared-air-control",1);
 const observations:Array<{ready:number[];world:World}>=[];
 const policy:Controller=(obs,ready,context)=>{observations.push({ready:[...ready],world:structuredClone(obs)});return crossFront(obs,ready,context)};
 const a={turn:w.turn,offset:0,actor:1,initiative:0},b={...a,actor:2,initiative:1};
 const first=runContacts(w,[a,b],[policy,wait]);
 const reverse=runContacts(w,[{...a,initiative:1},{...b,initiative:0}],[policy,wait]);
 assert.deepEqual(observations[0],observations[1]);
 assert.deepEqual(first.trace.map(e=>e.actor),[1,2]);assert.deepEqual(reverse.trace.map(e=>e.actor),[2,1]);
 assert.notDeepEqual(first.end.nations,reverse.end.nations,"actual contact order still changes shared combat consequences");
});
