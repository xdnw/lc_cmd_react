/** Independent old-rule, exchange, and bounded adversarial tactical policies. */
import { apply, decisions, declarations, forceValue, front, isDeclaration, moves, nation, opposite, sideMetrics, stocksValue, view, type Decision, type Move, type Side, type World } from "./world.ts";

export type Goal = "military" | "net";
export type Policy = "legacy" | "exchange" | "pressure" | "reference" | "lookahead" | "hold";
type ResponseOutcome={reply:string; ownFieldDelta:number; enemyFieldDelta:number; ownAssetsDelta:number; enemyAssetsDelta:number; ownPlanes:number; enemyPlanes:number; activeWars:number; endedWars:number};
export interface Choice {move:Decision|null; score:number; alternatives?:{move:Decision|null; score:number; replyRange?:[number,number]; worst?:ResponseOutcome}[]; nodes?:number}

/** Converted replacement/resource costs are fixture inputs, not live market data. */
export function exchange(w:World,m:Move,goal:Goal="military"){
 const r=m.outcome,p=w.prices;
 const enemy=forceValue(r.targetLosses,p),own=forceValue(r.actorLosses,p),used=stocksValue(r.consumption,p);
 const liquid=2*r.loot+r.moneyDestroyed-used;
 // Direct exchange is for branch ordering/baseline, not final campaign utility.
 return (enemy-own)*(goal==="military"?1.5:1)+liquid*(goal==="military"?.35:1);
}
function legacyPriority(w:World,m:Move){
 const a=nation(w,m.actor),d=nation(w,m.target),s=view(front(w,m.war),a.id),r=m.outcome,k=m.action.kind;
 const finish=r.targetResistanceLost>=s.targetResistance;
 const threatened=s.actorResistance<=25;
 const suppressed=d.units.aircraft<=a.units.aircraft/10&&d.units.tanks<=a.units.tanks/10
   &&d.units.soldiers<=a.units.soldiers/10&&d.units.ships<=a.units.ships/10;
 const contain=s.type!=="RAID"&&!threatened&&front(w,m.war).expires-w.turn>6&&s.targetResistance<=35
   &&(s.airControl==="actor"||s.groundControl==="actor"||s.blockade==="actor")&&suppressed;
 if(threatened&&finish)return 6;
 if(s.blockade==="target"&&r.controlDelta.blockade!==undefined&&r.controlDelta.blockade!=="target")return 5;
 if(contain&&finish)return 0;
 if(k==="GROUND"&&r.controlDelta.groundControl==="actor"&&s.groundControl!=="actor"
    &&(s.groundControl==="target"||(a.units.tanks>0&&d.units.aircraft>0)))return 4;
 if(k==="AIRSTRIKE_AIRCRAFT"&&r.targetLosses.aircraft>0&&
    (r.targetLosses.aircraft>=r.actorLosses.aircraft||r.controlDelta.airControl==="actor"&&s.airControl!=="actor"))return 3;
 if(contain)return 0;
 if(exchange(w,m,"net")>0&&["GROUND","AIRSTRIKE_TANK","AIRSTRIKE_SOLDIER","AIRSTRIKE_SHIP","AIRSTRIKE_AIRCRAFT"].includes(k))return 2;
 return exchange(w,m,"net")>0?1:0;
}
export function greedy(w:World,side:Side,policy:"legacy"|"exchange",goal:Goal,holdWar?:number):Choice{
 let best:Decision|null=null,bestPriority=0,bestScore=0;
 for(const m of moves(w,side)){
  // Explicit diagnostic intervention, not a general rule or reward for low resistance.
  if(m.war===holdWar&&m.outcome.targetResistanceLost>=view(front(w,m.war),m.actor).targetResistance)continue;
  const score=(policy==="legacy"?exchange(w,m,"net"):value(apply(w,m),side,goal)-value(w,side,goal))/m.outcome.mapCost;
  const priority=policy==="legacy"?legacyPriority(w,m):score>0?1:0;
  if(priority>0&&(priority>bestPriority||priority===bestPriority&&score>bestScore)){
   best=m;bestPriority=priority;bestScore=score;
  }
 }
 for(const d of declarations(w,side)){
  const score=declarationEstimate(w,apply(w,d),side,goal)/6;
  if(score>0&&bestPriority<=1&&score>bestScore){best=d;bestPriority=1;bestScore=score}
 }
 return {move:best,score:bestScore};
}

/** State value: readiness and net replacement/stock balance are distinct.
 *  Search reevaluates actual state transitions instead of fixed flag rewards. */
export function value(w:World,side:Side,goal:Goal){
 const own=sideMetrics(w,side),enemy=sideMetrics(w,opposite(side));
 const military=own.military-enemy.military;
 const assets=own.assets-enemy.assets;
 return goal==="military"?military+.25*assets:assets+.25*military;
}
type Branch={move:Decision|null;world:World;score:number};
function direct(w:World,side:Side,goal:Goal,onlyWar?:number):Branch{
 const state=w.next===side?w:{...w,next:side},base=value(state,side,goal);
 let best:Branch={move:null,world:state,score:0},bestRate=0;
 for(const m of moves(state,side)){
  if(onlyWar!==undefined&&m.war!==onlyWar)continue;
  const after=apply(state,m),score=value(after,side,goal)-base,rate=score/m.outcome.mapCost;
  if(rate>bestRate){best={move:m,world:after,score};bestRate=rate}
 }
 return best;
}
/** A declaration is an opportunity to fight, not a positive score by itself.
 * Inspect a legal initial exchange in the new war and the opponent's response.
 * This only orders candidates (and permits ordinary greedy opponents to declare). */
function declarationEstimate(w:World,after:World,side:Side,goal:Goal){
 const id=after.fronts[after.fronts.length-1].id;
 const reply=direct(after,opposite(side),goal,id).world;
 const exploit=direct(reply,side,goal,id).world;
 return value(exploit,side,goal)-value(w,side,goal);
}
function candidateBranches(w:World,goal:Goal,width:number):Branch[]{
 const side=w.next,base=value(w,side,goal);
 const all=decisions(w,side).map(move=>{
  const next=apply(w,move);
  const score=isDeclaration(move)?declarationEstimate(w,next,side,goal):value(next,side,goal)-base;
  return {move,world:next,score};
 });
 all.sort((a,b)=>b.score-a.score);
 const picked:Branch[]=[];
 const add=(b:Branch|undefined)=>{if(b&&!picked.includes(b)&&picked.length<width)picked.push(b)};
 // Preserve distinct actors/targets, endings and tactical changes as hypotheses,
 // not rewards. The actual continuation decides their value.
 add(all[0]);add(all.find(b=>b.move.actor!==all[0]?.move.actor||b.move.target!==all[0]?.move.target));
 const changing=all.filter(b=>!isDeclaration(b.move)&&(Object.keys(b.move.outcome.controlDelta).length>0||front(b.world,b.move.war).status==="won"));
 const firstChange=changing[0];
 add(firstChange);add(all.find(b=>isDeclaration(b.move)));
 if(firstChange)add(changing.find(b=>b.move.actor!==firstChange.move.actor||(!isDeclaration(b.move)&&!isDeclaration(firstChange.move)&&b.move.action.kind!==firstChange.move.action.kind)));
 add(all.find(b=>!isDeclaration(b.move)&&b.move.action.kind==="FORTIFY"));
 for(const b of all)add(b);
 picked.push({move:null,world:apply(w,null),score:0});
 return picked;
}
function allBranches(w:World):Branch[]{
 return [...decisions(w,w.next),null].map(move=>({move,world:apply(w,move),score:0}));
}
function directTurn(w:World,goal:Goal){
 return apply(w,greedy(w,w.next,"exchange",goal).move);
}
function settleWith(w:World,end:number,goal:Goal,own:Side,ownPolicy:"exchange"|"pressure",enemyPolicy:"exchange"|"pressure",enemyGoal:Goal=goal){
 let state=w,steps=0;
 while(state.turn<end&&state.turn<state.endTurn){
  if(++steps>4000)throw Error("Rollout did not progress");
  const policy=state.next===own?ownPolicy:enemyPolicy;
  // Actual MAP per war, stocks and slots constrain repeated actions by one army.
  const activeGoal=state.next===own?goal:enemyGoal;
  state=policy==="pressure"?apply(state,pressure(state,state.next,activeGoal,5).move):directTurn(state,activeGoal);
 }
 return state;
}
/** Hand-authored reaction rule. Test a concrete action against a profitable
 * opposing reply, then a feasible exploitation; settle on the same calendar
 * boundary using actual legal remaining actions. No fixed flag priorities. */
export function pressure(w:World,side:Side,goal:Goal,width=Infinity):Choice{
 const base=value(w,side,goal),branches=Number.isFinite(width)?candidateBranches(w,goal,width):allBranches(w);
 const options=branches.map(b=>{
  const s=settleWith(b.world,w.turn+1,goal,side,"exchange","exchange");
  return {move:b.move,score:value(s,side,goal)-base};
 });
 options.sort((a,b)=>b.score-a.score||(a.move===null?-1:b.move===null?1:0));
 return {...options[0],alternatives:options};
}

/** Reference strategy: concrete competing plans over common calendar windows.
 * The hand reaction rule supplies adaptive exploitation/response. Inspect each
 * root against multiple response behaviors and a different opposing objective;
 * report the actual outcome of the worst modeled response, not certainty. */
export function reference(w:World,side:Side,goal:Goal,window=2):Choice{
 const base=value(w,side,goal),end=Math.min(w.endTurn,w.turn+window);
 const alternatives=allBranches(w).map(b=>{
  const ordinary=settleWith(b.world,end,goal,side,"pressure","exchange");
  const reacting=settleWith(b.world,end,goal,side,"pressure","pressure");
  const competing=settleWith(b.world,end,goal,side,"pressure","exchange",goal==="military"?"net":"military");
  const replies=[{name:"exchange",state:ordinary},{name:"reaction",state:reacting},{name:"different goal",state:competing}]
   .map(r=>({...r,score:value(r.state,side,goal)-base})).sort((x,y)=>x.score-y.score);
  const worst=replies[0],own=sideMetrics(worst.state,side),enemy=sideMetrics(worst.state,opposite(side)),
   ownStart=sideMetrics(w,side),enemyStart=sideMetrics(w,opposite(side));
  return {move:b.move,score:worst.score,replyRange:[worst.score,replies[replies.length-1].score] as [number,number],
   worst:{reply:worst.name,ownFieldDelta:own.military-ownStart.military,enemyFieldDelta:enemy.military-enemyStart.military,
    ownAssetsDelta:own.assets-ownStart.assets,enemyAssetsDelta:enemy.assets-enemyStart.assets,
    ownPlanes:own.units.aircraft,enemyPlanes:enemy.units.aircraft,
    activeWars:worst.state.fronts.filter(f=>f.status==="active").length,
    endedWars:worst.state.fronts.filter(f=>f.status!=="active").length-w.fronts.filter(f=>f.status!=="active").length}};
 });
 alternatives.sort((a,b)=>b.score-a.score||(a.move===null?-1:b.move===null?1:0));
 return {...alternatives[0],alternatives};
}

/** Adversarial branching for this turn. The cutoff rolls out an actual legal
 * policy to the same boundary rather than forcibly throwing away remaining MAP.
 * A further calendar turn exposes imminent reset/rebuild/new opportunities. */
export function lookahead(w:World,side:Side,goal:Goal,depth=3,width=5,window=2):Choice{
 if(side!==w.next)throw Error("Not this side's turn");
 let nodes=0;
 const boundary=w.turn+1,tailEnd=Math.min(w.endTurn,w.turn+window),baseline=value(w,side,goal);
 const leaf=(state:World)=>value(settleWith(state,tailEnd,goal,side,"exchange","exchange"),side,goal);
 const search=(state:World,remaining:number,alpha:number,beta:number):number=>{
  nodes++;
  if(remaining<=0||state.turn>=boundary||state.turn>=state.endTurn)return leaf(state);
  const maximize=state.next===side,bs=candidateBranches(state,goal,width);
  let best=maximize?-Infinity:Infinity;
  for(const b of bs){
   const score=search(b.world,remaining-1,alpha,beta);
   if(maximize){best=Math.max(best,score);alpha=Math.max(alpha,best)}
   else{best=Math.min(best,score);beta=Math.min(beta,best)}
   if(alpha>=beta)break;
  }
  return best;
 };
 const alternative=allBranches(w).map(b=>({move:b.move,score:search(b.world,depth-1,-Infinity,Infinity)-baseline}));
 alternative.sort((a,b)=>b.score-a.score||(a.move===null?-1:b.move===null?1:0));
 return {...alternative[0],alternatives:alternative,nodes};
}
export function choose(w:World,policy:Policy,goal:Goal="military",depth=3,width=5,window=2,holdWar?:number):Choice{
 if(w.turn>=w.endTurn)return {move:null,score:0};
 if(policy==="lookahead")return lookahead(w,w.next,goal,depth,width,window);
 if(policy==="reference")return reference(w,w.next,goal,window);
 if(policy==="pressure")return pressure(w,w.next,goal);
 if(policy==="hold"){if(holdWar===undefined)throw Error("Hold intervention needs an explicit war id");return greedy(w,w.next,"exchange",goal,holdWar)}
 return greedy(w,w.next,policy,goal);
}
