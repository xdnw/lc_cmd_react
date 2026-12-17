/** Gateway 06 numeric challenge fixtures, not gameplay-calibration data.
 * Fixture-created national capacities/allowances are the workshop's inputs;
 * no pretend underlying build/project provenance. */
import {fixture} from "./scenarios.ts";
import {zeroUnits,type Fighter,type Front,type Side,type World} from "./world.ts";
import {type UnitCounts} from "./kernel.ts";
const force=(soldiers:number,tanks:number,aircraft:number,ships:number):UnitCounts=>({soldiers,tanks,aircraft,ships});
function fighter(id:number,side:Side,counts:UnitCounts):Fighter{
 const template=fixture("shared-no-control",6).nations[0];
 return {...template,id,side,units:{...counts},desired:{...counts},dailyCap:zeroUnits(),boughtToday:zeroUnits(),reserve:undefined,
  stocks:{money:100_000_000,gasoline:50_000,munitions:50_000,steel:5_000,aluminum:5_000},cityInfra:Array(24).fill(1800)};
}
function war(id:number,a:number,b:number,aMaps:number,bMaps:number):Front{
 return {id,a,b,aMaps,bMaps,type:"ORDINARY",aResistance:100,bResistance:100,
  air:null,ground:null,blockade:null,aFortified:false,bFortified:false,expires:200,status:"active"};
}
export function distributionFixture(variant:"peers"|"weak"|"mirrored"|"even"):World{
 const w=fixture("shared-no-control",6);w.turn=25;w.endTurn=30;
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const equal=variant==="even";
 w.nations=[
  fighter(1,0,force(96_000,3600,1080,32)),fighter(2,0,force(130_000,6000,850,24)),fighter(3,0,force(55_000,1600,1350,16)),
  fighter(4,1,equal?force(68_000,2400,600,20):force(100_000,3800,1020,32)),
  fighter(5,1,equal?force(68_000,2400,600,20):force(100_000,3800,1020,32)),
  fighter(6,1,equal?force(68_000,2400,600,20):force(36_000,1000,180,8)),
  fighter(7,1,equal?force(68_000,2400,600,20):force(36_000,1000,180,8))];
 const [u,v]=variant==="weak"?[6,7]:variant==="mirrored"?[5,4]:[4,5];
 w.fronts=[];for(const d of [4,5,6,7])for(const a of [1,2,3]){
  const aMaps=a===1?4:a===2?6:d===v?4:0,bMaps=a===2&&(d===u||d===v)?4:0;
  w.fronts.push(war(100*a+d,a,d,aMaps,bMaps));
 }
 return w;
}
export function deadlineFixture():World{
 const w=fixture("shared-no-control",7);w.turn=22;w.endTurn=29;
 w.campaign={declarations:false,immediateReplacement:false,autoPurchase:false};
 const a=fighter(1,0,force(84_000,3200,720,28)),b=fighter(2,0,force(105_000,4500,780,28)),e=fighter(3,1,force(90_000,3500,840,28));
 for(const n of [a,b,e]){
  n.capacity={...n.units,aircraft:1200};n.desired={...n.units,aircraft:n.id===3?960:1200};
  n.dailyCap.aircraft=240;n.boughtToday.aircraft=n.id===1?0:240;
 }
 w.nations=[a,b,e];w.fronts=[war(103,1,3,8,0),war(302,3,2,4,4)];return w;
}
