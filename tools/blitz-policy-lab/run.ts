import {fixture,scenarios,type Scenario} from "./scenarios.ts";
import {choose,type Policy,type Goal} from "./policy.ts";
import {apply,isDeclaration,sideMetrics,slots,score,type Decision} from "./world.ts";
const args=Object.fromEntries(process.argv.slice(2).map(x=>x.replace(/^--/,"").split("=")));
const policy0=(args.p0??"lookahead") as Policy,policy1=(args.p1??"exchange") as Policy;
const goal=(args.goal??"military") as Goal,goal0=(args.g0??goal) as Goal,goal1=(args.g1??goal) as Goal,depth=Number(args.depth??3),width=Number(args.width??5),turns=Number(args.turns??4),window=Number(args.window??2);
const names=args.scenario?[args.scenario as Scenario]:scenarios;
const policies:Policy[]=["legacy","exchange","pressure","reference","lookahead"];
const selectable:Policy[]=[...policies,"hold"],holdWar=args.holdWar===undefined?undefined:Number(args.holdWar);
if(!selectable.includes(policy0)||!selectable.includes(policy1))throw Error("Unknown policy (legacy/exchange/pressure/reference/lookahead/hold)");
if((policy0==="hold"||policy1==="hold")&&(!Number.isInteger(holdWar)||holdWar!<1))throw Error("Hold diagnostic requires --holdWar=WAR_ID");
if(![goal,goal0,goal1].every(g=>["military","net"].includes(g))||!Number.isInteger(depth)||depth<1||depth>8||!Number.isInteger(width)||width<2||width>12||!Number.isInteger(turns)||turns<1||turns>36||!Number.isInteger(window)||window<1||window>36)throw Error("Invalid goal/depth/width/turns/window");
const money=(n:number)=>Math.round(n/1000)+"k";
function describe(m:Decision|null){
 if(!m)return "pass";
 if(isDeclaration(m))return m.actor+"→"+m.target+" DECLARE "+m.type;
 const r=m.outcome,loss=(x:typeof r.actorLosses)=>[x.soldiers,x.tanks,x.aircraft,x.ships].join("/");
 return [m.actor+"→"+m.target,m.action.kind+(m.action.groundForce?" "+m.action.groundForce:""),
   "MAP "+r.mapCost,"own/enemy S/T/A/N "+loss(r.actorLosses)+" | "+loss(r.targetLosses),
   "fuel/ammo "+r.consumption.gasoline.toFixed(0)+"/"+r.consumption.munitions.toFixed(0),
   "res -"+r.targetResistanceLost,JSON.stringify(r.controlDelta)].join(" ");
}
for(const name of names){
 if(!scenarios.includes(name))throw Error("Unknown scenario "+name);
 let w=fixture(name,turns);const before=[sideMetrics(w,0),sideMetrics(w,1)];
 console.log("\n"+name+" | "+policy0+" vs "+policy1+" | "+goal0+" / "+goal1);
 const compare=args.inspect==="true"?policies:[policy0];
 for(const policy of compare){
  const root=choose(w,policy,goal0,depth,width,window,holdWar);
  console.log(" ",policy,root.nodes?"("+root.nodes+" nodes)":"",money(root.score),describe(root.move));
  if(policy===policy0)for(const a of root.alternatives?.slice(0,4)??[])console.log("    ",money(a.score),a.replyRange?"responses "+a.replyRange.map(money).join("…"):"",describe(a.move),a.worst?JSON.stringify(a.worst):"");
 }
 if(args.inspect==="true")continue;
 let step=0,trace:string[]=[];
 while(w.turn<w.endTurn){
  if(++step>800)throw Error("Non-progress");
  const side=w.next, selected=choose(w,side===0?policy0:policy1,side===0?goal0:goal1,depth,width,window,holdWar).move;
  trace.push(w.turn+":"+side+" "+describe(selected));
  w=apply(w,selected);
 }
 for(const line of trace.slice(0,Number(args.trace??8)))console.log(line);
 for(const side of [0,1] as const){
  const m=sideMetrics(w,side),b=before[side];
  console.log(" side",side,"net Δ",money(m.assets-b.assets),"field Δ",money(m.military-b.military),
   "planes",m.units.aircraft,"casualty cost",money(m.casualtyValue),"wins",m.wins,"gas/ammo",Math.round(m.gas)+"/"+Math.round(m.mun));
 }
 for(const f of w.fronts)console.log(" war",f.id,f.a+"→"+f.b,f.status,"air/ground/blockade",f.air,f.ground,f.blockade,"res",f.aResistance,f.bResistance);
 if(w.campaign)for(const n of w.nations)console.log(" nation",n.id,"score",score(n).toFixed(1),"slots",slots(w,n.id),"beige",Math.max(0,(n.beigeUntil??0)-w.turn),"planes",n.units.aircraft,"buys",n.boughtToday.aircraft);
}

