import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decideDispatch,dispatchBaseline,dispatchController} from './group-dispatch.ts';
import {deadlineFixture,distributionFixture} from './contest-fixtures.ts';
import {fixture} from './scenarios.ts';
import {resolveIntent,runContacts} from './contact-scheduler.ts';
import {forceValue,type World} from './world.ts';
import {localController} from './routine-policy.ts';
import {recoveryController} from './contest-policy.ts';
test('joint allocation is deterministic, order independent at observation and legal at submission',()=>{
 const w=distributionFixture('peers'),before=structuredClone(w),a=decideDispatch(w,[1,2,3],{repairs:4}),b=decideDispatch(w,[3,1,2],{repairs:4});
 assert.deepEqual(a.intents,b.intents);assert.deepEqual(w,before);assert.equal(a.repairs,4);
 for(const p of a.alternatives){assert.equal(p.intents.length,3);for(const i of p.intents)assert.notEqual(resolveIntent(w,i).status,'invalid');assert.equal(p.evidence.length,4);}
 assert.deepEqual(dispatchBaseline(w,[1,2,3],{turn:w.turn,offset:0}),a.baseline.intents);
});
test('actual joint recovery can defer a strike across an expiring purchase window',()=>{
 const w=deadlineFixture(),a=decideDispatch(w,[1,2]);const selected=a.selected;
 assert.deepEqual(a.intents.find(x=>x.actor===1),{kind:'buy',actor:1,unit:'aircraft',quantity:240});
 assert.ok(selected.evidence.every((e,i)=>e.laterOwn>=a.baseline.evidence[i].laterOwn&&e.laterEnemy<=a.baseline.evidence[i].laterEnemy));
 assert.ok(selected.evidence.some((e,i)=>e.laterOwn>a.baseline.evidence[i].laterOwn));
});
test('fixed cohort stays fixed across alternative policies; wrong side rejected, expiration stops mission',()=>{
 const w=fixture('shared-air-control',4),r=decideDispatch(w,[1,2],{order:{kind:'protect',cohort:[2],until:w.turn+2}});
 for(const a of r.alternatives)for(const e of a.evidence){const b=w.nations.find(n=>n.id===2)!,n=e.end.nations.find(n=>n.id===2)!;assert.equal(e.cohortLoss.aircraft,n.loss.aircraft-b.loss.aircraft);}
 assert.throws(()=>decideDispatch(w,[1,2],{order:{kind:'suppress',cohort:[2],until:w.turn+2}}));
 const expired=decideDispatch(w,[1,2],{order:{kind:'protect',cohort:[2],until:w.turn-1}});
 assert.deepEqual(expired.intents,decideDispatch(w,[1,2]).intents);
});
test('different independent opponents resolve real contacts; no extra actors or mutations',()=>{
 const w=fixture('shared-air-control',4),contacts=[{turn:w.turn,offset:0,actor:1,initiative:2},{turn:w.turn,offset:0,actor:2,initiative:1},{turn:w.turn,offset:0,actor:3,initiative:0}];
 for(const foe of [localController('pressure'),recoveryController]){const r=runContacts(w,contacts,[dispatchController({repairs:3}),foe],{combatSeed:5});assert.equal(r.trace.length,3);assert.ok(r.trace.every(e=>e.actor===e.intent.actor));assert.ok(forceValue(r.end.nations[0].units,w.prices)>=0);}
});
test('independent disconnected fights share a bounded repair budget, finite bank or declaration worlds stay joint',()=>{
 const w=fixture('shared-air-control',4);const extra=structuredClone(w);for(const n of extra.nations)n.id+=10;for(const f of extra.fronts){f.id+=10;f.a+=10;f.b+=10;if(f.air!==null)f.air+=10;if(f.ground!==null)f.ground+=10;if(f.blockade!==null)f.blockade+=10;}
 w.nations.push(...extra.nations);w.fronts.push(...extra.fronts);const ids=[1,2,11,12],ctx={turn:w.turn,offset:0};
 const a=dispatchController({repairs:0})(w,ids,ctx);assert.deepEqual(a,dispatchBaseline(w,ids,ctx));
 const joined={...w,banks:[{money:0,gasoline:0,munitions:0,steel:0,aluminum:0},null] as World['banks']};
 assert.deepEqual(dispatchController({repairs:2})(joined,ids,ctx),decideDispatch(joined,ids,{repairs:2}).intents);
});
test('crossed activity and horizon hypotheses expose the deadline purchase sensitivity rather than claiming robustness',()=>{
 const w=deadlineFixture(),dense=decideDispatch(w,[1,2]),crossed=decideDispatch(w,[1,2],{activityPanel:true});
 assert.equal(dense.intents[0].kind,'buy');assert.equal(crossed.intents[0].kind,'attack');assert.ok(crossed.unresolved);
 for(const a of crossed.alternatives){assert.equal(a.evidence.length,8);assert.deepEqual(a.evidence.map(e=>e.cadence),['dense','dense','dense','dense','own-sparse','own-sparse','own-sparse','own-sparse']);}
});
test('small joint repair budget covers recovery and waiting even when there are many attack modes',()=>{
 const w=deadlineFixture(),r=decideDispatch(w,[1,2],{repairs:5});
 assert.ok(r.alternatives.some(a=>a.intents.some(i=>i.kind==='buy')));
 assert.ok(r.alternatives.some(a=>a.intents.some(i=>i.kind==='wait')));
});
test('directed alternative opens a relevant war despite a profitable unrelated strike; session can use it before turn change',()=>{
 const w=fixture('finish-open-slot',7),order={kind:'suppress' as const,cohort:[4],until:w.turn+5};
 const r=decideDispatch(w,[1,2],{repairs:2,sessionRounds:3,order,captureExercise:true});
 assert.equal(r.baseline.intents[0].kind,'attack');
 const d=r.alternatives.find(a=>a.changed==='directed cohort deployment')!;
 assert.deepEqual(d.intents[0],{kind:'declare',actor:1,target:4,type:'ORDINARY'});
 const e=d.evidence[0],declaration=e.exercise.find(x=>x.kind==='declare'&&x.actor===1&&x.target===4)!;
 assert.equal(declaration.turn,w.turn);
 assert.ok(e.exercise.some(x=>x.kind==='attack'&&x.actor===1&&x.war===declaration.war&&x.turn===w.turn&&x.round>declaration.round));
 const single=decideDispatch(w,[1,2],{repairs:2,sessionRounds:1,order,captureExercise:true});
 assert.ok(single.alternatives.every(a=>a.evidence.every(e=>!e.exercise.some(x=>x.turn===w.turn&&x.round>0))));
});
test('full offensive commitments require actual release before redeployment; replaceable opposing controller executes',()=>{
 const w=fixture('finish-release',7),order={kind:'suppress' as const,cohort:[4],until:w.turn+5};
 const r=decideDispatch(w,[1,2],{repairs:2,sessionRounds:3,order,captureExercise:true,replies:[{name:'independent field trade',controller:localController('field-trade')}]});
 assert.equal(r.baseline.evidence.length,2);
 assert.ok(r.baseline.evidence.every(e=>e.reply==='independent field trade'));
 const a=r.baseline.evidence[0].exercise;
 const declaration=a.find(x=>x.actor===1&&x.kind==='declare'&&x.target===4)!;
 assert.ok(declaration);
 assert.ok(a.some(x=>x.actor===1&&x.kind==='attack'&&x.war===1&&x.turn===w.turn&&x.round<declaration.round));
 assert.ok(a.some(x=>x.actor===1&&x.kind==='attack'&&x.war===declaration.war));
});
test('mission expiry ends directed choices but does not erase later campaign consequences',()=>{
 const w=fixture('finish-release',9),until=w.turn+1;
 const r=decideDispatch(w,[1,2],{repairs:2,sessionRounds:3,futureTurns:5,order:{kind:'suppress',cohort:[4],until},captureExercise:true});
 for(const a of r.alternatives)for(const e of a.evidence){
  assert.equal(e.cohortWindowThrough,until);
  assert.equal(e.end.turn,w.turn+5);
  assert.ok(e.exercise.some(x=>x.turn>until));
  assert.deepEqual(e.cohortField,e.end.nations.find(n=>n.id===4)!.units);
  const after=e.exercise.filter(x=>x.actor===4&&x.turn>until&&x.loss).reduce((v,x)=>v+x.loss!.aircraft,0);
  assert.equal(e.cohortPostWindowInflicted.aircraft,after);
 }
});
