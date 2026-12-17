/** Proactive capability retrieval. Potential uses are NOT casualties:
 * legal hostile uses that the incumbent never chose can still seed an
 * operation. Probe actual directed declaration/strike and actual affordable
 * acquisition across a common calendar boundary. */
import {resolveIntent,type Controller,type Intent,strike} from "./contact-scheduler.ts";
import {activeFor,advanceCalendar,buyable,canAct,canDeclare,declarationIndex,indexWorld,moves,nation,opposite,projectParticipants,unitValue,units,DAILY_RESET_TURNS,type World,type Unit,type Side,type Move} from "./world.ts";
import {localReply} from "./routine-policy.ts";

export interface CapabilityWitness {actor:number;victim:number;lane:Unit;loss:number;turn:number;offset:number;source:"current"|"recovery";producer:"active"|"declare"|"purchase"}
const other=(f:{a:number;b:number},a:number)=>f.a===a?f.b:f.a;
function hit(w:World,a:number,v:number,lane:Unit):Move|undefined{
 return moves(w,nation(w,a).side,a).filter(m=>m.target===v).sort((x,y)=>y.outcome.targetLosses[lane]-x.outcome.targetLosses[lane])[0];
}
/** Reuse authoritative legal checks in a complete actor/victim incidence
 * projection. The declaration is a separate prerequisite; conditional
 * attack follows only if an additional contact exists. */
export function prospectiveUse(w:World,a:number,v:number,lane:Unit):{loss:number;producer:CapabilityWitness["producer"]}|undefined{
 if(!canAct(w,a))return;
 const local=projectParticipants(w,[a,v]);
 const existing=activeFor(local,a).some(f=>other(f,a)===v);
 if(existing){
  const m=hit(local,a,v,lane);if(m)return {loss:m.outcome.targetLosses[lane],producer:"active"};
 }else if(canDeclare(local,nation(local,a),nation(local,v))){
  const r=resolveIntent(local,{kind:"declare",actor:a,target:v,type:"ORDINARY"});
  if(r.status==="executed"){
   const m=hit(r.world,a,v,lane);if(m)return {loss:m.outcome.targetLosses[lane],producer:"declare"};
  }
 }
}
export function capabilityWitnesses(w:World,side:Side,victims:readonly number[],lane:Unit):CapabilityWitness[]{
 const out:CapabilityWitness[]=[],seen=new Map<string,CapabilityWitness>();
 const remember=(e:CapabilityWitness)=>{
  if(e.loss<=0)return;
  const k=e.actor+":"+e.victim+":"+e.source,old=seen.get(k);
  if(!old||old.loss<e.loss)seen.set(k,e);
 };
 const probe=(s:World,source:CapabilityWitness["source"])=>{
  const idx=declarationIndex(s);
  for(const victim of victims){
   const a=new Set([...activeFor(s,victim).map(f=>other(f,victim)),...idx.declarers(victim).map(n=>n.id)]);
   for(const actor of a){
    if(nation(s,actor).side===side)continue;
    const use=prospectiveUse(s,actor,victim,lane);
    if(use)remember({actor,victim,lane,loss:use.loss,producer:use.producer,turn:s.turn,offset:0,source});
    // Elective variant: actual one-purchase contact before an actual
    // reachable response. Does not assume arbitrary money or a max build.
    if(source==="recovery"&&s.campaign?.autoPurchase===false){
     const p=projectParticipants(s,[actor,victim]),n=nation(p,actor);
     for(const unit of units){
      const quantity=Math.floor(buyable(n,unit,p,Infinity,n.capacity?.[unit]??n.desired[unit]));if(!quantity)continue;
      const r=resolveIntent(p,{kind:"buy",actor,unit,quantity});if(r.status!=="executed")continue;
      const next=prospectiveUse(r.world,actor,victim,lane);
      if(next)remember({actor,victim,lane,loss:next.loss,producer:"purchase",turn:s.turn,offset:0,source});
     }
    }
   }
  }
 };
 probe(w,"current");
 const boundary=w.turn+(DAILY_RESET_TURNS-w.turn%DAILY_RESET_TURNS);
 if(boundary<w.endTurn){
  let s=w;const noRefill=Object.fromEntries(w.nations.map(n=>[n.id,{}]));
  while(s.turn<boundary)s=advanceCalendar(s,noRefill);
  // Actual purchase allowance has reset; automatic replacement model
  // first buys at the following calendar boundary. Exercise it at least
  // once when the scenario admits the next turn.
  if(s.campaign?.autoPurchase!==false&&s.turn+1<s.endTurn)s=advanceCalendar(s,noRefill);
  probe(s,"recovery");
 }
 out.push(...seen.values());
 return out.sort((a,b)=>b.loss-a.loss||a.turn-b.turn||a.actor-b.actor);
}
/** A separate synthetic opponent posture: actually pursue the declared
 * cohort through present legal attacks, useful legal new wars, and
 * affordable recovery when available. Explicit stress scenario; not
 * inferred human behavior. One choice per observed contact. */
export function cohortPressure(victims:readonly number[],lane:Unit):Controller{
 return (w,ready)=>{
  const idx=declarationIndex(w),wanted=new Set(victims);
  return ready.map(a=>{
   const current=moves(w,w.next,a).filter(m=>wanted.has(m.target)).sort((x,y)=>y.outcome.targetLosses[lane]-x.outcome.targetLosses[lane]);
   const best=current[0];
   const target=idx.targets(a).filter(n=>wanted.has(n.id)).map(n=>({id:n.id,use:prospectiveUse(w,a,n.id,lane)})).filter(x=>x.use&&x.use.loss>0).sort((x,y)=>y.use!.loss-x.use!.loss)[0];
   if(best&&best.outcome.targetLosses[lane]>0&&(!target||best.outcome.targetLosses[lane]>=target.use!.loss))return strike(best);
   if(target)return {kind:"declare",actor:a,target:target.id,type:"ORDINARY"} as Intent;
   if(best&&best.outcome.targetLosses[lane]>0)return strike(best);
   const n=nation(w,a),qty=Math.floor(buyable(n,lane,w,Infinity,n.capacity?.[lane]??n.desired[lane]));
   if(qty>0&&w.campaign?.autoPurchase===false)return {kind:"buy",actor:a,unit:lane,quantity:qty};
   return localReply(w,a,"pressure");
  });
 };
}
