import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Crosshair, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, DataTableRowDetailsRenderContext } from "@/pages/custom_table/DataTable";
import { applyGenericColumnCustomization, createGenericColumnCustomizationItems } from "@/pages/custom_table/tableCore";
import type { TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import type { TableCellModel } from "@/pages/custom_table/grid/types";
import type { JSONValue } from "@/lib/internaltypes";
import { multiCheckPath } from "./multiCheckModel";
import { RelatedTransactions } from "./multiCorroboration";
import { activeAt, binValues, makeBins, TURN_MS, type MultiOverview, type OverviewIndex, type Profile } from "./multiPatternsModel";
import { activityMatchKind } from "./multiActivityMatches";
import { UID_COLORS } from "./multiPatternsTables";
import { DevelopmentContext, developmentDetails, developmentLabel } from "./multiProgressionPresentation";
import type { Relationship, RelationshipsResult } from "./multiRelationships";
import { AllianceMarker, uidChangesCompared, uidNearCompared, profileCompared, EvidenceBand, type EvidenceFamily, changeCohortLabel, changeCohortDetails, recurringCohortDetails } from "./multiEvidencePresentation";
const percent=(n:number|null|undefined)=>n==null?"—":Math.round(100*n)+"%";
const formatter=new Intl.NumberFormat(undefined,{maximumFractionDigits:1});
const fmt=(n:number)=>formatter.format(n);
const ratio=(n:number,d:number)=>d>0?n/d:null;
const date=(n:number)=>new Date(n).toLocaleDateString(undefined,{month:"short",day:"numeric",timeZone:"UTC"});
const tones=["text-muted-foreground","text-foreground","text-indigo-700 dark:text-indigo-300 bg-indigo-500/10","text-teal-700 dark:text-teal-300 bg-teal-500/10"];
function metric(value:number|null,label:string|undefined,details:string,tone=1,band?:{family:EvidenceFamily;strength:number}):TableCellModel {
    if(value==null||!Number.isFinite(value))return {view:{kind:"empty"},sortValue:null,inspectText:details};
    return {view:{kind:"custom",rendererKey:"metric",props:{label:label??fmt(value),tone,family:band?.family??null,strength:band?.strength??null,details}},sortValue:value,exportText:String(value),inspectText:details};
}
const renderMetric={metric:({label,tone,family,strength,details}:Readonly<Record<string,JSONValue>>)=>family?<EvidenceBand family={family as EvidenceFamily} value={String(label)} strength={Number(strength)} title={String(details)}/>:<span className={"block px-1 rounded-sm tabular-nums text-right "+tones[Number(tone)]}>{String(label)}</span>};
export function NationIdentity({n,choose,compact=false}:{n:Profile;choose:(id:number)=>void;compact?:boolean}){
    return <div className="flex min-w-0 items-center gap-0.5">
        <AllianceMarker nation={n}/>
        {compact?<Link to={multiCheckPath(n.nationId)} state={{multiBack:true}} className="font-medium text-primary hover:underline block truncate" title={"Check "+n.nationName}>{n.nationName}</Link>:<><GridEntityIdentity kind="nation" id={n.nationId} name={n.nationName} inspect={<Link to={multiCheckPath(n.nationId)} state={{multiBack:true}} className="block truncate font-medium text-primary hover:underline" title={"Check "+n.nationName}>{n.nationName}</Link>}/>
        <Button variant="ghost" size="icon" className="ml-auto size-6 shrink-0 pointer-coarse:size-9" onClick={()=>choose(n.nationId)} title={"Compare "+n.nationName} aria-label={"Compare "+n.nationName}><Crosshair className="size-3.5"/></Button></>}
    </div>;
}
export function PairEvidenceDetail({pair,data,index,days,chooseAnchor,narrow,chooseGroup,uidColors}:{pair:Relationship;data:MultiOverview;index:OverviewIndex;days:string;chooseAnchor:(id:number)=>void;narrow:boolean;chooseGroup?:(id:number)=>void;uidColors?:ReadonlyMap<number,string>}){
    const a=index.nations.get(pair.a)!,b=index.nations.get(pair.b)!;
    const [weekly,setWeekly]=useState(false),[week,setWeek]=useState(0);
    const end=weekly?data.lastTurn-84*week:data.lastTurn, first=weekly?Math.max(data.firstTurn,end-83):data.firstTurn;
    const bins=makeBins(first,end,weekly);
    const sharedIds=[...pair.uid.shared].sort((a,b)=>(index.byGroup.get(a)?.globalWindowCount??Infinity)-(index.byGroup.get(b)?.globalWindowCount??Infinity)||a-b);
    const colors=new Map(sharedIds.map((id,i)=>[id,uidColors?(uidColors.get(id)??"#94a3b8"):(UID_COLORS[i]??"#94a3b8")]));
    const shared=binValues(bins,data.firstTurn,i=>Number(activeAt(a.bits,i)&&activeAt(b.bits,i)),1);
    const uid=pair.uid, activity=pair.activity;
    const rareChoices=[...(pair.profile?.fields.filter(f=>f.match&&!f.defaultMatch&&f.globalCount!=null&&f.globalCount<=32).map(f=>f.label)??[]),...(pair.profile?.sameLand&&!pair.profile.modalLand&&pair.profile.landCount!=null&&pair.profile.landCount<=32?["Map"]:[])];
    return <div className={"space-y-1 py-1 min-w-0 "+(narrow?"w-[calc(100vw-4rem)] max-w-full":"w-full max-w-[960px]")}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <label><select aria-label="Pair activity resolution" className="h-7 rounded border bg-background px-1" value={weekly?"turns":"days"} onChange={e=>{setWeekly(e.target.value==="turns");setWeek(0);}}><option value="days">Days</option><option value="turns">Turns · 7 days</option></select></label>
            {weekly&&<><Button size="icon" variant="ghost" className="size-6" disabled={first<=data.firstTurn} aria-label="Earlier pair week" onClick={()=>setWeek(w=>w+1)}><ChevronLeft className="size-3.5"/></Button><Button size="icon" variant="ghost" className="size-6" disabled={week===0} aria-label="Later pair week" onClick={()=>setWeek(w=>w-1)}><ChevronRight className="size-3.5"/></Button></>}
            <span className="inline-flex items-center gap-1"><i className="size-2.5 bg-teal-500"/> Recorded activity <i className="size-2.5 bg-cyan-300"/> Shared turns</span>
            
        </div>
        <div className="grid gap-x-2 gap-y-1 items-center grid-cols-[minmax(108px,124px)_minmax(0,1fr)] sm:grid-cols-[minmax(85px,150px)_minmax(0,1fr)]">
            <span className="text-[10px] text-muted-foreground">UTC</span><div className="flex justify-between text-[10px] tabular-nums text-muted-foreground"><span>{date(first*TURN_MS)}</span><span>{date(Math.floor((first+end)/2)*TURN_MS)}</span><span>{date(end*TURN_MS)}</span></div>
            {[a,b].map(n=>{
                const values=binValues(bins,data.firstTurn,i=>Number(activeAt(n.bits,i)),1);
                return <div key={n.nationId} className="contents"><div className="flex items-center min-w-0 gap-0.5"><AllianceMarker nation={n}/><Link to={multiCheckPath(n.nationId)} state={{multiBack:true}} className="truncate text-xs font-medium text-primary hover:underline" title={"Check "+n.nationName}>{n.nationName}</Link>{narrow&&<Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={"Compare "+n.nationName} title={"Compare "+n.nationName} onClick={()=>chooseAnchor(n.nationId)}><Crosshair className="size-3.5"/></Button>}</div>
                <svg role="img" aria-label={n.nationName+" activity and UID observations"} viewBox={"0 0 "+bins.length*10+" 22"} preserveAspectRatio="none" className="h-7 w-full">
                    {bins.map((bin,i)=>{
                        const changes=n.uidObservations.filter(o=>o.observedAtMs>=bin.from*TURN_MS&&o.observedAtMs<(bin.to+1)*TURN_MS);
                        return <g key={bin.from}><rect x={i*10} y={4} width={9} height={17} fill={values[i]?"#14b8a6":"currentColor"} opacity={values[i]?.2+.8*values[i]:.08}><title>{bin.label}: {Math.round(values[i]*(bin.to-bin.from+1))} recorded active turns</title></rect>
                        {shared[i]>0&&<rect x={i*10} y={16} width={9} height={5} fill="#67e8f9" opacity={.35+.65*shared[i]}><title>{Math.round(shared[i]*(bin.to-bin.from+1))} shared turns</title></rect>}
                        {changes.map((o,j)=><rect key={j} x={i*10+j*(9/changes.length)} y={0} width={Math.max(1,9/changes.length)} height={5} fill={colors.get(o.groupId)??"#94a3b8"}><title>UID {o.groupId} observed {new Date(o.observedAtMs).toISOString()}</title></rect>)}</g>;
                    })}
                </svg></div>;
            })}
        </div>
        {pair.uid.shared.length>0&&<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><span className="text-muted-foreground">Observed UIDs</span>{sharedIds.slice(0,UID_COLORS.length).map(id=>{
            const g=index.byGroup.get(id);return <button type="button" key={id} disabled={!chooseGroup} onClick={()=>chooseGroup?.(id)} className="inline-flex items-center gap-1 hover:underline disabled:no-underline" title={"UID "+id+" · global observed nations: "+g?.globalWindowCount+" · latest live: "+(g?.globalLatestLiveCount??"unknown")}><i className="size-2 rounded-sm" style={{backgroundColor:colors.get(id)}}/>UID {id} <span className="text-muted-foreground">{g?.globalWindowCount??"?"} nations</span></button>;
        })}{sharedIds.length>UID_COLORS.length&&chooseGroup&&<select value="" aria-label="Other shared UIDs" className="max-w-36 bg-background border rounded px-1" onChange={e=>chooseGroup(Number(e.target.value))}><option value="" disabled>+{sharedIds.length-UID_COLORS.length} UIDs (gray)</option>{sharedIds.slice(UID_COLORS.length).map(id=><option key={id} value={id}>UID {id} · {index.byGroup.get(id)?.globalWindowCount} nations</option>)}</select>}</div>}
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
            {activity?.comparable&&<span title="Expected shared active turns based on weekly playing schedules"><strong>{activity.shared}</strong> shared turns <span className="text-muted-foreground">vs {fmt(activity.expected)} expected</span></span>}
            {activity?.comparable&&activityMatchKind(activity)==="adjacent"&&<span title="Opposite adjacent turns, not evidence of actual account switching"><strong>{activity.adjacent.total}</strong> adjacent turns <span className="text-muted-foreground">vs {fmt(activity.adjacent.expected)} expected</span></span>}
            {rareChoices.length>0&&<span className="text-amber-700 dark:text-amber-300" title="Matching uncommon profile choices">Same {rareChoices.map(c=>c.toLowerCase()).join(", ")}</span>}
        </div>
        {pair.progression&&data.progression&&<DevelopmentContext summary={pair.progression.summary} window={data.progression}
            defaults={Number(pair.progression.defaultA===true)+Number(pair.progression.defaultB===true)}
            profilesKnown={Number(pair.progression.defaultA!=null)+Number(pair.progression.defaultB!=null)} memberCount={2}/>}
        <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Exact comparison</summary>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1 text-xs">
            {uid.shared.length>0&&<span title={uid.shared.length+" known shared UIDs including older observations; selected-period observation counts A/B"}><strong>{uid.observedBoth}</strong> shared of {uid.freshCountA}/{uid.freshCountB} observed UIDs{uid.shared.length>uid.observedBoth&&<> · {uid.shared.length-uid.observedBoth} older</>}</span>}
            {uidChangesCompared(pair)&&<span title={uid.medianTransitionLagHours!=null?"Median "+fmt(uid.medianTransitionLagHours)+"h apart; fetch observations":"Matching directed changes within 24h"}><strong>{uid.matchedTransitions}</strong> of {uid.transitionCountA}/{uid.transitionCountB} changes · {uid.matchedTransitionDays}d</span>}
            {uid.recurringCohort&&<span title={recurringCohortDetails(pair)}><strong>{uid.recurringCohort.globalCount.toLocaleString()}</strong> nations in both changes</span>}
            {uid.transitionCohort&&<span title={changeCohortDetails(pair)}><strong>{changeCohortLabel(pair,false)}</strong> nations/change</span>}
            {pair.network&&<span title="Full cached report neighborhoods; smaller directional overlap"><strong>{pair.network.commonNeighbors}</strong> common neighbors · {percent(pair.network.neighborOverlap)}</span>}
            {pair.profile&&pair.profile.rareCount>0&&<span className="text-amber-700 dark:text-amber-300" title="Matching uncommon profile choices and their global populations">{[...pair.profile.fields.filter(f=>f.match&&!f.defaultMatch&&f.globalCount!=null&&f.globalCount<=32).map(f=>f.label+" ("+f.globalCount+")"),...(pair.profile.sameLand&&!pair.profile.modalLand&&pair.profile.landCount!=null&&pair.profile.landCount<=32?["Map ("+pair.profile.landCount+")"]:[])].join(" · ")}</span>}
        </div>

        </details>
        <RelatedTransactions members={[a,b]} days={days}/>
    </div>;
}
export function RelationshipTable({data,index,result,chooseAnchor,days,narrow,anchorId,chooseGroup,developmentFirst=false}:{data:MultiOverview;index:OverviewIndex;result:RelationshipsResult;chooseAnchor:(id:number)=>void;days:string;narrow:boolean;anchorId?:number;chooseGroup?:(id:number)=>void;developmentFirst?:boolean}){
    const byKey=useMemo(()=>new Map(result.pairs.map(p=>[p.key,p])),[result]);
    const reportById=useMemo(()=>new Map(data.networkReports.map(n=>[n.nationId,n])),[data.networkReports]);
    const rows=useMemo(()=>result.pairs.map(p=>[p.key,index.nations.get(p.a)!.nationName,index.nations.get(p.b)!.nationName,
        p.uid.known?p.uid.observedBoth:null,p.uid.smallest,uidChangesCompared(p)?p.uid.matchedTransitions:null,uidNearCompared(p)?p.uid.nearDays:null,
        p.network?.neighborOverlap??null,p.activity?.comparable?ratio(p.activity.shared,p.activity.expected):null,p.activity?.comparable?ratio(p.activity.adjacent.total,p.activity.adjacent.expected):null,
        p.profile?.sameLand==null?null:p.profile.sameLand?(p.profile.landCount??0):0,p.profile?.matchCount??null,p.profile?.defaults??null,p.ageGap,
        p.sharedIpsA==null&&p.sharedIpsB==null?null:Math.max(p.sharedIpsA??0,p.sharedIpsB??0),p.activity?.overlap??null,p.profile?.rarest??null,(p.uid.freshCombination??p.uid.combination)?.globalWindowCount??null,index.nations.get(p.a)!.nationName+" / "+index.nations.get(p.b)!.nationName,index.nations.get(p.a===anchorId?p.b:p.a)!.nationName,p.uid.transitionCohort?.max??null,p.activity?.comparable?(activityMatchKind(p.activity)==="adjacent"?p.activity.adjacent.total-p.activity.adjacent.expected:p.activity.excess):null,p.uid.recurringCohort?.globalCount??null,p.progression?.summary.globalCount??null] as JSONValue[]),[result,index,anchorId]);
    const columns=useMemo<ConfigColumns[]>(()=>{
        const identity=(i:1|2):ConfigColumns=>({index:i,title:i===1?"Nation A":"Nation B",width:155,pinIdentity:i===1,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"relation-nation",props:{id:i===1?byKey.get(String(row[0]))!.a:byKey.get(String(row[0]))!.b}},sortValue:String(v),filterText:String(v),exportText:String(v)}),
            customCellRenderers:{"relation-nation":({id})=><NationIdentity n={index.nations.get(Number(id))!} choose={chooseAnchor}/>}}
        );
        const col=(i:number,title:string,width:number,headerTitle:string,get:(p:Relationship)=>TableCellModel):ConfigColumns=>({index:i,title,width,headerTitle,type:"number",align:"end",cell:(_,{row})=>get(byKey.get(String(row[0]))!),customCellRenderers:i===23?{...renderMetric,"development-pair":({key})=>{const dev=byKey.get(String(key))!.progression!;return <div className="text-xs leading-tight tabular-nums" title={developmentDetails(dev.summary,data.progression!)}><span className="text-sky-700 dark:text-sky-300">{developmentLabel(dev.summary)}</span><span className="block text-[10px] text-muted-foreground">{dev.summary.globalCount} worldwide{dev.defaultA===true&&dev.defaultB===true?" · both default-like":""}</span></div>;}}:renderMetric});
        const profile=(p:Relationship)=>p.profile?.fields.map(f=>f.label+": "+(f.match?"same"+(f.defaultMatch?" (default)":"")+" · "+f.globalCount+" global":"different")).join("\n")??"No comparable snapshot";
        const pairColumn:ConfigColumns={index:18,title:"Nation pair",width:156,pinIdentity:true,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"compact-pair",props:{key:row[0]}},sortValue:String(v),filterText:String(v),exportText:String(v)}),
            customCellRenderers:{"compact-pair":({key})=>{const pair=byKey.get(String(key))!;return <div className="grid gap-0.5 min-w-0">{[pair.a,pair.b].map(id=>{const n=index.nations.get(id)!;return <span key={id} className="flex items-center gap-1 min-w-0"><AllianceMarker nation={n}/><Link to={multiCheckPath(id)} state={{multiBack:true}} className="truncate font-medium text-primary hover:underline" title={"Check "+n.nationName+" · "+(n.allianceName||"Unaffiliated")}>{n.nationName}</Link></span>;})}</div>;}}};
        const counterpart:ConfigColumns={index:19,title:"Related nation",width:narrow?152:235,pinIdentity:true,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"counterpart",props:{key:row[0]}},sortValue:String(v),filterText:String(v),exportText:String(v)}),
            customCellRenderers:{counterpart:({key})=>{const p=byKey.get(String(key))!,n=index.nations.get(p.a===anchorId?p.b:p.a)!;return <div className="min-w-0"><NationIdentity n={n} choose={chooseAnchor}/><span className="block truncate text-[10px] text-muted-foreground" title={n.allianceName}>{n.allianceName||"Unaffiliated"} · {n.cities}c</span></div>;}}};
        return [counterpart,pairColumn,identity(1),identity(2),
            col(3,"Shared UIDs",94,"UIDs observed for both in the period; older known associations shown separately",p=>{
                const u=p.uid;
                const label=String(u.observedBoth)+(u.shared.length>u.observedBoth?" +"+(u.shared.length-u.observedBoth)+" old":"");
                const detail=u.shared.map(id=>"UID "+id+": "+(index.byGroup.get(id)?.globalWindowCount??"?")+" nations globally · "+(u.freshShared.includes(id)?"observed for both":"at least one older observation")).join("\n");
                return metric(u.known?u.observedBoth:null,label,(u.known?u.observedBoth+" shared UIDs observed for both of "+u.freshCountA+" / "+u.freshCountB+" distinct in-period UIDs (A/B).\n":"")+(detail||"No known shared UID"+(!u.known?" (history unavailable)":"")),1,{family:"uid",strength:1-Math.exp(-u.observedBoth/2)});
            }),
            col(4,"Rarest UID",83,"Smallest global population across all shared cached UIDs, including older associations",p=>metric(p.uid.smallest,undefined,p.uid.shared.map(id=>{const g=index.byGroup.get(id);return "UID "+id+": "+g?.globalWindowCount+" total; "+(g?.globalWindowLiveCount??"?")+" live, "+(g?.globalLatestLiveCount??"?")+" latest live · "+(p.uid.freshShared.includes(id)?"observed for both":"at least one older observation");}).join("\n")||"No known shared UID",(p.uid.freshSmallest??Infinity)<=8&&p.uid.freshSmallest===p.uid.smallest?2:0)),
            col(17,"Joint UID reach",100,"Global population associated with two shared UIDs; prefers pairs of UIDs observed for both during this period",p=>{
                const fresh=p.uid.freshCombination,c=fresh??p.uid.combination;
                return metric(c?.globalWindowCount??null,c?fmt(c.globalWindowCount)+(fresh?"":" hist."):undefined,c?"UID "+c.firstGroupId+" + "+c.secondGroupId+": "+c.globalWindowCount+" globally; "+c.globalWindowLiveCount+" currently live. "+(fresh?"Both UIDs observed for both nations during this period.":"At least one UID includes older observations.")+(p.uid.combination&&p.uid.combination!==c?" Smallest including historical associations: "+p.uid.combination.globalWindowCount+".":""):"No comparable joint frequency",1,{family:"uid",strength:fresh?Math.min(1,4/Math.max(1,fresh.globalWindowCount)):0});
            }),
            col(5,"UID change days",106,"Distinct dates with one-to-one matching directed UID changes within 24h; fetch observations, not sessions",p=>metric(uidChangesCompared(p)?p.uid.matchedTransitionDays:null,undefined,(!uidChangesCompared(p)?"Changes not comparable: both histories need unambiguous UID transitions. ":"")+"Matched "+p.uid.matchedTransitions+" of "+p.uid.transitionCountA+" / "+p.uid.transitionCountB+" changes; "+p.uid.matchedTransitionDays+" dates; median offset "+(p.uid.medianTransitionLagHours==null?"unknown":fmt(p.uid.medianTransitionLagHours)+"h")+"; "+p.uid.observedBoth+" UIDs observed for both, "+(p.uid.shared.length-p.uid.observedEither)+" boundary-only; same latest: "+(p.uid.sameLatest?"yes":"no"),1,{family:"uid",strength:1-Math.exp(-p.uid.matchedTransitionDays/4)})),
            col(22,"Repeat cohort",98,"Smallest recurring population across separate directed changes; larger overlap used where dates admit alternative windows",p=>metric(p.uid.recurringCohort?.globalCount??null,undefined,recurringCohortDetails(p),1,{family:"uid",strength:p.uid.recurringCohort?Math.min(1,4/p.uid.recurringCohort.globalCount):0})),
            col(20,"Nations/change",96,"Distinct cached nations making each matched directed UID change in its two UTC dates; range across changes",p=>metric(p.uid.transitionCohort?.max??null,changeCohortLabel(p)??undefined,changeCohortDetails(p),1,{family:"uid",strength:p.uid.transitionCohort?Math.min(1,4/Math.max(1,p.uid.transitionCohort.max)):0})),
            col(6,"Near dates",79,"Distinct dates of matching UID observations within 24 hours; not simultaneous logins",p=>metric(uidNearCompared(p)?p.uid.nearDays:null,undefined,(!uidNearCompared(p)?"No unambiguous UID observations for both in the period. ":"")+p.uid.nearChanges+" matched observations within 24h on "+p.uid.nearDays+" dates. Fetch times, not session times.",p.uid.nearDays>1?2:p.uid.nearDays?1:0)),
            col(7,"Common neighbors",103,"Common neighbors in full cached reports, not just selected nations; number · smaller directional fraction",p=>{
                const a=reportById.get(p.a),b=reportById.get(p.b);
                const counts=(n:typeof a)=>n?.neighborCount??"—";
                return metric(p.network?.commonNeighbors??null,p.network?p.network.commonNeighbors+" · "+percent(p.network.neighborOverlap):undefined,p.network?"Common neighbors: "+p.network.commonNeighbors+"; report breadth A/B: "+counts(a)+" / "+counts(b)+"; IP-weight overlap: "+percent(p.network.ipOverlap)+"; report dates: "+[a,b].map(n=>n?date(n.updatedAtMs):"—").join(" / "):"No comparable cached network reports",(p.network?.commonNeighbors??0)>=2&&(p.network?.neighborOverlap??0)>=.5?2:0);
            }),
            col(21,"Extra active turns",122,"Observed shared or opposite adjacent active turns above the weekly schedule expectation. Shows adjacent surplus when the existing adjacent-activity criterion qualifies and shared activity does not; otherwise shared surplus.",p=>{
                const a=p.activity,adjacent=a?.comparable&&activityMatchKind(a)==="adjacent";
                const actual=adjacent?a!.adjacent.total:a?.shared,expected=adjacent?a!.adjacent.expected:a?.expected;
                const delta=a?.comparable&&actual!=null&&expected!=null?actual-expected:null;
                return metric(delta,delta==null?undefined:(delta>0?"+":"")+Math.round(delta)+(adjacent?" adjacent":" shared"),delta==null?"Not enough comparable activity":actual+" "+(adjacent?"opposite adjacent":"shared")+" active turns vs "+fmt(expected!)+" expected; "+(adjacent?a!.adjacent.excessWeeks:a!.excessWeeks)+" weeks above expectation",1,{family:"timing",strength:delta==null?0:1-Math.exp(-Math.max(0,delta)/(12*index.count/360))});
            }),
            col(8,"Shared turns",97,"Observed shared active turns / expected for their weekly playing schedules",p=>{const a=p.activity,v=a?.comparable?a.excess:null;return metric(v,a?.comparable?a.shared+" / "+fmt(a.expected):undefined,a?"Shared "+a.shared+" / expected "+fmt(a.expected)+"; excess "+fmt(a.excess)+"; "+a.sharedDays+" dates, "+a.excessWeeks+" weeks above expectation; coverage A/B "+percent(a.coverageA)+" / "+percent(a.coverageB):"Not enough comparable activity",a&&activityMatchKind(a)==="coactivity"?3:0);}),
            col(9,"Adjacent turns",98,"Observed adjacent opposite activity / expected; not actual account switching",p=>{const a=p.activity?.adjacent,v=p.activity?.comparable&&a?a.total-a.expected:null;return metric(v,a?a.total+" / "+fmt(a.expected):undefined,a?"A→B "+a.aToB+" / expected "+fmt(a.expectedAToB)+"; B→A "+a.bToA+" / expected "+fmt(a.expectedBToA)+"; "+a.excessWeeks+" weeks above expectation":"Not enough comparable activity",p.activity&&activityMatchKind(p.activity)==="adjacent"?3:0);}),
            col(10,"Map location",88,"Global frequency of matching chosen map coordinates; not city land purchased",p=>metric(p.profile?.sameLand==null?null:p.profile.sameLand?p.profile.landCount??0:0,p.profile?.sameLand?String(p.profile.landCount??"?"):"Different",p.profile?.sameLand?"Same location · "+p.profile.landCount+" global"+(p.profile.modalLand?" · modal location":""):"Location different or unknown",p.profile?.sameLand&&!p.profile.modalLand&&(p.profile.landCount??Infinity)<=32?2:0)),
            ...(data.progression?[col(23,"Development",142,"Worldwide population sharing the same founded day and weekly city and war-counter changes",p=>{
                const dev=p.progression;
                if(!dev)return metric(null,undefined,"No matching development cohort");
                const both=dev.defaultA===true&&dev.defaultB===true;
                return {view:{kind:"custom",rendererKey:"development-pair",props:{key:p.key}},sortValue:dev.summary.globalCount,
                    inspectText:developmentDetails(dev.summary,data.progression!)+"\n"+(both?"Both default-like profiles":dev.defaultA==null||dev.defaultB==null?"Profile comparison incomplete":"Not both default-like")};
            })]:[]),
            col(11,"Uncommon choices",114,"Number of matching uncommon profile choices, including map location",p=>metric(profileCompared(p)?p.profile!.rareCount:null,undefined,profile(p)+(p.profile?.sameLand?"\nSame map location · "+p.profile.landCount+" nations":""),1,{family:"profile",strength:(p.profile?.rareCount??0)/5})),
            col(12,"Defaults",67,"Both use modal map location, no portrait, or dollar currency where known",p=>metric(p.profile?.defaults??null,p.profile?p.profile.defaults+"/"+p.profile.knownDefaults:undefined,"Common defaults are weak context, not individual evidence",0)),
            col(13,"Age gap (d)",80,"Days between nation creation dates",p=>metric(p.ageGap,undefined,"Days between creation dates",0)),
            col(14,"Shared IPs",80,"Directed cached shared-IP counts, A→B / B→A",p=>metric(p.sharedIpsA==null&&p.sharedIpsB==null?null:Math.max(p.sharedIpsA??0,p.sharedIpsB??0),(p.sharedIpsA??"—")+" / "+(p.sharedIpsB??"—"),"Last reported shared access A/B: "+[p.lastAccessA,p.lastAccessB].map(v=>v?new Date(v).toISOString():"unknown").join(" / "))),
            col(15,"Turn overlap",84,"Shared active turns divided by union of recorded active turns",p=>metric(p.activity?.overlap??null,percent(p.activity?.overlap),"Directional coverage A/B: "+percent(p.activity?.coverageA)+" / "+percent(p.activity?.coverageB))),
            col(16,"Rarest profile",93,"Smallest global frequency of a shared non-default cosmetic choice",p=>metric(p.profile?.rarest??null,undefined,profile(p),(p.profile?.rarest??Infinity)<=32?2:0)),
        ];
    },[byKey,index,chooseAnchor,reportById,anchorId,narrow,data.progression]);
    const cohortColumn=data.uidTransitionOverlaps&&!data.uidTransitionOverlapsOmitted?22:20;
    const [wideItems,setWideItems]=useState<TableColumnCustomizationItem[]>(()=>createGenericColumnCustomizationItems((anchorId!=null?[19,5,cohortColumn,3,17,21,11,...(data.progression?[23]:[]),4]:[1,2,5,cohortColumn,3,17,21,11,...(data.progression?[23]:[]),4]).map(id=>columns.find(c=>c.index===id)!)));
    const [narrowItems,setNarrowItems]=useState<TableColumnCustomizationItem[]>(()=>createGenericColumnCustomizationItems((anchorId!=null?[19,5,cohortColumn,21,11,...(data.progression?[23]:[]),3,17,4]:[18,5,cohortColumn,21,11,...(data.progression?[23]:[]),3,17,4]).map(id=>columns.find(c=>c.index===id)!)));
    const items=narrow?narrowItems:wideItems,setItems=narrow?setNarrowItems:setWideItems;
    const availableItems=useMemo(()=>createGenericColumnCustomizationItems(columns.filter(c=>anchorId!=null?![1,2,18].includes(c.index):narrow?![1,2,19].includes(c.index):![18,19].includes(c.index))),[columns,narrow,anchorId]);
    const visible=useMemo(()=>{const ordered=applyGenericColumnCustomization(columns,items);if(!developmentFirst)return ordered;const at=ordered.findIndex(c=>c.index===23);if(at<0)return ordered;const [column]=ordered.splice(at,1);ordered.splice(anchorId!=null||narrow?1:2,0,column);return ordered;},[columns,items,developmentFirst,anchorId,narrow]);
    const [expanded,setExpanded]=useState<(string|number)[]>([]);
    const details=useCallback(({row}:DataTableRowDetailsRenderContext)=>{const pair=byKey.get(String(row.id));return pair?<PairEvidenceDetail key={pair.key} pair={pair} data={data} index={index} days={days} narrow={narrow} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup}/>:null;},[byKey,data,index,days,narrow,chooseAnchor,chooseGroup]);
    return <InMemoryDataTable data={rows} columnsInfo={visible} getRowId={row=>String(row[0])} showIndexColumn={false}
        showFilters showCustomize searchLabel="Search relationships" density="compact" preferVirtualized={rows.length>60} showExports={false}
        columnCustomization={{items,availableItems,onApply:setItems}} rowDetailsMode="client" expandedRowIds={expanded} onExpandedRowIdsChange={ids=>setExpanded(ids.slice(-1))} renderRowDetails={details}/>;
}
