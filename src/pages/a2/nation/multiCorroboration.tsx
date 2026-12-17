import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, RefreshCw } from "lucide-react";
import { ApiEndpoint } from "@/lib/BulkQuery";
import { bulkQueryOptions } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { formatResourceMapText, ResourceMapText } from "@/components/ui/resourceMap";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { applyGenericColumnCustomization, createGenericColumnCustomizationItems } from "@/pages/custom_table/tableCore";
import type { TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { TableCellModel } from "@/pages/custom_table/grid/types";
import type { JSONValue } from "@/lib/internaltypes";
import { multiCheckPath } from "./multiCheckModel";
import { economicPairs, economicScope, type EconomicEvent, type EconomicPair, type MultiEconomics } from "./multiEconomicsModel";
import type { Profile } from "./multiPatternsModel";

// Source contract until the next Locutus-generated metadata export.
const endpoint = new ApiEndpoint<MultiEconomics>("multi_economics","multiEconomics",
    {nations:{name:"nations",type:"Set<DBNation>"},days:{name:"days",type:"int",optional:true}},
    value=>value as MultiEconomics,0,"None","WebMultiEconomics","Inspect cached transactions between selected nations",true);
const rowId = (row: JSONValue[]) => String(row[0]);
const cash = (amount:number) => formatResourceQuantity("MONEY",amount);
const direction = (amount:number) => amount>0?"→ ":amount<0?"← ":"";
const SEARCH_WORTHWHILE=12;
const dateText = (ms:number) => new Date(ms).toLocaleString(undefined,{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"UTC",hourCycle:"h23"});
const ratioFormat = new Intl.NumberFormat(undefined,{maximumSignificantDigits:3});
const integer = new Intl.NumberFormat(undefined,{maximumFractionDigits:0});
const iso = (ms:number) => new Date(ms).toISOString();
const absent = (reason?:string):TableCellModel => ({view:{kind:"empty"},sortValue:null,inspectText:reason});

function numeric(value:JSONValue, text?:string, detail?:string):TableCellModel {
    if(typeof value!=="number"||!Number.isFinite(value))return absent(detail);
    return {view:{kind:"number",value,text:text??integer.format(value)},sortValue:value,align:"end",exportText:String(value),copyText:String(value),inspectText:detail};
}
function numericColumn(index:number,title:string,width:number,headerTitle:string,format?:(v:number)=>string,reason?:string):ConfigColumns {
    return {index,title,width,headerTitle,type:"number",align:"end",cell:v=>typeof v==="number"?numeric(v,format?.(v)):absent(reason)};
}
function mapColumn(index:number,title:string,width:number,headerTitle:string):ConfigColumns {
    return {index,title,width,headerTitle,type:"string",sortable:false,
        cell:v=>{
            if(v==null)return absent("Records omitted");
            const exact=formatResourceMapText(v);
            return {view:{kind:"custom",rendererKey:"resource-map",props:{value:v}},sortValue:null,
                filterText:exact,inspectText:exact,exportText:exact,copyText:exact};
        },
        customCellRenderers:{"resource-map":({value})=><ResourceMapText value={value}/>}
    };
}
function dateCell(value:number, text:string, detail:string):TableCellModel {
    return {view:{kind:"date",value,text},sortValue:value,inspectText:detail,exportText:iso(value),copyText:iso(value),filterText:text+" "+detail};
}
function NationLink({nation}:{nation:Profile}) {
    return <GridEntityIdentity kind="nation" id={nation.nationId} name={nation.nationName}
        inspect={<Link to={multiCheckPath(nation.nationId)} state={{multiBack:true}} className="block truncate font-medium text-primary hover:underline" title={"Check "+nation.nationName}>{nation.nationName}</Link>}/>;
}


function useColumns(all:ConfigColumns[], defaults:readonly number[]) {
    const [items,setItems]=useState<TableColumnCustomizationItem[]>(()=>createGenericColumnCustomizationItems(defaults.flatMap(id=>all.filter(c=>c.index===id))));
    const availableItems=useMemo(()=>createGenericColumnCustomizationItems(all),[all]);
    const columns=useMemo(()=>applyGenericColumnCustomization(all,items),[all,items]);
    return {columns,customization:{items,availableItems,onApply:setItems}};
}
function PairTable({pairs,data,name,chosen,choose,actions}:{pairs:EconomicPair[];data:MultiEconomics;name:(id:number)=>string;chosen:string|null;choose:(key:string)=>void;actions?:ReactNode}) {
    const rows=useMemo(()=>pairs.map(p=>[p.key,name(p.first),name(p.second),p.events.length,
        data.tradesOmitted?null:p.trades,data.tradesOmitted?null:p.largestTradeGap,data.tradesOmitted?null:p.tradeCash,
        data.tradesOmitted?null:p.tradeGoods,data.transfersOmitted?null:p.transfers,data.transfersOmitted?null:p.bankCash,
        data.transfersOmitted?null:p.bankGoods,p.newest,
        data.transfersOmitted||p.transfers===0?null:p.bankNetCash,
        data.tradesOmitted?null:p.tradeNetGap,
        data.tradesOmitted?null:p.tradeReferencedCount] as JSONValue[]),[pairs,data.tradesOmitted,data.transfersOmitted,name]);
    const columns=useMemo<ConfigColumns[]>(()=>[
        {index:1,title:"Nation pair",width:180,pinIdentity:true,type:"string",
            cell:(_v,{row})=>{
                const label=String(row[1])+" ↔ "+String(row[2]);
                return {view:{kind:"custom",rendererKey:"pair",props:{id:row[0],first:row[1],second:row[2]}},sortValue:label,filterText:label,exportText:label};
            },
            customCellRenderers:{pair:({id,first,second})=><button type="button" aria-pressed={chosen===id} onClick={()=>choose(String(id))}
                aria-label={String(first)+" and "+String(second)} title={String(first)+" ↔ "+String(second)}
                className="flex w-full min-w-0 items-center gap-1 text-left font-medium text-primary hover:underline">
                <span className="truncate">{String(first)}</span><ArrowLeftRight className="size-3 shrink-0 text-muted-foreground"/><span className="truncate">{String(second)}</span>
            </button>}},
        {index:12,title:"Net bank cash",width:125,type:"number",align:"end",headerTitle:"Net direct bank cash, toward the recipient indicated by the arrow. Sort by magnitude.",
            cell:(v,{row})=>{
                if(typeof v!=="number")return absent(data.transfersOmitted?"Bank transfers omitted":"No direct bank transfers");
                const detail=v===0?"Net cash is zero":(v>0?String(row[1])+" → "+String(row[2]):String(row[2])+" → "+String(row[1]))+" "+cash(Math.abs(v));
                return {...numeric(Math.abs(v),direction(v)+cash(Math.abs(v)),detail+" · gross "+cash(Number(row[9]??0))),exportText:detail,copyText:detail};
            }},
        {index:13,title:"Est. trade advantage",width:145,type:"number",align:"end",headerTitle:"Net estimated benefit toward the indicated nation from deviations from available offered-day weekly prices. Includes known-reference trades only. Sort by magnitude.",
            cell:(v,{row})=>{
                const total=row[4],known=row[14];
                if(total==null)return absent("Trades omitted");
                if(typeof v!=="number")return Number(total)>0?{view:{kind:"text",text:"— · 0/"+total},sortValue:null,inspectText:"No cached price references"}:absent("No matching trades");
                const estimated=Math.round(v), label=direction(estimated)+"≈"+cash(Math.abs(estimated)), coverage=String(known)+"/"+String(total);
                const detail=(v===0?"Net estimated price deviation is zero":(v>0?String(row[1])+" → "+String(row[2]):String(row[2])+" → "+String(row[1]))+" ≈"+cash(Math.abs(estimated)))+" · "+coverage+" trades with a cached reference";
                return {view:{kind:"custom",rendererKey:"deviation",props:{label,coverage:known===total?null:coverage}},sortValue:Math.abs(v),align:"end",exportText:detail,copyText:detail,inspectText:detail};
            },
            customCellRenderers:{deviation:({label,coverage})=><div className="flex items-baseline justify-end gap-1 tabular-nums"><span>{String(label)}</span>{coverage!=null&&<span className="text-xs text-muted-foreground">{String(coverage)}</span>}</div>}},
        numericColumn(5,"Max price gap",117,"Largest absolute estimated price difference × quantity in one returned trade, using the persisted offered-day weekly price reference.",v=>"≈"+cash(Math.round(v)),"No cached price reference or records omitted"),
        numericColumn(9,"Gross bank cash",117,"Gross cash moved in both directions in returned direct bank records.",cash,"Records omitted"),
        numericColumn(4,"Trades",67,"Number of recorded extreme-price trades.",undefined,"Records omitted"),
        numericColumn(8,"Bank",65,"Number of returned direct bank transfers (known loot excluded).",undefined,"Records omitted"),
        numericColumn(6,"Trade cash",116,"Gross actual cash paid in recorded extreme-price trades, both directions.",cash,"Records omitted"),
        mapColumn(7,"Trade goods",198,"Gross recorded extreme-price trade quantities by resource, both directions."),
        mapColumn(10,"Bank goods",198,"Gross non-money quantities in direct bank records, both directions."),
        {index:11,title:"Last record (UTC)",width:141,type:"number",cell:v=>typeof v==="number"?dateCell(v,dateText(v),iso(v)):absent()},
        numericColumn(3,"Records",75,"Total returned records. Omitted dimensions are not counted."),
    ],[chosen,choose,data.transfersOmitted]);
    const visible=useColumns(columns,[1,12,13,4,8]);
    return <InMemoryDataTable data={rows} columnsInfo={visible.columns} getRowId={rowId} showIndexColumn={false}
        showFilters={rows.length>SEARCH_WORTHWHILE} showExports={rows.length>SEARCH_WORTHWHILE} showCustomize searchLabel="Search pairs" density="compact" preferVirtualized={rows.length>60}
        columnCustomization={visible.customization} toolbarLeadingActions={actions} rowClassName={row=>row[0]===chosen?"bg-primary/10":undefined}/>;
}

type RecordProjection={key:string;event:EconomicEvent;from:number;to:number;goods:Record<string,number>;money:number;kind:string;timeKind:string;reference:number|null;ratio:number|null;price:number|null;sourceId:number};
function projectEvent(event:EconomicEvent):RecordProjection {
    if(event.kind==="trade"){
        const t=event.trade;
        return {key:"t"+t.tradeId,event,from:t.sellerNationId,to:t.buyerNationId,goods:{[t.resource]:t.quantity},money:t.totalMoney,
            kind:t.priceBand==="LOW"?"Low-price trade":"High-price trade",timeKind:t.acceptedAtMs!=null?"Accepted":"Offered",reference:t.referencePricePerUnit??null,
            ratio:t.priceRatio??null,price:t.pricePerUnit,sourceId:t.tradeId};
    }
    const t=event.transfer;
    const goods=Object.fromEntries(Object.entries(t.resources).filter(([k])=>k.toUpperCase()!=="MONEY"));
    const money=Object.entries(t.resources).filter(([k])=>k.toUpperCase()==="MONEY").reduce((a,[,v])=>a+v,0);
    return {key:"b"+t.transactionId,event,from:t.senderNationId,to:t.receiverNationId,goods,money,
        kind:"Bank transfer",timeKind:"Transferred",reference:null,ratio:null,price:null,sourceId:t.transactionId};
}
function EventTable({pair,name,actions}:{pair:EconomicPair;name:(id:number)=>string;actions?:ReactNode}) {
    const events=useMemo(()=>pair.events.map(projectEvent),[pair]);
    const byKey=useMemo(()=>new Map(events.map(e=>[e.key,e])),[events]);
    const rows=useMemo(()=>events.map(e=>[e.key,e.event.time,e.kind,name(e.from),name(e.to),e.goods,e.money,e.price,e.reference,e.ratio,e.sourceId] as JSONValue[]),[events,name]);
    const columns=useMemo<ConfigColumns[]>(()=>[
        {index:1,title:"When (UTC)",width:132,type:"number",
            cell:(_,{row})=>{
                const e=byKey.get(rowId(row))!,time=e.event.time;
                const detail=e.event.kind==="trade"?"Offered "+iso(e.event.trade.offeredAtMs)+" · "+(e.event.trade.acceptedAtMs==null?"Acceptance time unavailable":"Accepted "+iso(e.event.trade.acceptedAtMs)):
                    "Transferred "+iso(time);
                return dateCell(time,(e.timeKind==="Offered"?"Offer ":"")+dateText(time),detail);
            }},
        {index:2,title:"Type",width:112,type:"string",cell:(v,{row})=>({view:{kind:"custom",rendererKey:"record-kind",props:{kind:v,bank:byKey.get(rowId(row))?.event.kind==="transfer"}},sortValue:String(v),exportText:String(v)}),
            customCellRenderers:{"record-kind":({kind,bank})=><span className={bank?"text-sky-700 dark:text-sky-300":"text-violet-700 dark:text-violet-300"}>{String(kind)}</span>}},
        {index:3,title:"To",width:132,pinIdentity:true,type:"string",headerTitle:"Recipient of goods (trade buyer) or direct bank transfer. The other nation in this pair is the sender.",
            cell:(_,{row})=>{
                const text=String(row[3])+" → "+String(row[4]);
                const bank=byKey.get(rowId(row))?.event.kind==="transfer";
                return {view:{kind:"custom",rendererKey:"goods-direction",props:{from:row[3],to:row[4],bank}},sortValue:text,filterText:text,inspectText:text,exportText:text,copyText:text};
            },
            customCellRenderers:{"goods-direction":({from,to})=><div className="min-w-0 truncate" title={String(from)+" → "+String(to)}>→ {String(to)}</div>}},
        mapColumn(5,"Goods",146,"Exact non-money quantities transferred from the first nation to the second."),
        {index:6,title:"Cash",width:100,type:"number",align:"end",headerTitle:"Actual cash. ← means the named recipient pays the other nation (trade); → means the named recipient receives the cash (bank transfer).",
            cell:(v,{row})=>{
                const e=byKey.get(rowId(row))!,bank=e.event.kind==="transfer";
                return typeof v==="number"?numeric(v,(bank?"→ ":"← ")+cash(v),(bank?name(e.from)+" → "+name(e.to):name(e.to)+" → "+name(e.from))+" "+cash(v)):absent();
            }},
        numericColumn(7,"Price / unit",104,"Exact recorded trade price per unit.",cash),
        numericColumn(8,"Ref. / unit",103,"Cached volume-weighted weekly trade price for the offered day.",cash,"No cached price reference"),
        {index:9,title:"Trade / bank",width:92,type:"number",align:"end",headerTitle:"Trade price relative to cached offered-day weekly price (1× is the reference); bank indicates a direct transfer.",
            cell:(v,{row})=>{
                const e=byKey.get(rowId(row))!;
                if(e.event.kind==="transfer")return {view:{kind:"text",text:"Bank"},sortValue:null,inspectText:"Direct bank transfer"};
                const detail=e.kind+" · "+(e.reference==null?"No cached reference":cash(e.reference)+" reference per unit")+" · "+cash(e.price!)+" recorded per unit";
                if(typeof v!=="number")return {view:{kind:"text",text:e.event.trade.priceBand==="LOW"?"Low price":"High price"},sortValue:null,inspectText:detail};
                return {view:{kind:"custom",rendererKey:"trade-ratio",props:{ratio:v,label:ratioFormat.format(v)+"×"}},sortValue:v,exportText:String(v),inspectText:detail};
            },
            customCellRenderers:{"trade-ratio":({ratio,label})=><span className="block text-right px-1 tabular-nums text-violet-700 dark:text-violet-300" style={{backgroundColor:"rgba(139,92,246,"+Math.min(.27,.04+.035*Math.abs(Math.log2(Math.max(1e-8,Number(ratio)))))+")"}}>{String(label)}</span>}},
        numericColumn(10,"Record ID",92,"Original cached game bank or trade record ID.")
    ],[byKey,name]);
    const visible=useColumns(columns,[3,6,9,5,1]);
    return <InMemoryDataTable data={rows} columnsInfo={visible.columns} getRowId={rowId} density="compact"
        sort={{idx:1,dir:"desc"}} showIndexColumn={false}
        showFilters={rows.length>SEARCH_WORTHWHILE} showExports={rows.length>SEARCH_WORTHWHILE} showCustomize searchLabel="Search records" preferVirtualized={rows.length>60}
        columnCustomization={visible.customization} toolbarLeadingActions={actions}/>;
}
function Result({data,members,pairs,actions}:{data:MultiEconomics;members:readonly Profile[];pairs:EconomicPair[];actions?:ReactNode}) {
    const byId=useMemo(()=>new Map(members.map(n=>[n.nationId,n])),[members]);
    const name=useMemo(()=>(id:number)=>byId.get(id)?.nationName??String(id),[byId]);
    const [chosen,setChosen]=useState<string|null>(pairs[0]?.key??null);
    const detail=useRef<HTMLDivElement>(null);
    const pair=pairs.find(p=>p.key===chosen);
    const choose=(key:string)=>{
        setChosen(key);
        requestAnimationFrame(()=>detail.current?.scrollIntoView({block:"nearest"}));
    };

    const omitted=[data.tradesOmitted?"Trades":null,data.transfersOmitted?"Bank transfers":null].filter(Boolean).join(" and ");
    return <div className="min-w-0 space-y-1">
        {omitted&&<p role="alert" className="text-sm text-muted-foreground">{omitted} omitted: more than 5,000 records. Narrow selection or period.</p>}
        {!pairs.length?<div className="flex items-center justify-between gap-1"><p className="text-sm text-muted-foreground">{omitted?"No matching records in the returned portion.":"No matching cached trades or direct bank transfers."}</p>{actions}</div>:members.length===2?
            <EventTable key={pairs[0].key} pair={pairs[0]} name={name} actions={actions}/>:<>
            <PairTable pairs={pairs} data={data} name={name} chosen={chosen} choose={choose} actions={actions}/>
            {pair&&<div ref={detail} className="min-w-0">
                <EventTable key={pair.key} pair={pair} name={name} actions={<div className="flex min-w-0 items-center gap-1">
                    <NationLink nation={byId.get(pair.first)!}/><ArrowLeftRight className="size-3 shrink-0 text-muted-foreground"/><NationLink nation={byId.get(pair.second)!}/>
                    <Button size="sm" variant="ghost" onClick={()=>setChosen(null)}>Close records</Button>
                </div>}/>
            </div>}
        </>}
    </div>;
}
function Transactions({members,days,leadingActions}:{members:readonly Profile[];days:string;leadingActions?:ReactNode}) {
    const ids=useMemo(()=>economicScope(members.map(n=>n.nationId)),[members]);
    const query=useQuery({...bulkQueryOptions(endpoint,{nations:ids.join(","),days},true,Infinity),
        retry:false,refetchOnMount:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
    const data=query.data?.data;
    const parsed=useMemo(()=>{
        if(!data)return null;
        try{return {pairs:economicPairs(data,ids),error:null};}
        catch(e){return {pairs:null,error:e instanceof Error?e.message:String(e)};}
    },[data,ids]);

    const actions=<>{leadingActions}{data&&<Button size="icon" variant="ghost" className="size-7 pointer-coarse:size-9" title={"Reload cached records · read "+dateText(data.generatedAtMs)+" UTC"} aria-label="Reload cached records"
        disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw className="size-3.5"/></Button>}</>;
    return <div className="min-w-0 space-y-1">
        {!parsed?.pairs&&<div className="flex flex-wrap gap-1 items-center">{actions}</div>}
        {query.isPending&&<p className="text-xs text-muted-foreground" role="status">Loading transactions…</p>}
        {query.isError&&<div role="alert" className="text-sm text-destructive">{query.error.message} <Button size="sm" variant="outline" onClick={()=>void query.refetch()} disabled={query.isFetching}>Retry</Button></div>}
        {parsed?.error&&<p role="alert" className="text-sm text-destructive">{parsed.error}</p>}
        {data&&parsed?.pairs&&<Result data={data} members={members} pairs={parsed.pairs} actions={actions}/>} 
    </div>;
}
function TransactionsScope({members,days,children,label="Trades & transfers"}:{members:readonly Profile[];days:string;children?:ReactNode;label?:string}) {
    const [open,setOpen]=useState(false),[loaded,setLoaded]=useState(false);
    const trigger=useRef<HTMLButtonElement>(null);
    const close=()=>{setOpen(false);requestAnimationFrame(()=>trigger.current?.focus());};
    const count=members.length;
    if(count<2)return <>{children}</>;
    if(count>40)return <><div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled>{label}</Button><span className="text-xs text-muted-foreground">Select 2–40 nations</span></div>{children}</>;
    const toggle=<Button ref={trigger} size="sm" variant={open?"default":"outline"} aria-expanded={open} onClick={()=>{if(open)close();else{setLoaded(true);setOpen(true);requestAnimationFrame(()=>{trigger.current?.focus();if(!children&&window.matchMedia("(max-width: 640px)").matches)trigger.current?.scrollIntoView({block:"start"});});}}}>
        <ArrowLeftRight className="size-3.5"/> {open?"Hide "+label.toLowerCase():label}
    </Button>;
    return <>
        {!open&&<div className="flex items-center gap-1">{toggle}</div>}
        {children&&<div hidden={open}>{children}</div>}
        {loaded&&<div hidden={!open} className="min-w-0"><Transactions members={members} days={days} leadingActions={open?toggle:undefined}/></div>}
    </>;
}
/** Only explicit opening loads cache. Changed identity set or period resets
 * intent; the collapsed panel retains scope-bound filters and results. */
export function RelatedTransactions({members,days,children,label}:{members:readonly Profile[];days:string;children?:ReactNode;label?:string}) {
    const key=days+":"+economicScope(members.map(n=>n.nationId)).join(",");
    return <TransactionsScope key={key} members={members} days={days} label={label}>{children}</TransactionsScope>;
}
