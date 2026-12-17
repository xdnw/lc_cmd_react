/** An allocation proposal, not a strategic value or actor's universal war
 * limit. Repair an explicitly proposed opening on the current observation,
 * preserving feasible commitments and finding alternating residual paths.
 * The actual contact scheduler still decides which attempts occur/resolve. */
import {declarationIndex,type World} from "./world.ts";
import type {Controller} from "./contact-scheduler.ts";
import type {War} from "./kernel.ts";
export interface Reservation {actor:number;target:number;type:War["type"]}
export interface Repair {
 reservations:Reservation[];unfilled:{actor:number;count:number}[];retainedEdges:number;truncated:boolean;
}
export function repairReservations(w:World,opening:readonly Reservation[],edgeLimit=Infinity):Repair {
 if(edgeLimit!==Infinity&&(!Number.isSafeInteger(edgeLimit)||edgeLimit<0))throw Error("Invalid edge budget");
 const idx=declarationIndex(w),quota=new Map<number,number>(),preferred=new Map<number,Map<number,War["type"]>>();
 const activePairs=new Set(w.fronts.filter(f=>f.status==="active").map(f=>f.a+":"+f.b));
 for(const r of opening){
  const p=preferred.get(r.actor)??new Map();if(p.has(r.target))continue;
  p.set(r.target,r.type);preferred.set(r.actor,p);
  // Resolve only remaining planned reservations. Any actual outgoing war
  // against a planned target is fulfilled; other commitments still use slots.
  const fulfilled=activePairs.has(r.actor+":"+r.target);
  if(!fulfilled)quota.set(r.actor,(quota.get(r.actor)??0)+1);
 }
 const requested=new Map(quota);
 for(const [a,q] of quota)quota.set(a,Math.min(q,idx.offensiveRoom(a)));
 const assigned=new Map<number,Set<number>>(),owners=new Map<number,Set<number>>(),menus=new Map<number,number[]>();
 let retainedEdges=0,truncated=false;
 // This small-component proposal enumerates the full actual interval; the
 // edge limit bounds retention, not enumeration of an inherently dense range.
 function menu(a:number){
  let row=menus.get(a);if(row)return row;
  const targets=idx.targets(a).map(n=>n.id),p=preferred.get(a)!;
  // Actual eligible incumbents first; alternatives remain real legal edges.
  const order=[...targets.filter(t=>p.has(t)),...targets.filter(t=>!p.has(t))];
  const room=Math.max(0,edgeLimit-retainedEdges),kept=order.slice(0,room);
  retainedEdges+=kept.length;truncated ||= kept.length<order.length;menus.set(a,kept);return kept;
 }
 function add(a:number,t:number){
  const row=assigned.get(a)??new Set();row.add(t);assigned.set(a,row);
  const cs=owners.get(t)??new Set();cs.add(a);owners.set(t,cs);
 }
 function remove(a:number,t:number){assigned.get(a)!.delete(t);owners.get(t)!.delete(a)}
 // Preserve feasible incumbent pairs up to physical capacity and the
 // officer's own proposed remaining assignments, no extra forced wars.
 for(const [a,q] of quota){
  if(!q)continue;
  const legal=new Set(menu(a));
  for(const t of preferred.get(a)!.keys()){
   if((assigned.get(a)?.size??0)>=q)break;
   if(legal.has(t)&&(owners.get(t)?.size??0)<idx.defensiveRoom(t))add(a,t);
  }
 }
 function augment(start:number){
  const queue=[start],actorParent=new Map<number,number|undefined>([[start,undefined]]),targetParent=new Map<number,number>();
  for(let i=0;i<queue.length;i++){
   const a=queue[i];
   for(const t of menu(a)){
    if(assigned.get(a)?.has(t)||targetParent.has(t))continue;
    targetParent.set(t,a);
    const cs=owners.get(t);
    if((cs?.size??0)<idx.defensiveRoom(t)){
     let dest=t;
     // Alternate forward unmatched edge and reverse incumbent edge, until
     // the actor with the deficit is reached. Capacity and unique pair
     // invariants hold after the complete edit, not a greedy intermediate.
     while(true){
      const actor=targetParent.get(dest)!;add(actor,dest);
      const prior=actorParent.get(actor);if(prior===undefined)break;
      remove(actor,prior);dest=prior;
     }
     return true;
    }
    for(const occupant of cs??[])if(!actorParent.has(occupant)){
     actorParent.set(occupant,t);queue.push(occupant);
    }
   }
  }
  return false;
 }
 for(const [a,q] of quota)while((assigned.get(a)?.size??0)<q&&augment(a)){}
 const reservations=[...assigned].flatMap(([actor,ts])=>[...ts].map(target=>({actor,target,type:preferred.get(actor)?.get(target)??"ORDINARY" as const})));
 return {reservations,unfilled:[...requested].flatMap(([actor,q])=>q>(assigned.get(actor)?.size??0)?[{actor,count:q-(assigned.get(actor)?.size??0)}]:[]),retainedEdges,truncated};
}
/** Frozen observed opening-intent proposal, not a best response: recalculate
 * residual reservations on the current observation, submit only ready actor
 * actions, and never know an actor's next actual contact. Keep actual newly
 * selected outgoing commitments across later observations; no free retry.
 * This is a comparator for allocation coverage, not a battle strategy. */
export function repairedOpeningController(start:World,opening:readonly Reservation[],edgeLimit=Infinity):Controller{
 const initialWarIds=new Set(start.fronts.map(f=>f.id));
 const pairs=new Map<number,Reservation[]>();for(const r of opening){const row=pairs.get(r.actor)??[];if(!row.some(x=>x.target===r.target))row.push(r);pairs.set(r.actor,row);}
 return (w,ready)=>{
  // Build remaining quota from submitted plan count minus actual new outgoing
  // wars from this opening; existing wars only occupy slots, not plan count.
  const remaining:Reservation[]=[];
  const newWars=new Map<number,number[]>();
  for(const f of w.fronts)if(!initialWarIds.has(f.id)&&pairs.has(f.a)){
   const row=newWars.get(f.a)??[];row.push(f.b);newWars.set(f.a,row);
  }
  for(const [actor,planned] of pairs){
   const committed=newWars.get(actor)??[];
   const actualTargets=new Set(committed);
   const remainingCount=Math.max(0,planned.length-committed.length);
   remaining.push(...planned.filter(r=>!actualTargets.has(r.target)).slice(0,remainingCount));
  }
  const plan=repairReservations(w,remaining,edgeLimit);
  const first=new Map<number,Reservation>();
  for(const r of plan.reservations)if(!first.has(r.actor))first.set(r.actor,r);
  return ready.flatMap(actor=>{
   const r=first.get(actor);
   return r?[{kind:"declare" as const,...r}]:[];
  });
 };

}
