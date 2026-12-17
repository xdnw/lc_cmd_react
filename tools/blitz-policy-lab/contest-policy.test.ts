import test from "node:test";
import assert from "node:assert/strict";
import {decideContest,recoveryReply,contestController,recoveryController} from "./contest-policy.ts";
import {distributionFixture,deadlineFixture} from "./contest-fixtures.ts";
import {resolveIntent,runContacts,type Intent} from "./contact-scheduler.ts";
import {advanceCalendar,buyable,moves,nation,slots} from "./world.ts";

const isAir=(i:Intent,war:number)=>i.kind==="attack"&&i.war===war&&i.action.kind==="AIRSTRIKE_AIRCRAFT";
test("same root military exchanges, different active opposing uses and actual joint replay",()=>{
 const peers=distributionFixture("peers"),weak=distributionFixture("weak"),before=structuredClone(peers);
 assert.deepEqual(peers.nations,weak.nations);assert.deepEqual(moves(peers,0,1),moves(weak,0,1));
 for(const id of [4,5,6,7])assert.equal(slots(peers,id).def,3);
 const p=decideContest(peers,1),q=decideContest(weak,1);
 const pair=p.packets.find(x=>x.kind==="combined"&&x.friendly.lane==="tanks");
 assert.equal(pair?.kind,"combined");
 if(pair?.kind!=="combined")throw Error("Missing shared-front packet");
 assert.deepEqual(pair.foes.map(f=>f.intent.actor),[4,5]);assert.equal(pair.support.intent.actor,3);
 assert.ok(q.packets.some(x=>x.kind==="combined"&&x.foes.every(f=>f.intent.actor===6||f.intent.actor===7)));
 const peer=p.evaluated.find(x=>isAir(x.intent,104))!,weakRoot=p.evaluated.find(x=>isAir(x.intent,106))!,packet=p.packets.indexOf(pair);
 assert.ok(peer.evidence[packet].steps.some(x=>x.intent.actor===3&&x.executed));
 assert.ok(peer.evidence[packet].opposedUses.some((u,j)=>u.damage<weakRoot.evidence[packet].opposedUses[j].damage));
 assert.deepEqual(peer.evidence[packet].opposedUses.map(u=>[u.attempted.actor,u.target,u.lane]),weakRoot.evidence[packet].opposedUses.map(u=>[u.attempted.actor,u.target,u.lane]));
 assert.equal(peer.evidence[packet].steps.filter(x=>x.executed&&x.intent.kind==="attack").length,5);
 assert.ok(p.unresolved);assert.deepEqual(peers,before);
});
test("expiring allowance is consumed only through a real pre-reset contact; both orderings exercised",()=>{
 const w=deadlineFixture(),a=nation(w,1);
 assert.equal(buyable(a,"aircraft",w),240);assert.equal(buyable(nation(w,3),"aircraft",w),0);
 const d=decideContest(w,1);
 const buy=d.evaluated.find(r=>r.intent.kind==="buy"&&r.intent.unit==="aircraft")!,press=d.evaluated.find(r=>isAir(r.intent,103))!;
 const once=d.packets.findIndex(p=>p.kind==="reset"&&!p.repeat),twice=d.packets.findIndex(p=>p.kind==="reset"&&p.repeat);
 assert.ok(once>=0&&twice>=0);
 assert.equal(buy.evidence[once].oldDayBought,240);assert.equal(press.evidence[once].oldDayBought,0);
 assert.equal(buy.evidence[twice].oldDayBought,240);assert.equal(press.evidence[twice].oldDayBought,240);
 assert.equal(buy.evidence[once].postResetBought,240);assert.equal(press.evidence[once].postResetBought,240);
 assert.ok(buy.evidence[once].field[1].aircraft>press.evidence[once].field[1].aircraft);
 assert.ok(buy.evidence[once].steps.some(s=>s.turn===24&&s.intent.kind==="buy"&&s.intent.actor===3&&s.executed));
 assert.ok(buy.evidence[once].steps.some(s=>s.turn===28&&s.intent.kind==="attack"&&s.executed));
 assert.ok(d.frontier.includes(buy)&&d.frontier.includes(press));
});
test("explicit recovery controller spends actual allowance and resources, no free restoration",()=>{
 const w=deadlineFixture(),atReset=advanceCalendar(advanceCalendar(w));
 const e=nation(atReset,3);assert.equal(e.units.aircraft,840);
 const purchase=recoveryReply(atReset,3);
 assert.deepEqual(purchase,{kind:"buy",actor:3,unit:"aircraft",quantity:120});
 const r=resolveIntent(atReset,purchase);assert.equal(r.status,"executed");
 assert.equal(nation(r.world,3).units.aircraft,960);assert.equal(nation(r.world,3).boughtToday.aircraft,120);
 assert.equal(e.stocks.aluminum-nation(r.world,3).stocks.aluminum,1200);
 assert.equal(nation(atReset,3).units.aircraft,840);
 const inactivity=structuredClone(atReset);nation(inactivity,3).inactiveTurns=[24];
 assert.deepEqual(recoveryReply(inactivity,3),{kind:"wait",actor:3});
});
test("optional root stress quantiles are paired and only actual contacts resolve them",()=>{
 const w=distributionFixture("peers"),d=decideContest(w,1,{candidates:6,packets:2,rootRolls:[0.1,0.9]});
 const a=d.evaluated.find(x=>isAir(x.intent,104))!;
 assert.equal(a.evidence[0].rootRoll,0.1);assert.equal(a.evidence[2].rootRoll,0.9);
 assert.notDeepEqual(a.evidence[0].steps[0].targetLoss,a.evidence[2].steps[0].targetLoss);
 for(const row of d.evaluated)assert.deepEqual(row.evidence.map(e=>[e.packet,e.rootRoll]),[[0,.1],[1,.1],[0,.9],[1,.9]]);
});
test("contest and recovery independently execute through the contact clock",()=>{
 const w=deadlineFixture();w.endTurn=25;
 const result=runContacts(w,[{turn:22,offset:0,actor:1,initiative:0},{turn:24,offset:0,actor:3,initiative:1}],
  [contestController({candidates:8,packets:3}),recoveryController]);
 assert.equal(result.trace.length,2);assert.equal(result.trace[1].intent.kind,"buy");assert.equal(result.trace[1].status,"executed");
 assert.equal(nation(result.end,3).boughtToday.aircraft>0,true);
});

