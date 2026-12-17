import type { Profile } from "./multiPatternsModel";
import type { Relationship } from "./multiRelationships";

const allianceColors=["#38a6d8","#aa83d9","#d99056","#86ad56","#d7759a","#4db4a4","#c4a24b","#8299db","#b58969","#8ca7a0"];
export function allianceColor(id:number){
    return id>0?allianceColors[((Math.imul(id,2654435761)>>>0)%allianceColors.length)]:"#94a3b8";
}
export function allianceClusters(members:readonly Profile[]){
    const groups=new Map<number,{id:number;name:string;members:Profile[]}>();
    for(const n of members){let g=groups.get(n.allianceId);if(!g){g={id:n.allianceId,name:n.allianceName||"Unaffiliated",members:[]};groups.set(n.allianceId,g);}g.members.push(n);}
    return [...groups.values()].sort((a,b)=>b.members.length-a.members.length||a.name.localeCompare(b.name)||a.id-b.id).map(g=>({...g,members:g.members.sort((a,b)=>a.nationName.localeCompare(b.nationName)||a.nationId-b.nationId)}));
}
export function AllianceMarker({nation}:{nation:Pick<Profile,"allianceId"|"allianceName">}){
    return <span className="inline-block w-1.5 h-3 rounded-sm shrink-0" title={nation.allianceName||"Unaffiliated"} aria-label={nation.allianceName||"Unaffiliated"} style={{backgroundColor:allianceColor(nation.allianceId)}}/>;
}
export function AllianceSummary({groups,limit=3}:{groups:ReturnType<typeof allianceClusters>;limit?:number}){
    return <span className="flex items-center gap-x-1.5 text-[11px] text-muted-foreground min-w-0">
        {groups.slice(0,limit).map(g=><span key={g.id} className="inline-flex items-center gap-1 min-w-0"><span className="shrink-0 size-1.5 rounded-full" style={{backgroundColor:allianceColor(g.id)}}/><span className="truncate" title={g.name}>{g.name}</span><span className="tabular-nums shrink-0">{g.members.length}</span></span>)}
        {groups.length>limit&&<span className="shrink-0" title={groups.slice(limit).map(g=>g.name+" ("+g.members.length+")").join(", ")}>+{groups.length-limit}</span>}
    </span>;
}
export function MemberPreview({members,narrow,selected,onClick,label}:{members:readonly Profile[];narrow:boolean;selected?:boolean;onClick:()=>void;label:string}){
    const groups=allianceClusters(members);
    const limit=narrow?2:3;
    let left=limit;
    const visible=groups.flatMap(g=>{const shown=g.members.slice(0,left);left-=shown.length;return shown.length?[{...g,members:shown}]:[];});
    return <button type="button" aria-label={label} aria-pressed={selected} onClick={onClick}
        title={groups.map(g=>g.name+": "+g.members.map(n=>n.nationName).join(", ")).join("\n")}
        className={"w-full min-w-0 text-left hover:bg-accent rounded-sm px-1 py-0.5 "+(selected?"bg-primary/10 ring-1 ring-inset ring-primary":"")}>
        {narrow?<span className="grid gap-0.5 min-w-0 text-foreground font-medium text-xs">
            {visible.flatMap(g=>g.members).map((n,i)=><span key={n.nationId} className="flex items-center gap-1 min-w-0"><AllianceMarker nation={n}/><span className="truncate">{n.nationName}</span>{i===limit-1&&members.length>limit&&<span className="ml-auto shrink-0 text-muted-foreground">+{members.length-limit}</span>}</span>)}
        </span>:<span className="flex items-center gap-x-1.5 min-w-0 text-foreground font-medium text-xs">
            {visible.map(g=><span key={g.id} className="flex items-center gap-1 min-w-0"><AllianceMarker nation={{allianceId:g.id,allianceName:g.name}}/><span className="truncate">{g.members.map(n=>n.nationName).join(" · ")}</span></span>)}
            {members.length>limit&&<span className="shrink-0 text-muted-foreground">+{members.length-limit}</span>}
        </span>}
        <AllianceSummary groups={groups} limit={narrow?2:3}/>
    </button>;
}
const compactPopulation=new Intl.NumberFormat(undefined,{notation:"compact",maximumFractionDigits:1});
/** In-window common observations are the numerator; older associations remain
 * in the denominator. Population belongs to the actual fresh intersection. */
export function sharedUidLabel(fresh:number,total:number,global:number|null){
    return total?fresh+"/"+total+(global!=null?" · "+compactPopulation.format(global)+"n":""):"0";
}
export function changeCohortLabel(p:Relationship,compact=true){
    const c=p.uid.transitionCohort;if(!c)return null;
    const f=(n:number)=>compact?compactPopulation.format(n):n.toLocaleString();
    return c.min===c.max?f(c.max):f(c.min)+"–"+f(c.max);
}
export function changeCohortDetails(p:Relationship){
    const range=changeCohortLabel(p,false);
    return range==null?"No complete population count for the matched changes":range+" distinct cached nations per matched directed change, across the two UTC dates containing the match (includes these nations).";
}
export function describeRecurringCohort(c:Relationship["uid"]["recurringCohort"]){
    if(!c)return "No comparable recurring change cohort in two separate date windows";
    const label=(w:typeof c.first)=>new Date(w.endDay*86_400_000).toLocaleDateString(undefined,{month:"short",day:"numeric",timeZone:"UTC"})+": UID "+w.fromGroupId+" → "+w.toGroupId+" ("+w.globalCount.toLocaleString()+" nations)";
    return c.globalCount.toLocaleString()+" distinct cached nations in both change windows (including this pair). "+label(c.first)+"; "+label(c.second)+". Each window covers two UTC dates; the larger overlap is used if both changes fit alternative windows.";
}
export function recurringCohortDetails(p:Relationship){return describeRecurringCohort(p.uid.recurringCohort);}
export type EvidenceFamily="uid"|"timing"|"profile";
export const evidenceColors:Record<EvidenceFamily,string>={uid:"139,92,246",timing:"13,148,136",profile:"202,138,4"};
export function EvidenceBand({family,value,strength,title}:{family:EvidenceFamily;value:string|number|null;strength:number;title:string}){
    const fill=Math.max(0,Math.min(1,strength));
    const color=evidenceColors[family];
    return <span title={title} className={"block min-w-0 rounded-sm text-center tabular-nums px-0.5 py-0.5 "+(value==null?"text-muted-foreground bg-muted/30":fill?"font-medium text-foreground":"text-muted-foreground")}
        style={value!=null&&fill>0?{backgroundImage:`linear-gradient(90deg, rgba(${color},${0.17+0.37*fill}) 0%, rgba(${color},${0.10+0.24*fill}) ${fill*100}%, rgba(${color},0.055) ${fill*100}%, rgba(${color},0.055) 100%)`}:undefined}>{value??"—"}</span>;
}
/** A discovered relationship can lack observations in one evidence family. */
export function profileCompared(p:Relationship){
    return !!p.profile&&(p.profile.knownCount>0||p.profile.sameLand!==null);
}
export function uidNearCompared(p:Relationship){
    return p.uid.timedUidTypesA>0&&p.uid.timedUidTypesB>0;
}
export function uidChangesCompared(p:Relationship){
    return p.uid.transitionCountA>0&&p.uid.transitionCountB>0;
}
export function evidenceCoverage(pairs:readonly Relationship[]){
    let uid=0,timing=0,profile=0;
    for(const p of pairs){if(uidChangesCompared(p))uid++;if(p.activity?.comparable)timing++;if(profileCompared(p))profile++;}
    return {uid,timing,profile};
}
