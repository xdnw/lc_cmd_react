import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Crosshair, RefreshCw, X } from "lucide-react";
import { ApiEndpoint } from "@/lib/BulkQuery";
import { bulkQueryOptions } from "@/lib/queries";
import { useSession } from "@/components/api/SessionContext";
import ArgInput from "@/components/cmd/ArgInput";
import { CM, getTypeBreakdown } from "@/utils/Command";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import type { RelationshipsResult } from "./multiRelationships";
import { RelationshipTable } from "./multiRelationshipTable";
import { findEvidenceGroups } from "./multiRelationshipGroups";
import { EvidenceGroupDetail, RelationshipGroupsTable } from "./multiRelationshipGroupsView";
import { RelatedTransactions } from "./multiCorroboration";
import { AllianceTable, GroupTable, NationTable, Pager, PriorBanTable, UID_COLORS, type ViewContext } from "./multiPatternsTables";
import { developmentDates } from "./multiProgressionPresentation";
import { familyPriorBans, indexOverview, makeBins, networkFamilies, priorBanMembers, relatedPriorBans, TURN_MS, type MultiOverview, type OverviewIndex, type Profile } from "./multiPatternsModel";

// Source contract until the next Locutus-generated metadata export.
const endpoint = new ApiEndpoint<MultiOverview>(
    "multi_overview", "multiOverview",
    { nations: { name: "nations", type: "Set<DBNation>" }, days: { name: "days", type: "int", optional: true } },
    value => value as MultiOverview, 0, "None", "WebMultiOverview", "Browse cached activity and network associations", true,
);
const NATIONS = getTypeBreakdown(CM, "Set<DBNation>");
const selectClass = "h-7 rounded-md border bg-background px-2 text-sm pointer-coarse:h-10";
const shortDate = (n: number) => new Date(n).toLocaleDateString(undefined, {month:"short", day:"numeric", timeZone:"UTC"});

const narrowQuery="(max-width: 640px)";
function onWidthChange(listener:()=>void) { const media=window.matchMedia(narrowQuery); media.addEventListener("change",listener); return ()=>media.removeEventListener("change",listener); }
function isNarrow() { return window.matchMedia(narrowQuery).matches; }
function Overview({data,index,days}:{data:MultiOverview;index:OverviewIndex;days:string}) {
    const narrow=useSyncExternalStore(onWidthChange,isNarrow,()=>false);
    const [tab,setTab]=useState("relationships");
    const [anchorId,setAnchor]=useState<number|null>(null);
    const [base,setBase]=useState<RelationshipsResult|null>(null);
    const [relationshipMode,setRelationshipMode]=useState<"groups"|"pairs"|null>(null);
    const [evidenceGroup,setEvidenceGroup]=useState<string|null>(null);
    const [developmentOnly,setDevelopmentOnly]=useState(false);
    const evidenceGroups=useMemo(()=>base?findEvidenceGroups(data,index,base):[],[data,index,base]);
    const topGroups=useMemo(()=>evidenceGroups.filter(g=>!g.parentKey),[evidenceGroups]);
    const uidObserved=useMemo(()=>index.profiles.reduce((count,n)=>count+Number(n.uidObservations.some(o=>o.observedAtMs>=data.uidWindowStartMs)),0),[index,data.uidWindowStartMs]);
    const mode=relationshipMode??(index.profiles.length>40&&topGroups.length?"groups":"pairs");
    const selectedEvidence=evidenceGroups.find(g=>g.key===evidenceGroup);
    const visibleEvidence=useMemo(()=>developmentOnly?evidenceGroups.filter(g=>g.progression):evidenceGroups,[evidenceGroups,developmentOnly]);
    const visibleTopGroups=useMemo(()=>visibleEvidence.filter(g=>!g.parentKey),[visibleEvidence]);
    const visibleBase=useMemo(()=>base&&developmentOnly?{...base,pairs:base.pairs.filter(p=>p.progression)}:base,[base,developmentOnly]);
    const [focused,setFocused]=useState<{id:number;result:RelationshipsResult}|null>(null);
    const [failure,setFailure]=useState<string|null>(null);
    const [retry,setRetry]=useState(0);
    const result=anchorId===null?base:focused?.id===anchorId?focused.result:null;
    useEffect(()=>{
        if(result)return;
        let worker:Worker|undefined;
        setFailure(null);
        try {
            worker=new Worker(new URL("./multiActivityMatches.worker.ts",import.meta.url),{type:"module"});
            worker.onmessage=(event:MessageEvent<RelationshipsResult>)=>{
                if(anchorId===null)setBase(event.data);else setFocused({id:anchorId,result:event.data});
                worker?.terminate();
            };
            worker.onerror=()=>{setFailure("Could not compare the loaded observations.");worker?.terminate();};
            worker.postMessage({data,index,focus:anchorId??undefined});
        } catch(e) {setFailure(e instanceof Error?e.message:String(e));}
        return ()=>worker?.terminate();
    },[data,index,anchorId,result,retry]);
    const [alliance,setAlliance]=useState<number|null>(index.cohorts.length===1?index.cohorts[0].id:null);
    const [group,setGroup]=useState<number|null>(null);
    const [priorOnly,setPriorOnly]=useState(false);
    const [showPrior,setShowPrior]=useState(false);
    const [priorAnchor,setPriorAnchor]=useState<number|null>(null);
    const [latestOnly,setLatestOnly]=useState(false);
    const [networkLimit,setNetworkLimit]=useState(0);
    const [turns,setTurns]=useState(false);
    const [week,setWeek]=useState(0);
    const anchor=anchorId===null?undefined:index.nations.get(anchorId);
    const chooseAnchor=useCallback((id:number)=>{setAnchor(id);setTab("relationships");},[]);
    const chooseAlliance=useCallback((id:number)=>{setAlliance(id);setWeek(0);},[]);
    const chooseGroup=useCallback((id:number)=>{setGroup(id);setShowPrior(false);setPriorAnchor(null);setTab("networks");setWeek(0);},[]);
    const visibleGroups=useMemo(()=>index.groups
        .filter(g=>!networkLimit||g.globalWindowCount<=networkLimit)
        .map(g=>latestOnly?{...g,members:g.members.filter(n=>n.latestUidGroupId===g.id)}:g)
        .filter(g=>g.members.length&&(!latestOnly||g.latestCount>=2||relatedPriorBans(g).length>0)&&(!priorOnly||relatedPriorBans(g).length>0))
        .sort((a,b)=>b.members.length-a.members.length||a.globalWindowCount-b.globalWindowCount),[index,latestOnly,networkLimit,priorOnly]);
    const familyByGroup=useMemo(()=>new Map(networkFamilies(visibleGroups).flatMap(f=>f.map(g=>[g.id,f] as const))),[visibleGroups]);
    const cohorts=useMemo(()=>[...index.cohorts].sort((a,b)=>b.members.length-a.members.length),[index]);
    const selectedAlliance=alliance===null?undefined:cohorts.find(c=>c.id===alliance);
    const selectedGroup=group===null?undefined:index.byGroup.get(group);
    const maxWeek=Math.ceil(index.count/84)-1;
    const end=turns?data.lastTurn-week*84:data.lastTurn;
    const first=turns?Math.max(data.firstTurn,end-83):data.firstTurn;
    const ctx=useMemo<ViewContext>(()=>({data,index,bins:makeBins(first,end,turns),title:shortDate(first*TURN_MS)+" – "+shortDate(end*TURN_MS)+(turns?" · turns":" · days"), narrow}),[data,index,first,end,turns,narrow]);
    const members=useMemo(()=>selectedGroup?(latestOnly?selectedGroup.members.filter(n=>n.latestUidGroupId===selectedGroup.id):selectedGroup.members):[],[selectedGroup,latestOnly]);
    const flip=(items:{id:number}[],id:number,by:number)=>items[(Math.max(0,items.findIndex(i=>i.id===id))+by+items.length)%items.length]?.id;
    const priorRecords=useMemo(()=>selectedGroup?familyPriorBans(familyByGroup.get(selectedGroup.id)??[{...selectedGroup,members}]):[],[selectedGroup,familyByGroup,members]);
    const linkedPrior=useMemo(()=>priorAnchor===null?null:priorBanMembers(index,priorAnchor),[index,priorAnchor]);
    const linkedUidColors=useMemo(()=>linkedPrior&&linkedPrior.groupIds.size<=UID_COLORS.length?new Map([...linkedPrior.groupIds].sort((a,b)=>a-b).map((id,i)=>[id,UID_COLORS[i]] as const)):undefined,[linkedPrior]);
    const hasPrior=index.groups.some(g=>Array.isArray(g.priorMultiBans));
    const detailRoster=(list:Profile[],groupId?:number)=><RelatedTransactions key={groupId??alliance??"scope"} members={list} days={days}>
        <NationTable ctx={ctx} members={list} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup} groupId={groupId}/>
    </RelatedTransactions>;
    const bounds=result&&(result.candidateLimit||result.resultLimit||result.busyUidWindows>0||result.activityLimited||result.transitionGroupsLimited||data.networkEdgesOmitted||data.networkCorrelationsOmitted||data.uidCombinationsOmitted||data.uidTransitionWindowsOmitted||data.uidTransitionOverlapsOmitted||data.priorMultiBansOmitted);
    return <Tabs value={tab} onValueChange={setTab} preloadStrategy="none" className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 border-b">
            <TabsList className="border-0"><TabsTrigger value="relationships">Relationships</TabsTrigger><TabsTrigger value="networks">UID groups</TabsTrigger><TabsTrigger value="activity">Alliances</TabsTrigger></TabsList>
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                <span>{index.profiles.length.toLocaleString()} nations · {shortDate(data.firstTurn*TURN_MS)} – {shortDate(data.lastTurn*TURN_MS)} UTC</span>
                {uidObserved<index.profiles.length&&<span title="Selected nations with at least one UID observation during this period (not login sessions). Unobserved nations are not known negative matches.">· UIDs observed {uidObserved.toLocaleString()}/{index.profiles.length.toLocaleString()}</span>}
                {tab!=="relationships"&&<><select aria-label="Activity resolution" className={selectClass} value={turns?"turns":"days"} onChange={e=>{setTurns(e.target.value==="turns");setWeek(0);}}><option value="days">Days</option><option value="turns">7 days / turns</option></select>
                {turns&&<><Button size="icon" className="size-7" variant="ghost" disabled={week>=maxWeek} aria-label="Earlier week" onClick={()=>setWeek(w=>w+1)}><ChevronLeft className="size-4"/></Button><Button size="icon" className="size-7" variant="ghost" disabled={week===0} aria-label="Later week" onClick={()=>setWeek(w=>w-1)}><ChevronRight className="size-4"/></Button></>}</>}
            </div>
        </div>
        <TabsContent value="relationships" className="space-y-1">
            <div className="flex flex-wrap gap-x-3 gap-y-1 items-center text-xs text-muted-foreground">
                {anchor&&<div className="flex items-center gap-1"><Crosshair className="size-3.5"/><GridEntityIdentity kind="nation" id={anchor.nationId} name={anchor.nationName}/><Button size="icon" variant="ghost" className="size-6" aria-label="Clear comparison" onClick={()=>setAnchor(null)}><X className="size-3.5"/></Button></div>}
                {!anchor&&!selectedEvidence&&result&&<div role="group" aria-label="Relationship view" className="flex items-center gap-1"><Button variant={mode==="groups"?"secondary":"ghost"} size="sm" aria-pressed={mode==="groups"} onClick={()=>setRelationshipMode("groups")}>Groups {visibleTopGroups.length}</Button><Button variant={mode==="pairs"?"secondary":"ghost"} size="sm" aria-pressed={mode==="pairs"} onClick={()=>{setRelationshipMode("pairs");setEvidenceGroup(null);}}>Pairs {visibleBase?.pairs.length.toLocaleString()??0}</Button></div>}
                {!anchor&&!selectedEvidence&&base&&data.progression&&<label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={developmentOnly} onChange={e=>setDevelopmentOnly(e.target.checked)}/> Parallel development{developmentOnly&&<span className="text-muted-foreground">· {developmentDates(data.progression)}</span>}</label>}
                {!anchor&&!selectedEvidence&&data.progression===null&&<span title="No comparable cached weekly nation snapshots in this period">Development unavailable</span>}
                {anchor&&result&&<span>{result.pairs.length} nations compared</span>}
                {bounds&&<span title="Limits on automatic candidate discovery, cached network rows, or displayed relationships. Search a specific nation or narrow selection for exact comparison.">Limited coverage</span>}

            </div>
            {failure?<p role="alert" className="text-sm text-destructive">{failure} <Button size="sm" variant="ghost" onClick={()=>setRetry(v=>v+1)}>Retry</Button></p>:!result?<p role="status" className="text-sm text-muted-foreground py-2">Comparing cached observations…</p>:null}
            {base&&<div hidden={anchor!=null}>
                {mode==="groups"?<>
                    <div hidden={!!selectedEvidence}>{visibleTopGroups.length?<RelationshipGroupsTable groups={visibleTopGroups} choose={setEvidenceGroup} narrow={narrow} selectedKey={selectedEvidence?.parentKey??selectedEvidence?.key} progression={data.progression} developmentFirst={developmentOnly}/>:<p className="text-sm text-muted-foreground">{developmentOnly?"No parallel development groups found.":"No sets of 3–48 nations found."} <Button variant="link" size="sm" onClick={()=>setRelationshipMode("pairs")}>View pairs</Button></p>}</div>
                    {selectedEvidence&&<EvidenceGroupDetail key={selectedEvidence.key} group={selectedEvidence} groups={visibleEvidence} ctx={ctx} result={base} days={days} choose={setEvidenceGroup} back={()=>setEvidenceGroup(null)} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup}/>}
                </>:visibleBase?.pairs.length?<RelationshipTable data={data} index={index} result={visibleBase} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup} days={days} narrow={narrow} developmentFirst={developmentOnly}/>:<p className="text-sm text-muted-foreground py-2">{developmentOnly?"No parallel development pairs found.":"No matching relationships found. Browse UID groups or alliances to compare a particular nation."}</p>}
            </div>}
            {anchor&&result&&<RelationshipTable key={anchorId} data={data} index={index} result={result} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup} anchorId={anchorId??undefined} days={days} narrow={narrow}/>}
        </TabsContent>
        <TabsContent value="activity" className="space-y-1">
            {selectedAlliance?<><div className="flex flex-wrap items-center gap-1">
                <Button size="sm" variant="ghost" onClick={()=>setAlliance(null)}><ArrowLeft className="size-3.5"/> Alliances</Button>
                <GridEntityIdentity kind="alliance" id={selectedAlliance.id} name={selectedAlliance.name}/>
                <span className="text-xs text-muted-foreground">{selectedAlliance.members.length} nations</span>{cohorts.length>1&&<Pager label="alliance" prev={()=>chooseAlliance(flip(cohorts,selectedAlliance.id,-1))} next={()=>chooseAlliance(flip(cohorts,selectedAlliance.id,1))}/>}
            </div>{detailRoster(selectedAlliance.members)}</>:<AllianceTable ctx={ctx} choose={chooseAlliance}/>}
        </TabsContent>
        <TabsContent value="networks" className="space-y-1">
            {linkedPrior&&priorAnchor!==null?<><div className="flex flex-wrap gap-2 items-center text-xs">
                <Button size="sm" variant="ghost" onClick={()=>{setPriorAnchor(null);setShowPrior(true);}}><ArrowLeft className="size-3.5"/> Prior bans</Button>
                <GridEntityIdentity kind="nation" id={priorAnchor} name={index.nations.get(priorAnchor)?.nationName??"Nation #"+priorAnchor}/>
                {linkedPrior.record&&<span className="text-muted-foreground">Ban {new Date(linkedPrior.record.banDateMs).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</span>}
                <span>{linkedPrior.members.length} linked nations{!linkedUidColors&&" · "+linkedPrior.groupIds.size+" UIDs"}</span>{linkedUidColors&&<span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">{[...linkedUidColors].map(([id,color])=><button key={id} type="button" className="inline-flex items-center gap-1 text-primary hover:underline pointer-coarse:min-h-8" onClick={()=>chooseGroup(id)} title={"View UID "+id}><span aria-hidden="true" className="size-2 rounded-full" style={{backgroundColor:color}}/>UID {id}</button>)}</span>}
            </div><NationTable key={"prior:"+priorAnchor} ctx={ctx} members={linkedPrior.members} chooseAnchor={chooseAnchor} chooseGroup={chooseGroup} relatedUidIds={linkedPrior.groupIds} uidColors={linkedUidColors}/></>:<>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {selectedGroup&&<><Button size="sm" variant="ghost" onClick={()=>{setGroup(null);setShowPrior(false);}}><ArrowLeft className="size-3.5"/> UID groups</Button>
                    {(familyByGroup.get(selectedGroup.id)?.length??0)>1?<select aria-label="UID in recurring set" className={selectClass} value={selectedGroup.id} onChange={e=>chooseGroup(Number(e.target.value))}>{familyByGroup.get(selectedGroup.id)!.map(g=><option key={g.id} value={g.id}>Group {g.id} · {g.globalWindowLiveCount??g.globalWindowCount} live</option>)}</select>:<strong>UID {selectedGroup.id}</strong>}
                    <span>{members.length} in scope · {selectedGroup.globalWindowLiveCount??selectedGroup.globalWindowCount} live · {selectedGroup.globalWindowCount} observed</span>
                    {visibleGroups.length>1&&<Pager label="group" prev={()=>chooseGroup(flip(visibleGroups,selectedGroup.id,-1))} next={()=>chooseGroup(flip(visibleGroups,selectedGroup.id,1))}/>}
                    {priorRecords.length>0&&<Button size="sm" variant={showPrior?"secondary":"ghost"} aria-pressed={showPrior} onClick={()=>setShowPrior(v=>!v)}>Prior multi bans {priorRecords.length}</Button>}</>}
                <label className="flex items-center gap-1"><input type="checkbox" checked={latestOnly} onChange={e=>setLatestOnly(e.target.checked)}/> Latest only</label>
                {!selectedGroup&&hasPrior&&<label className="flex items-center gap-1"><input type="checkbox" checked={priorOnly} onChange={e=>setPriorOnly(e.target.checked)}/> With prior bans</label>}
                {!selectedGroup&&data.priorMultiBansOmitted&&<span className="text-muted-foreground">Prior bans unavailable</span>}
                {!selectedGroup&&<label className="flex items-center gap-1">Global size<select aria-label="Global network size" className={selectClass} value={networkLimit} onChange={e=>setNetworkLimit(Number(e.target.value))}><option value={0}>Any</option><option value={5}>≤ 5</option><option value={20}>≤ 20</option><option value={100}>≤ 100</option></select></label>}
            </div>
            {selectedGroup?(showPrior&&priorRecords.length?<PriorBanTable records={priorRecords} index={index} narrow={narrow} chooseGroup={chooseGroup} choosePrior={setPriorAnchor}/>:detailRoster(members,selectedGroup.id)):visibleGroups.length?<GroupTable groups={visibleGroups} choose={chooseGroup} narrow={narrow}/>:<p className="text-sm text-muted-foreground">No shared UID groups match.</p>}</>}
        </TabsContent>
    </Tabs>;
}
function PatternPage() {
    const [params] = useSearchParams();
    const [draft,setDraft]=useState(params.get("nations")??"");
    const [days,setDays]=useState(params.get("days")==="90"?"90":"30");
    const [request,setRequest]=useState<{nations:string;days:string}|null>(null);
    const [revision,setRevision]=useState(0);
    const [editing,setEditing]=useState(true);
    const query=useQuery({...bulkQueryOptions(endpoint,request??{nations:"",days:"30"},true,Infinity),enabled:request!==null,
        retry:false,refetchOnMount:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
    const data=query.data?.data;
    const decoded=useMemo(()=>{try{return data?{index:indexOverview(data),error:null}:null;}catch(e){return {index:null,error:e instanceof Error?e.message:String(e)};}},[data]);
    const load=(event:FormEvent)=>{
        event.preventDefault();
        if(!draft.trim()||query.isFetching)return;
        const next={nations:draft.trim(),days};
        setRevision(r=>r+1);setEditing(false);
        if(request?.nations===next.nations&&request.days===next.days)void query.refetch();
        else setRequest(next);
    };
    const setScope=useCallback((_key:string,value:string)=>setDraft(value),[]);
    const changed=request&&(request.nations!==draft.trim()||request.days!==days);
    return <div className="min-w-0 space-y-2 p-2 sm:p-3">
        {(editing||!request||query.isError)&&<div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-base font-semibold">Multi Checker</h1>
            <Button asChild size="sm" variant="ghost"><Link to="/multi_v2">Check a nation</Link></Button></div>}
        {(editing||!request||query.isError)?<form onSubmit={load} className="flex flex-wrap items-end gap-2">
            <div className="min-w-60 flex-1">
                <div className="text-xs font-medium">Nations or alliances</div>
                <ArgInput argName="nations" breakdown={NATIONS} initialValue={draft} setOutputValue={setScope} displayMode="focus-pane"/>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={()=>setDraft("*")} className="pointer-coarse:min-h-10">All nations</Button>
            <label className="text-xs font-medium">Period<select aria-label="Period" className={"block "+selectClass} value={days} onChange={e=>setDays(e.target.value)}><option value="30">30 days</option><option value="90">90 days</option></select></label>
            <Button type="submit" size="sm" disabled={!draft.trim()||query.isFetching} className="pointer-coarse:min-h-10">{query.isFetching?"Loading…":request&&!changed?<><RefreshCw className="size-3.5"/> Reload</>:"Load"}</Button>
            {request&&!query.isError&&<Button type="button" size="sm" variant="ghost" onClick={()=>{setDraft(request.nations);setDays(request.days);setEditing(false);}}>Cancel</Button>}
        </form>:<div className="flex flex-wrap items-center gap-2"><h1 className="sr-only">Multi Checker</h1><Button size="sm" variant="outline" onClick={()=>setEditing(true)} aria-label="Change selection" title={request.nations}>{request.nations==="*"?"All nations":request.nations} · {request.days} days <ChevronRight className="size-3.5"/></Button><Button size="sm" variant="ghost" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw className="size-3.5"/> Reload</Button><Button asChild size="sm" variant="ghost" className="ml-auto"><Link to="/multi_v2">Check a nation</Link></Button></div>}
        {query.isError&&<p role="alert" className="text-sm text-destructive">{query.error.message}</p>}
        {query.isFetching&&<p role="status" className="text-sm text-muted-foreground">Loading cached observations…</p>}
        {request&&changed&&data&&<p className="text-xs text-muted-foreground">Showing {request.nations} · {request.days} days. Load to apply your selection.</p>}
        {decoded?.error&&<p role="alert" className="text-sm text-destructive">{decoded.error}</p>}
        {data&&decoded?.index&&!query.isError&&(decoded.index.profiles.length?<Overview key={revision+":"+data.generatedAtMs} data={data} index={decoded.index} days={request?.days??"30"}/>:<p>No nations matched the selection.</p>)}
    </div>;
}
export default function MultiPatterns() {
    const {scopeVersion,scopePending,scopeUnavailable,refetchSession}=useSession();
    if(scopePending)return <p role="status" className="p-3 text-sm">Loading…</p>;
    if(scopeUnavailable)return <p role="alert" className="p-3 text-sm">Could not verify your session. <Button size="sm" variant="outline" onClick={refetchSession}>Retry</Button></p>;
    return <PatternPage key={scopeVersion}/>;
}
