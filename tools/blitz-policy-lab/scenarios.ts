import {zeroResources,zeroUnits,type Fighter,type Front,type Side,type World,type Resources} from "./world.ts";
import type {UnitCounts} from "./kernel.ts";
const force=(soldiers:number,tanks:number,aircraft:number,ships:number):UnitCounts=>({soldiers,tanks,aircraft,ships});
const supplies=(money=90_000_000,gasoline=30_000,munitions=35_000,steel=12_000,aluminum=12_000):Resources=>({money,gasoline,munitions,steel,aluminum});
function fighter(id:number,side:Side,units:UnitCounts,overrides:Partial<Fighter>={}):Fighter{
 return {id,side,units,stocks:supplies(),cityInfra:Array(20).fill(1800),baseScore:2000,desired:{...units},
  dailyCap:force(60_000,1500,300,20),boughtToday:zeroUnits(),reserve:supplies(40_000_000,12_000,14_000,5000,5000),
  loss:zeroUnits(),spent:zeroResources(),bankNet:zeroResources(),wins:0,defeats:0,...overrides};
}
function front(id:number,a:number,b:number,overrides:Partial<Front>={}):Front{
 return {id,a,b,type:"ORDINARY",aMaps:6,bMaps:6,aResistance:72,bResistance:70,
  air:null,ground:null,blockade:null,aFortified:false,bFortified:false,expires:59,status:"active",...overrides};
}
function world(nations:Fighter[],fronts:Front[],turns:number,start=23):World{
 return {turn:start,endTurn:start+turns,next:0,passed:false,prices:{money:1,gasoline:3400,munitions:2500,steel:3700,aluminum:3100},nations,fronts};
}
function campaign(w:World,immediateReplacement=true):World{return {...w,campaign:{declarations:true,immediateReplacement}}}
export const scenarios=["supplied","starved","starved-no-bank","starved-second-blocker","shared-air-control","shared-no-control","active-threat","inactive-threat","reset-near","reset-far","hold-rebuild","hold-covered","finish-release","finish-open-slot","mutual-finish-threat","coordinated-immediate","coordinated-boundary","declare-window"] as const;
export type Scenario=typeof scenarios[number];
export function fixture(name:Scenario,turns=4):World{
 const a=force(80_000,3500,1100,80),b=force(65_000,2000,700,20);
 switch(name){
 case "supplied":case "starved":case "starved-no-bank":case "starved-second-blocker":{
  const hungry=name!=="supplied";
  const actor=fighter(1,0,a,hungry?{stocks:supplies(1_200_000,180,280,12,10),...(name==="starved-no-bank"?{reserve:undefined}:{})}:{});
  const enemy=fighter(2,1,b);
  const fs=[front(1,1,2,{blockade:2})],ns=[actor,enemy];
  if(name==="starved-second-blocker"){
   ns.push(fighter(3,1,force(35_000,1000,400,30)));
   fs.push(front(2,1,3,{blockade:3,aMaps:0,bMaps:0}));
  }
  return world(ns,fs,turns);
 }
 case "shared-air-control":case "shared-no-control":{
  const a=fighter(1,0,force(70_000,2400,1400,30)),ally=fighter(2,0,force(120_000,6000,150,25));
  const foe=fighter(3,1,force(90_000,4000,800,30));
  return world([a,ally,foe],[front(1,1,3,{aMaps:8,bMaps:7}),front(2,3,2,{aMaps:7,bMaps:6,air:name==="shared-air-control"?3:null})],turns);
 }
 case "active-threat":case "inactive-threat":{
  const a=fighter(1,0,force(85_000,3300,1000,45));
  const threat=fighter(2,1,force(85_000,3400,950,45),name==="inactive-threat"?{inactiveTurns:Array.from({length:turns},(_,i)=>23+i)}:{});
  return world([a,threat,fighter(3,1,force(28_000,300,300,10))],[front(1,1,2,{aMaps:8,bMaps:8}),front(2,1,3,{aMaps:8,bMaps:8})],turns);
 }
 case "hold-rebuild":case "hold-covered":{
  // Low resistance does not make the war a goal. The defeated nation could
  // get a long protected rebuild, but holding it also means allowing attacks.
  const actor=fighter(1,0,force(85_000,3500,1100,35));
  const foe=fighter(2,1,force(10_000,400,100,3),
   {desired:force(85_000,3500,1000,35),boughtToday:force(60_000,1500,300,20),stocks:supplies()});
  const ns=[actor,foe],fs=[front(1,1,2,{aMaps:9,bMaps:4,bResistance:9,ground:1,air:1})];
  if(name==="hold-covered"){
   const ally=fighter(3,0,force(55_000,2300,700,15));
   ns.push(ally);
   fs.push(front(2,3,2,{aMaps:8,bMaps:7,bResistance:84,expires:55}));
  }
  return campaign(world(ns,fs,turns));
 }
 case "finish-release":case "finish-open-slot":{
  // Same matchup and available peer. Four explicitly occupied outside offensive
  // slots in one fixture; no invented forces/strength for those external wars.
  const actor=fighter(1,0,force(80_000,3300,1050,30),name==="finish-release"?{outsideOff:4,outsideWars:true}:{});
  const ally=fighter(2,0,force(40_000,1400,360,20));
  const weak=fighter(3,1,force(10_000,350,110,3),{desired:force(60_000,2000,800,20)});
  const peer=fighter(4,1,force(90_000,3900,1000,30));
  return campaign(world([actor,ally,weak,peer],[front(1,1,3,{aMaps:7,bMaps:4,bResistance:8,air:1}),
   front(2,4,2,{aMaps:9,bMaps:5,air:4,aResistance:85,bResistance:40})],turns));
 }
 case "mutual-finish-threat":{
  const actor=fighter(1,0,force(50_000,1900,700,14));
  const foe=fighter(2,1,force(80_000,4500,950,45));
  const ally=fighter(3,0,force(110_000,6000,150,15));
  return campaign(world([actor,foe,ally],[front(1,1,2,{aMaps:8,bMaps:12,aResistance:28,bResistance:8}),
   front(2,3,2,{aMaps:9,bMaps:6})],turns));
 }
 case "coordinated-immediate":case "coordinated-boundary":{
  const a=fighter(1,0,force(60_000,2000,1250,25));
  const ally=fighter(2,0,force(135_000,6500,100,25));
  const foe=fighter(3,1,force(90_000,4000,850,40));
  return campaign(world([a,ally,foe],[front(1,1,3,{aMaps:9,bMaps:9}),
   front(2,3,2,{aMaps:9,bMaps:9,air:3})],turns),name==="coordinated-immediate");
 }
 case "declare-window":{
  const a=fighter(1,0,force(80_000,3500,1000,40));
  const foe=fighter(2,1,force(40_000,1500,450,10),{beigeUntil:24});
  const second=fighter(3,1,force(70_000,3200,900,40),{baseScore:1500});
  return campaign(world([a,foe,second],[],turns));
 }
 case "reset-near":case "reset-far":{
  const a=fighter(1,0,force(80_000,3500,950,80));
  const target=fighter(2,1,force(65_000,2000,650,20),{desired:force(85_000,3500,1100,30),boughtToday:force(60_000,1500,300,20)});
  return world([a,target],[front(1,1,2,{aMaps:8,bMaps:8})],turns,name==="reset-near"?23:17);
 }
 }
}

