import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {apply, moves, nation, front, pass, sideMetrics, repairCost, slots, canDeclare, buyable, declarationIndex, score, decisions, isDeclaration, mobilize, zeroResources, type World} from "./world.ts";
import {choose, value} from "./policy.ts";
function boundary(w:World){const t=w.turn;while(w.turn===t)w=pass(w);return w}
function naval(w:World){const move=moves(w,0).find(m=>m.war===1&&m.action.kind==="NAVAL");assert.ok(move);return move}
test("bank access affects supply only when an eligible, actual shortage is relieved",()=>{
 const rich=fixture("supplied"),poor=fixture("starved"),noBank=fixture("starved-no-bank"),two=fixture("starved-second-blocker");
 for(const w of [rich,poor,noBank,two]){
  const before=sideMetrics(w,0),after=apply(w,naval(w)),next=boundary(after);
  assert.equal(front(after,1).blockade,two===w?null:1);
  assert.ok(nation(after,1).stocks.gasoline< nation(w,1).stocks.gasoline);
  // Bank redistribution alone cannot create total resources/net wealth.
  assert.ok(sideMetrics(next,0).assets<=before.assets+1e-6);
  if(w===poor){assert.equal(nation(next,1).stocks.gasoline,12000);assert.ok(nation(next,1).bankNet.gasoline>0)}
  else assert.equal(nation(next,1).bankNet.gasoline,0);
 }
});
test("an air victory can remove enemy control in an allied war and alter actual ground result",()=>{
 const w=fixture("shared-air-control");
 const air=moves(w,0).find(m=>m.war===1&&m.action.kind==="AIRSTRIKE_AIRCRAFT");
 assert.ok(air&&air.outcome.controlDelta.airControl==="actor");
 const groundBefore=moves(w,0).find(m=>m.war===2&&m.action.kind==="GROUND"&&m.action.groundForce==="FULL");
 const after=apply(w,air);
 assert.equal(front(after,2).air,null);
 const groundAfter=moves(after,0).find(m=>m.war===2&&m.action.kind==="GROUND"&&m.action.groundForce==="FULL");
 assert.ok(groundBefore&&groundAfter);
 assert.ok(groundAfter.outcome.odds[3]>groundBefore.outcome.odds[3]);
 // Opponent's aircraft are shared between its wars, not per-edge copies.
 assert.equal(nation(after,3).units.aircraft,nation(w,3).units.aircraft-air.outcome.targetLosses.aircraft);
});
test("spent daily purchases recover only after the actual reset boundary",()=>{
 const near=fixture("reset-near"),far=fixture("reset-far");
 const n1=boundary(near),f1=boundary(far);
 assert.equal(nation(n1,2).units.aircraft,650);
 assert.equal(nation(f1,2).units.aircraft,650);
 assert.equal(nation(n1,2).boughtToday.aircraft,0);
 assert.equal(nation(f1,2).boughtToday.aircraft,300);
 assert.equal(nation(boundary(n1),2).units.aircraft,950);
 assert.equal(nation(boundary(f1),2).units.aircraft,650);
});
test("all legal root choices are considered; inactivity and actual MAP are enforced",()=>{
 const w=fixture("inactive-threat");
 assert.ok(moves(w,1).every(m=>m.actor!==2));
 const a=choose(w,"lookahead","military",2,4);
 assert.equal(a.alternatives?.length,moves(w,0).length+1);
 assert.ok(a.alternatives?.some(x=>x.move===null));
});
test("infrastructure repair cost reflects existing city size",()=>{
 assert.equal(repairCost(100,100),0);
 assert.ok(repairCost(1790,1800)>repairCost(990,1000));
});


test("victory releases only its war's slot and creates protection, not victory points",()=>{
 const w=fixture("finish-release",36),a=nation(w,1),d=nation(w,3),peer=nation(w,4);
 assert.equal(slots(w,1).off,5);
 assert.equal(canDeclare(w,a,peer),false);
 const hit=moves(w,0).find(m=>m.actor===1&&m.target===3&&m.outcome.targetResistanceLost>=8);
 assert.ok(hit);
 const after=apply(w,hit);
 assert.equal(front(after,1).status,"won");
 assert.equal(front(after,2).status,"active");
 assert.equal(slots(after,1).off,4);
 assert.equal(nation(after,3).beigeUntil,w.turn+24);
 assert.equal(canDeclare(after,nation(after,1),nation(after,4)),true);
 assert.equal(canDeclare(after,nation(after,2),nation(after,3)),false);
 // Clearing only protection cannot bypass pair lockout.
 const unlocked=structuredClone(after);
 nation(unlocked,3).beigeUntil=0;
 assert.equal(canDeclare(unlocked,nation(unlocked,3),nation(unlocked,1)),false);
 unlocked.turn=w.turn+12;
 assert.equal(canDeclare(unlocked,nation(unlocked,3),nation(unlocked,1)),true);
});

test("declaration eligibility changes with calendar and current military score",()=>{
 const w=fixture("declare-window",4),a=nation(w,1),d=nation(w,2);
 assert.equal(canDeclare(w,a,d),false);
 const next=boundary(w);
 assert.equal(canDeclare(next,nation(next,1),nation(next,2)),true);
 const d2=nation(next,2);
 d2.baseScore=0;d2.cityInfra=[100];d2.units={soldiers:0,tanks:0,aircraft:0,ships:0};
 assert.equal(canDeclare(next,nation(next,1),d2),false);
});

test("actual immediate replenishment affects the next allied attack and consumes the common cap",()=>{
 const instant=fixture("coordinated-immediate"),delayed=fixture("coordinated-boundary");
 const strike=(w:World)=>moves(w,0).find(m=>m.war===1&&m.action.kind==="AIRSTRIKE_AIRCRAFT")!;
 const i=apply(instant,strike(instant)),d=apply(delayed,strike(delayed));
 assert.ok(nation(i,3).units.aircraft>nation(d,3).units.aircraft);
 assert.ok(nation(i,3).boughtToday.aircraft>0);
 const im=pass(i),dm=pass(d);
 const second=(w:World)=>moves(w,0).find(m=>m.war===1&&m.action.kind==="AIRSTRIKE_AIRCRAFT");
 assert.ok(second(im)&&second(dm));
 const after=apply(im,second(im)!);
 assert.ok(nation(after,3).boughtToday.aircraft<=nation(after,3).dailyCap.aircraft);
 assert.ok(nation(after,3).boughtToday.aircraft>=nation(i,3).boughtToday.aircraft);
});

test("a status flag alone is not a terminal objective",()=>{
 const w=fixture("shared-air-control"),changed=structuredClone(w);
 front(changed,2).air=null;
 front(changed,1).blockade=1;
 front(changed,1).aResistance=1;
 assert.equal(value(w,0,"military"),value(changed,0,"military"));
 assert.equal(value(w,0,"net"),value(changed,0,"net"));
});

test("beige does not end an existing sibling war or grant the no-war purchase bonus",()=>{
 const w=fixture("hold-covered",6);
 const finish=moves(w,0).find(m=>m.war===1&&m.outcome.targetResistanceLost>=9);
 assert.ok(finish);
 const after=apply(w,finish);
 assert.equal(front(after,1).status,"won");
 assert.equal(front(after,2).status,"active");
 const foe=nation(after,2);
 assert.ok((foe.beigeUntil??0)>after.turn);
 foe.boughtToday.aircraft=0;
 assert.equal(buyable(foe,"aircraft",after),foe.dailyCap.aircraft);
 const released=structuredClone(after);front(released,2).status="expired";
 assert.equal(buyable(nation(released,2),"aircraft",released),Math.round(foe.dailyCap.aircraft*1.15));
});

test("score index agrees with current directional legality after attacks and calendar transitions",()=>{
 for(const initial of [fixture("declare-window",8),fixture("finish-release",8),fixture("coordinated-immediate",8)]){
  let w=initial;
  for(let i=0;i<6;i++){
   const idx=declarationIndex(w);
   for(const a of w.nations){
    assert.deepEqual(idx.targets(a.id).map(n=>n.id),w.nations.filter(d=>canDeclare(w,a,d)).map(n=>n.id));
    assert.deepEqual(idx.declarers(a.id).map(n=>n.id),w.nations.filter(d=>canDeclare(w,d,a)).map(n=>n.id));
    assert.deepEqual(idx.rangeDeclarers(score(a),a.side).map(n=>n.id).sort(),w.nations.filter(d=>d.side!==a.side&&score(a)>=score(d)*.75&&score(a)<=score(d)*2.5).map(n=>n.id).sort());
   }
   for(const target of w.nations){
    const prev=score(target);
    for(const next of [prev*.1,prev*.95,prev,prev*1.4,prev*10]){
     const old=new Set(idx.rangeDeclarers(prev,target.side).map(n=>n.id));
     const now=new Set(idx.rangeDeclarers(next,target.side).map(n=>n.id));
     const d=idx.rangeDelta(prev,next,target.side);
     assert.deepEqual(d.opened.map(n=>n.id).sort(),[...now].filter(id=>!old.has(id)).sort());
     assert.deepEqual(d.lost.map(n=>n.id).sort(),[...old].filter(id=>!now.has(id)).sort());
    }
   }
   const ds=decisions(w,w.next);
   const m=ds.find(m=>!isDeclaration(m)&&m.action.kind==="AIRSTRIKE_INFRA")??ds[0]??null;
   w=i%3===2?boundary(w):apply(w,m);
  }
 }
 const w=fixture("declare-window",8);
 w.turn=24;
 for(const n of w.nations){n.baseScore=0;n.cityInfra=[];n.units={soldiers:0,tanks:0,aircraft:0,ships:0}}
 nation(w,1).baseScore=1000;nation(w,2).baseScore=750;nation(w,3).baseScore=2500;
 assert.deepEqual(declarationIndex(w).targets(1).map(n=>n.id),[2,3]);
 nation(w,2).baseScore=749.999; nation(w,3).baseScore=2500.001;
 assert.deepEqual(declarationIndex(w).targets(1),[]);
});

test("finite support cannot fund each member with the same alliance inventory",()=>{
 const w=fixture("declare-window",4);
 w.campaign!.autoPurchase=false;
 const a=nation(w,1);a.stocks.money=0;a.reserve={...zeroResources(),money:2000};a.desired.soldiers+=1000;
 const b=structuredClone(a);b.id=4;w.nations.push(b);
 w.banks=[{...zeroResources(),money:1000},null];
 const result=boundary(w);
 assert.equal(nation(result,1).stocks.money,500);
 assert.equal(nation(result,4).stocks.money,500);
 assert.equal(result.banks![0]!.money,0);
 assert.equal(nation(result,1).bankNet.money+nation(result,4).bankNet.money,1000);
 // Eligibility matters: no funding to an actor whose outside blockade is unknown.
 b.outsideWars=true;
 const blocked=boundary(w);
 assert.equal(nation(blocked,1).stocks.money,1000);
 assert.equal(nation(blocked,4).stocks.money,0);
 // The original sufficient-support scenario remains distinct from finite funds.
 w.banks=undefined;
 const unlimited=boundary(w);
 assert.equal(nation(unlimited,1).stocks.money,2000);
});

test("explicit mobilization can close a declaration window without ending an existing war",()=>{
 const w=fixture("declare-window",8);
 w.turn=24;w.campaign!.autoPurchase=false;
 const a=nation(w,1),d=nation(w,2);
 a.baseScore=score(d)/.75-2-(score(a)-a.baseScore!);
 a.capacity={...a.desired,aircraft:a.units.aircraft+300};
 assert.equal(canDeclare(w,a,d),true);
 const bought=mobilize(w,1,"aircraft",300);
 assert.equal(canDeclare(bought,nation(bought,1),nation(bought,2)),false);
 assert.equal(nation(bought,1).boughtToday.aircraft,300);
 assert.equal(a.stocks.money-nation(bought,1).stocks.money,1_200_000);
 assert.equal(a.stocks.aluminum-nation(bought,1).stocks.aluminum,3000);
 assert.throws(()=>mobilize(bought,1,"aircraft",1));
 const declared=apply(w,{kind:"declare",actor:1,target:2,type:"ORDINARY"});
 const ready=pass(declared),after=mobilize(ready,1,"aircraft",300);
 assert.equal(front(after,1).status,"active");
 const attack=(x:World)=>moves(x,0).find(m=>m.war===1&&m.action.kind==="AIRSTRIKE_AIRCRAFT")!;
 assert.ok(attack(after).outcome.targetLosses.aircraft>attack(ready).outcome.targetLosses.aircraft);
 const poor=structuredClone(w);nation(poor,1).stocks.money=0;
 assert.throws(()=>mobilize(poor,1,"aircraft",300));
});

test("scarce support should expose allocation choice when rationing cannot enable an attack",()=>{
 const w=fixture("supplied",4);
 const a=nation(w,1),b=structuredClone(a);b.id=3;w.nations.push(b);
 w.fronts[0].blockade=null;
 w.fronts.push({...w.fronts[0],id:2,a:3});
 for(const n of [a,b]){
  n.stocks.gasoline=n.stocks.munitions=0;
  n.reserve={...zeroResources(),gasoline:500,munitions:500};
 }
 w.banks=[{...zeroResources(),gasoline:400,munitions:400},null];
 const split=boundary(w);
 assert.equal(nation(split,1).stocks.gasoline,200);
 assert.ok(moves(split,0).every(m=>!m.action.kind.startsWith("AIRSTRIKE")));
 w.fundingPriority=[[1],[]];
 const concentrated=boundary(w);
 const dogfight=moves(concentrated,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_AIRCRAFT");
 assert.ok(dogfight);
 assert.equal(nation(concentrated,1).stocks.gasoline,400);
 assert.equal(nation(concentrated,3).stocks.gasoline,0);
 assert.equal(concentrated.banks![0]!.gasoline,0);
 const after=apply(concentrated,dogfight);
 assert.ok(nation(after,2).units.aircraft<nation(concentrated,2).units.aircraft);
});

test("primitive branches copy only mutated participants and reconcile incident edges without changing the input",()=>{
 const w=fixture("shared-air-control"),before=structuredClone(w);
 const a=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_AIRCRAFT")!;
 const b=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_TANK")!;
 const x=apply(w,a),y=apply(w,b);
 assert.deepEqual(w,before);
 assert.equal(nation(x,2),nation(w,2)); // unchanged, immutable record
 assert.notEqual(nation(x,3),nation(w,3));assert.notEqual(front(x,2),front(w,2));
 assert.equal(front(x,2).air,null);
 const xBefore=structuredClone(x);boundary(y);
 assert.deepEqual(x,xBefore);assert.deepEqual(w,before);
});
test("forward score delta is exact in both directions, including disjoint intervals",()=>{
 const w=fixture("declare-window",8);w.turn=24;
 const idx=declarationIndex(w);
 const s=score(nation(w,1));
 for(const next of [s*.01,s*.95,s,s*1.25,s*10]){
  const actual=(x:number)=>w.nations.filter(n=>n.side===1&&score(n)>=x*.75&&score(n)<=x*2.5).map(n=>n.id);
  const old=actual(s),now=actual(next),d=idx.forwardRangeDelta(s,next,0);
  assert.deepEqual(d.opened.map(n=>n.id).sort(),now.filter(id=>!old.includes(id)).sort());
  assert.deepEqual(d.lost.map(n=>n.id).sort(),old.filter(id=>!now.includes(id)).sort());
 }
});
