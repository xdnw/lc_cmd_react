/** Node 22+/strip-types: node run-operations.ts [--follower=strong] [--all] */
import {compareOperations, dominates, pressAlly, propose, protectMission, rangeFixture, rangeLossFixture, respondLocally, type Follower} from "./campaign-operations.ts";
import {isDeclaration, moves, nation, score} from "./world.ts";
const args=process.argv.slice(2);
const one=args.find(a=>a.startsWith("--follower="))?.split("=")[1];
const followers: Follower[]=["strong","weak","late","inactive"];
if(one&&!followers.includes(one as Follower))throw Error("Unknown follower");
const price=(x:number)=>(x/1e6).toFixed(2)+"m";
const responses=[{name:"press",strategy:pressAlly(protectMission)},{name:"local",strategy:respondLocally}];
for(const follower of one?[one as Follower]:followers){
 const lost=args.includes("--lost"),w=lost?rangeLossFixture(follower):rangeFixture(follower),p=propose(w,protectMission);
 const root=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_INFRA")!;
 const control=moves(w,0).find(m=>m.actor===1&&m.action.kind==="AIRSTRIKE_MONEY")!;
 const proposals=args.includes("--all")?p:p.filter(x=>lost?
  x.name.startsWith("preserve:AIRSTRIKE_MONEY:3")||x.name==="loss:AIRSTRIKE_INFRA"||x.name==="direct:1:AIRSTRIKE_MONEY":
  x.name.startsWith("linked:AIRSTRIKE_INFRA:3")||x.name==="direct:1:AIRSTRIKE_MONEY"||x.name==="ablation:linked:AIRSTRIKE_INFRA:3");
 console.log("\n",follower,"turn",w.turn+"→"+w.endTurn,"threat initial score",score(nation(w,4)).toFixed(2),lost?"follower lower bound":"follower upper bound",(score(nation(w,3))*(lost?.75:2.5)).toFixed(2),
  "infra/money damage",root.outcome.infraDestroyed+"/"+control.outcome.infraDestroyed);
 const runs=compareOperations(w,protectMission,responses,proposals);
 for(let i=0;i<responses.length;i++){
  console.log(" ",responses[i].name,"(material damage/own casualties/own net assets; * nondominated under this response among these proposals)");
  for(const r of runs){
   const a=r.results[i],o=a.outcome;
   const nondominated=!runs.some(b=>b!==r&&dominates(b.results[i].outcome,o));
   const d=a.trace.find(e=>e.decision&&isDeclaration(e.decision)&&e.decision.actor===3&&e.decision.target===4);
   const attacks=a.trace.filter(e=>e.decision&&!isDeclaration(e.decision)&&e.decision.actor===3&&e.decision.target===4);
   console.log(nondominated?"  *":"   ",r.operation.name,"declare",d?.turn??"-",d?.source??"-",
    "attack",attacks.length,"ally",price(o.allyMaterialDamage),"own",price(o.ownCasualtyCost),price(o.ownNetAssetChange),
    "threat tanks",o.threatForce.tanks);
  }
 }
}
