import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {prepareOpportunity,proposeIntents,blockedStrikes,competingNextTurnStrikes,compareAffectedStrikes} from "./opportunity.ts";
import {advanceCalendar,buyable,canDeclare,mobilize,moves,nation,score,declarationIndex,inspectDeclaration,inspectPurchase,inspectFundingAccess,fundingRequest,zeroResources,type World} from "./world.ts";
import {discoverContactConsequences} from "./contact-interactions.ts";
import {resolveIntent,runContacts,type Controller,type Intent} from "./contact-scheduler.ts";

function purchaseRangeFixture():World{
 const w=fixture("declare-window",8);
 w.turn=24;w.campaign!.autoPurchase=false;
 const a=nation(w,1),d=nation(w,2);
 a.baseScore=score(d)/.75-2-(score(a)-a.baseScore!);
 a.capacity={...a.desired,aircraft:a.units.aircraft+300};
 return w;
}
test("candidate types are legal for the actual actor, diverse and bounded",()=>{
 const w=fixture("shared-air-control",1),a=nation(w,1);
 const before=structuredClone(w);
 const r=prepareOpportunity(w).propose(a.id,{attacks:16,targets:2});
 const strikes=r.intents.filter(i=>i.kind==="attack");
 assert.ok(strikes.length<=16);
 assert.ok(strikes.some(i=>i.action.kind==="AIRSTRIKE_AIRCRAFT"));
 assert.ok(strikes.some(i=>i.action.kind==="FORTIFY"));
 assert.ok(strikes.some(i=>i.action.kind==="GROUND"&&i.action.groundForce==="FULL"));
 assert.ok(strikes.some(i=>i.action.kind==="GROUND"&&i.action.groundForce==="INFANTRY_UNEQUIPPED"));
 for(const i of r.intents){
  assert.equal(i.actor,a.id);
  if(i.kind==="attack")assert.ok(moves(w,a.side,a.id).some(m=>m.war===i.war&&m.action.kind===i.action.kind&&m.action.groundForce===i.action.groundForce));
  if(i.kind==="declare")assert.ok(canDeclare(w,a,nation(w,i.target)));
  if(i.kind==="buy")assert.ok(i.quantity<=buyable(a,i.unit,w,Infinity,a.capacity?.[i.unit]??a.desired[i.unit]));
 }
 assert.ok(r.intents.some(i=>i.kind==="wait"));
 assert.deepEqual(w,before);
});
test("bounded target discovery includes distinct force and active pressure lanes; all war types remain available",()=>{
 const w=purchaseRangeFixture();
 const a=nation(w,1),d=nation(w,2);
 for(let i=4;i<31;i++){
  const n=structuredClone(d);
  n.id=i;n.baseScore!+=i*0.4;
  if(i===30)n.units.aircraft=0;
  // Keep actual score in range despite military differences.
  n.baseScore!+=score(d)-score(n)+i*.1;
  w.nations.push(n);
 }
 const r=prepareOpportunity(w).propose(a.id,{targets:4,attacks:0});
 const decl=r.intents.filter(i=>i.kind==="declare");
 assert.ok(r.diagnostics.legalTargets>4);
 assert.equal(new Set(decl.map(i=>i.target)).size,4);
 assert.ok(decl.some(i=>i.target===30));
 for(const id of new Set(decl.map(i=>i.target))){
  assert.deepEqual(new Set(decl.filter(i=>i.target===id).map(i=>i.type)),new Set(["ORDINARY","ATTRITION","RAID"]));
  assert.ok(canDeclare(w,a,nation(w,id)));
 }
});
test("buy vs declare ordering is an actual consequence; retain a purchase preserving current range",()=>{
 const w=purchaseRangeFixture();
 const opts=proposeIntents(w,1);
 const max=opts.find(i=>i.kind==="buy"&&i.unit==="aircraft"&&i.quantity===300)!;
 const small=opts.find(i=>i.kind==="buy"&&i.unit==="aircraft"&&i.quantity<300)!;
 const declare=opts.find(i=>i.kind==="declare"&&i.target===2&&i.type==="ORDINARY")!;
 assert.ok(max&&small&&declare);
 assert.equal(max.kind,"buy");assert.equal(small.kind,"buy");
 const bought=mobilize(w,1,"aircraft",small.quantity);
 assert.ok(canDeclare(bought,nation(bought,1),nation(bought,2)));
 const excessive=mobilize(w,1,"aircraft",300);
 assert.equal(canDeclare(excessive,nation(excessive,1),nation(excessive,2)),false);
 const contacts=[{turn:w.turn,offset:0,actor:1,initiative:0},{turn:w.turn,offset:1,actor:1,initiative:0}];
 function play(intents:Intent[]){
  let i=0;const policy:Controller=()=>[intents[i++]];
  return runContacts(w,contacts,[policy,()=>[]]);
 }
 assert.deepEqual(play([max,declare]).trace.map(t=>t.status),["executed","invalid"]);
 assert.deepEqual(play([declare,max]).trace.map(t=>t.status),["executed","executed"]);
 assert.deepEqual(play([small,declare]).trace.map(t=>t.status),["executed","executed"]);
});
test("empty lanes can be bought; zero cap or insufficient stock is not a phantom purchase",()=>{
 const w=fixture("shared-air-control",1),a=nation(w,1);
 a.units.aircraft=0;a.capacity={...a.desired,aircraft:100};a.dailyCap.aircraft=100;a.boughtToday.aircraft=0;
 const intents=proposeIntents(w,1);
 assert.ok(intents.some(i=>i.kind==="buy"&&i.unit==="aircraft"&&i.quantity===3));
 assert.ok(intents.some(i=>i.kind==="buy"&&i.unit==="aircraft"&&i.quantity===100));
 a.stocks.aluminum=0;
 assert.ok(!proposeIntents(w,1).some(i=>i.kind==="buy"&&i.unit==="aircraft"));
 a.inactiveTurns=[w.turn];
 assert.deepEqual(proposeIntents(w,1),[{kind:"wait",actor:1}]);
});


test("purchase opening high score target and fuel-limited participation use actual breakpoints",()=>{
 const w=purchaseRangeFixture(),a=nation(w,1),d=nation(w,2);
 d.baseScore!+=score(a)*2.5+12-score(d);
 assert.ok(!canDeclare(w,a,d));
 const opening=proposeIntents(w,1).find(i=>i.kind==="buy"&&i.unit==="aircraft"&&i.quantity<300);
 assert.ok(opening&&opening.kind==="buy");
 const after=mobilize(w,1,"aircraft",opening.quantity);
 assert.ok(canDeclare(after,nation(after,1),nation(after,2)));
 const combat=fixture("shared-air-control",1),fighter=nation(combat,1);
 fighter.units.aircraft=0;fighter.capacity={...fighter.desired,aircraft:100};fighter.dailyCap.aircraft=100;
 fighter.stocks.gasoline=fighter.stocks.munitions=10;
 const variants=proposeIntents(combat,1);
 assert.ok(variants.some(i=>i.kind==="buy"&&i.unit==="aircraft"&&i.quantity===40));
 const sufficient=mobilize(combat,1,"aircraft",40),excess=mobilize(combat,1,"aircraft",100);
 assert.ok(moves(sufficient,0,1).some(m=>m.action.kind==="AIRSTRIKE_AIRCRAFT"));
 assert.ok(!moves(excess,0,1).some(m=>m.action.kind==="AIRSTRIKE_AIRCRAFT"));
});

test("last affordable strike across independent MAP pools changes with actual expiry",()=>{
 const w=fixture("active-threat",3),a=nation(w,1);
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 a.units={soldiers:0,tanks:0,aircraft:80,ships:0};a.desired={...a.units};a.reserve=undefined;
 a.stocks.gasoline=a.stocks.munitions=20;
 for(const n of w.nations.filter(n=>n.side===1)){n.units.aircraft=0;n.desired.aircraft=0;n.reserve=undefined;}
 w.fronts[0].aMaps=12;w.fronts[1].aMaps=3;
 const current:Intent={kind:"attack",actor:1,war:1,action:{kind:"AIRSTRIKE_INFRA"}};
 const later:Intent={kind:"attack",actor:1,war:2,action:{kind:"AIRSTRIKE_INFRA"}};
 assert.ok(blockedStrikes(w,1).some(x=>x.intent.war===2&&x.intent.action.kind==="AIRSTRIKE_INFRA"&&x.failures.some(f=>f.constraint==="map")));
 const conflicts=competingNextTurnStrikes(w,1);
 assert.ok(conflicts.some(c=>c.consumer.kind==="attack"&&c.consumer.war===2&&c.spend.kind==="attack"&&c.spend.war===1&&c.failures.some(f=>f.constraint==="stock")));
 assert.equal(resolveIntent(advanceCalendar(w),later).status,"executed");
 assert.equal(resolveIntent(advanceCalendar(resolveIntent(w,current).world),later).status,"invalid");
 const short=structuredClone(w);short.fronts[1].expires=w.turn+1;
 assert.ok(!competingNextTurnStrikes(short,1).some(c=>c.consumer.kind==="attack"&&c.consumer.war===2));
 assert.equal(resolveIntent(advanceCalendar(short),later).status,"invalid");
});


test("declaration inspection reports simultaneous constraints; index and resolver agree",()=>{
 const w=purchaseRangeFixture(),a=nation(w,1),d=nation(w,2);
 a.outsideOff=5;d.outsideDef=3;d.baseScore!+=score(a)*2.5+10-score(d);d.beigeUntil=w.turn+1;
 const why=inspectDeclaration(w,a,d);
 assert.deepEqual(new Set(why.map(x=>x.constraint)),new Set(["offSlots","defSlots","score","targetBeige"]));
 assert.ok(!canDeclare(w,a,d));
 assert.ok(!declarationIndex(w).targets(a.id).some(x=>x.id===d.id));
 assert.deepEqual(declarationIndex(w).inspect(a.id,d.id),why);
 assert.equal(declarationIndex(w).defensiveRoom(d.id),0);
 const intent={kind:"declare",actor:a.id,target:d.id,type:"ORDINARY"} as const;
 assert.equal(resolveIntent(w,intent).status,"invalid");
 a.outsideOff=4;d.outsideDef=2;d.baseScore!+=score(a)-score(d);d.beigeUntil=w.turn;
 assert.deepEqual(inspectDeclaration(w,a,d),[]);
 assert.ok(declarationIndex(w).targets(a.id).some(x=>x.id===d.id));
 assert.equal(declarationIndex(w).defensiveRoom(d.id),1);
 const declared=resolveIntent(w,intent);
 assert.equal(declared.status,"executed");
 assert.ok(inspectDeclaration(declared.world,nation(declared.world,a.id),nation(declared.world,d.id)).some(f=>f.constraint==="pairActive"));
});
test("known zero capacity, exhausted daily cap and multiple purchase commodities all bind",()=>{
 const w=fixture("shared-air-control",2),a=nation(w,1);
 a.units.aircraft=0;a.capacity={...a.desired,aircraft:0};a.dailyCap.aircraft=0;a.stocks.money=a.stocks.aluminum=0;
 const why=inspectPurchase(w,a,"aircraft",1);
 assert.deepEqual(why,[{constraint:"capacity",available:0},{constraint:"daily",available:0},
  {constraint:"stock",lane:"money",available:0},{constraint:"stock",lane:"aluminum",available:0}]);
 assert.equal(buyable(a,"aircraft",w),0);
 assert.equal(resolveIntent(w,{kind:"buy",actor:1,unit:"aircraft",quantity:1}).status,"invalid");
 a.capacity.aircraft=10;a.dailyCap.aircraft=10;a.stocks.money=40_000;a.stocks.aluminum=100;
 assert.deepEqual(inspectPurchase(w,a,"aircraft",10),[]);
 assert.equal(resolveIntent(w,{kind:"buy",actor:1,unit:"aircraft",quantity:10}).status,"executed");
});
test("funding access traces multiple blockers; finite inventory remains a separate constraint",()=>{
 const w=fixture("starved-second-blocker",2),a=nation(w,1);a.outsideWars=true;
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const order={request:{gasoline:100}};
 assert.deepEqual(inspectFundingAccess(w,a).map(f=>f.constraint),["outsideBlockadeUnknown","blockade","blockade"]);
 assert.equal(fundingRequest(w,a,order).gasoline,0);
 assert.equal(nation(advanceCalendar(w,{1:order}),1).bankNet.gasoline,0);
 a.outsideBlockade=false;for(const f of w.fronts)f.blockade=null;
 w.banks=[{...zeroResources(),gasoline:40},zeroResources()];
 assert.deepEqual(inspectFundingAccess(w,a),[]);
 assert.equal(fundingRequest(w,a,order).gasoline,100);
 assert.equal(nation(advanceCalendar(w,{1:order}),1).bankNet.gasoline,40);
});
test("minimum purchase and calendar jointly enable an actually blocked strike",()=>{
 const w=fixture("shared-air-control",4),a=nation(w,1);
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 a.units.aircraft=0;a.desired.aircraft=0;a.capacity={...a.desired,aircraft:100};a.stocks.gasoline=a.stocks.munitions=1;a.reserve=undefined;
 w.fronts[0].aMaps=3;
 const consumer={kind:"attack",actor:1,war:1,action:{kind:"AIRSTRIKE_AIRCRAFT"}} as const;
 const buy={kind:"buy",actor:1,unit:"aircraft",quantity:3} as const;
 assert.ok(proposeIntents(w,1).some(i=>JSON.stringify(i)===JSON.stringify(buy)));
 const probe=discoverContactConsequences(w,1,{producerLimit:50,consumerLimit:100}).find(p=>JSON.stringify(p.producer)===JSON.stringify(buy));
 const witness=probe?.consumers.find(c=>JSON.stringify(c.consumer)===JSON.stringify(consumer)&&c.jointlyEnabled);
 assert.ok(witness);
 assert.equal(witness.before.status,"blocked");
 assert.equal(witness.baseline.status,"blocked");
 assert.equal(witness.afterProducer.status,"blocked");
 assert.equal(witness.after.status,"legal");
 assert.equal(resolveIntent(advanceCalendar(w),consumer).status,"invalid");
 assert.equal(resolveIntent(resolveIntent(w,buy).world,consumer).status,"invalid");
 assert.equal(resolveIntent(advanceCalendar(resolveIntent(w,buy).world),consumer).status,"executed");
});
test("declaring now requires both actual purchase and protection expiry",()=>{
 const w=purchaseRangeFixture(),a=nation(w,1),d=nation(w,2);
 d.baseScore!+=score(a)*2.5+12-score(d);d.beigeUntil=w.turn+1;
 const buy={kind:"buy",actor:1,unit:"aircraft",quantity:300} as const;
 const want={kind:"declare",actor:1,target:2,type:"ORDINARY"} as const;
 const [probe]=discoverContactConsequences(w,1,{producers:[buy],consumerLimit:100,pairLimit:60});
 assert.ok(probe.consumers.some(c=>JSON.stringify(c.consumer)===JSON.stringify(want)&&c.jointlyEnabled));
 const produced=resolveIntent(w,buy).world;
 assert.equal(resolveIntent(produced,want).status,"invalid");
 assert.equal(resolveIntent(advanceCalendar(w),want).status,"invalid");
 assert.equal(resolveIntent(advanceCalendar(produced),want).status,"executed");
});
test("finishing both opens one declaration and closes another's access to protected target",()=>{
 const w=fixture("finish-release",3);
 w.campaign!.autoPurchase=false;
 const finish=proposeIntents(w,1).find(i=>i.kind==="attack"&&i.war===1&&moves(w,0,1).some(m=>m.action.kind===i.action.kind&&m.action.groundForce===i.action.groundForce&&m.outcome.targetResistanceLost>=8))!;
 assert.ok(finish);
 const [p]=discoverContactConsequences(w,1,{producers:[finish],consumerLimit:100,pairLimit:60});
 const a={kind:"declare",actor:1,target:4,type:"ORDINARY"} as const,c={kind:"declare",actor:2,target:3,type:"ORDINARY"} as const;
 assert.ok(p.consumers.some(x=>x.change==="enabled"&&JSON.stringify(x.consumer)===JSON.stringify(a)));
 assert.ok(p.consumers.some(x=>x.change==="disabled"&&JSON.stringify(x.consumer)===JSON.stringify(c)));
 const done=resolveIntent(w,finish).world;
 assert.equal(resolveIntent(done,a).status,"executed");assert.equal(resolveIntent(done,c).status,"invalid");
});
test("shared funding couples disjoint fronts through actual affordable consumer",()=>{
 const w=fixture("shared-air-control",4),a=nation(w,1),b=nation(w,2),d=nation(w,3);
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const other=structuredClone(d);other.id=4;w.nations.push(other);w.fronts[1].a=2;w.fronts[1].b=4;w.fronts[1].air=null;
 for(const n of [a,b]){n.units={soldiers:0,tanks:0,aircraft:80,ships:0};n.desired={...n.units};n.reserve={...zeroResources(),gasoline:30,munitions:30};}
 for(const n of [d,other]){n.units.aircraft=0;n.desired.aircraft=0;n.reserve=undefined;}
 a.stocks.gasoline=a.stocks.munitions=20;b.stocks.gasoline=b.stocks.munitions=0;
 w.banks=[{...zeroResources(),gasoline:30,munitions:30},zeroResources()];
 const root={kind:"attack",actor:1,war:1,action:{kind:"AIRSTRIKE_INFRA"}} as const;
 const consumer={kind:"attack",actor:2,war:2,action:{kind:"AIRSTRIKE_INFRA"}} as const;
 const [p]=discoverContactConsequences(w,1,{producers:[root],consumerLimit:100});
 const grant=p.funding.find(f=>f.actor===2);
 assert.ok(grant);
 assert.equal(grant.baselineTransfer.gasoline,30);assert.equal(grant.afterTransfer.gasoline,15);
 assert.ok(p.consumers.some(c=>c.moment==="next-boundary"&&c.change==="disabled"&&JSON.stringify(c.consumer)===JSON.stringify(consumer)));
 assert.equal(resolveIntent(advanceCalendar(w),consumer).status,"executed");
 assert.equal(resolveIntent(advanceCalendar(resolveIntent(w,root).world),consumer).status,"invalid");
 // Abundant support removes this inter-front conflict, same military states.
 w.banks[0]!.gasoline=w.banks[0]!.munitions=100;
 const [rich]=discoverContactConsequences(w,1,{producers:[root],consumerLimit:100});
 assert.ok(!rich.consumers.some(c=>c.moment==="next-boundary"&&c.change==="disabled"&&JSON.stringify(c.consumer)===JSON.stringify(consumer)));
});
test("still-legal allied strike changes after setup, but an independent recovery contact can erase it",()=>{
 const w=fixture("shared-no-control",3),a=nation(w,1),b=nation(w,2),d=nation(w,3);
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const weak=structuredClone(d);weak.id=4;w.nations.push(weak);
 w.fronts.push({...w.fronts[0],id:3,b:4});
 for(const [n,p] of [[a,160],[b,90],[d,80],[weak,40]] as const){
  n.units={soldiers:0,tanks:0,aircraft:p,ships:0};n.desired={...n.units};n.capacity={...n.units};n.dailyCap.aircraft=80;n.boughtToday.aircraft=0;n.reserve=undefined;
 }
 for(const f of w.fronts){f.aMaps=f.bMaps=12;f.aResistance=f.bResistance=100}
 const setup={kind:"attack",actor:1,war:1,action:{kind:"AIRSTRIKE_AIRCRAFT"}} as const;
 const direct={kind:"attack",actor:1,war:3,action:{kind:"AIRSTRIKE_INFRA"}} as const;
 const follow={kind:"attack",actor:2,war:2,action:{kind:"AIRSTRIKE_AIRCRAFT"}} as const;
 const produced=resolveIntent(w,setup).world;
 const changed=compareAffectedStrikes(w,produced,[1,3],100).find(p=>JSON.stringify(p.consumer)===JSON.stringify(follow));
 assert.ok(changed&&changed.change==="changed"&&changed.before.status==="legal"&&changed.after.status==="legal");
 assert.notDeepEqual(changed.before.outcome.odds,changed.after.outcome.odds);
 assert.equal(compareAffectedStrikes(w,resolveIntent(w,direct).world,[1,4],100).some(p=>JSON.stringify(p.consumer)===JSON.stringify(follow)),false);
 const contacts=[{turn:w.turn,offset:0,actor:1,initiative:0},{turn:w.turn,offset:1,actor:3,initiative:0},{turn:w.turn,offset:2,actor:2,initiative:0}];
 function play(root:Intent,cap:boolean){
  const start=structuredClone(w);nation(start,3).boughtToday.aircraft=cap?80:0;
  const mine:Controller=(_w,ready)=>[ready[0]===1?root:follow];
  const other:Controller=(s,ready)=>{
   const foe=nation(s,ready[0]),qty=buyable(foe,"aircraft",s);
   return [qty?{kind:"buy",actor:foe.id,unit:"aircraft",quantity:qty}:{kind:"wait",actor:foe.id}];
  };
  return runContacts(start,contacts,[mine,other]);
 }
 const exhausted=play(setup,true),recovered=play(setup,false),neutral=play(direct,false);
 assert.equal(exhausted.trace[1].status,"wait");
 assert.equal(recovered.trace[1].intent.kind,"buy");
 assert.equal(recovered.trace[1].status,"executed");
 assert.equal(exhausted.trace[2].status,"executed");
 assert.equal(recovered.trace[2].status,"executed");
 assert.notDeepEqual(exhausted.trace[2].resolved!.odds,neutral.trace[2].resolved!.odds);
 assert.notEqual(exhausted.trace[2].resolved!.success,neutral.trace[2].resolved!.success);
 assert.ok(exhausted.trace[2].resolved!.actorLosses.aircraft<neutral.trace[2].resolved!.actorLosses.aircraft);
 assert.deepEqual(recovered.trace[2].resolved,neutral.trace[2].resolved);
});

test("same offensive war count, unlike opponents: a peer's reply changes the next concrete operation",()=>{
 const w=fixture("active-threat",4);
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 for(const f of w.fronts){f.aMaps=f.bMaps=12;f.aResistance=f.bResistance=100}
 const a=nation(w,1),p=nation(w,2),q=nation(w,3);
 for(const [n,aircraft] of [[a,1100],[p,1050],[q,120]] as const){
  n.units={soldiers:0,tanks:0,aircraft,ships:0};n.desired={...n.units};n.reserve=undefined;
 }
 const peer=structuredClone(w);nation(peer,3).units.aircraft=1050;nation(peer,3).desired.aircraft=1050;
 const action={kind:"AIRSTRIKE_AIRCRAFT"} as const;
 const cs=[{turn:w.turn,offset:0,actor:1,initiative:0},{turn:w.turn,offset:1,actor:2,initiative:0},
  {turn:w.turn,offset:2,actor:3,initiative:0},{turn:w.turn,offset:3,actor:1,initiative:0}];
 const fireP:Controller=()=>[{kind:"attack",actor:1,war:1,action}];
 const reply:Controller=(_s,ready)=>ready.map(actor=>({kind:"attack",actor,war:actor===2?1:2,action}));
 const weak=runContacts(w,cs,[fireP,reply]),twoPeers=runContacts(peer,cs,[fireP,reply]);
 assert.deepEqual(weak.trace.map(t=>t.status),twoPeers.trace.map(t=>t.status));
 assert.ok(twoPeers.trace[2].resolved!.targetLosses.aircraft>weak.trace[2].resolved!.targetLosses.aircraft);
 assert.ok(twoPeers.trace[3].resolved!.odds[3]<weak.trace[3].resolved!.odds[3]);
 assert.ok(nation(twoPeers.end,1).units.aircraft<nation(weak.end,1).units.aircraft);
});

test("calendar branches share untouched records while real withdrawals, purchases and expiry remain isolated",()=>{
 const w=fixture("shared-air-control",3);w.campaign={declarations:false,immediateReplacement:false,autoPurchase:true};
 const a=nation(w,1),b=nation(w,2),c=nation(w,3);
 for(const n of w.nations)n.reserve=undefined;
 a.units.aircraft-=20;a.stocks.aluminum=0;
 b.boughtToday.aircraft=400;
 w.banks=[{...zeroResources(),aluminum:200},zeroResources()];
 w.fronts[0].aMaps=w.fronts[0].bMaps=12;
 w.fronts[1].expires=w.turn+1;
 const before=structuredClone(w);
 const next=advanceCalendar(w,{1:{request:{aluminum:200}}});
 assert.deepEqual(w,before);assert.notEqual(nation(next,1),a);assert.notEqual(nation(next,2),b);
 assert.equal(nation(next,3),c);assert.equal(next.fronts[0],w.fronts[0]);assert.notEqual(next.fronts[1],w.fronts[1]);
 assert.equal(nation(next,1).units.aircraft,a.units.aircraft+20);
 assert.equal(nation(next,1).bankNet.aluminum,200);assert.equal(nation(next,2).boughtToday.aircraft,0);
 assert.equal(next.fronts[1].status,"expired");assert.equal(next.banks![0]!.aluminum,0);
});
