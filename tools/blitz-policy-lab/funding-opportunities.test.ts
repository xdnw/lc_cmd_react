import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {runContacts,type Contact,type Controller,type FundingController,type Intent} from "./contact-scheduler.ts";
import {fundingOpportunities,quoteSupport,quoteSupportPortfolio} from "./funding-opportunities.ts";
import {searchPolicy,type ScenarioCase} from "./policy-search.ts";
import {localController} from "./routine-policy.ts";
import {advanceCalendar,canDeclare,inspectPurchase,nation,score,zeroResources,zeroUnits,type Front,type World} from "./world.ts";
import {proposeIntents} from "./opportunity.ts";

function boundaryFixture():World{
 const w=fixture("declare-window",6);w.turn=11;w.endTurn=17;
 w.campaign={declarations:true,immediateReplacement:false,autoPurchase:false};
 w.banks=[{...zeroResources(),aluminum:10},zeroResources()];
 const template=structuredClone(w.nations[0]);w.nations=[];
 for(const [id,side,total,planes] of [[1,0,1000,350],[2,0,1000,350],[3,1,750,120],[4,1,2500,700]] as const){
  const n=structuredClone(template);
  n.id=id;n.side=side;n.cityInfra=Array(5).fill(1000);
  n.units={soldiers:50000,tanks:1000,aircraft:planes,ships:8};n.baseScore=0;n.baseScore=total-score(n);
  n.dailyCap={...zeroUnits(),aircraft:1};n.boughtToday={...zeroUnits(),aircraft:1};
  n.capacity={...n.units,aircraft:planes+1};n.desired={...n.capacity};
  n.stocks={...template.stocks,aluminum:id===4?10:0};n.reserve=undefined;
  n.outsideOff=side===0?4:5;n.outsideDef=side===1?2:0;n.beigeUntil=0;w.nations.push(n);
 }
 const ended=(id:number,a:number,b:number):Front=>({id,a,b,type:"ORDINARY",aMaps:0,bMaps:0,aResistance:100,bResistance:100,
  air:null,ground:null,blockade:null,aFortified:false,bFortified:false,expires:10,status:"expired",endedAt:10});
 w.fronts=[ended(101,1,4),ended(102,2,3)];return w;
}
const buy=(actor:number):Intent=>({kind:"buy",actor,unit:"aircraft",quantity:1});
const declare=(actor:number):Extract<Intent,{kind:"declare"}>=>({kind:"declare",actor,target:actor===1?3:4,type:"ORDINARY"});
const trade=localController("field-trade");
const blue=(first:"declare"|"buyA"|"buyB"):Controller=>(obs,ids,c)=>ids.flatMap(actor=>{
 if(c.turn===12&&c.offset===0&&((first==="buyA"&&actor===1)||(first==="buyB"&&actor===2)))return [buy(actor)];
 if(c.turn<=12){
  const i=declare(actor);
  return canDeclare(obs,nation(obs,actor),nation(obs,i.target))?[i]:[];
 }
 return trade(obs,[actor],c);
});
const red:Controller=(w,ids,c)=>ids.flatMap(actor=>c.turn===12&&c.offset===0&&actor===4?[buy(4)]:trade(w,[actor],c));
const fund=(recipient?:number):FundingController=>w=>w.turn===11&&recipient?{[recipient]:{request:{aluminum:10}}}:{};
function contacts(early:boolean,initiative:"red"|"blue"|"absent",engage=false):Contact[]{
 const group=[{actor:1,initiative:initiative==="red"?1:0},{actor:2,initiative:initiative==="red"?2:1},
  ...(initiative==="absent"?[]:[{actor:4,initiative:initiative==="red"?0:2}])];
 return [...(early?[{turn:11,offset:0,actor:1,initiative:0}]:[]),
  ...group.map(c=>({...c,turn:12,offset:0})),
  {turn:12,offset:1,actor:2,initiative:0},{turn:12,offset:2,actor:1,initiative:0},
  ...(engage?Array.from({length:4},(_,i)=>[1,2,3,4].map((actor,initiative)=>({turn:13+i,offset:0,actor,initiative}))).flat():[])];
}
const ownOrders=(w:World,id?:number)=>runContacts(w,contacts(false,"red"),[blue(id===1?"buyA":id===2?"buyB":"declare"),red],{funding:[fund(id),()=>({})]});

test("bank support, score purchase, simultaneous initiative and actual contact scarcity interact",()=>{
 const w=boundaryFixture(),a=nation(w,1),b=nation(w,2),x=nation(w,3),y=nation(w,4);
 assert.equal(score(a),1000);assert.equal(score(b),1000);assert.equal(score(x),750);assert.equal(score(y),2500);
 assert.ok(canDeclare(w,a,x)&&canDeclare(w,b,y));
 assert.ok(inspectPurchase(w,a,"aircraft",1).some(x=>x.constraint==="daily"));
 const proposals=fundingOpportunities(w,0,6);
 assert.deepEqual(proposals.map(p=>p.consumer.actor).sort(),[1,2]);
 const fail=runContacts(w,contacts(false,"red"),[blue("declare"),red],{funding:[fund(2),()=>({})]});
 assert.equal(fail.trace.find(e=>e.actor===2&&e.offset===0)?.status,"invalid");
 assert.ok(!fail.end.fronts.some(f=>f.a===2&&f.b===4&&f.status==="active"));
 const buySecond:Controller=(obs,ids,c)=>c.turn===12&&c.offset===1&&ids.includes(2)?[buy(2)]:blue("declare")(obs,ids,c);
 const delayed=runContacts(w,contacts(false,"red"),[buySecond,red],{funding:[fund(2),()=>({})]});
 assert.ok(!delayed.end.fronts.some(f=>f.a===2&&f.b===4&&f.status==="active"),"no third contact minted");
 assert.equal(nation(delayed.end,2).units.aircraft,351);
 for(const order of ["red","blue"] as const){
  const r=runContacts(w,contacts(false,order),[blue("buyB"),red],{funding:[fund(2),()=>({})]});
  assert.ok(r.end.fronts.some(f=>f.a===2&&f.b===4&&f.status==="active"));
  assert.equal(nation(r.end,2).bankNet.aluminum,10);assert.equal(nation(r.end,1).bankNet.aluminum,0);
 }
 const fundedA=ownOrders(w,1);
 assert.ok(!fundedA.end.fronts.some(f=>f.a===1&&f.b===3&&f.status==="active"));
 const early=runContacts(w,contacts(true,"red"),[blue("buyA"),red],{funding:[fund(1),()=>({})]});
 assert.ok(early.end.fronts.some(f=>f.a===1&&f.b===3&&f.status==="active"));
 for(const initiative of ["blue","absent"] as const){
  const r=runContacts(w,contacts(false,initiative),[blue("declare"),red],{funding:[fund(),()=>({})]});
  assert.ok(r.end.fronts.some(f=>f.a===2&&f.b===4&&f.status==="active"),"B can declare without funding");
 }
 const zero=structuredClone(w);nation(zero,2).capacity!.aircraft=350;
 assert.ok(!fundingOpportunities(zero,0,6).some(p=>p.consumer.actor===2));
 const noCapacity=ownOrders(zero,2);assert.equal(noCapacity.trace.find(e=>e.actor===2&&e.offset===0)?.status,"invalid");
 assert.equal(quoteSupport(zero,0,buy(2) as Extract<Intent,{kind:"buy"}>),undefined);
 const stocked=structuredClone(w);nation(stocked,2).stocks.aluminum=10;
 assert.equal(quoteSupport(stocked,0,buy(2) as Extract<Intent,{kind:"buy"}>),undefined,"don't replenish an already affordable purchase");
 const sufficient=structuredClone(w);sufficient.banks![0]=null;
 const after=advanceCalendar(sufficient,{1:{request:{aluminum:10}},2:{request:{aluminum:10}}});
 assert.equal(nation(after,1).stocks.aluminum,10);assert.equal(nation(after,2).stocks.aluminum,10);
});

test("resupply opens a real stock-limited sortie after MAP accrual, not an abstract fuel credit",()=>{
 const w=fixture("supplied",3);w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const a=nation(w,1);a.stocks.gasoline=0;a.stocks.munitions=0;a.reserve=undefined;
 w.fronts[0].aMaps=3;w.fronts[0].blockade=null;
 w.banks=[{...zeroResources(),gasoline:275,munitions:275},zeroResources()];
 const p=fundingOpportunities(w,0,12).find(p=>p.consumer.kind==="attack"&&p.consumer.action.kind.startsWith("AIRSTRIKE"));
 assert.ok(p&&p.consumer.kind==="attack");
 const c:Contact={actor:1,initiative:0,turn:w.turn+1,offset:0};
 const chosen:Controller=()=>[p.consumer];
 const held=runContacts(w,[c],[chosen,()=>[]],{funding:[()=>({}),()=>({})]});
 const supplied=runContacts(w,[c],[chosen,()=>[]],{funding:[s=>s.turn===w.turn?quoteSupport(s,0,p.consumer):{},()=>({})]});
 assert.equal(held.trace[0].status,"invalid");assert.equal(supplied.trace[0].status,"executed");
 assert.ok(supplied.trace[0].resolved);
 assert.equal(nation(supplied.end,1).bankNet.gasoline,275);
 assert.equal(nation(supplied.end,1).stocks.gasoline,0);
 const blocked=structuredClone(w);blocked.fronts[0].blockade=2;
 assert.equal(quoteSupport(blocked,0,p.consumer),undefined);
});

test("search admits actual boundary support and consumer together, compares the same consumer without support, no hidden activity",()=>{
 const w=boundaryFixture();
 const cases:ScenarioCase[]=[
  {name:"red first",world:w,contacts:contacts(false,"red",true),controllers:[blue("declare"),red],options:{funding:[fund(),()=>({})]}},
  {name:"blue first",world:w,contacts:contacts(false,"blue",true),controllers:[blue("declare"),red],options:{funding:[fund(),()=>({})]}},
  {name:"red absent",world:w,contacts:contacts(false,"absent",true),controllers:[blue("declare"),red],options:{funding:[fund(),()=>({})]}},
  {name:"A early",world:w,contacts:contacts(true,"red",true),controllers:[blue("declare"),red],options:{funding:[fund(),()=>({})]}}
 ];
 const r=searchPolicy(cases,(w,id)=>proposeIntents(w,id,{targets:2,attacks:6}),{side:0,budget:120,proposalLimit:8,preset:{kind:"preserve"},supportCandidates:6});
 assert.equal(r.supportPrograms,6);assert.ok(r.continuations<=120);
 const funded=r.evaluated.find(p=>p.funding?.orders[2]&&p.edits[0]?.intent.kind==="buy"&&p.edits[0].actor===2)!;
 assert.ok(funded);
 assert.ok(funded.cases.every(c=>c.trace.find(e=>e.actor===2&&e.turn===12&&e.offset===0)?.intent.kind==="buy"),"B's decision cannot see initiative or red absence at choice time");
 const unfunded=r.evaluated.find(p=>!p.funding&&p.edits.length===1&&JSON.stringify(p.edits[0])===JSON.stringify(funded.edits[0]))!;
 assert.ok(unfunded);
 assert.equal(funded.cases[0].trace.find(e=>e.actor===2&&e.turn===12&&e.offset===1)?.status,"executed");
 assert.ok(unfunded.cases[0].fallbacks>0,"same consumer can't buy without the grant");
 assert.equal(funded.cases[0].outcome.own.bankNet.aluminum,10);
 assert.ok(funded.cases[0].trace.some(e=>e.actor===2&&e.turn>=13&&e.intent.kind==="attack"&&e.status==="executed"));
 const fundedA=r.evaluated.find(p=>p.funding?.orders[1]&&p.edits[0]?.intent.kind==="buy")!;
 assert.ok(fundedA);
 assert.equal(fundedA.cases[0].trace.find(e=>e.actor===1&&e.turn===12&&e.offset===0)?.intent.kind,"buy");
 for(const p of [r.baseline,fundedA,funded])console.log("boundary program",p.funding?Object.keys(p.funding.orders):"none",p.cases.map(c=>[
  c.name,c.trace.filter(e=>e.status==="executed"&&e.intent.kind==="declare"&&e.actor<=2).map(e=>e.actor),
  c.outcome.own.loss.aircraft,c.outcome.enemy.loss.aircraft,c.outcome.own.loss.tanks,c.outcome.enemy.loss.tanks
 ]));
 const repeat=searchPolicy(cases,(w,id)=>proposeIntents(w,id,{targets:2,attacks:6}),{side:0,budget:120,proposalLimit:8,preset:{kind:"preserve"},supportCandidates:6,reusePrefix:false});
 assert.deepEqual(r.evaluated.map(p=>p.cases.map(c=>[c.trace,c.outcome])),repeat.evaluated.map(p=>p.cases.map(c=>[c.trace,c.outcome])));
});


test("whole-side support packs actual distinct consumers only when their combined stock fits, and separately executes their real contacts",()=>{
 const w=boundaryFixture();w.banks![0]!.aluminum=20;
 const both=[buy(1),buy(2)] as Extract<Intent,{kind:"buy"}>[];
 const orders=quoteSupportPortfolio(w,0,both)!;
 assert.deepEqual(Object.keys(orders),["1","2"]);
 const poor=structuredClone(w);poor.banks![0]!.aluminum=10;
 assert.equal(quoteSupportPortfolio(poor,0,both),undefined,"cannot quote two individually affordable consumers against one inventory");
 assert.equal(quoteSupportPortfolio(w,0,[both[0],both[0]]),undefined,"one contact cannot fund two competing choices for the same nation");
 const already=structuredClone(w);nation(already,1).stocks.aluminum=10;
 assert.deepEqual(Object.keys(quoteSupportPortfolio(already,0,both)!),["2"]);
 const distinct=[{name:"separate",world:w,contacts:contacts(true,"red",true),controllers:[blue("declare"),red] as const,options:{funding:[fund(),()=>({})] as const}},
  {name:"same group",world:w,contacts:contacts(false,"red",true),controllers:[blue("declare"),red] as const,options:{funding:[fund(),()=>({})] as const}},
  {name:"one late recipient",world:w,contacts:contacts(true,"red",true).filter(c=>!(c.actor===2&&c.turn===12&&c.offset===0)),controllers:[blue("declare"),red] as const,options:{funding:[fund(),()=>({})] as const}}];
 const r=searchPolicy(distinct,(s,id)=>proposeIntents(s,id,{targets:2,attacks:6}),{side:0,budget:120,proposalLimit:8,preset:{kind:"preserve"},supportCandidates:9});
 const joint=r.evaluated.find(p=>p.funding?.consumers.length===2&&p.edits.length===2)!;
 assert.ok(joint,"actual case should discover the multi-recipient program");
 assert.equal(r.supportPrograms,9);assert.ok(r.continuations<=120);
 for(const c of joint.cases){assert.equal(c.outcome.own.bankNet.aluminum,20);assert.equal(c.applied,2);assert.ok([1,2].every(id=>c.trace.some(e=>e.actor===id&&e.intent.kind==="buy"&&e.status==="executed")));}
 const late=joint.cases[2].trace.find(e=>e.actor===2&&e.intent.kind==="buy")!;
 assert.equal(late.offset,1,"conditional execution follows actual separate contact; no artificial retry");
 const noGrant=r.evaluated.find(p=>!p.funding&&JSON.stringify(p.edits)===JSON.stringify(joint.edits))!;assert.ok(noGrant);assert.ok(noGrant.cases.every(c=>c.applied===0));
 console.log("joint support",joint.cases.map(c=>[c.name,c.outcome.own.loss.aircraft,c.outcome.enemy.loss.aircraft,c.outcome.own.bankNet.aluminum,c.applied]));
});
