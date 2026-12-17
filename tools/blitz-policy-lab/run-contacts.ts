/** Offline contact experiments, independently replaceable policies and
 * synthetic schedule/seed hypotheses. No live data, HTTP or backend. */
import {fixture,scenarios,type Scenario} from "./scenarios.ts";
import {contactRoll,runContacts,type Contact,type Controller,type Intent} from "./contact-scheduler.ts";
import {decideRoutine,localController,routineController,type RoutineAim} from "./routine-policy.ts";
import {decideContest,contestController,recoveryController} from "./contest-policy.ts";
import {decideDispatch,dispatchBaseline,dispatchController,directedController,type DispatchOrder} from "./group-dispatch.ts";
import {decideOperation,operationController} from "./operation-policy.ts";
import {proposeIntents,blockedStrikes,competingNextTurnStrikes} from "./opportunity.ts";
import {discoverContactConsequences} from "./contact-interactions.ts";
import {physicalOutcome,searchPolicy,type ScenarioCase} from "./policy-search.ts";
import {deploymentController,evaluateDeployment,operationWindow,type DeploymentMode,type OperationIntent} from "./campaign-deployment.ts";
import {units,type Unit,type World} from "./world.ts";
import {manualCommander} from "./operational-doctrine.ts";
import {cohortPressure} from "./campaign-capabilities.ts";
import {repairCampaign,exerciseCampaign,type CampaignGoal} from "./campaign-repair.ts";
const args=Object.fromEntries(process.argv.slice(2).map(x=>x.replace(/^--/,"").split("=")));
const name=(args.scenario??"hold-rebuild") as Scenario;
if(!scenarios.includes(name))throw Error("Unknown scenario");
const number=(key:string,fallback:number,min:number,max:number)=>{
 const n=Number(args[key]??fallback);if(!Number.isSafeInteger(n)||n<min||n>max)throw Error("Invalid "+key);return n;
};
const turns=number("turns",36,1,120),traceCount=number("trace",16,0,1000);
const seed=args.seed===undefined?undefined:number("seed",0,0,2147483647);
const aim=(args.aim??"suppress") as RoutineAim;
if(!["suppress","preserve","attrit"].includes(aim))throw Error("Unknown aim");
const candidates=number("candidates",24,1,80);
const s3Posture=(p:string)=>p==="s3-protect"?"protect" as const:p==="s3-initiative"?"initiative" as const:"balanced" as const;
const isS3=(p:string)=>["s3-protect","s3-initiative","s3-balanced"].includes(p);
const s3Options=(p:string)=>({candidates:args.candidates===undefined?12:candidates,posture:s3Posture(p),fullPanel:args.fullPanel==="true"});
const order=(side:0|1):DispatchOrder|undefined=>{
 const kind=args[`order${side}`];if(kind===undefined)return;
 if(kind!=="protect"&&kind!=="suppress")throw Error("Unknown order");
 const cohort=(args[`cohort${side}`]??"").split(",").filter(Boolean).map(Number);
 if(!cohort.length||cohort.some((id:number)=>!Number.isSafeInteger(id)||id<1))throw Error("Supply explicit cohort nation IDs");
 return {kind,cohort,until:number(`until${side}`,Number.MAX_SAFE_INTEGER,0,Number.MAX_SAFE_INTEGER)};
};
const session=number("session",args.burst==="true"?2:1,1,12);
const groupOptions=(side:0|1)=>({sessionRounds:session,captureExercise:args.inspect==="true",repairs:number("repairs",8,0,100),futureTurns:number("lookahead",2,0,120),activityPanel:args.activityPanel==="true",order:order(side),replies:args.replies===undefined?undefined:args.replies.split(",").map((name:string)=>{
 if(name==="recover")return {name,controller:recoveryController};
 if(name==="dispatch-fast")return {name,controller:dispatchBaseline};
 if(name==="pressure"||name==="field-trade"||name==="trade")return {name,controller:localController(name)};
 throw Error("Unknown forecast reply "+name);
})});
const modes=["contest","hold","surge","stage","release","rotate"] as const;
const missionFor=(w:World,side:0|1):OperationIntent=>{
 const ids=(key:string,fallback:number[]):number[]=>args[key]===undefined?fallback:args[key].split(",").filter(Boolean).map(Number);
 const targets=ids(`targets${side}`,w.nations.filter(n=>n.side!==side).map(n=>n.id));
 const protect=ids(`protect${side}`,w.nations.filter(n=>n.side===side).map(n=>n.id));
 if(!targets.length||!protect.length||targets.some(id=>!w.nations.some(n=>n.id===id&&n.side!==side))||protect.some(id=>!w.nations.some(n=>n.id===id&&n.side===side)))throw Error("Invalid operation cohort");
 return {side,targets,protect,until:number(`until${side}`,operationWindow(w,targets).cutoff,0,Number.MAX_SAFE_INTEGER)};
};
const getController=(p:string,side:0|1=0):Controller=>{
 if(p.startsWith("op-")){
  const mode=p.slice(3) as DeploymentMode;if(!modes.includes(mode))throw Error("Unknown deployment policy");
  if(args[`until${side}`]===undefined)throw Error("Set explicit operation deadline with --until"+side+"=TURN");
  return (w,ready,context)=>deploymentController(missionFor(w,side),mode,number("width",6,1,64))(w,ready,context);
 }
 if(p==="manual")return manualCommander;
 if(p==="dispatch-fast")return dispatchBaseline;
 if(p==="directed"){const mission=order(side);if(!mission)throw Error("Directed policy requires a fixed cohort order");return directedController(mission);}
 if(p==="dispatch")return dispatchController(groupOptions(side));
 if(p==="routine"||p==="refined")return routineController({aim,candidates,refine:p==="refined"});
 if(p==="trade"||p==="pressure"||p==="field-trade")return localController(p);
 if(p==="contest")return contestController({candidates:Math.max(2,candidates)});
 if(isS3(p))return operationController(s3Options(p));
 if(p==="recover")return recoveryController;
 if(p==="wait")return ()=>[];
 throw Error("Unknown policy "+p);
};
const p0=args.p0??"routine",p1=args.p1??"pressure";
const controller0=getController(p0,0),controller1=getController(p1,1);
const period0=number("period0",2,1,12),period1=number("period1",2,1,12);
const w=fixture(name,turns);
if(args.elective==="true")w.campaign={declarations:w.campaign?.declarations??false,immediateReplacement:false,autoPurchase:false};
const supportCandidates=number("support",0,0,60);
if(supportCandidates&&(!w.campaign||w.campaign.autoPurchase!==false||args.search===undefined))throw Error("Support search requires --elective=true and --search=N");
const label=(i:Intent)=>i.kind==="attack"?i.actor+" "+i.action.kind+(i.action.groundForce?" "+i.action.groundForce:"")+" war "+i.war:
 i.kind==="declare"?i.actor+" declare "+i.target+" "+i.type:i.kind==="buy"?i.actor+" buy "+i.quantity+" "+i.unit:i.actor+" wait";
function contacts(w:World,a:number,b:number,initiativeSeed:number,rounds:number):Contact[]{
 const out:Contact[]=[];
 for(let turn=w.turn;turn<w.endTurn;turn++)for(let offset=0;offset<rounds;offset++){
  const group=w.nations.filter(n=>(turn-w.turn)%(n.side===0?a:b)===0).map(n=>({turn,offset,actor:n.id,initiative:0}));
  group.sort((x,y)=>contactRoll(initiativeSeed,x)-contactRoll(initiativeSeed,y)||x.actor-y.actor);
  group.forEach((c,i)=>{c.initiative=i;out.push(c)});
 }
 return out;
}
const period=contacts(w,period0,period1,seed??15,session);
if(args.repair!==undefined){
 const lane=(args.lane??"aircraft") as Unit;if(!units.includes(lane))throw Error("Unknown objective lane");
 const requirements=args.require===undefined?undefined:args.require.split(",").map((value:string)=>{
  const [target,lane,due,ceiling]=value.split(":");
  return {target:Number(target),lane:lane as Unit,due:Number(due),ceiling:Number(ceiling)};
 });
 const goal:CampaignGoal={side:0,protected:missionFor(w,0).protect,lane,requirements,
  maxExtraLoss:number("extraLoss",0,0,Number.MAX_SAFE_INTEGER),maxExtraSpend:number("extraSpend",0,0,Number.MAX_SAFE_INTEGER),
  maxFieldReduction:number("fieldReduction",0,0,Number.MAX_SAFE_INTEGER),decisionUntil:number("decisionUntil",Math.max(w.turn,w.endTurn-25),w.turn,w.endTurn-1)};
 const seed0=seed??15;
 const cases:ScenarioCase[]=[
  {name:"pressure",world:w,contacts:period,controllers:[controller0,controller1],options:{combatSeed:seed0}},
  {name:"recovery / alternate attendance",world:w,contacts:contacts(w,Math.min(12,period0+1),Math.max(1,period1-1),seed0+1,session),controllers:[controller0,recoveryController],options:{combatSeed:seed0+1}}
 ];
 if(args.panel==="directed")cases.push({name:"directed cohort pressure / alternate attendance",world:w,contacts:contacts(w,period0,Math.max(1,period1-1),seed0+43,session),controllers:[controller0,cohortPressure(goal.protected,lane)],options:{combatSeed:seed0+43}});
 const held:ScenarioCase={name:"untrained trade / different initiative",world:w,contacts:contacts(w,period0,Math.min(12,period1+1),seed0+777,session),controllers:[controller0,localController("field-trade")],options:{combatSeed:seed0+777}};
 const r=repairCampaign(cases,goal,number("repair",12,1,100),number("beam",3,1,12));
 const report=(c:ReturnType<typeof exerciseCampaign>)=>({name:c.name,requirements:c.requirements,protectedLoss:c.protectedByLane,protectedField:c.protectedField,ownLoss:c.physical.own.loss,ownSpend:c.physical.own.spendValue,ownField:c.physical.own.field,enemyLoss:c.physical.enemy.loss,enemyField:c.physical.enemy.field,infra:[c.physical.own.infraDestroyed,c.physical.enemy.infraDestroyed],invalid:c.trace.filter(e=>e.status==="invalid").length});
 console.log("goal",JSON.stringify(goal),"complete rollouts",r.rollouts,"selected",JSON.stringify(r.best.jobs));
 console.log("baseline",JSON.stringify(r.baseline.cases.map(report)));
 console.log("repaired",JSON.stringify(r.best.cases.map(report)));
 console.log("untrained baseline / repaired",JSON.stringify([exerciseCampaign(held,goal,[]),exerciseCampaign(held,goal,r.best.jobs)].map(report)));
 console.log("explored",JSON.stringify(r.evaluated.map(p=>({jobs:p.jobs,feasible:p.feasible,loss:p.cases.map(c=>c.protectedLoss),requirements:p.cases.map(c=>c.requirements),costDeltas:p.cases.map((c,i)=>{
   const b=r.baseline.cases[i].physical.own,a=c.physical.own;
   return {loss:a.lossValue-b.lossValue,spend:a.spendValue-b.spendValue,field:a.fieldValue-b.fieldValue};
  })}))));
}else if(args.deployment==="true"){
 const mission=missionFor(w,0),width=number("width",6,1,64);
 const opposingMission=missionFor(w,1);
 const r=evaluateDeployment([
  {name:"given",world:w,contacts:period,opponent:controller1,options:{combatSeed:seed}},
  {name:"recovery",world:w,contacts:period,opponent:recoveryController,options:{combatSeed:seed}},
  {name:"opposed coordinated",world:w,contacts:contacts(w,Math.min(period0+1,12),Math.max(1,period1-1),(seed??15)+1,session),
   opponent:deploymentController(opposingMission,"surge",width),options:{combatSeed:seed===undefined?undefined:seed+1}}
 ],mission,width,args.trajectory==="true");
 console.log("operation",JSON.stringify(mission),"event window",JSON.stringify(operationWindow(w,mission.targets)));
 for(const a of r)console.log(a.name,JSON.stringify(a.cases.map(({name,outcome:o})=>({
  case:name,protectedLossAtWindow:o.protectedLossAtWindow,cohortInflictedAtWindow:o.cohortInflictedAtWindow,
  atWindow:o.atWindow,ownLoss:o.physical.own.loss,enemyLoss:o.physical.enemy.loss,ownSpend:o.physical.own.spent,ownField:o.physical.own.field,enemyField:o.physical.enemy.field,
  protectedInfraLost:o.protectedInfraLost,declarations:o.declarations.length,laterDeclarations:o.laterDeclarations.length,invalid:o.invalid,
  timeline:args.trajectory==="true"?o.timeline:undefined
 }))));
}else if(args.inspect==="true"){
 const root=number("actor",w.nations[0].id,1,2147483647);
 if(args.retrieve==="true")console.log("candidate causal contrasts",JSON.stringify(discoverContactConsequences(w,root,{producerLimit:6,consumerLimit:6,pairLimit:6})));
 if(p0==="dispatch"||p0==="dispatch-fast"){
  const r=decideDispatch(w,w.nations.filter(n=>n.side===0).map(n=>n.id),{...groupOptions(0),repairs:p0==="dispatch-fast"?0:groupOptions(0).repairs});
  console.log("joint allocation",r.intents.map(label),r.reason,"repairs",r.repairs,"transitions",r.transitions,"unresolved",r.unresolved);
  for(const a of r.alternatives)console.log(a.changed,a.intents.map(label),JSON.stringify(a.evidence.map(({end,exercise,...e})=>({...e,exercise:exercise.slice(0,traceCount),exerciseCount:exercise.length}))));
 }else if(isS3(p0)){
  const r=decideOperation(w,root,s3Options(p0));
  console.log("operation",label(r.choice),"reason",r.reason,"mission",JSON.stringify(r.mission),"unresolved",r.unresolved,
   "attempts",r.attempts,"previews",r.previews,"external replies",r.externalReplies);
  console.log("frontier",JSON.stringify(r.frontier.map(e=>({intent:label(e.intent),evidence:e.evidence.map(p=>({hypothesis:p.hypothesis.id,
   victimProductive:p.victimProductive,victimLoss:p.victimLoss,victimExchange:p.victimExchange,hostileDamage:p.hostileDamage,
   finalHostileDamage:p.finalHostileDamage,ownLoss:p.ownLoss,enemyLoss:p.enemyLoss,rootExercise:p.rootExercise,rootPurchased:p.rootPurchased}))}))));
 }else if(p0==="contest"){
  const r=decideContest(w,root,{candidates:Math.max(2,candidates)});
  console.log("contest choice",label(r.choice),"transitions",r.transitions,"unresolved",JSON.stringify(r.unresolved));
  console.log("contest alternatives",JSON.stringify(r.evaluated.map(e=>({intent:e.intent,evidence:e.evidence.map(p=>({packet:p.packet,friendlyDamage:p.friendlyDamage,opposingUses:p.opposedUses.map(u=>({actor:u.attempted.actor,target:u.target,lane:u.lane,damage:u.damage})),oldDayBought:p.oldDayBought,postResetBought:p.postResetBought})),lostUses:e.lostUses}))));
 }else{
 const r=decideRoutine(w,root,{aim,candidates,refine:args.refine==="true"});
 console.log("current blocked attack constraints",JSON.stringify(blockedStrikes(w,root)));
 console.log("competing next-turn strikes under no-intervening-opponent hypothesis",JSON.stringify(competingNextTurnStrikes(w,root)));
 console.log("candidate",label(r.choice),"scope",JSON.stringify(r.scope),"attempts",r.transitions);
 for(const [phase,alts] of [["short",r.alternatives],["long",r.refinement?.alternatives??[]]] as const){
  if(phase==="long"&&r.refinement)console.log("common cutoff",r.refinement.cutoff,"truncated",r.refinement.truncated);
  for(const a of alts)console.log(phase,label(a.intent),JSON.stringify(a.forecasts.map(x=>({
   order:x.order,reply:x.reply,cadence:x.cadence,seed:x.seed,ownField:x.outcome.ownField,enemyField:x.outcome.enemyField,
   ownAssets:x.outcome.ownAssets,enemyAssets:x.outcome.enemyAssets,ownAircraft:x.outcome.ownAircraft,enemyAircraft:x.outcome.enemyAircraft,
   declarations:x.outcome.trace.filter(t=>t.executed&&t.intent.kind==="declare").map(t=>[t.turn,label(t.intent)]),
   attacks:x.outcome.trace.filter(t=>t.executed&&t.intent.kind==="attack").length
  }))));
 }
 }
}else if(args.search!==undefined){
 const budget=number("search",30,3,1000);
 const cases:ScenarioCase[]=[
  {name:"given",world:w,contacts:period,controllers:[controller0,controller1],options:{combatSeed:seed}},
  {name:"independent replies",world:w,contacts:period,controllers:[controller0,p1==="recover"?localController("pressure"):recoveryController],options:{combatSeed:(seed??0)+1}},
  {name:"sparse own / denser foe",world:w,contacts:contacts(w,Math.min(12,period0+2),Math.max(1,period1-1),(seed??0)+2,session),
   controllers:[controller0,controller1],options:{combatSeed:(seed??0)+2}}
 ];
 const examinationTurns=number("examine",0,0,120);
 if(examinationTurns)for(const c of cases){
  const tail={...c.world,turn:c.world.endTurn,endTurn:c.world.endTurn+examinationTurns};
  c.examination={endTurn:tail.endTurn,contacts:contacts(tail,period0,period1,(seed??0)+11,session),
   controllers:[getController(args.ex0??"field-trade"),getController(args.ex1??"recover",1)],options:c.options};
 }
 const r=searchPolicy(cases,(s,actor)=>proposeIntents(s,actor),{side:0,budget,proposalLimit:12,supportCandidates,preset:{kind:"attrition",maxExtraLoss:number("extraLoss",0,0,Number.MAX_SAFE_INTEGER),maxExtraSpend:number("extraSpend",0,0,Number.MAX_SAFE_INTEGER),maxFieldReduction:number("fieldReduction",0,0,Number.MAX_SAFE_INTEGER)}});
 console.log("complete continuations",r.continuations,"reused prefix contacts",r.prefixContactsReused,"roots",r.roots,"guarded pairs",r.pairs,"same-contact assignments",r.assignments,"consumer transfers",r.transfers,"competing producer transfers",r.crossTransfers,"changed-effect pairs",r.changedEffectPairs,"constraint-retrieved pairs",r.retrievedPairs,"support programs",r.supportPrograms,"frontier",r.frontier.length,
  "selection under specified loss/spend/field-reduction bounds",JSON.stringify({edits:r.best.edits,funding:r.best.funding}));
 for(const p of [r.baseline,r.best])console.log(p.edits.length||p.funding?"edited":"incumbent",JSON.stringify(p.cases.map(c=>({name:c.name,physical:c.outcome,executedEdits:c.applied,fallbacks:c.fallbacks,examination:c.examination?{before:c.examination.before,during:c.examination.during,events:c.examination.trace.map(e=>({turn:e.turn,actor:e.actor,intent:label(e.intent),status:e.status,success:e.resolved?.success}))}:undefined}))));
}else{
 const r=runContacts(w,period,[controller0,controller1],{combatSeed:seed});
 console.log(name,p0,p1,seed===undefined?"modal":"sampled seed "+seed,"calendar contacts",period.length);
 for(const e of r.trace.slice(0,traceCount))console.log(e.turn+":"+e.offset,label(e.intent),e.status,e.resolved?"tier "+e.resolved.success:"");
 console.log("Physical outcomes (own=side 0)",JSON.stringify(physicalOutcome(w,r.end,0)));
}
