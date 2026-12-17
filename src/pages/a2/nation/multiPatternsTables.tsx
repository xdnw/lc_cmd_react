import { AllianceMarker, MemberPreview } from "./multiEvidencePresentation";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Crosshair, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import Timestamp from "@/components/ui/timestamp";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { applyGenericColumnCustomization, createGenericColumnCustomizationItems } from "@/pages/custom_table/tableCore";
import type { TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import type { JSONValue } from "@/lib/internaltypes";
import { multiCheckPath } from "./multiCheckModel";
import type { ProgressionCohort } from "./multiProgression";
import { activeAt, binValues, familyPriorBans, networkFamilies, sharedGroups, type MultiOverview, type NetworkGroup, type OverviewIndex, type Profile, type PriorBanRelation, type TimeBin } from "./multiPatternsModel";
const rowId = (row: JSONValue[]) => Number(row[0]);
const numeric = (index: number, title: string, width: number, headerTitle?: string): ConfigColumns => ({index, title, headerTitle, type:"number", width, align:"end"});
const sortCount = {idx:2, dir:"desc"} as const;
function ActivityStrip({values, shared, observations, bins, count, label}: {values: number[]; shared?:number[]; observations?:Map<number,{label:string;color:string}[]>; bins: TimeBin[]; count: number; label: string}) {
    return <svg role="img" aria-label={label} viewBox={"0 0 " + bins.length * 10 + " 18"} preserveAspectRatio="none" className="block h-5 w-full rounded-sm">
        <title>{label}</title>
        {bins.map((bin, i) => <g key={bin.from}><rect x={i * 10} y={1} width="9" height="16"
            fill={values[i] ? "#14b8a6" : "currentColor"} opacity={values[i] ? .25 + .75 * values[i] : .08}>
            <title>{bin.label}: {Math.round(values[i] * (bin.to - bin.from + 1) * count)} / {(bin.to - bin.from + 1) * count} recorded active turns</title>
        </rect>{shared?.[i] ? <rect x={i*10} y="12" width="9" height="5" fill="#67e8f9" opacity={.4+.6*shared[i]}><title>{bin.label}: {Math.round(shared[i]*(bin.to-bin.from+1))} shared turns</title></rect>:null}{observations?.get(bin.from)?.map((o,j,list)=><rect key={j} x={i*10+j*(9/list.length)} y="0" width={Math.max(.5,9/list.length)} height="5" fill={o.color}><title>{o.label}</title></rect>)}</g>)}
    </svg>;
}

export type ViewContext = {data: MultiOverview; index: OverviewIndex; bins: TimeBin[]; title: string; narrow:boolean};
export const UID_COLORS=["#a78bfa","#f59e0b","#e879f9","#60a5fa","#fb7185","#84cc16"];
export function timelineColumn(ctx: ViewContext, index: number, get: (id: number) => {count:number; getTurn:(offset:number)=>number; getShared?:(offset:number)=>number; observations?:Profile["uidObservations"]; label:string}, colors?:ReadonlyMap<number,string>,width?:number): ConfigColumns {
    return {index, title: ctx.title, columnId:"activity-timeline", headerTitle:"Observed activity · UTC · teal intensity is recorded activity fraction", width:width??(ctx.narrow?215:485),
        sortable:false, exportable:false, cell:(_, {row}) => ({view:{kind:"custom", rendererKey:"activity-strip", props:{id:row[0]}}, sortValue:null}),
        customCellRenderers:{"activity-strip":({id}) => {
            const series = get(Number(id));
            const observations=series.observations ? new Map<number,{label:string;color:string}[]>() : undefined;
            if(observations) for(const obs of series.observations!) {
                const turn=Math.floor(obs.observedAtMs/7_200_000);
                const bin=ctx.bins.find(b=>turn>=b.from&&turn<=b.to);
                if(bin) {
                    const entry={label:"UID "+obs.groupId+" observed "+new Date(obs.observedAtMs).toISOString(),color:colors?colors.get(obs.groupId)??"#94a3b8":"#a78bfa"};
                    const list=observations.get(bin.from); if(list)list.push(entry);else observations.set(bin.from,[entry]);
                }
            }
            return <ActivityStrip observations={observations} bins={ctx.bins} count={series.count} label={series.label}
                values={binValues(ctx.bins,ctx.data.firstTurn,series.getTurn,series.count)} shared={series.getShared?binValues(ctx.bins,ctx.data.firstTurn,series.getShared,1):undefined}/>;
        }},
    };
}

export function AllianceTable({ctx, choose}: {ctx: ViewContext; choose:(n:number)=>void}) {
    const rows = useMemo(() => ctx.index.cohorts.map(c => [c.id,c.name,c.members.length,c.activeCount,c.excess,c.shared,c.expected,c.comparable] as JSONValue[]),[ctx.index]);
    const byId = useMemo(() => new Map(ctx.index.cohorts.map(c => [c.id,c])),[ctx.index]);
    const columns = useMemo<ConfigColumns[]>(() => [
        {index:1,title:"Alliance",width:ctx.narrow?145:205,pinIdentity:true,type:"string",
            cell:(name,{row})=>({view:{kind:"custom",rendererKey:"alliance",props:{id:row[0],name}},sortValue:String(name),filterText:String(name),exportText:String(name)}),
            customCellRenderers:{alliance:({id,name})=>Number(id)===0?<button type="button" onClick={()=>choose(0)} className="font-medium text-primary hover:underline">Unaffiliated</button>:<GridEntityIdentity kind="alliance" id={Number(id)} name={String(name)}
                inspect={<button type="button" onClick={()=>choose(Number(id))} className="block truncate text-left font-medium text-primary hover:underline">{String(name)}</button>}/>}
        },
        {index:4,title:"Shared activity",width:115,align:"end",type:"number",headerTitle:"Observed active-turn pairs / expected active-turn pairs, matching UTC turn-of-day and weekday/weekend; excludes recent/sparsely observed nations",
            cell:(v,{row})=>typeof v==="number"?{view:{kind:"number",value:v,text:v.toFixed(2)+"× expected"},sortValue:v,exportText:String(v),
                inspectText: Number(row[5]).toLocaleString()+" shared turn-pairs / "+Number(row[6]).toFixed(1)+" expected · "+row[7]+" comparable nations"}:
                {view:{kind:"empty"},sortValue:null,inspectText:"Not enough comparable observations"}},
        numeric(2,"Nations",70),
        timelineColumn(ctx,8,id=>{const c=byId.get(id)!;return {count:c.members.length,getTurn:offset=>c.turns[offset],label:c.name+" recorded activity"};}), {index:3,title:"Observed",width:84,type:"number",align:"end",headerTitle:"Nations with at least one recorded active turn",cell:(v,{row})=>({view:{kind:"text",text:v+" / "+row[2]},sortValue:Number(v),inspectText:v+" nations with recorded active turns out of "+row[2]})},
    ],[ctx,byId,choose]);
    return <InMemoryDataTable data={rows} columnsInfo={columns} getRowId={rowId} showIndexColumn={false}
        sort={sortCount} showFilters showCustomize={false} showExports={false} density="compact" preferVirtualized={rows.length>60} searchLabel="Search alliances"/>;
}

export function GroupTable({groups, choose,narrow}: {groups: NetworkGroup[]; choose:(id:number)=>void;narrow:boolean}) {
    const families=useMemo(()=>networkFamilies(groups),[groups]);
    const byId=useMemo(()=>new Map(families.map(f=>[f[0].id,f[0]])),[families]);
    const hasPrior=groups.some(g=>Array.isArray(g.priorMultiBans));
    const rows = useMemo(()=>families.map(f=>{
        const g=f[0], min=g.globalWindowCount, max=f.reduce((n,x)=>Math.max(n,x.globalWindowCount),min);
        return [g.id,"Group "+g.id,g.members.length,f.length,min,max,new Set(g.members.map(n=>n.allianceId)).size,
            g.members.map(n=>n.nationName+" "+(n.allianceName||"Unaffiliated")).join(", "),null,
            f.some(g=>Array.isArray(g.priorMultiBans))?familyPriorBans(f).length:null] as JSONValue[];
    }),[families]);
    const columns = useMemo<ConfigColumns[]>(()=>[
        {index:7,title:"Nations",width:narrow?205:380,pinIdentity:true,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"group",props:{id:row[0],name:row[8],all:v}},sortValue:String(v),filterText:String(v)+" UID "+row[0],exportText:String(v)}),
            customCellRenderers:{group:({id})=><MemberPreview members={byId.get(Number(id))!.members} narrow={narrow} label={"UID group "+id} onClick={()=>choose(Number(id))}/> }
        },
        numeric(2,"Selected",78,"Nations in the chosen scope"),numeric(3,"UIDs",65,"Number of different observed identifiers associated with this exact selected set"),
        ...(hasPrior?[numeric(9,"Prior multi bans",108,"Distinct nations with a cached multi-related ban and a matching UID observation before the ban, across every UID in this row")]:[]),
        {index:4,title:"Global reach",width:104,align:"end",type:"number",headerTitle:"Global cached nations associated with each identifier during the selected window, including its earlier boundary observation; range for multiple UIDs",
            cell:(v,{row})=>typeof v==="number"?{view:{kind:"number",value:v,text:v===row[5]?String(v):v+"–"+row[5]},sortValue:v,exportText:String(v)+"–"+row[5]}:{view:{kind:"empty"},sortValue:null}},
    ],[choose,narrow,byId,hasPrior]);
    return <InMemoryDataTable data={rows} columnsInfo={narrow?[7,2,...(hasPrior?[9]:[]),4,3].map(i=>columns.find(c=>c.index===i)!):columns} sort={sortCount} showFilters showIndexColumn={false}
        getRowId={rowId} showCustomize={false} showExports={false} density="compact" preferVirtualized={rows.length>60} searchLabel="Search groups or nations"/>;
}

/** Focused prior records for this exact UID family; no further network request. */
export function PriorBanTable({records,index,narrow,chooseGroup,choosePrior}:{records:PriorBanRelation[];index:OverviewIndex;narrow:boolean;chooseGroup:(id:number)=>void;choosePrior:(id:number)=>void}) {
    const rows=useMemo(()=>records.map(r=>[r.nationId,index.nations.get(r.nationId)?.nationName??"Nation #"+r.nationId,
        r.groupIds.length,r.banDateMs,r.lastPreBanObservationMs,r.groupIds.join(",")] as JSONValue[]),[records,index]);
    const byId=useMemo(()=>new Map(records.map(r=>[r.nationId,r])),[records]);
    const columns=useMemo<ConfigColumns[]>(()=>[
        {index:1,title:"Prior banned nation",width:narrow?145:200,pinIdentity:true,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"prior-nation",props:{id:row[0],name:v}},sortValue:String(v),filterText:String(v)+" "+row[0],exportText:String(v)}),
            customCellRenderers:{"prior-nation":({id,name})=><div className="flex min-w-0 items-center gap-1"><GridEntityIdentity kind="nation" id={Number(id)} name={String(name)}
                inspect={<Link to={multiCheckPath(Number(id))} state={{multiBack:true}} className="font-medium text-primary hover:underline">{String(name)}</Link>}/>
                <Button variant="ghost" size="icon" className="ml-auto size-6 shrink-0 pointer-coarse:size-9" title="View linked nations" aria-label={"View nations linked to prior ban "+id} onClick={()=>choosePrior(Number(id))}><UsersRound className="size-3.5"/></Button></div>}},
        {index:2,title:"Shared UIDs",type:"number",width:88,align:"end",headerTitle:"Distinct matching UIDs with an observation before this ban",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"prior-uids",props:{id:row[0]}},sortValue:Number(v),exportText:String(v),inspectText:"UID "+String(row[5])}),
            customCellRenderers:{"prior-uids":({id})=>{const ids=byId.get(Number(id))!.groupIds;return ids.length===1?
                <button type="button" className="text-primary hover:underline" onClick={()=>chooseGroup(ids[0])}>1</button>:
                <select aria-label={"Shared UIDs for nation "+id} className="max-w-full text-primary bg-background border rounded px-1" value="" onChange={e=>chooseGroup(Number(e.target.value))}><option value="" disabled>{ids.length}</option>{ids.map(g=><option key={g} value={g}>UID {g}</option>)}</select>;}}},
        ...([["Ban date",3],["Last pre-ban UID",4]] as const).map(([title,i]):ConfigColumns=>({index:i,title,type:"number",width:105,align:"end",
            cell:v=>typeof v==="number"?{view:{kind:"text",text:new Date(v).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})},sortValue:v,exportText:new Date(v).toISOString()}:{view:{kind:"empty"},sortValue:null}}))
    ],[narrow,chooseGroup,choosePrior,byId]);
    return <InMemoryDataTable data={rows} columnsInfo={columns} sort={sortCount} getRowId={rowId} showFilters showIndexColumn={false} showCustomize={false} showExports={false} density="compact" preferVirtualized={rows.length>60} searchLabel="Search prior bans"/>;
}

export function NationTable({ctx,members,chooseAnchor,groupId,chooseGroup,uidColors,relatedUidIds,progression}:{
    ctx:ViewContext; members:Profile[]; chooseAnchor:(id:number)=>void;
    groupId?:number; chooseGroup:(id:number)=>void; uidColors?:ReadonlyMap<number,string>; relatedUidIds?:ReadonlySet<number>; progression?:ProgressionCohort;
}) {
    const defaultsByNation=useMemo(()=>new Map(progression?.members.map(m=>[m.nationId,m.defaultProfile])??[]),[progression]);
    const rows=useMemo(()=>members.map(n=>{
        const observations=groupId===undefined?[]:n.uidObservations.filter(o=>o.groupId===groupId);
        const lastObservation=observations.reduce((v,o)=>Math.max(v,o.observedAtMs),0);
        const groups=sharedGroups(n,ctx.index).filter(id=>!relatedUidIds||relatedUidIds.has(id));
        const reach=relatedUidIds&&groups.length?groups.reduce((min,id)=>Math.min(min,ctx.index.byGroup.get(id)!.globalWindowCount),Infinity):null;
        return [n.nationId,n.nationName,n.allianceName||"Unaffiliated",n.cities,n.activeTurns,n.activeDays,
            groups.length,lastObservation||null,n.latestUidGroupId===groupId?"Latest":"Earlier",
            n.lastActiveMs||null,null,n.createdAtMs>0?Math.max(0,Math.floor((ctx.data.generatedAtMs-n.createdAtMs)/86400000)):null,reach,defaultsByNation.get(n.nationId)==null?null:Number(defaultsByNation.get(n.nationId))] as JSONValue[];
    }),[members,groupId,ctx.index,ctx.data.generatedAtMs,relatedUidIds,defaultsByNation]);
    const columns=useMemo<ConfigColumns[]>(()=>[
        {index:1,title:"Nation / alliance",width:ctx.narrow?155:205,pinIdentity:true,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"nation",props:{id:row[0],name:v}},sortValue:String(v),filterText:String(v)+" "+row[0]+" "+row[2],exportText:String(v)}),
            customCellRenderers:{nation:({id,name})=><div className="flex min-w-0 items-center gap-1">
                <AllianceMarker nation={ctx.index.nations.get(Number(id))!}/><div className="min-w-0 flex-1"><GridEntityIdentity kind="nation" id={Number(id)} name={String(name)}
                    inspect={<Link to={multiCheckPath(Number(id))} state={{multiBack:true}} className="block truncate font-medium text-primary hover:underline" title={"Check "+name}>{String(name)}</Link>}/><span className="block truncate leading-tight text-[10px] text-muted-foreground" title={ctx.index.nations.get(Number(id))!.allianceName}>{ctx.index.nations.get(Number(id))!.allianceName||"Unaffiliated"}</span></div>
                <Button variant="ghost" size="icon" className="ml-auto size-6 shrink-0 pointer-coarse:size-9" aria-label={"Compare "+name} title={"Compare relationships with "+name} onClick={()=>chooseAnchor(Number(id))}><Crosshair className="size-3.5"/></Button>
            </div>}
        },
        timelineColumn(ctx,10,id=>{const n=ctx.index.nations.get(id)!;return {count:1,getTurn:offset=>Number(activeAt(n.bits,offset)),observations:relatedUidIds?n.uidObservations.filter(o=>relatedUidIds.has(o.groupId)):groupId===undefined?n.uidObservations:n.uidObservations.filter(o=>o.groupId===groupId),label:n.nationName+" recorded activity"};},uidColors),
        {index:2,title:"Alliance",width:122,type:"string",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"nation-alliance",props:{id:row[0],name:v}},sortValue:String(v),exportText:String(v)}),
            customCellRenderers:{"nation-alliance":({id,name})=><GridEntityIdentity kind="alliance" id={ctx.index.nations.get(Number(id))!.allianceId} name={String(name)}/>}},
        numeric(3,"Cities",56),numeric(11,"Age (d)",70),
        ...(progression?[{index:13,title:"Profile",width:94,type:"number",align:"end",headerTitle:"At the ending snapshot: modal map location, no portrait and dollar currency",
            cell:v=>typeof v==="number"?{view:{kind:"text",text:v===1?"Default-like":"Other"},sortValue:v,exportText:v===1?"Default-like":"Other"}:{view:{kind:"empty"},sortValue:null}} satisfies ConfigColumns]:[]),
        ...(relatedUidIds?[numeric(12,"UID reach",82,"Smallest global population of a matching UID in the selected window, including its boundary observation; not lifetime reach")]:[]),
        ...(groupId===undefined?[]:[{index:8,title:"UID",type:"string" as const,width:70},
            {index:7,title:"UID observed",width:106,type:"number" as const,cell:(v:JSONValue)=>typeof v==="number"?
                {view:{kind:"custom" as const,rendererKey:"date",props:{v}},sortValue:v,exportText:new Date(v).toISOString()}:{view:{kind:"empty" as const},sortValue:null},
                customCellRenderers:{date:({v}:Readonly<Record<string,JSONValue>>)=><Timestamp millis={Number(v)} compact/>}}]),
        numeric(4,"Active turns",88),numeric(5,"Active days",80),
        {index:9,title:"Last active",width:100,type:"number",cell:v=>typeof v==="number"?{view:{kind:"custom",rendererKey:"active-time",props:{v}},sortValue:v,exportText:new Date(v).toISOString()}:{view:{kind:"empty"},sortValue:null},customCellRenderers:{"active-time":({v})=><Timestamp millis={Number(v)} compact/>}},
        {index:6,title:relatedUidIds?"Shared UIDs":"UID groups",width:86,type:"number",align:"end",
            cell:(v,{row})=>({view:{kind:"custom",rendererKey:"uids",props:{id:row[0],n:v}},sortValue:Number(v),exportText:String(v)}),
            customCellRenderers:{uids:({id,n})=>{
                const profile=ctx.index.nations.get(Number(id))!,ids=sharedGroups(profile,ctx.index).filter(id=>!relatedUidIds||relatedUidIds.has(id));
                return ids.length>1?<select aria-label={"UID groups for "+profile.nationName} className="max-w-full text-indigo-600 dark:text-indigo-400 bg-background rounded border px-1" value="" onChange={e=>chooseGroup(Number(e.target.value))}><option value="" disabled>{Number(n)} UIDs</option>{ids.map(id=>{const g=ctx.index.byGroup.get(id)!;return <option key={id} value={id}>{g.members.filter(m=>m.nationId!==profile.nationId).slice(0,2).map(m=>m.nationName).join(", ")||"UID "+id} · {g.globalWindowCount} nations</option>;})}</select>:ids.length?<button type="button" className="text-indigo-600 dark:text-indigo-400 hover:underline" title={"View UID group for "+profile.nationName} onClick={()=>chooseGroup(ids[0])}>{Number(n)}</button>:<span className="text-muted-foreground">{profile.groupIds.length?"0":"—"}</span>;
            }}},
    ],[ctx,chooseAnchor,chooseGroup,groupId,uidColors,relatedUidIds,progression]);
    const defaults=relatedUidIds?[1,6,12,10,3,11,4,9]:groupId!==undefined?[1,8,7,10,3,11,4,6,9]:progression?[1,13,10,3,11,4,6,9]:[1,10,3,11,4,6,9];
    const [items,setItems]=useState<TableColumnCustomizationItem[]>(()=>createGenericColumnCustomizationItems(defaults.map(id=>columns.find(c=>c.index===id)!)));
    const availableItems=useMemo(()=>createGenericColumnCustomizationItems(columns),[columns]);
    const visible=useMemo(()=>applyGenericColumnCustomization(columns,items),[columns,items]);
    return <InMemoryDataTable data={rows} columnsInfo={visible} sort={{idx:relatedUidIds?6:progression?13:4,dir:"desc"}} getRowId={rowId} showIndexColumn={false}
        showFilters showCustomize showExports={false} density="compact" preferVirtualized={rows.length>60} searchLabel="Search nations" columnCustomization={{items,availableItems,onApply:setItems}}/>;
}
export function Pager({prev,next,label}:{prev:()=>void;next:()=>void;label:string}) {
    return <div className="inline-flex items-center gap-1">
        <Button size="icon" variant="ghost" className="size-7 pointer-coarse:size-10" onClick={prev} title={"Previous "+label} aria-label={"Previous "+label}><ChevronLeft className="size-4"/></Button>
        <Button size="icon" variant="ghost" className="size-7 pointer-coarse:size-10" onClick={next} title={"Next "+label} aria-label={"Next "+label}><ChevronRight className="size-4"/></Button>
    </div>;
}
