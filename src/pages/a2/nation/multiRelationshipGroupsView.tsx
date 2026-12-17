import { useMemo, useState, useRef } from "react";
import { ArrowLeft, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { JSONValue } from "@/lib/internaltypes";
import { type EvidenceGroup } from "./multiRelationshipGroups";
import { NationIdentity, PairEvidenceDetail, RelationshipTable } from "./multiRelationshipTable";
import { NationTable, Pager, timelineColumn, UID_COLORS, type ViewContext } from "./multiPatternsTables";
import { RelatedTransactions } from "./multiCorroboration";
import { activeAt } from "./multiPatternsModel";
import type { ProgressionSnapshot } from "./multiProgression";
import { DevelopmentContext, defaultLikeCount, developmentDetails, developmentLabel } from "./multiProgressionPresentation";
import { activityMatchKind } from "./multiActivityMatches";
import { relationKey, type Relationship, type RelationshipsResult } from "./multiRelationships";
import { AllianceMarker, AllianceSummary, MemberPreview, EvidenceBand, allianceClusters, evidenceCoverage, profileCompared, uidChangesCompared, changeCohortDetails, describeRecurringCohort, type EvidenceFamily } from "./multiEvidencePresentation";

const uidTone="text-indigo-700 dark:text-indigo-300";
const activityTone="text-teal-700 dark:text-teal-300";
const profileTone="text-amber-700 dark:text-amber-300";
function transitionContext(group:EvidenceGroup){
    if(!group.transition)return null;
    const w=group.transition.witnesses;
    const counts=w.map(v=>v.globalCount).sort((a,b)=>a-b);
    const range=counts[0]===counts[1]?String(counts[0]):counts.join("–");
    const date=(ms:number)=>new Date(ms).toLocaleDateString(undefined,{month:"short",day:"numeric",timeZone:"UTC"});
    const repeated=group.transition.recurringCohort, repeat=repeated?.globalCount;
    return {range,repeat,details:(repeated?describeRecurringCohort(repeated)+"\n":"")+w.map(v=>date(v.end)+": UID "+v.fromGroupId+" → "+v.toGroupId+" · "+v.globalCount+" nations in the two-date window").join("\n")};
}

export function RelationshipGroupsTable({groups,choose,narrow,selectedKey,progression,developmentFirst=false}:{groups:EvidenceGroup[];choose:(key:string)=>void;narrow:boolean;selectedKey?:string;progression?:ProgressionSnapshot|null;developmentFirst?:boolean}){
    const byKey=useMemo(()=>new Map(groups.map(g=>[g.key,g])),[groups]);
    const rows=useMemo(()=>groups.map(g=>{
        const c=evidenceCoverage(g.pairs);
        return [g.key,g.members.map(n=>n.nationName+" "+(n.allianceName||"Unaffiliated")).join(", "),g.members.length,g.freshUidCount,g.recurrentLinks,g.timingLinks,g.profileLinks,g.freshGlobal,c.uid,c.timing,c.profile,g.progression?.globalCount??null] as JSONValue[];
    }),[groups]);
    const columns=useMemo<ConfigColumns[]>(()=>{
        const links=(i:number,knownIndex:number,title:string,headerTitle:string,family:EvidenceFamily):ConfigColumns=>({
            index:i,title,width:narrow?98:124,headerTitle,type:"number",align:"end",
            cell:(v,{row})=>{
                const g=byKey.get(String(row[0]))!;
                const context=family==="uid"?transitionContext(g):null;
                return {view:{kind:"custom",rendererKey:"links-"+i,props:{count:v,known:row[knownIndex],possible:g.possible,key:g.key}},sortValue:Number(v),inspectText:v+" of "+row[knownIndex]+" comparable pairs ("+g.possible+" possible)"+(context?"\n"+context.details:"")};
            },
            customCellRenderers:{["links-"+i]:({count,known,possible,key})=>{
                const change=family==="uid"?transitionContext(byKey.get(String(key))!):null;
                return <div className="min-w-0">
                    <EvidenceBand family={family} value={Number(known)>0?count+" / "+known:null} strength={Number(known)>0?Number(count)/Number(known):0} title={count+" of "+known+" comparable pairs; "+possible+" possible"}/>
                    {change&&<span className={"block text-[10px] leading-tight tabular-nums text-center "+uidTone} title={change.details}>{change.repeat==null?change.range+" nations/change":change.repeat+" in both changes"}</span>}
                </div>;
            }}});
        return [
            {index:1,title:"Nations / alliances",type:"string",pinIdentity:true,width:narrow?168:365,
                cell:(v,{row})=>({view:{kind:"custom",rendererKey:"members",props:{key:row[0]}},sortValue:String(v),filterText:String(v),exportText:String(v)}),
                customCellRenderers:{members:({key})=>{const g=byKey.get(String(key))!;return <MemberPreview members={g.members} narrow={narrow} selected={selectedKey===g.key} label={"Inspect group: "+g.members.map(n=>n.nationName).join(", ")} onClick={()=>choose(g.key)}/>;}}},
            {index:2,title:"Size",width:55,type:"number",align:"end"},
            links(4,8,"UID changes","Pairs with repeated matching UID changes on at least two dates / comparable pairs","uid"),
            links(5,9,"Activity links","Pairs with recurring excess shared or adjacent active turns / comparable pairs","timing"),
            links(6,10,"Profile links","Pairs with at least two uncommon choices in common / comparable pairs","profile"),
            ...(progression?[{index:11,title:"Development",width:144,type:"number",align:"end",
                headerTitle:"Worldwide population with the same founding day and weekly city and war-counter changes",
                cell:(_, {row})=>{const p=byKey.get(String(row[0]))?.progression;
                    return p?{view:{kind:"custom",rendererKey:"development",props:{key:row[0]}},sortValue:p.globalCount,inspectText:developmentDetails(p,progression)}:{view:{kind:"empty"},sortValue:null};},
                customCellRenderers:{development:({key})=>{const p=byKey.get(String(key))!.progression!;
                    return <div className="text-xs leading-tight tabular-nums" title={developmentDetails(p,progression)}>
                        <span className="text-sky-700 dark:text-sky-300">{developmentLabel(p)}</span>
                        <span className="block text-[10px] text-muted-foreground">{p.globalCount} worldwide{p.globalDefaultCount>0?" · "+defaultLikeCount(p)+" default-like":""}</span>
                    </div>;}}} satisfies ConfigColumns]:[]),
            {index:3,title:"Shared UIDs",width:91,type:"number",align:"end",headerTitle:"UIDs observed for every member during the period; earlier associations shown separately",
                cell:(v,{row})=>{const g=byKey.get(String(row[0]))!;return {view:{kind:"custom",rendererKey:"uid",props:{key:g.key}},sortValue:Number(v),inspectText:g.uidIds.length?g.freshUidCount+" of "+g.uidIds.length+" associated UIDs observed for every member in the period":"No shared UID basis"};},
                customCellRenderers:{uid:({key})=>{const g=byKey.get(String(key))!;return g.uidIds.length?<span className={(g.freshUidCount?uidTone:"text-muted-foreground")+" tabular-nums"}>{g.freshUidCount}{g.uidIds.length>g.freshUidCount&&<span className="text-muted-foreground text-[10px]"> +{g.uidIds.length-g.freshUidCount} old</span>}</span>:<span className="text-muted-foreground">—</span>;}}},
            {index:7,title:"UID reach",width:91,type:"number",align:"end",headerTitle:"Smallest global cached population associated with a fresh shared UID or joint UID association",
                cell:(v,{row})=>{const g=byKey.get(String(row[0]))!;return typeof v==="number"?{view:{kind:"number",value:v,text:v.toLocaleString()},sortValue:v,inspectText:v+" associated nations globally, including historical observations; smallest single or joint fresh UID association."+ (g.jointSize!=null?" Smallest joint association including older UIDs: "+g.jointSize+".":"")}:{view:{kind:"empty"},sortValue:null,inspectText:"No fresh shared UID association"};}},
        ];
    },[byKey,choose,narrow,selectedKey,progression]);
    const ordered=(developmentFirst?[1,11,4,5,6,3,7,2]:narrow?[1,4,5,6,11,3,7,2]:[1,2,4,5,6,11,3,7]).flatMap(i=>columns.find(c=>c.index===i)??[]);
    return <InMemoryDataTable data={rows} columnsInfo={ordered} getRowId={row=>String(row[0])} showIndexColumn={false}
        showFilters showCustomize={false} showExports={false} density="compact" preferVirtualized={rows.length>60} searchLabel="Search groups, nations or alliances"/>;
}

type Emphasis=EvidenceFamily|"network";
function PairBands({p,aName,bName,turnCount,selected,emphasis,onSelect}:{p:Relationship;aName:string;bName:string;turnCount:number;selected:boolean;emphasis:Emphasis;onSelect:(key:string)=>void}){
    const changes=uidChangesCompared(p)?p.uid.matchedTransitionDays:null;
    const networks=p.uid.known?p.uid.observedBoth:null;
    const adjacent=p.activity?.comparable&&activityMatchKind(p.activity)==="adjacent";
    const delta=p.activity?.comparable?(adjacent?p.activity.adjacent.total-p.activity.adjacent.expected:p.activity.excess):null;
    const prof=profileCompared(p)?p.profile!.rareCount:null;
    const uidTitle=changes==null?"Not enough unambiguous UID changes in both histories":changes+" dates with matching directed UID changes"+(p.uid.transitionCohort?"; "+changeCohortDetails(p):"");
    const activityTitle=delta==null?"No comparable activity":Math.round(delta)+" excess "+(adjacent?"adjacent":"shared")+" active turns vs weekly schedule expectation";
    const profileTitle=prof==null?"No comparable profile choices":prof+" matching uncommon profile choices";
    const value=emphasis==="network"?networks:emphasis==="uid"?changes:emphasis==="timing"?delta==null?null:(adjacent?"↔ ":"")+(delta>0?"+":"")+Math.round(delta):prof;
    const strength=emphasis==="network"?networks?1-Math.exp(-networks/2):0:emphasis==="uid"?1-Math.exp(-(changes??0)/4):emphasis==="timing"?1-Math.exp(-Math.max(0,delta??0)/(12*turnCount/360)):(prof??0)/5;
    const title=emphasis==="network"?networks==null?"UID history unavailable":networks+" shared UIDs observed for both; "+p.uid.shared.length+" including earlier associations":emphasis==="uid"?uidTitle:emphasis==="timing"?activityTitle:profileTitle;
    return <button type="button" aria-label={"Inspect "+aName+" and "+bName} aria-pressed={selected} title={title} onClick={()=>onSelect(p.key)}
        className={"w-full min-w-0 text-xs rounded-sm hover:bg-accent focus-visible:outline focus-visible:outline-primary "+(selected?"ring-1 ring-primary bg-accent":"")}>
        <EvidenceBand family={emphasis==="network"?"uid":emphasis} value={value} strength={strength} title={title}/>
    </button>;
}
function Matrix({group,ctx,colors,selected,onSelect,chooseAnchor,emphasis}:{group:EvidenceGroup;ctx:ViewContext;colors:ReadonlyMap<number,string>;selected:string|null;onSelect:(key:string)=>void;chooseAnchor:(id:number)=>void;emphasis:Emphasis}){
    const narrow=ctx.narrow;
    const members=useMemo(()=>allianceClusters(group.members).flatMap(g=>g.members),[group]);
    const byId=useMemo(()=>new Map(members.map(n=>[n.nationId,n])),[members]);
    const positions=useMemo(()=>new Map(members.map((n,i)=>[n.nationId,i])),[members]);
    const byKey=useMemo(()=>new Map(group.pairs.map(p=>[p.key,p])),[group]);
    const rows=useMemo(()=>members.map(n=>[n.nationId,n.nationName,...members.map(m=>relationKey(n.nationId,m.nationId)),null] as JSONValue[]),[members]);
    const columns=useMemo<ConfigColumns[]>(()=>[
        {index:1,title:"Nation / alliance",width:narrow?151:185,pinIdentity:true,type:"string",sortable:false,
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"nation",props:{id:row[0]}},sortValue:String(v),filterText:String(v)}),
            customCellRenderers:{nation:({id})=>{const n=byId.get(Number(id))!;return <div className="min-w-0"><NationIdentity n={n} choose={chooseAnchor} compact={narrow}/><span className="block pl-2.5 text-[10px] truncate leading-tight text-muted-foreground">{n.allianceName||"Unaffiliated"}</span></div>;}}},
        ...members.slice(1).map((n,i):ConfigColumns=>({index:i+3,title:n.nationName,headerTitle:n.nationName+" · "+(n.allianceName||"Unaffiliated"),width:narrow?108:118,type:"string",sortable:false,exportable:false,
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"matrix-"+n.nationId,props:{key:v,id:row[0]}},sortValue:null}),
            customCellRenderers:{["matrix-"+n.nationId]:({key,id})=>{
                const row=positions.get(Number(id))!;
                if(row>i+1)return null;
                if(row===i+1)return <span className="block h-3 bg-muted/40 rounded-sm"/>;
                const p=byKey.get(String(key));
                if(!p)return <span className="block text-center text-muted-foreground" title="No discovered relationship">—</span>;
                return <PairBands p={p} aName={byId.get(p.a)!.nationName} bName={byId.get(p.b)!.nationName} turnCount={ctx.index.count} selected={selected===p.key} emphasis={emphasis} onSelect={onSelect}/>;
            }} })),
        ...(!narrow?[timelineColumn(ctx,members.length+2,id=>{const n=byId.get(id)!;return {count:1,getTurn:offset=>Number(activeAt(n.bits,offset)),observations:n.uidObservations,label:n.nationName+" recorded activity"};},colors,220)]:[]),
    ],[members,narrow,byId,byKey,positions,selected,onSelect,chooseAnchor,ctx,colors,emphasis]);
    return <InMemoryDataTable data={rows} columnsInfo={columns} getRowId={row=>Number(row[0])} showIndexColumn={false} density="compact"
        showFilters={false} showCustomize={false} showExports={false} preferVirtualized={false}/>;
}

export function EvidenceGroupDetail({group,groups,ctx,result,days,choose,back,chooseAnchor,chooseGroup}:{
    group:EvidenceGroup;groups:EvidenceGroup[];ctx:ViewContext;result:RelationshipsResult;days:string;choose:(key:string)=>void;back:()=>void;chooseAnchor:(id:number)=>void;chooseGroup:(id:number)=>void;
}){
    const small=group.members.length<=8;
    const allianceGroups=useMemo(()=>allianceClusters(group.members),[group]);
    const colors=useMemo(()=>new Map(group.uidIds.slice(0,UID_COLORS.length).map((id,i)=>[id,UID_COLORS[i]])),[group]);
    const [view,setView]=useState<"matrix"|"members"|"pairs">(group.progression?"members":small?(ctx.narrow?"pairs":"matrix"):"members");
    const visibleView=ctx.narrow&&view==="matrix"?"pairs":view;
    const [selected,setSelected]=useState<string|null>(null);
    const [emphasis,setEmphasis]=useState<Emphasis>(group.recurrentLinks?"uid":group.timingLinks?"timing":group.profileLinks?"profile":"network");
    const pairRef=useRef<HTMLDivElement>(null);
    const choosePair=(key:string)=>{setSelected(key);if(ctx.narrow)requestAnimationFrame(()=>pairRef.current?.scrollIntoView({block:"nearest"}));};
    const pair=group.pairs.find(p=>p.key===selected);
    const groupResult=useMemo(()=>({...result,pairs:group.pairs}),[result,group]);
    const siblings=groups.filter(g=>g.parentKey===group.parentKey);
    const step=(by:number)=>choose(siblings[(siblings.findIndex(g=>g.key===group.key)+by+siblings.length)%siblings.length].key);
    return <div className="space-y-1 min-w-0">
        <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="ghost" onClick={group.parentKey?()=>choose(group.parentKey!):back}><ArrowLeft className="size-3.5"/> {group.parentKey?"Larger group":"Groups"}</Button>
            <strong className="text-sm">{group.members.length} nations</strong>
            {group.pairs.length<group.possible&&<span className="text-xs text-muted-foreground" title="Only discovered pairs; other pairs have not been exhaustively compared">{group.pairs.length} of {group.possible} pairs compared</span>}
            {siblings.length>1&&<Pager label="related group" prev={()=>step(-1)} next={()=>step(1)}/>}
            <div role="group" aria-label="Group view" className="ml-2 flex items-center gap-1">
                {small&&!ctx.narrow&&<Button size="sm" variant={visibleView==="matrix"?"secondary":"ghost"} aria-pressed={visibleView==="matrix"} onClick={()=>setView("matrix")}>Matrix</Button>}
                <Button size="sm" variant={visibleView==="members"?"secondary":"ghost"} aria-pressed={visibleView==="members"} onClick={()=>setView("members")}>Members</Button>
                <Button size="sm" variant={visibleView==="pairs"?"secondary":"ghost"} aria-pressed={visibleView==="pairs"} onClick={()=>setView("pairs")}>Pairs</Button>
            </div>
        </div>
        <AllianceSummary groups={allianceGroups} limit={3}/>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {group.progression&&ctx.data.progression&&<DevelopmentContext summary={group.progression} window={ctx.data.progression}
                defaults={group.progression.members.filter(m=>m.defaultProfile===true).length}
                profilesKnown={group.progression.members.filter(m=>m.defaultProfile!=null).length} memberCount={group.members.length}/>}
            {group.uidIds.length>0&&<div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 border-l-2 border-violet-500/50 pl-1.5">
            {group.uidIds.slice(0,UID_COLORS.length).map(id=><button key={id} type="button" onClick={()=>chooseGroup(id)} className={uidTone+" underline decoration-dotted underline-offset-2 inline-flex items-center gap-1"} title={"View all selected nations associated with UID "+id}><i className="size-2 rounded-sm" style={{backgroundColor:colors.get(id)}}/>UID {id} <span className="text-muted-foreground">{ctx.index.byGroup.get(id)?.globalWindowCount} nations</span></button>)}
            {group.uidIds.length>UID_COLORS.length&&<select aria-label="Other shared UIDs" className="max-w-36 bg-background border rounded px-1" value="" onChange={e=>chooseGroup(Number(e.target.value))}><option value="" disabled>+{group.uidIds.length-UID_COLORS.length} UIDs (gray)</option>{group.uidIds.slice(UID_COLORS.length).map(id=><option key={id} value={id}>UID {id} · {ctx.index.byGroup.get(id)?.globalWindowCount} nations</option>)}</select>}
            {group.jointSize!=null&&<span className={uidTone} title="Smallest global population associated with any two of these UIDs">{group.jointSize} share two globally</span>}
            </div>}
            {group.transition&&<span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 border-l-2 border-violet-500/50 pl-1.5" title={transitionContext(group)?.details}>
                {group.transition.witnesses.map(w=><span key={w.fromGroupId+":"+w.end} className="inline-flex items-center gap-0.5 tabular-nums" aria-label={`UID ${w.fromGroupId} to ${w.toGroupId}, ${new Date(w.end).toISOString()}, ${w.globalCount} nations in the two-date window`}>
                    <span className="text-muted-foreground">{new Date(w.end).toLocaleDateString(undefined,{month:"short",day:"numeric",timeZone:"UTC"})}</span>
                    <i className="size-2 rounded-sm" style={{backgroundColor:colors.get(w.fromGroupId)??"#94a3b8"}}/><span className="text-muted-foreground">→</span><i className="size-2 rounded-sm" style={{backgroundColor:colors.get(w.toGroupId)??"#94a3b8"}}/>
                </span>)}
                <span className={uidTone}>{group.transition.recurringCohort==null?transitionContext(group)?.range+" nations/change":group.transition.recurringCohort.globalCount+" in both changes ("+transitionContext(group)?.range+"/change)"}</span>
            </span>}
            {(group.profileChoices.length>0||groups.some(g=>g.parentKey===group.key))&&<span className="inline-flex flex-wrap items-center gap-x-2 border-l-2 border-amber-500/50 pl-1.5">
            {group.profileChoices.length>0&&<span className={profileTone}>Same {group.profileChoices.map(c=>c.toLowerCase()).join(", ")}</span>}
            {groups.filter(g=>g.parentKey===group.key).map(g=><button key={g.key} className={profileTone+" underline decoration-dotted underline-offset-2"} type="button" title={g.profileChoices.join(", ")} onClick={()=>choose(g.key)}>{g.members.length}-nation profile subset</button>)}
            </span>}
            {!group.uidBasis&&!group.profileChoices.length&&group.activityAnchors.length>0&&<span className={activityTone}>Timing with {group.activityAnchors.map(id=>ctx.index.nations.get(id)?.nationName).join(", ")}</span>}
        </div>
        <RelatedTransactions members={group.members} days={days} label="Group trades & transfers">
            {visibleView==="matrix"&&small?<><div role="group" aria-label="Evidence emphasis" className="flex flex-wrap items-center gap-1 text-xs">
                <span className="text-muted-foreground mr-1">Compare</span>
                {(["network","uid","timing","profile"] as const).map(f=><button key={f} type="button" aria-pressed={emphasis===f} onClick={()=>setEmphasis(f)} className={"rounded-sm px-2 py-1 pointer-coarse:min-h-8 "+(emphasis===f?"bg-accent ring-1 ring-border font-medium":"hover:bg-muted")+" "+(f==="uid"||f==="network"?uidTone:f==="timing"?activityTone:profileTone)}>{f==="network"?"Shared UIDs":f==="uid"?"UID change dates":f==="timing"?"Excess active turns":"Uncommon profile matches"}</button>)}
                {emphasis==="timing"&&<span className="text-muted-foreground ml-1" title="↔ = opposite adjacent turns, not simultaneous turns or account switching">↔ adjacent</span>}
            </div><Matrix group={group} ctx={ctx} colors={colors} selected={selected} emphasis={emphasis} onSelect={choosePair} chooseAnchor={chooseAnchor}/>
            {pair&&<div ref={pairRef} className="border-t pt-1 max-w-[960px]"><div className="flex flex-wrap items-center gap-1 text-sm">
                <strong className="inline-flex items-center gap-1"><AllianceMarker nation={ctx.index.nations.get(pair.a)!}/>{ctx.index.nations.get(pair.a)?.nationName} ↔ <AllianceMarker nation={ctx.index.nations.get(pair.b)!}/>{ctx.index.nations.get(pair.b)?.nationName}</strong><Button variant="ghost" size="icon" className="size-6 ml-auto" aria-label="Close pair evidence" onClick={()=>setSelected(null)}><X className="size-3.5"/></Button>
            </div><PairEvidenceDetail pair={pair} data={ctx.data} index={ctx.index} days={days} narrow={ctx.narrow} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup} uidColors={colors}/></div>}</>:
            visibleView==="pairs"?<RelationshipTable data={ctx.data} index={ctx.index} result={groupResult} days={days} narrow={ctx.narrow} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup}/>:
            <NationTable ctx={ctx} members={group.members} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup} uidColors={colors} progression={group.progression}/>}
        </RelatedTransactions>
    </div>;
}
