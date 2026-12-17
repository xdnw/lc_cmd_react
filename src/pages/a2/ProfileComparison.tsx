import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChartNoAxesCombined } from "lucide-react";
import QueryComponent from "@/components/cmd/QueryComponent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CURRENT_TREATIES, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { allianceComparisonHref, alliancePeriodComparisons } from "@/lib/allianceComparisonRoute";
import { allianceTierHref, explicitProfileIds, profileComparisonState,
    tierGroupLimit, type ProfileComparisonOrigin } from "@/lib/profileComparisonRoute";
import { readAllianceTreaties, readTreatyPartners, treatyIdentityArgs } from "./alliance/allianceTreaties";
import { rosterHref } from "./nations/rosterModel";

function TreatyChoices({ id, selected, toggle }: { id: number; selected: readonly number[]; toggle: (id: number) => void }) {
    const query = useQuery(bulkQueryOptions(CURRENT_TREATIES.endpoint, {}, false, 30_000));
    const relations = useMemo(() => {
        try { return readAllianceTreaties(query.data?.data, id).partners; } catch { return []; }
    }, [query.data?.data, id]);
    const args = useMemo(() => treatyIdentityArgs(relations), [relations]);
    const identity = useQuery({ ...bulkQueryOptions(TABLE.endpoint, args, false, 300_000), enabled: Boolean(args.selection_str) });
    const partners = useMemo(() => {
        try { return readTreatyPartners(identity.data?.data, new Set(relations.map(relation => relation.partnerId))); }
        catch { return new Map(); }
    }, [identity.data?.data, relations]);
    if (!relations.length) return null;
    return <fieldset className="min-w-0 space-y-1">
        <legend className="text-xs font-medium text-muted-foreground">Treaty partners</legend>
        <div className="grid max-h-44 grid-cols-1 gap-x-4 overflow-y-auto sm:grid-cols-2">
            {relations.map(({ partnerId }) => <label key={partnerId} className="flex min-w-0 items-center gap-2 py-1 text-sm pointer-coarse:min-h-9">
                <input type="checkbox" checked={selected.includes(partnerId)} onChange={() => toggle(partnerId)} />
                <span className="truncate">{partners.get(partnerId)?.name ?? `Alliance #${partnerId}`}</span>
            </label>)}
        </div>
    </fieldset>;
}
function ComparisonChooser({ origin, named }: { origin: ProfileComparisonOrigin; named: boolean }) {
    const [manual, setManual] = useState(!named);
    const [selection, setSelection] = useState("");
    const [partners, setPartners] = useState<number[]>([]);
    const isAlliance = origin.kind === "alliance";
    const explicit = explicitProfileIds(selection, origin.kind);
    const ids = explicit === undefined ? [] : [...new Set([origin.id, ...partners, ...explicit])];
    const valid = ids.length >= 2;
    const state = profileComparisonState(origin);
    const roster = !isAlliance && valid ? rosterHref(ids.map(id => `nation:${id}`).join(",")) : null;
    const tierHref = isAlliance && valid ? allianceTierHref(ids) : undefined;
    const historyHref = isAlliance && valid ? allianceComparisonHref(ids) : undefined;
    const periodChoices = isAlliance ? alliancePeriodComparisons(valid ? ids : []) : [];
    return <div className="space-y-3">
        {isAlliance && <TreatyChoices id={origin.id} selected={partners} toggle={id => setPartners(previous =>
            previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id])} />}
        <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{isAlliance ? "Other alliances" : "Other nations"}</span>
                {named && <Button size="sm" variant="ghost" onClick={() => { if (manual && explicit) setSelection(explicit.join(",")); setManual(value => !value); }} disabled={manual && explicit === undefined}>{manual ? "Find by name" : "IDs / links"}</Button>}
            </div>
            {manual ? <Input aria-label={isAlliance ? "Alliance IDs or links" : "Nation IDs or links"} placeholder="IDs or P&W links, separated by commas"
                value={selection} onChange={e => setSelection(e.target.value)} aria-invalid={explicit === undefined} />
                : <QueryComponent element={isAlliance ? "DBAlliance" : "DBNation"} multi argName={isAlliance ? "alliances" : "nations"} initialValue={selection}
                    setOutputValue={(_key, value) => setSelection(value)} />}
            {explicit === undefined && <p role="alert" className="text-xs text-destructive">Enter valid IDs or P&amp;W links.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <span className="text-xs text-muted-foreground">{ids.length} {isAlliance ? "alliances" : "nations"}</span>
            {isAlliance ? <div className="flex flex-wrap items-center gap-1">
                {historyHref ? <Button size="sm" variant="outline" asChild><Link to={historyHref} state={state}>History</Link></Button>
                    : <Button size="sm" variant="outline" disabled>History</Button>}
                {tierHref ? <Button size="sm" variant="outline" asChild><Link to={tierHref} state={state}>City tiers</Link></Button>
                    : <Button size="sm" variant="outline" disabled>City tiers</Button>}
            </div> : roster ? <Button size="sm" asChild><Link to={roster} state={state}>Compare nations</Link></Button>
                : <Button size="sm" disabled>Compare nations</Button>}
        </div>
        {isAlliance && ids.length > tierGroupLimit && <p className="text-xs text-muted-foreground">City tiers supports up to {tierGroupLimit} groups.</p>}
        {isAlliance && periodChoices.length > 0 && <div className="space-y-1">
            <div className="text-xs font-medium text-muted-foreground">Period tables · 30 days</div>
            <div className="flex flex-wrap gap-1">
                {periodChoices.map(({ preset, label, href }) => href ?
                    <Button key={preset} size="sm" variant="outline" className="pointer-coarse:min-h-9" asChild><Link to={href} state={state}>{label}</Link></Button> :
                    <Button key={preset} size="sm" variant="outline" className="pointer-coarse:min-h-9" disabled>{label}</Button>)}
            </div>
        </div>}
    </div>;
}
export function ProfileCompareButton({ origin, named = true }: { origin: ProfileComparisonOrigin; named?: boolean }) {
    const [open, setOpen] = useState(false);
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline" size="sm" className="pointer-coarse:min-h-9">
            <ChartNoAxesCombined className="size-3.5" /> Compare
        </Button></DialogTrigger>
        <DialogContent className="max-w-lg max-h-[85dvh] overflow-y-auto" aria-describedby={undefined}>
            <DialogTitle className="text-base">Compare {origin.name} with…</DialogTitle>
            {open && <ComparisonChooser origin={origin} named={named} />}
        </DialogContent>
    </Dialog>;
}
