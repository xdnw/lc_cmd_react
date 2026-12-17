import type { ProgressionSnapshot, ProgressionSummary } from "./multiProgression";

const day=(ms:number,year=false)=>new Date(ms).toLocaleDateString(undefined,{month:"short",day:"numeric",...(year?{year:"numeric"} as const:{}),timeZone:"UTC"});
export function developmentDates(window:ProgressionSnapshot){
    return day(window.fromDateMs)+" – "+day(window.toDateMs,true);
}
export function developmentLabel(p:ProgressionSummary){
    return ["C"+p.startCities+(p.endCities!==p.startCities?" → C"+p.endCities:""),p.wins?"+"+p.wins+"W":"",p.losses?"+"+p.losses+"L":""].filter(Boolean).join(" · ");
}
export function defaultLikeCount(p:ProgressionSummary){
    return (p.globalKnownProfileCount<p.globalCount?"≥":"")+p.globalDefaultCount;
}
export function developmentDetails(p:ProgressionSummary,window:ProgressionSnapshot){
    return developmentDates(window)+" UTC · founded "+day(p.foundedDayMs,true)+"\n"+
        p.startCities+" → "+p.endCities+" cities · +"+p.wins+" wins · +"+p.losses+" losses\n"+
        p.globalCount.toLocaleString()+" nations worldwide with these changes; "+p.globalDefaultCount+" default-like of "+p.globalKnownProfileCount+" known profiles.\n"+
        "Equal cumulative changes between snapshots, not necessarily at the same time. Default-like: modal map location, no portrait, dollar currency.";
}
export function DevelopmentContext({summary,window,defaults,profilesKnown,memberCount}:{
    summary:ProgressionSummary;window:ProgressionSnapshot;defaults:number;profilesKnown:number;memberCount:number;
}){
    return <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs border-l-2 border-sky-500/50 pl-1.5" title={developmentDetails(summary,window)}>
        <span className="text-sky-700 dark:text-sky-300 font-medium tabular-nums">{developmentLabel(summary)}</span>
        <span className="text-muted-foreground">{developmentDates(window)} · founded {day(summary.foundedDayMs,true)}</span>
        <span className="tabular-nums">{summary.globalCount} worldwide</span>
        {summary.globalKnownProfileCount>0&&<span className="text-muted-foreground tabular-nums">{defaultLikeCount(summary)} default-like</span>}
        {profilesKnown>0&&<span className="tabular-nums">Here: {defaults}/{profilesKnown} default-like{profilesKnown<memberCount&&<span className="text-muted-foreground"> · {memberCount-profilesKnown} unknown</span>}</span>}
    </span>;
}
