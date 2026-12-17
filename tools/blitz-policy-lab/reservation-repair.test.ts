import test from "node:test";
import assert from "node:assert/strict";
import {fixture} from "./scenarios.ts";
import {declarationIndex,nation,type World,type Front} from "./world.ts";
import {runContacts,type Contact,type Controller} from "./contact-scheduler.ts";
import {repairReservations,repairedOpeningController,type Reservation} from "./reservation-repair.ts";

const opening:Reservation[]=[[1,6],[1,7],[2,10],[3,10],[4,8],[5,9]].map(([actor,target])=>({actor,target,type:"ORDINARY"}));
const permitted=[[6,7,8,9],[6,10],[7,10],[8,10],[9,10]];
function world():World{
 const w=fixture("declare-window",1),template=structuredClone(nation(w,1));w.nations=[];w.fronts=[];
 w.campaign={declarations:true,immediateReplacement:false,autoPurchase:false};
 for(const [i,total] of [1000,1100,1200,1300,1400,1000,1100,1300,1500,2000].entries()){
  const id=i+1,n=structuredClone(template);n.id=id;n.side=id<=5?0:1;n.cityInfra=Array(10).fill(1000);
  n.units={soldiers:20000,tanks:0,aircraft:40,ships:0};n.desired={...n.units};n.baseScore=total-270;
  n.beigeUntil=0;n.outsideDef=id===1||id===10?1:id>=6?2:0;n.outsideOff=id===1?3:id<=5?4:0;n.reserve=undefined;w.nations.push(n);
 }
 let id=100;
 for(let a=1;a<=5;a++)for(let b=6;b<=10;b++)if(!permitted[a-1].includes(b)){
  const f:Front={id:id++,a,b,type:"ORDINARY",aMaps:0,bMaps:0,aResistance:100,bResistance:100,air:null,ground:null,blockade:null,aFortified:false,bFortified:false,
   expires:22,status:"expired",endedAt:22};
  w.fronts.push(f);
 }
 return w;
}
const red:Controller=(_w,ids)=>ids.map(actor=>({kind:"declare",actor,target:1,type:"ORDINARY"}));
const fixed:Controller=(_w,ids,ctx)=>ids.flatMap(actor=>{
 const r=opening.filter(r=>r.actor===actor)[actor===1&&ctx.offset===2?1:0];
 return r?[{kind:"declare" as const,...r}]:[];
});
function calendar(reds:number[],second=true):Contact[]{
 return [...reds.map((actor,initiative)=>({actor,initiative,turn:23,offset:0})),
  ...[1,2,3,4,5].map((actor,initiative)=>({actor,initiative,turn:23,offset:1})),
  ...(second?[{actor:1,initiative:0,turn:23,offset:2}]:[])];
}
test("one observed repair resolves both preempted reservations and shared H capacity",()=>{
 const w=world();assert.deepEqual([1,2,3,4,5].map(a=>declarationIndex(w).targets(a).map(n=>n.id)),permitted);
 const c=calendar([6,7]),before=runContacts(w,c,[fixed,red]);assert.equal(before.trace.filter(e=>e.actor<=5&&e.status==="executed").length,4);
 for(const arrivals of [[],[6],[7],[6,7]]){
  const r=runContacts(w,calendar(arrivals),[repairedOpeningController(w,opening),red]);
  const own=r.trace.filter(e=>e.actor<=5);
  assert.equal(own.length,6);assert.ok(own.every(e=>e.status==="executed"));
  if(arrivals.length===2){
   const pairs=own.map(e=>e.intent.kind==="declare"?[e.intent.actor,e.intent.target]:[]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   assert.deepEqual(pairs,[[1,8],[1,9],[2,6],[3,7],[4,10],[5,10]]);
   console.log("observed two-chain repair",JSON.stringify(pairs));
  }
 }
 const absent=runContacts(w,calendar([6,7],false),[repairedOpeningController(w,opening),red]);
 assert.equal(absent.trace.filter(e=>e.actor<=5&&e.status==="executed").length,5,"no extra contact for vacant reservation");
 const zero=repairReservations(w,opening,0);assert.ok(zero.truncated&&zero.unfilled.length===5&&zero.reservations.length===0);
});
