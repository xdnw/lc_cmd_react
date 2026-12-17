/** Direct transferred-consumer workshop. The local comparator does not know
 * these schedules. Each fixed continuation is applied through the normal
 * contact engine to every root, including wait. This illustrates reachable
 * consequences, not relative win rate or human strategic validity. */
import {distributionFixture,deadlineFixture} from "./contest-fixtures.ts";
import {decideContest,recoveryReply} from "./contest-policy.ts";
import {decideRoutine,localReply} from "./routine-policy.ts";
import {runContacts,type Contact,type Controller,type Intent} from "./contact-scheduler.ts";
import {buyable,nation,type World} from "./world.ts";
import type {Action} from "./kernel.ts";
const attack=(actor:number,war:number,action:Action["kind"]):Intent=>({kind:"attack",actor,war,action:action==="GROUND"?{kind:action,groundForce:"FULL"}:{kind:action}});
const label=(i:Intent)=>i.kind==="attack"?i.war+":"+i.action.kind:i.kind==="buy"?i.quantity+" "+i.unit:i.kind;
const wait:Intent={kind:"wait",actor:1};
const unique=(xs:Intent[])=>xs.filter((x,i)=>xs.findIndex(y=>JSON.stringify(y)===JSON.stringify(x))===i);
const seedArg=process.argv.find(a=>a.startsWith("--seed="))?.split("=")[1];
const combatSeed=seedArg===undefined?undefined:Number(seedArg);
if(combatSeed!==undefined&&!Number.isSafeInteger(combatSeed))throw Error("Invalid seed");
const which=process.argv.find(a=>a.startsWith("--case="))?.split("=")[1]??"peers";
function contact(turn:number,actor:number,initiative=0):Contact{return {turn,offset:0,actor,initiative};}
function choice(w:World){
 const s2=decideContest(w,1),r1=decideRoutine(w,1);
 console.log("root choices",{contest:label(s2.choice),routine:label(r1.choice),standing:label(s2.standing),incomparable:s2.unresolved,packetAttempts:s2.transitions,pastRoutineAttempts:r1.transitions});
 return {s2,r1};
}
if(which==="deadline"){
 const w=deadlineFixture(),{s2,r1}=choice(w);
 const roots=unique([wait,attack(1,103,"AIRSTRIKE_AIRCRAFT"),{kind:"buy",actor:1,unit:"aircraft",quantity:240},s2.choice,r1.choice]);
 function refill(w:World,actor:number):Intent{
  const n=nation(w,actor),quantity=buyable(n,"aircraft",w);
  return quantity>0?{kind:"buy",actor,unit:"aircraft",quantity}:attack(actor,103,"AIRSTRIKE_AIRCRAFT");
 }
 for(const root of roots)for(const arrival of ["repeat","no-repeat","enemy-first"] as const){
  const clock=[contact(22,1)];
  if(arrival==="repeat")clock.push(contact(23,1));
  if(arrival==="enemy-first")clock.push(contact(23,3));
  clock.push(contact(24,3),contact(25,1),contact(26,3),contact(27,2),contact(28,1));
  const ours:Controller=(obs,ready,c)=>ready.map(actor=>actor===2?attack(2,302,"AIRSTRIKE_AIRCRAFT"):
   c.turn===22?root:c.turn===23||c.turn===25?refill(obs,actor):attack(1,103,"AIRSTRIKE_AIRCRAFT"));
  const foes:Controller=(obs,ready,c)=>ready.map(actor=>c.turn===24?recoveryReply(obs,actor):attack(3,302,"AIRSTRIKE_AIRCRAFT"));
  const r=runContacts(w,clock,[ours,foes],{combatSeed});
  console.log(label(root),arrival,JSON.stringify({planes:r.end.nations.map(n=>[n.id,n.units.aircraft,n.loss.aircraft]),ownAluminum:nation(r.end,1).stocks.aluminum,
   orders:r.trace.map(t=>[t.turn,t.actor,label(t.intent),t.status,t.resolved?.targetLosses.aircraft])}));
 }
}else{
 if(which!=="peers"&&which!=="weak"&&which!=="mirrored"&&which!=="even")throw Error("Unknown case");
 const w=distributionFixture(which),{s2,r1}=choice(w),[u,v]=which==="weak"?[6,7]:which==="mirrored"?[5,4]:[4,5];
 const roots=unique([wait,attack(1,104,"AIRSTRIKE_AIRCRAFT"),attack(1,105,"AIRSTRIKE_AIRCRAFT"),attack(1,106,"AIRSTRIKE_AIRCRAFT"),s2.choice,r1.choice]);
 for(const root of roots)for(const follow of [4,5,6,"trade"] as const)for(const reverse of [false,true]){
  const clock=[contact(25,1),contact(26,3),contact(27,u,reverse?1:0),contact(27,v,reverse?0:1),contact(28,2),contact(29,1)];
  const ours:Controller=(obs,ready,c)=>ready.map(actor=>actor===3?attack(3,300+v,"AIRSTRIKE_AIRCRAFT"):
   actor===2?attack(2,200+u,"GROUND"):c.turn===25?root:follow==="trade"?localReply(obs,actor,"field-trade"):attack(1,100+follow,"AIRSTRIKE_AIRCRAFT"));
  const foes:Controller=(_obs,ready)=>ready.map(actor=>attack(actor,200+actor,"AIRSTRIKE_TANK"));
  const r=runContacts(w,clock,[ours,foes],{combatSeed}),ally=nation(r.end,2);
  console.log(label(root),"follow",follow,reverse?"reverse":"forward",JSON.stringify({
    allyTankLoss:ally.loss.tanks,allyOwnTankLossInGround:r.trace.find(t=>t.actor===2)?.resolved?.actorLosses.tanks,
    groundEnemyTankLoss:r.trace.find(t=>t.actor===2)?.resolved?.targetLosses.tanks,
    planes:r.end.nations.map(n=>[n.id,n.units.aircraft]),last:r.trace.at(-1)?.status,
    exerciseDamage:r.trace.at(-1)?.resolved?.targetLosses}));
 }
}
