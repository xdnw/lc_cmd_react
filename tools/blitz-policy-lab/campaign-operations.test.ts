import test from "node:test";
import assert from "node:assert/strict";
import {apply, canDeclare, moves, nation, score, isDeclaration} from "./world.ts";
import {compareOperations, dominates, pressAlly, propose, protectMission, rangeFixture, rangeLossFixture, respondLocally, rollout, type Follower} from "./campaign-operations.ts";

const infra=(w:ReturnType<typeof rangeFixture>)=>moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_INFRA")!;
const money=(w:ReturnType<typeof rangeFixture>)=>moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_MONEY")!;
const follow=(w:ReturnType<typeof rangeFixture>)=>propose(w,protectMission).find(p=>p.name==="linked:AIRSTRIKE_INFRA:3")!;
const declared=(r:ReturnType<typeof rollout>)=>r.trace.find(e=>e.decision&&isDeclaration(e.decision)&&e.decision.actor===3&&e.decision.target===4);
const follows=(r:ReturnType<typeof rollout>)=>r.trace.filter(e=>e.decision&&!isDeclaration(e.decision)&&e.decision.actor===3&&e.decision.target===4);

test("paired non-dogfight strikes have identical military losses but different score and range consequences",()=>{
 const w=rangeFixture(),a=infra(w),b=money(w);
 assert.deepEqual(a.outcome.actorLosses,b.outcome.actorLosses);
 assert.deepEqual(a.outcome.targetLosses,b.outcome.targetLosses);
 assert.ok(a.outcome.infraDestroyed>b.outcome.infraDestroyed);
 const x=apply(w,a),y=apply(w,b);
 assert.equal(canDeclare(w,nation(w,3),nation(w,4)),false);
 assert.ok(score(nation(x,4))<score(nation(y,4)));
 assert.equal(canDeclare(x,nation(x,3),nation(x,4)),true);
 assert.equal(canDeclare(y,nation(y,3),nation(y,4)),false);
 const no=rangeFixture("strong",false),after=apply(no,infra(no));
 assert.equal(canDeclare(after,nation(after,3),nation(after,4)),false);
 assert.equal(propose(no,protectMission).some(p=>p.name==="linked:AIRSTRIKE_INFRA:3"),false);
});
test("a matched consequential operation uses actual follow-on declaration and attacks; temporary inactivity delays it",()=>{
 const runs=(["strong","late","inactive","weak"] as Follower[]).map(f=>{
  const w=rangeFixture(f);
  const p=follow(w); assert.ok(p);
  assert.deepEqual(infra(w).outcome,infra(rangeFixture()).outcome);
  return rollout(w,p,protectMission,pressAlly(protectMission));
 });
 const [s,l,i,k]=runs;
 assert.equal(declared(s)?.turn,23);
 assert.equal(declared(s)?.source,"follow-declare");
 assert.equal(declared(l)?.turn,25);
 assert.equal(declared(i),undefined);
 assert.equal(follows(i).length,0);
 assert.ok(follows(s).some(e=>e.source==="follow-attack"));
 assert.ok(follows(s).length>follows(k).length);
 assert.ok(s.outcome.allyMaterialDamage<l.outcome.allyMaterialDamage);
 assert.ok(l.outcome.allyMaterialDamage<i.outcome.allyMaterialDamage);
 // Equal initial score and same first strike don't imply equally useful followers.
 assert.ok(s.outcome.allyMaterialDamage<k.outcome.allyMaterialDamage);
 assert.ok(s.outcome.threatForce.tanks<k.outcome.threatForce.tanks);
 assert.ok(runs.every(r=>r.end.turn===47));
});
test("revalidation respects occupied slots; operation never forces the declaration",()=>{
 const w=rangeFixture(),p=follow(w);
 nation(w,3).outsideOff=5;
 const r=rollout(w,p,protectMission,respondLocally);
 assert.equal(declared(r),undefined);
 assert.equal(follows(r).length,0);
});
test("operation advantage is not inferred from eligibility; include same-first ablation and response matrix",()=>{
 const w=rangeFixture(),p=follow(w);
 const proposals=propose(w,protectMission);
 assert.ok(proposals.some(x=>x.name.startsWith("ablation:")&&!x.follow&&x.first&&!isDeclaration(x.first)&&x.first.action.kind==="AIRSTRIKE_INFRA"));
 const control={name:"money-first",first:money(w)};
 const ablation={name:"infra-first-with-direct-continuation",first:p.first};
 const result=compareOperations(w,protectMission,[{name:"press",strategy:pressAlly(protectMission)},{name:"local",strategy:respondLocally}],[p,control,ablation]);
 assert.equal(result.length,3);
 for(let i=0;i<2;i++){
  assert.equal(result[0].results[i].end.turn,result[1].results[i].end.turn);
  assert.ok(result[0].results[i].outcome.allyMaterialDamage<result[1].results[i].outcome.allyMaterialDamage);
  // Important negative result: direct continuation is as good in this fixture
  // when handed the same causally relevant first strike.
  const a=result[0].results[i].outcome,b=result[2].results[i].outcome;
  assert.equal(a.allyMaterialDamage,b.allyMaterialDamage);
  assert.equal(a.ownCasualtyCost,b.ownCasualtyCost);
  assert.deepEqual(a.threatForce,b.threatForce);
  // The chosen ordinary follow-on can be more expensive than the baseline's
  // other legal war type. This is a real negative result, not a victory claim.
  assert.ok(a.ownNetAssetChange<b.ownNetAssetChange);
  assert.ok(dominates(b,a));
 }
 const weak=rangeFixture("weak"),bad=rollout(weak,follow(weak),protectMission,pressAlly(protectMission));
 const noPlan=rollout(weak,{name:"no-plan",first:infra(weak)},protectMission,pressAlly(protectMission));
 assert.ok(bad.outcome.ownCasualtyCost>noPlan.outcome.ownCasualtyCost);
 assert.equal(dominates(bad.outcome,noPlan.outcome),false);
 assert.equal(dominates(noPlan.outcome,bad.outcome),false);
});

test("current damage can remove future attack access after expiry; propose alternatives preserving useful contact",()=>{
 const w=rangeLossFixture(),a=infra(w),b=money(w),f=nation(w,3);
 assert.deepEqual(a.outcome.targetLosses,b.outcome.targetLosses);
 const harmed=apply(w,a),preserved=apply(w,b);
 assert.ok(score(nation(harmed,4))<score(f)*.75);
 assert.ok(score(nation(preserved,4))>=score(f)*.75);
 const ops=propose(w,protectMission);
 const follow=ops.find(o=>o.name==="preserve:AIRSTRIKE_MONEY:3");
 assert.ok(follow);
 for(const response of [pressAlly(protectMission),respondLocally]){
  const lost=rollout(w,{name:"damage",first:a,follow:follow.follow},protectMission,response);
  const kept=rollout(w,follow,protectMission,response);
  assert.equal(declared(lost),undefined);assert.equal(follows(lost).length,0);
  assert.equal(declared(kept)?.turn,24);assert.ok(follows(kept).length>0);
  assert.equal(lost.end.fronts[0].status,"expired");
  assert.equal(kept.end.fronts[0].status,"expired");
  assert.ok(kept.outcome.allyMaterialDamage<lost.outcome.allyMaterialDamage);
 }
});
