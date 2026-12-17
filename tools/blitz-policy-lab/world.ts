/** Offline conventional tactical/campaign windows, with explicit scenario assumptions. */
import { enumerateActions, legalAttack, resolve, type Nation, type War, type Action, type Outcome, type UnitCounts, type Stocks } from "./kernel.ts";
export type Side = 0 | 1;
export const WAR_PROTECTION_TURNS=24, SAME_PAIR_LOCKOUT_TURNS=12, DAILY_RESET_TURNS=12, WAR_DURATION_TURNS=60;
export type Unit = keyof UnitCounts;
export const units: Unit[] = ["soldiers","tanks","aircraft","ships"];
export type Resources = Stocks & {steel:number; aluminum:number};
export type Resource = keyof Resources;
export const resources: Resource[] = ["money","gasoline","munitions","steel","aluminum"];
export const zeroResources = ():Resources => ({money:0,gasoline:0,munitions:0,steel:0,aluminum:0});
export const zeroUnits = ():UnitCounts => ({soldiers:0,tanks:0,aircraft:0,ships:0});
// MilitaryUnit.java, base purchases without research.
const costs:Record<Unit,Partial<Resources>> = {soldiers:{money:5},tanks:{money:60,steel:.5},
 aircraft:{money:4000,aluminum:10},ships:{money:50000,steel:30}};
export type Prices = Record<Resource,number>;
/** Quoted base purchase cost used by both debit and support proposals. */
export function purchaseCost(u:Unit,quantity:number):Resources {
 const out=zeroResources();for(const r of resources)out[r]=(costs[u][r]??0)*quantity;return out;
}
export function unitValue(u:Unit,p:Prices) {return resources.reduce((v,r)=>v+(costs[u][r]??0)*p[r],0)}
export function stocksValue(s:Partial<Resources>,p:Prices) {return resources.reduce((v,r)=>v+(s[r]??0)*p[r],0)}
export function forceValue(f:UnitCounts,p:Prices) {return units.reduce((v,u)=>v+f[u]*unitValue(u,p),0)}
export interface Fighter extends Nation {
 side:Side; units:UnitCounts; stocks:Resources; cityInfra:number[];
 desired:UnitCounts; dailyCap:UnitCounts; boughtToday:UnitCounts;
 /** Known military capacity for elective mobilization. Absent = only model the desired force. */
 capacity?:UnitCounts;
 reserve?:Resources; outsideWars?:boolean; outsideBlockade?:boolean; inactiveTurns?:number[];
 /** Static (city/project/etc.) part of score; declarations recalculate the variable part. */
 baseScore?:number; beigeUntil?:number; vacationUntil?:number; maxOff?:number;
 outsideOff?:number; outsideDef?:number;
 loss:UnitCounts; initialInfra?:number[]; spent:Resources; bankNet:Resources; wins:number; defeats:number;
}
export interface Front {
 id:number;a:number;b:number;type:War["type"];aMaps:number;bMaps:number;aResistance:number;bResistance:number;
 air:number|null;ground:number|null;blockade:number|null;aFortified:boolean;bFortified:boolean;
 expires:number;status:"active"|"expired"|"won";winner?:number;endedAt?:number;
}
/** Transitions are immutable snapshots: unchanged records may be shared;
 * fixture builders/editors must clone before editing a returned snapshot. */
export interface FundingOrder {request?:Partial<Resources>;deposit?:Partial<Resources>}
/** Explicit per-boundary transfers. Empty order opts out of routine refill.
 * Missing order retains the declared reserve-band baseline. */
export type FundingPlan=Readonly<Record<number,FundingOrder>>;
export interface World {turn:number;endTurn:number;next:Side;passed:boolean;prices:Prices;nations:Fighter[];fronts:Front[];
 // Explicit workshop mode; original tactical fixtures stay frozen by default.
 campaign?:{declarations:boolean;immediateReplacement:boolean;autoPurchase?:boolean};
 /** Fictional alliance inventory. null/absent is sufficient-support scenario,
  * explicit zero is no resources. Ledger movements are still recorded. */
 banks?:[Resources|null,Resources|null];
 /** Optional side-wide support choice: first meet eligible needs of named
  * actors in order; distribute remaining supply proportionally. No transfer
  * bypasses blockade, reserve bounds or finite inventory. */
 fundingPriority?:[number[],number[]];
}
export interface Move {war:number;actor:number;target:number;action:Action;outcome:Outcome}
export interface Declaration {kind:"declare";actor:number;target:number;type:War["type"]}
export type Decision=Move|Declaration;
export const isDeclaration=(m:Decision):m is Declaration=>"kind" in m;
export const opposite=(side:Side):Side=>side===0?1:0;
// Structural indexes are associated only with owned immutable snapshots.
// They store ordinals, not mutable records: branches which change military,
// MAP, stocks or flags can reuse them without copying a map per primitive.
// A caller-built fixture/projection is not cached until an owned transition
// or scheduler snapshot. Historical incident entries are filtered by status.
type FrontIndex={byId:Map<number,number>;incident:Map<number,number[]>;maxId:number};
const nationIndexes=new WeakMap<Fighter[],Map<number,number>>();
const frontIndexes=new WeakMap<Front[],FrontIndex>();
const nationIndex=(ns:Fighter[])=>nationIndexes.get(ns)??new Map(ns.map((n,i)=>[n.id,i]));
function frontIndex(fs:Front[]):FrontIndex {
 const existing=frontIndexes.get(fs);if(existing)return existing;
 const byId=new Map<number,number>(),incident=new Map<number,number[]>();let maxId=0;
 fs.forEach((f,i)=>{byId.set(f.id,i);maxId=Math.max(maxId,f.id);for(const id of [f.a,f.b]){const row=incident.get(id)??[];row.push(i);incident.set(id,row);}});
 return {byId,incident,maxId};
}
/** Scheduler-owned immutable snapshot. Fixture editors must edit before
 * calling this; ordinary external lookups on unindexed fixtures still scan. */
export function indexWorld(w:World):World {
 nationIndexes.set(w.nations,nationIndex(w.nations));frontIndexes.set(w.fronts,frontIndex(w.fronts));return w;
}
export function nation(w:World,id:number):Fighter {const ix=nationIndexes.get(w.nations);const n=ix?w.nations[ix.get(id)??-1]:w.nations.find(n=>n.id===id);if(!n)throw Error("Unknown nation "+id);return n}
export function front(w:World,id:number):Front {const ix=frontIndexes.get(w.fronts);const f=ix?w.fronts[ix.byId.get(id)??-1]:w.fronts.find(f=>f.id===id);if(!f)throw Error("Unknown front "+id);return f}
function incidentFor(w:World,id:number):Front[]{const ix=frontIndexes.get(w.fronts);return ix?(ix.incident.get(id)??[]).map(i=>w.fronts[i]):w.fronts.filter(f=>f.a===id||f.b===id)}
export const activeFor=(w:World,id:number)=>incidentFor(w,id).filter(f=>f.status==="active");
/** Exact immediate-action projection for explicitly named mutable actors.
 * Include every active/locked incident edge and its endpoints. O(sum of
 * incident degrees) on an indexed observation rather than copying every
 * nation/war for each pair preview. Callers must not treat the auxiliary
 * endpoints as complete participants, nor run coalition funding/calendar
 * laws that require omitted actors. */
export function projectParticipants(w:World,actors:readonly number[]):World{
 const ids=new Set(actors),edges=new Map<number,Front>();
 for(const a of actors)for(const f of incidentFor(w,a)){
  if(f.status!=="active"&&(f.endedAt??-Infinity)+SAME_PAIR_LOCKOUT_TURNS<=w.turn)continue;
  edges.set(f.id,f);ids.add(f.a);ids.add(f.b);
 }
 return indexWorld({...w,nations:[...ids].map(id=>nation(w,id)),fronts:[...edges.values()]});
}

export const fighterAvailable=(n:Fighter,turn:number)=>!n.inactiveTurns?.includes(turn)&&(n.vacationUntil??0)<=turn;
export const canAct=(w:World,id:number)=>fighterAvailable(nation(w,id),w.turn);
// Variable score terms from MilitaryUnit and PlannerLocalConflict.recalculateScore;
// static fixture component is supplied explicitly, not inferred as a live P&W score.
export function score(n:Fighter){return (n.baseScore??0)+n.cityInfra.reduce((s,x)=>s+x/40,0)
 +n.units.soldiers*.0004+n.units.tanks*.025+n.units.aircraft*.3+n.units.ships}
export function slots(w:World,id:number){
 const n=nation(w,id),active=activeFor(w,id);
 return {off:active.filter(f=>f.a===id).length+(n.outsideOff??0),def:active.filter(f=>f.b===id).length+(n.outsideDef??0)};
}
export type DeclarationFailure = {
 constraint:"campaign"|"horizon"|"unknownScore"|"sameSide"|"actorContact"|"actorVacation"|"targetVacation"|"targetBeige"|"score"|"offSlots"|"defSlots"|"pairActive"|"pairLockout";
 nation?:number; actual?:number; required?:number; maximum?:number; until?:number;
};
function checkDeclarationActor(w:World,a:Fighter,off:number,failures?:DeclarationFailure[]):boolean{
 let ok=true;
 const reject=(f:DeclarationFailure)=>{ok=false;failures?.push(f);return !failures};
 if(!w.campaign?.declarations&&reject({constraint:"campaign"}))return false;
 if(w.turn>=w.endTurn&&reject({constraint:"horizon",actual:w.turn,maximum:w.endTurn-1}))return false;
 if(a.baseScore===undefined&&reject({constraint:"unknownScore",nation:a.id}))return false;
 if(a.inactiveTurns?.includes(w.turn)&&reject({constraint:"actorContact",nation:a.id}))return false;
 if((a.vacationUntil??0)>w.turn&&reject({constraint:"actorVacation",nation:a.id,until:a.vacationUntil}))return false;
 const cap=a.maxOff??5;
 if(off>=cap&&reject({constraint:"offSlots",nation:a.id,actual:off,maximum:cap-1}))return false;
 return ok;
}
const defensiveSlotCap=3;
function checkDeclarationTarget(w:World,d:Fighter,def:number,failures?:DeclarationFailure[]):boolean{
 let ok=true;
 const reject=(f:DeclarationFailure)=>{ok=false;failures?.push(f);return !failures};
 if(d.baseScore===undefined&&reject({constraint:"unknownScore",nation:d.id}))return false;
 if((d.vacationUntil??0)>w.turn&&reject({constraint:"targetVacation",nation:d.id,until:d.vacationUntil}))return false;
 if((d.beigeUntil??0)>w.turn&&reject({constraint:"targetBeige",nation:d.id,until:d.beigeUntil}))return false;
 if(def>=defensiveSlotCap&&reject({constraint:"defSlots",nation:d.id,actual:def,maximum:defensiveSlotCap-1}))return false;
 return ok;
}
function declarationPairFacts(w:World,a:Fighter,d:Fighter){
 let off=a.outsideOff??0,def=d.outsideDef??0,until=-Infinity;
 for(const f of incidentFor(w,a.id)){
  if(f.status==="active"&&f.a===a.id)off++;
  if(f.a===a.id&&f.b===d.id||f.a===d.id&&f.b===a.id)
   until=Math.max(until,f.status==="active"?Infinity:(f.endedAt??-Infinity)+SAME_PAIR_LOCKOUT_TURNS);
 }
 for(const f of incidentFor(w,d.id))if(f.status==="active"&&f.b===d.id)def++;
 return {off,def,until};
}
function checkDeclaration(w:World,a:Fighter,d:Fighter,{off,def,until,aScore,dScore}:ReturnType<typeof declarationPairFacts>&{aScore?:number;dScore?:number},failures?:DeclarationFailure[]):boolean{
 const actorOK=checkDeclarationActor(w,a,off,failures);
 if(!actorOK&&!failures)return false;
 const targetOK=checkDeclarationTarget(w,d,def,failures);
 if(!targetOK&&!failures)return false;
 let ok=actorOK&&targetOK;
 const reject=(f:DeclarationFailure)=>{ok=false;failures?.push(f);return !failures};
 if(a.side===d.side&&reject({constraint:"sameSide"}))return false;
 if(a.baseScore!==undefined&&d.baseScore!==undefined){
  const as=aScore??score(a),ds=dScore??score(d);
  if((ds<as*.75||ds>as*2.5)&&reject({constraint:"score",nation:d.id,actual:ds,required:as*.75,maximum:as*2.5}))return false;
 }
 if(until>w.turn&&reject({constraint:Number.isFinite(until)?"pairLockout":"pairActive",until:Number.isFinite(until)?until:undefined}))return false;
 return ok;
}
export function canDeclare(w:World,a:Fighter,d:Fighter){return checkDeclaration(w,a,d,declarationPairFacts(w,a,d))}
/** Report all compatible blockers for one concrete pair; direction matters.
 * Ordinary index enumeration shares the actor and target predicates. */
export function inspectDeclaration(w:World,a:Fighter,d:Fighter):DeclarationFailure[]{
 const failures:DeclarationFailure[]=[];checkDeclaration(w,a,d,declarationPairFacts(w,a,d),failures);return failures;
}
/** Current-state score/slot index, shared by both directional queries.
 * Build O(N log N + W). Score interval O(log N + interval size); sort retained
 * legal targets in original roster order. Snapshot only: no reuse after mutation.
 * This removes transitive front scans, not the cost of real dense output. */
export function declarationIndex(w:World){
 type Entry={n:Fighter;score:number;ordinal:number;off:number;def:number;blocked:Map<number,number>};
 const byId=new Map<number,Entry>();
 const bySide:[Entry[],Entry[]]=[[],[]];
 for(const [ordinal,n] of w.nations.entries()){
  const e:Entry={n,score:score(n),ordinal,off:n.outsideOff??0,def:n.outsideDef??0,blocked:new Map()};
  byId.set(n.id,e);if(n.baseScore!==undefined)bySide[n.side].push(e);
 }
 for(const f of w.fronts){
  const a=byId.get(f.a),b=byId.get(f.b);
  if(f.status==="active"){if(a)a.off++;if(b)b.def++;}
  if(f.status==="active"||(f.endedAt??-Infinity)+SAME_PAIR_LOCKOUT_TURNS>w.turn){
   const until=f.status==="active"?Infinity:(f.endedAt??-Infinity)+SAME_PAIR_LOCKOUT_TURNS;
   if(a)a.blocked.set(f.b,Math.max(until,a.blocked.get(f.b)??-Infinity));
   if(b)b.blocked.set(f.a,Math.max(until,b.blocked.get(f.a)??-Infinity));
  }
 }
 for(const entries of bySide)entries.sort((a,b)=>a.score-b.score||a.ordinal-b.ordinal);
 // Actual directional comparisons rather than divided floating-point bounds.
 function first(entries:Entry[],pred:(e:Entry)=>boolean){
  let lo=0,hi=entries.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(pred(entries[mid]))hi=mid;else lo=mid+1;}
  return lo;
 }
 function interval(entries:Entry[],lower:(e:Entry)=>boolean,upper:(e:Entry)=>boolean){
  return entries.slice(first(entries,lower),first(entries,upper));
 }
 const targetOpen=(d:Entry)=>checkDeclarationTarget(w,d.n,d.def);
 const actorOpen=(a:Entry)=>checkDeclarationActor(w,a.n,a.off);
 const enabled=!!w.campaign?.declarations&&w.turn<w.endTurn;
 const currentOrder=(es:Entry[])=>es.sort((a,b)=>a.ordinal-b.ordinal).map(e=>e.n);
 const forwardBounds=(actorScore:number,es:Entry[])=>[
  first(es,d=>d.score>=actorScore*.75),first(es,d=>d.score>actorScore*2.5)] as const;
 const inverseBounds=(targetScore:number,es:Entry[])=>[
  first(es,a=>targetScore<=a.score*2.5),first(es,a=>targetScore<a.score*.75)] as const;
 const inverse=(targetScore:number,targetSide:Side)=>{
  const es=bySide[opposite(targetSide)], [lo,hi]=inverseBounds(targetScore,es);
  return es.slice(lo,hi);
 };
 const difference=(es:Entry[],[lo,hi]:readonly [number,number],[a,b]:readonly [number,number])=>[
  ...es.slice(lo,Math.max(lo,Math.min(hi,a))),...es.slice(Math.min(hi,Math.max(lo,b)),hi)].map(e=>e.n);
 return {
  /** Raw targets in directional interval; eligibility checked separately. */
  rangeTargets(actorScore:number,side:Side){const es=bySide[opposite(side)],[lo,hi]=forwardBounds(actorScore,es);return es.slice(lo,hi).map(e=>e.n)},
  forwardRangeDelta(before:number,after:number,side:Side){
   const es=bySide[opposite(side)],old=forwardBounds(before,es),now=forwardBounds(after,es);
   return {opened:difference(es,now,old),lost:difference(es,old,now)};
  },
  /** Score-only prospective actors, regardless of current availability. */
  rangeDeclarers:(targetScore:number,targetSide:Side)=>inverse(targetScore,targetSide).map(e=>e.n),
  /** Raw opened/lost direction-specific links when only the target score
   * changes. Cost O(log N + crossed endpoints), no scan of common range.
   * Other participants' scores must stay the same (or be updated separately).
   * Eligibility and the value of any resulting action are still downstream. */
  rangeDelta(before:number,after:number,targetSide:Side){
   const es=bySide[opposite(targetSide)],old=inverseBounds(before,es),now=inverseBounds(after,es);
   return {opened:difference(es,now,old),lost:difference(es,old,now)};
  },
  /** Physical room only. Actual declarations still require score, pair,
   * protection, activity and actor-side checks. */
  defensiveRoom(targetId:number):number{
   const d=byId.get(targetId);if(!d)throw Error("Unknown declaration nation");
   return Math.max(0,defensiveSlotCap-d.def);
  },
  offensiveRoom(actorId:number):number{
   const a=byId.get(actorId);if(!a)throw Error("Unknown declaration nation");
   return Math.max(0,(a.n.maxOff??5)-a.off);
  },
  actorAvailable(actorId:number):boolean{
   const a=byId.get(actorId);return !!(a&&actorOpen(a));
  },
  targetAvailable(targetId:number):boolean{
   const d=byId.get(targetId);return !!(enabled&&d&&targetOpen(d));
  },
  inspect(actorId:number,targetId:number):DeclarationFailure[]{
   const a=byId.get(actorId),d=byId.get(targetId);
   if(!a||!d)throw Error("Unknown declaration nation");
   const failures:DeclarationFailure[]=[];
   checkDeclaration(w,a.n,d.n,{off:a.off,def:d.def,until:a.blocked.get(d.n.id)??-Infinity,aScore:a.score,dScore:d.score},failures);
   return failures;
  },
  targets(actorId:number){
   const a=byId.get(actorId);
   if(!enabled||!a||a.n.baseScore===undefined||!actorOpen(a))return [];
   return currentOrder(interval(bySide[opposite(a.n.side)],d=>d.score>=a.score*.75,d=>d.score>a.score*2.5)
    .filter(d=>targetOpen(d)&&!a.blocked.has(d.n.id)));
  },
  declarers(targetId:number){
   const d=byId.get(targetId);
   if(!enabled||!d||d.n.baseScore===undefined||!targetOpen(d))return [];
   return currentOrder(inverse(d.score,d.n.side).filter(a=>actorOpen(a)&&!d.blocked.has(a.n.id)));
  }
 };
}
export function declarations(w:World,side:Side):Declaration[]{
 if(!w.campaign?.declarations||w.turn>=w.endTurn)return [];
 const idx=declarationIndex(w),out:Declaration[]=[];
 for(const a of w.nations)if(a.side===side)for(const d of idx.targets(a.id))
  for(const type of ["ORDINARY","ATTRITION","RAID"] as const)out.push({kind:"declare",actor:a.id,target:d.id,type});
 return out;
}
export const decisions=(w:World,side:Side):Decision[]=>[...moves(w,side),...declarations(w,side)];
function declare(w:World,m:Declaration):World{
 const n=copyParticipants(w,[m.actor]),a=nation(n,m.actor),d=nation(n,m.target);
 if(a.side!==n.next||!canDeclare(n,a,d))throw Error("Illegal declaration");
 const id=(frontIndexes.get(n.fronts)?.maxId??n.fronts.reduce((max,f)=>Math.max(max,f.id),0))+1;
 a.beigeUntil=n.turn; // Declaring consumes the declaring nation's protection.
 n.fronts=[...n.fronts,{id,a:a.id,b:d.id,type:m.type,aMaps:6,bMaps:6,aResistance:100,bResistance:100,
  air:null,ground:null,blockade:null,aFortified:false,bFortified:false,expires:n.turn+WAR_DURATION_TURNS,status:"active"}];
 frontIndexes.set(n.fronts,frontIndex(n.fronts));n.next=opposite(n.next);n.passed=false;return n;
}
export function view(f:Front,actor:number):War {
 const a=actor===f.a,other=a?f.b:f.a;
 const owner=(id:number|null):"actor"|"target"|"none"=>id===actor?"actor":id===other?"target":"none";
 return {type:f.type,actorIsOriginalAttacker:a,actorMaps:a?f.aMaps:f.bMaps,targetMaps:a?f.bMaps:f.aMaps,
  actorResistance:a?f.aResistance:f.bResistance,targetResistance:a?f.bResistance:f.aResistance,
  actorFortified:a?f.aFortified:f.bFortified,targetFortified:a?f.bFortified:f.aFortified,
  airControl:owner(f.air),groundControl:owner(f.ground),blockade:owner(f.blockade)};
}
export function moves(w:World,side:Side,actorId?:number):Move[] {
 if(w.turn>=w.endTurn)return [];
 const out:Move[]=[];
 // Actor contact only visits incident wars for combat previews; never
 // look up unrelated nations before filtering the active edge.
 const byId=actorId===undefined?new Map(w.nations.map(n=>[n.id,n])):undefined;
 const lookup=(id:number)=>byId?.get(id)??nation(w,id);
 for(const f of actorId===undefined?w.fronts:incidentFor(w,actorId)){
  if(f.status!=="active")continue;
  const a=lookup(f.a),b=lookup(f.b),actor=a.side===side?a:b.side===side?b:null;
  if(!actor||(actorId!==undefined&&actor.id!==actorId)||!canAct(w,actor.id))continue;
  const target=actor.id===a.id?b:a,war=view(f,actor.id);
  for(const action of enumerateActions(actor,target,war))
   out.push({war:f.id,actor:actor.id,target:target.id,action,outcome:resolve(actor,target,war,action)});
 }
 return out;
}
/** One concrete intent, not all attack variants for the entire actor. */
export function resolveMove(w:World,actorId:number,warId:number,action:Action,successRoll?:number):Move|undefined {
 if(w.turn>=w.endTurn||!canAct(w,actorId))return;
 const ix=frontIndexes.get(w.fronts);const f=ix?w.fronts[ix.byId.get(warId)??-1]:w.fronts.find(f=>f.id===warId);
 if(!f||f.status!=="active"||(f.a!==actorId&&f.b!==actorId))return;
 const a=nation(w,actorId),d=nation(w,f.a===actorId?f.b:f.a),war=view(f,actorId);
 if(action.kind==="GROUND"&&action.groundForce===undefined||!legalAttack(a,war,action))return;
 return {war:warId,actor:actorId,target:d.id,action,outcome:resolve(a,d,war,action,successRoll)};
}
/** Copy only state that a primitive may mutate. Reconciliation can touch
 * sibling edges of either participant. Arrays still cost O(N+W), not
 * a deep clone of every city/stock/war for each hypothetical attack. */
function copyParticipants(w:World,ids:readonly number[],copyIncident=false):World{
 const ni=nationIndex(w.nations),fi=frontIndex(w.fronts),nations=w.nations.slice();
 for(const id of new Set(ids)){const i=ni.get(id);if(i===undefined)throw Error("Unknown nation "+id);nations[i]=structuredClone(nations[i]);}
 nationIndexes.set(nations,ni);
 const fronts=copyIncident?w.fronts.slice():w.fronts;
 if(copyIncident){
  const affected=new Set(ids.flatMap(id=>fi.incident.get(id)??[]));
  for(const i of affected)if(fronts[i].status==="active")fronts[i]={...fronts[i]};
  frontIndexes.set(fronts,fi);
 }
 return {...w,nations,fronts};
}
function owner(old:number|null,rel:"actor"|"target"|"none"|undefined,a:number,d:number){
 return rel===undefined?old:rel==="actor"?a:rel==="target"?d:null;
}
// WarTacticalFlagRules.reconcileNation: incoming control or zero holders clears outgoing flags.
function reconcile(w:World,id:number){
 const n=nation(w,id),ws=activeFor(w,id);
 for(const [flag,holding] of [["ground",n.units.soldiers+n.units.tanks],["air",n.units.aircraft],["blockade",n.units.ships]] as const)
  if(holding<=0||ws.some(f=>f[flag]!==null&&f[flag]!==id)) for(const f of ws)if(f[flag]===id)f[flag]=null;
}
function debit(n:Fighter,r:Resource,amount:number,spending=false){
 const take=Math.min(n.stocks[r],Math.max(0,amount));n.stocks[r]-=take;if(spending)n.spent[r]+=take;return take;
}
function loss(n:Fighter,l:UnitCounts){for(const u of units){const actual=Math.min(n.units[u],Math.max(0,l[u]));n.units[u]-=actual;n.loss[u]+=actual}}
// PW.City.Infra: purchase replacement in 100-infra increments, cents.
export function repairCost(from:number,to:number){
 const lo=Math.round(from*100),hi=Math.round(to*100);let total=0;
 for(let i=hi;i>lo;i-=10000){const amt=Math.min(10000,i-lo);const price=Math.round(100*(300+Math.pow(Math.max((i-amt-1000)*.01,20),2.2)*.0014084507042253521));total+=price*amt}
 return Math.floor((total+50)/100)*.01;
}
function damageInfra(n:Fighter,amount:number){let i=0;for(let j=1;j<n.cityInfra.length;j++)if(n.cityInfra[j]>n.cityInfra[i])i=j;
 if(n.cityInfra.length){n.initialInfra??=[...n.cityInfra];n.cityInfra[i]=Math.max(0,n.cityInfra[i]-amount)}}
function conclude(w:World,f:Front,a:Fighter,d:Fighter){
 // WarOutcomeMath + WarRoleModifiers, neutral victory-infra modifiers in fixtures.
 // Transfer modeled lanes only, no fabricated alliance loot. Protection changes future declaration eligibility only in campaign fixtures.
 const original=a.id===f.a;
 const lootRole=f.type==="RAID"?1:f.type==="ORDINARY"?.5:original?.25:.5;
 const infraRole=f.type==="RAID"?(original?.25:.5):f.type==="ORDINARY"?.5:1;
 const combined=(a.modifiers?.lootModifier??1)+(d.modifiers?.lootModifier??1)-1;
 const fraction=Math.max(0,Math.min(1,.10*lootRole*combined));
 for(const r of resources)a.stocks[r]+=debit(d,r,d.stocks[r]*fraction);
 d.initialInfra??=[...d.cityInfra];d.cityInfra=d.cityInfra.map(x=>Math.round(Math.round(x*100)*(1-.04*infraRole))/100);
 a.wins++;d.defeats++;f.status="won";f.winner=a.id;f.endedAt=w.turn;f.air=f.ground=f.blockade=null;
 if(w.campaign)d.beigeUntil=Math.max(d.beigeUntil??0,w.turn+WAR_PROTECTION_TURNS);
 reconcile(w,a.id);reconcile(w,d.id);
}

export function applyMove(w:World,m:Move):World {
 const n=copyParticipants(w,[m.actor,m.target],true),f=front(n,m.war),a=nation(n,m.actor),d=nation(n,m.target);
 if(f.status!=="active"||a.side!==n.next||!canAct(n,a.id)||view(f,a.id).actorMaps<m.outcome.mapCost)throw Error("Stale move");
 const r=m.outcome;loss(a,r.actorLosses);loss(d,r.targetLosses);
 for(const k of ["money","gasoline","munitions"] as const)debit(a,k,r.consumption[k],true);
 a.stocks.money+=debit(d,"money",r.loot);debit(d,"money",r.moneyDestroyed);
 damageInfra(d,r.infraDestroyed);
 if(f.a===a.id){f.aMaps-=r.mapCost;f.bResistance=Math.max(0,f.bResistance-r.targetResistanceLost);f.aFortified=r.actorFortifiedAfter}
 else {f.bMaps-=r.mapCost;f.aResistance=Math.max(0,f.aResistance-r.targetResistanceLost);f.bFortified=r.actorFortifiedAfter}
 f.air=owner(f.air,r.controlDelta.airControl,a.id,d.id);f.ground=owner(f.ground,r.controlDelta.groundControl,a.id,d.id);
 f.blockade=owner(f.blockade,r.controlDelta.blockade,a.id,d.id);
 reconcile(n,a.id);reconcile(n,d.id);
 if(f.aResistance<=0||f.bResistance<=0)conclude(n,f,a,d);
 if(n.campaign?.immediateReplacement&&n.campaign.autoPurchase!==false){
  replace(n,a,r.actorLosses);replace(n,d,r.targetLosses);
 }
 n.next=opposite(n.next);n.passed=false;return n;
}
export type PurchaseLimit={constraint:"capacity"|"daily"|"stock";available:number;lane?:Resource};
export type PurchaseFailure=PurchaseLimit|{constraint:"quantity"|"horizon"|"actorContact"|"actorVacation";actual?:number};
/** Quantity upper bounds from the same law used by replacement and elective
 * mobilization. Stock ceilings account for every purchased commodity. */
export function purchaseLimits(n:Fighter,u:Unit,w?:World,target=n.desired[u]):PurchaseLimit[]{
 // Source UnitEconomy: conventional +15% cap in beige with no remaining active wars.
 const occupied=w?.campaign&&(n.beigeUntil??0)>w.turn&&!n.outsideWars?slots(w,n.id):undefined;
 const bonus=occupied&&occupied.off+occupied.def===0?1.15:1;
 const bounds:PurchaseLimit[]=[
 {constraint:"capacity",available:Math.max(0,Math.min(n.capacity?.[u]??n.desired[u],target)-n.units[u])},
 {constraint:"daily",available:Math.max(0,Math.round(n.dailyCap[u]*bonus)-n.boughtToday[u])}
 ];
 for(const r of resources){const per=costs[u][r]??0;if(per>0)bounds.push({constraint:"stock",lane:r,available:Math.max(0,Math.floor(n.stocks[r]/per))})}
 return bounds;
}
export function buyable(n:Fighter,u:Unit,w?:World,limit=Infinity,target=n.desired[u]){
 return Math.max(0,Math.min(limit,...purchaseLimits(n,u,w,target).map(l=>l.available)));
}
/** Contact purchase (up to capacity, not automatic replacement's desired
 * level). The caller supplies the real contact and orders the event. */
export function inspectPurchase(w:World,n:Fighter,u:Unit,quantity:number):PurchaseFailure[]{
 const failures:PurchaseFailure[]=[];
 if(!Number.isInteger(quantity)||quantity<=0){failures.push({constraint:"quantity",actual:quantity});return failures}
 if(w.turn>=w.endTurn)failures.push({constraint:"horizon",actual:w.turn});
 if(n.inactiveTurns?.includes(w.turn))failures.push({constraint:"actorContact"});
 if((n.vacationUntil??0)>w.turn)failures.push({constraint:"actorVacation",actual:n.vacationUntil});
 for(const bound of purchaseLimits(n,u,w,n.capacity?.[u]??n.desired[u]))if(quantity>bound.available)failures.push(bound);
 return failures;
}
function purchase(n:Fighter,u:Unit,qty:number){
 for(const r of resources)debit(n,r,(costs[u][r]??0)*qty,true);
 n.units[u]+=qty;n.boughtToday[u]+=qty;
}
/** An explicit same-activity-window purchase, not a MAP-consuming attack.
 * No perfect reaction timing claimed: caller owns event ordering. No automatic
 * purchase when explicit procurement is selected for the scenario. */
export function mobilize(w:World,id:number,u:Unit,qty:number):World{
 const f=nation(w,id);
 if(f.side!==w.next||inspectPurchase(w,f,u,qty).length)throw Error("Illegal purchase");
 const next=copyParticipants(w,[id]);purchase(nation(next,id),u,qty);return next;
}
function replace(w:World,n:Fighter,recentLoss?:UnitCounts,ensureMutable:(n:Fighter)=>Fighter=n=>n){
 if(!fighterAvailable(n,w.turn))return;
 // Only recent casualties for immediate replacements; boundary buys may restore
 // all missing desired units. Both share stocks and the same unspent daily cap.
 for(const u of units){const qty=buyable(n,u,w,recentLoss?.[u]??Infinity);if(!qty)continue;
  n=ensureMutable(n);purchase(n,u,qty);
 }
}
/** Same contextual reserve request as the existing default; no invented
 * resources when an explicit finite bank is supplied. Fund all eligible
 * requests simultaneously (proportional rationing is a declared baseline,
 * not optimized support strategy); deposits precede grants at this boundary. */
export type FundingAccessFailure={constraint:"actorContact"|"actorVacation"|"outsideBlockadeUnknown"|"outsideBlockade"|"blockade";war?:number;blockader?:number};
function fundingAccess(w:World,n:Fighter,ws:readonly Front[]):FundingAccessFailure[]{
 const failures:FundingAccessFailure[]=[];
 if(n.inactiveTurns?.includes(w.turn))failures.push({constraint:"actorContact"});
 if((n.vacationUntil??0)>w.turn)failures.push({constraint:"actorVacation"});
 if(n.outsideBlockade===true)failures.push({constraint:"outsideBlockade"});
 else if(n.outsideBlockade===undefined&&n.outsideWars)failures.push({constraint:"outsideBlockadeUnknown"});
 for(const f of ws)if(f.blockade!==null&&f.blockade!==n.id)failures.push({constraint:"blockade",war:f.id,blockader:f.blockade});
 return failures;
}
/** Exact reserve request/explicit-order delta to this boundary before
 * coalition rationing, not a promise of funds. */
function boundaryFundingRequest(w:World,n:Fighter,ws:readonly Front[],order?:FundingOrder):Resources{
 const out=zeroResources();
 if(fundingAccess(w,n,ws).length)return out;
 if(order){
  for(const r of resources){
   const req=order.request?.[r]??0,dep=order.deposit?.[r]??0;
   if(!Number.isFinite(req)||!Number.isFinite(dep)||req<0||dep<0||(req>0&&dep>0))
    throw Error("Invalid boundary funding order");
   out[r]=req-Math.min(n.stocks[r],dep);
  }
  return out;
 }
 // Default reserve-band refill is a support *policy*, not an economic
 // rule. Never confiscate resources merely because war resistance is low.
 const need=ws.length>0||units.some(u=>n.units[u]<n.desired[u]);
 if(n.reserve&&need)for(const r of resources){
  const current=n.stocks[r],reserve=n.reserve[r];
  if(reserve>0&&current<.5*reserve)out[r]=reserve-current;
 }
 return out;
}
export function inspectFundingAccess(w:World,n:Fighter,active:readonly Front[]=activeFor(w,n.id)):FundingAccessFailure[]{return fundingAccess(w,n,active)}
export function fundingRequest(w:World,n:Fighter,order?:FundingOrder):Resources{return boundaryFundingRequest(w,n,activeFor(w,n.id),order)}
function fund(w:World,plan:FundingPlan|undefined,ensureMutable:(n:Fighter)=>Fighter){
 // Shared active incidence once per calendar pass. No per-recipient world
 // war scan when funding a coalition, including fully inactive recipients.
 const incident=new Map<number,Front[]>();
 for(const f of w.fronts)if(f.status==="active")for(const id of [f.a,f.b]){
  const fs=incident.get(id)??[];fs.push(f);incident.set(id,fs);
 }
 const requests=w.nations.map(n=>({n,delta:boundaryFundingRequest(w,n,incident.get(n.id)??[],plan?.[n.id])}));
 const requested:[Resources,Resources]=[zeroResources(),zeroResources()];
 const move=(n:Fighter,r:Resource,delta:number)=>{
  if(!delta)return;
  n=ensureMutable(n);n.stocks[r]+=delta;n.bankNet[r]+=delta;
  const bank=w.banks?.[n.side];if(bank)bank[r]-=delta;
 };
 for(const {n,delta} of requests)for(const r of resources){
  if(delta[r]<0)move(n,r,delta[r]);else requested[n.side][r]+=delta[r];
 }
 // When limited stock makes a whole action possible only if concentrated,
 // a controller can compare priority funding against equal rationing.
 const byId=new Map(requests.map(req=>[req.n.id,req]));
 for(const side of [0,1] as const)for(const id of new Set(w.fundingPriority?.[side]??[])){
  const req=byId.get(id);
  if(!req||req.n.side!==side)continue;
  for(const r of resources)if(req.delta[r]>0){
   const grant=Math.min(req.delta[r],w.banks?.[side]?.[r]??Infinity);
   move(req.n,r,grant);req.delta[r]-=grant;requested[side][r]-=grant;
  }
 }
 const ratios=requested.map((sum,side)=>Object.fromEntries(resources.map(r=>[
  r,sum[r]>0?Math.min(1,(w.banks?.[side]?.[r]??Infinity)/sum[r]):1])) as Resources);
 for(const {n,delta} of requests)for(const r of resources)if(delta[r]>0){
  const bank=w.banks?.[n.side],grant=Math.min(delta[r]*ratios[n.side][r],bank?.[r]??Infinity);
  move(n,r,grant);
 }
}
/** Shared calendar transition: no synthetic attack or MAP reset on a wait.
 * An explicit opportunity scheduler calls it when calendar time advances. */
export function advanceCalendar(w:World,plan?:FundingPlan):World{
 // Boundary passes still visit the coalition (real requests, procurement
 // and resets), but unchanged records do not need a deep copy per branch.
 // Funding and procurement COW share one owner; both see previous changes.
 const n={...w,nations:[...w.nations]};
 if(w.banks)n.banks=[w.banks[0]&&{...w.banks[0]},w.banks[1]&&{...w.banks[1]}];
 const ordinal=nationIndex(w.nations);nationIndexes.set(n.nations,ordinal);
 const writable=(f:Fighter)=>{
  const i=ordinal.get(f.id)!;
  if(n.nations[i]===w.nations[i])n.nations[i]=structuredClone(w.nations[i]);
  return n.nations[i];
 };
 fund(n,plan,writable);
 if(n.campaign?.autoPurchase!==false)for(const f of n.nations)replace(n,f,undefined,writable);
 return advanceClock(n);
}
/** Only time/MAP/expiry/daily allowance. Full campaign boundaries call
 * this after funding and automatic procurement. A local tactical probe
 * may explicitly omit those whole-coalition transactions; it must not
 * infer an actual future stockpile from a partial world. */
export function advanceClock(w:World):World{
 const turn=w.turn+1;
 const nations=turn%DAILY_RESET_TURNS===0?w.nations.map(f=>units.some(u=>f.boughtToday[u]!==0)?{...f,boughtToday:zeroUnits()}:f):w.nations;
 const fronts=w.fronts.map(f=>{
  if(f.status!=="active"||f.aMaps===12&&f.bMaps===12&&turn<f.expires)return f;
  const changed:Front={...f,aMaps:Math.min(12,f.aMaps+1),bMaps:Math.min(12,f.bMaps+1)};
  if(turn>=f.expires){changed.status="expired";changed.endedAt=turn;changed.air=changed.ground=changed.blockade=null}
  return changed;
 });
 if(nations!==w.nations)nationIndexes.set(nations,nationIndex(w.nations));
 frontIndexes.set(fronts,frontIndex(w.fronts));
 return {...w,turn,passed:false,nations,fronts};
}
export function pass(w:World):World{
 const n={...w,next:opposite(w.next)};
 if(!w.passed)return {...n,passed:true};
 return advanceCalendar(n);
}
export const apply=(w:World,m:Decision|null)=>m?(isDeclaration(m)?declare(w,m):applyMove(w,m)):pass(w);
export function sideMetrics(w:World,side:Side){
 const ns=w.nations.filter(n=>n.side===side);
 let military=0,assets=0,casualtyValue=0,cash=0,gas=0,mun=0,infra=0,wins=0,defeats=0;
 const total=zeroUnits();
 for(const n of ns){
  const field=forceValue(n.units,w.prices);military+=field;
  assets+=field+stocksValue(n.stocks,w.prices)-stocksValue(n.bankNet,w.prices)-n.cityInfra.reduce((sum,x,i)=>sum+repairCost(x,n.initialInfra?.[i]??x),0);
  casualtyValue+=forceValue(n.loss,w.prices);cash+=n.stocks.money;gas+=n.stocks.gasoline;mun+=n.stocks.munitions;
  infra+=n.cityInfra.reduce((a,b)=>a+b,0);wins+=n.wins;defeats+=n.defeats;
  for(const u of units)total[u]+=n.units[u];
 }
 return {military,assets,casualtyValue,cash,gas,mun,infra,wins,defeats,units:total};
}




