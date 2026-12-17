import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, TrendingUp } from "lucide-react";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select } from "@/components/ui/select";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, useScopeGeneration } from "@/lib/sessionScope";
import CommandDialogButton from "./CommandDialogButton";
import GrowthProjects from "./GrowthProjects";
import GrowthResearch from "./GrowthResearch";
import GrowthFunding from "./GrowthFunding";
import { quotedCash, type GrowthFundingGoal } from "./growthFundingModel";
import "./growthCosts.css";
import CommandActionButton, { type CommandActionResult } from "./CommandActionButton";
import { RenderResponse } from "./useCommandExecution";
import {
    aggregateCostArgs, cash, cityCostArgs, growthCityArgs, growthDiscounts, growthNames, growthNationArgs,
    initialTarget, manualCostArgs, quoteDiscounts, readAggregateCost, readGrowthCities, readGrowthNation, roiArgs,
    selectedCityCostArgs, readSelectedCityCost, targetValue, type DiscountValues, type GrowthCity, type GrowthKind, type GrowthNation,
} from "./growthCostModel";

const kinds = [
    { value: "city", label: "Cities" }, { value: "infra", label: "Infrastructure" }, { value: "land", label: "Land" }, { value: "project", label: "Projects" }, { value: "research", label: "Research" },
] as const;
export type GrowthAsset = GrowthKind | "project" | "research";
const isLevelAsset = (asset: GrowthAsset): asset is GrowthKind => asset !== "project" && asset !== "research";
const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const cityUrl = (id: number) => `https://politicsandwar.com/city/id=${id}`;
const nationUrl = (id: number) => `https://politicsandwar.com/nation/id=${id}`;
const moneyText = (result: CommandActionResult) => {
    if (result.status !== "output" && result.status !== "success") return null;
    const content = result.messages.map(m => m.content).filter(v => typeof v === "string");
    return content.length === 1 && /^\$[\d,.]+(?:[KMBT])?$/i.test(content[0].trim()) ? content[0].trim() : null;
};

type Quote = { key: string; description: string; discounts: string; goal?: GrowthFundingGoal; cost?: number; value?: string; result?: CommandActionResult; error?: string };
type Draft = { target?: string; discounts?: DiscountValues };
export type GrowthProps = { nationId: number; knownCityCount?: number; startKind?: GrowthAsset; startTarget?: string; startDiscounts?: DiscountValues; initialValues?: Record<string, string | string[]> };

function QuoteDisplay({ quote, pending, current, nationId, label = "Upgrade cost" }: { quote?: Quote; pending: boolean; current: boolean; nationId: number; label?: string }) {
    const { showDialog } = useDialog();
    const generation = useScopeGeneration();
    if (pending) return <div role="status" className="border-t pt-2 text-sm text-muted-foreground">Calculating…</div>;
    if (!quote) return null;
    return <section aria-label={label} className="border-t border-border/70 pt-2">
        <div className="text-xs text-muted-foreground">{current ? quote.description : `Previous: ${quote.description}`}</div>
        {!current && <div className="text-xs text-muted-foreground">Discounts: {quote.discounts || "None"}</div>}
        {quote.error ? <p role="alert" className="text-sm text-destructive">{quote.error}</p> :
            quote.value ? <div className="flex items-center justify-between gap-2">
                <div className="text-2xl font-semibold tabular-nums" aria-live="polite">{quote.value}</div>
                <BlockCopyButton aria-label="Copy quoted cost" getText={() => quote.value!} className="size-6 shrink-0 [@media(pointer:coarse)]:size-9" />
            </div> :
            quote.result && <RenderResponse jsonArr={quote.result.messages} result={quote.result} generation={generation} showDialog={showDialog} />}
        {current && quote.goal && quote.cost !== undefined && <GrowthFunding nationId={nationId} quote={{ goal: quote.goal, cost: { money: quote.cost }, label: quote.description }} />}
    </section>;
}

function GrowthChoice({ nation, cities, cityPending, cityError, retryCities, kind, onBusyChange, startKind = "city", startTarget, startDiscounts }: {
    nation: GrowthNation; cities: GrowthCity[]; cityPending: boolean; cityError: boolean; retryCities: () => void;
    kind: GrowthKind; onBusyChange: (busy: boolean) => void; startKind?: GrowthKind; startTarget?: string; startDiscounts?: DiscountValues;
}) {
    const [drafts, setDrafts] = useState<Partial<Record<GrowthKind, Draft>>>(() =>
        startTarget || startDiscounts ? { [startKind]: { target: startTarget, discounts: startDiscounts } } : {});
    const [quotes, setQuotes] = useState<Partial<Record<GrowthKind, Quote>>>({});
    const [selectedQuotes, setSelectedQuotes] = useState<Partial<Record<GrowthKind, Quote & { cityId: number }>>>({});
    const [selectedId, setSelectedId] = useState<number>();
    const [pendingScope, setPendingScope] = useState<"total" | "selected">();
    const pending = !!pendingScope;
    const running = useRef(false);
    const cityIssued = useRef<Quote | undefined>(undefined);
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const draft = drafts[kind] ?? {};
    const edit = (change: Draft) => setDrafts(old => ({ ...old, [kind]: { ...old[kind], ...change } }));
    const completeCities = !cityPending && !cityError && cities.length === nation.count;
    const targetRaw = draft.target ?? initialTarget(kind, nation.count, completeCities ? cities : []);
    const target = targetValue(kind, targetRaw, nation.count);
    const discountRows = growthDiscounts(kind, nation);
    const flags = quoteDiscounts(kind, nation, draft.discounts ?? {});
    // GSA and BDA modify the matching policy's discount, not the base purchase cost.
    const effectiveDiscounts = discountRows.filter(row => flags[row.key] && ((row.key !== "gsa" && row.key !== "bda") || flags.policy));
    const currentDiscounts = effectiveDiscounts.filter(row => row.owned).map(row => row.label);
    const assumedDiscounts = effectiveDiscounts.filter(row => !row.owned).map(row => row.label);
    const inactivePolicyDiscount = !flags.policy && (flags.gsa || flags.bda);
    const relevant = kind === "city" ? [] : cities.filter(city => target !== null && city[kind] < target);
    const chosen = cities.find(city => city.id === selectedId) ?? (kind !== "city" ? relevant[0] : undefined) ?? cities[0];
    const description = kind === "city" ? `${nation.count} → ${target ?? "—"} cities` :
        `All cities below ${target === null ? "—" : num(target)} ${kind}`;
    const key = JSON.stringify([kind, nation.id, nation.count, target, flags, kind === "city" ? null : cities.map(c => [c.id, c[kind]])]);
    const selectedKey = (from: number) => JSON.stringify([kind, nation.id, chosen?.id, from, target, flags]);
    const activeSelectedQuote = selectedQuotes[kind]?.cityId === chosen?.id ? selectedQuotes[kind] : undefined;
    const quote = quotes[kind];
    const quoteStart: Quote = { key, description, discounts: effectiveDiscounts.map(row => row.label).join(", "),
        goal: target === null ? undefined : kind === "city" ? { kind, from: nation.count, target } : { kind, target } };
    const save = (k: GrowthKind, q: Quote) => setQuotes(old => ({ ...old, [k]: q }));
    const begin = (scope: "total" | "selected" = "total") => { running.current = true; setPendingScope(scope); onBusyChange(true); };
    const end = () => { running.current = false; setPendingScope(undefined); onBusyChange(false); };

    const calculateAggregate = async () => {
        if (kind === "city" || target === null || running.current || !completeCities) return;
        const issuedKind = kind;
        const args = aggregateCostArgs(nation.id, kind, target, draft.discounts ?? {});
        begin();
        try {
            const result = await client.fetchQuery({ ...bulkQueryOptions(TABLE.endpoint, args, false, 0), retry: false });
            if (generation !== getScopeGeneration()) return;
            const cost = readAggregateCost(result.data, nation.id, args.columns);
            save(issuedKind, { ...quoteStart, cost: quotedCash(cash(cost)), value: cash(cost) });
        } catch {
            if (generation === getScopeGeneration()) save(issuedKind, { ...quoteStart, error: "Could not calculate cost. Try again." });
        } finally { end(); }
    };

    const calculateSelected = async () => {
        if (kind === "city" || !chosen || target === null || running.current || !completeCities) return;
        const city = chosen;
        const issuedKind = kind;
        const args = selectedCityCostArgs(nation.id, city.id, kind, target, draft.discounts ?? {});
        const describe = (from: number) => `City #${city.id} · ${num(from)} ${from < target ? "→ " + num(target) : "(at or above target)"} ${kind}`;
        const issued = { ...quoteStart, cityId: city.id, key: selectedKey(city[kind]), description: describe(city[kind]), goal: { kind, target, cityId: city.id } as GrowthFundingGoal };
        const saveCity = (q: Quote & { cityId: number }) => setSelectedQuotes(old => ({ ...old, [issuedKind]: q }));
        begin("selected");
        try {
            const result = await client.fetchQuery({ ...bulkQueryOptions(TABLE.endpoint, args, false, 0), retry: false });
            if (generation !== getScopeGeneration()) return;
            const { from, cost } = readSelectedCityCost(result.data, nation.id, city.id, args.columns);
            saveCity({ ...issued, key: selectedKey(from), description: describe(from), cost: quotedCash(cash(cost)), value: cash(cost) });
            if (from !== city[kind]) retryCities();
        } catch {
            if (generation === getScopeGeneration()) saveCity({ ...issued, error: "City quote unavailable. Try again or enter custom levels." });
        } finally { end(); }
    };

    const cityCost = cityCostArgs(nation.count, target ?? nation.count, flags);
    const roi = kind === "city" ? null : roiArgs(kind, chosen, target);
    const range = kind !== "city" && completeCities ? [Math.min(...cities.map(c => c[kind])), Math.max(...cities.map(c => c[kind]))] : null;
    const manual = kind !== "city" ? manualCostArgs(kind, chosen, target, flags) : null;

    return <div className="space-y-2 text-sm">
        <fieldset disabled={pending} className="space-y-2">
            {kind !== "city" && !completeCities && <div className="text-xs text-muted-foreground" role="status">
                {cityPending ? "Loading cities…" : <>City list unavailable. <Button size="sm" variant="ghost" onClick={retryCities}>Retry</Button></>}
            </div>}
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                <div>
                    <div className="text-xs text-muted-foreground mb-1">{kind === "city" ? "Current" : "Current range"}</div>
                    <div className="font-semibold tabular-nums leading-7">{kind === "city" ? nation.count : range ? range[0] === range[1] ? num(range[0]) : `${num(range[0])}–${num(range[1])}` : "—"}</div>
                </div>
                <label className="min-w-0">
                    <span className="block text-xs text-muted-foreground mb-1">{kind === "city" ? "Target city count" : `Target ${growthNames[kind].toLowerCase()} per city`}</span>
                    <Input type="number" inputMode={kind === "city" ? "numeric" : "decimal"} min={kind === "city" ? nation.count + 1 : 0.01}
                        max={kind === "city" ? 100 : 20000} step={kind === "city" ? 1 : "any"}
                        value={targetRaw} onChange={event => edit({ target: event.currentTarget.value })}
                        className="w-32 tabular-nums [@media(pointer:coarse)]:h-9" aria-invalid={targetRaw !== "" && target === null} />
                </label>
                {kind !== "city" && completeCities && target !== null && <span className="pb-1 text-xs tabular-nums text-muted-foreground">{relevant.length} of {cities.length} cities below target</span>}
            </div>
            {targetRaw !== "" && target === null && <p className="text-xs text-destructive">
                {kind === "city" ? nation.count >= 100 ? "City calculator supports up to 100 cities." : `Choose a whole city count from ${nation.count + 1} to 100.` :
                    "Choose a target from 0.01 to 20,000 (up to two decimal places)."}
            </p>}
            <details className="group border-y border-border/60 py-1">
                <summary className="cursor-pointer text-xs font-medium leading-6 pointer-coarse:min-h-9">
                    Discounts
                    <span className="ml-1 font-normal text-muted-foreground group-open:hidden">· 
                        {currentDiscounts.length > 0 && currentDiscounts.join(", ")}
                        {assumedDiscounts.length > 0 && <span>{currentDiscounts.length > 0 ? " · " : ""}Assumed: {assumedDiscounts.join(", ")}</span>}
                        {!currentDiscounts.length && !assumedDiscounts.length && "None applied"}
                        {inactivePolicyDiscount && <span> · GSA/BDA require {discountRows[0].label}</span>}
                    </span>
                </summary>
                <div className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-2">
                    {discountRows.map(({ key: discount, label, owned }) =>
                        <label key={discount} className="flex min-w-0 items-center gap-1.5 text-xs leading-5 [@media(pointer:coarse)]:min-h-8">
                            <Input type="checkbox" checked={!!flags[discount]} disabled={kind !== "city" && owned}
                                onChange={event => edit({ discounts: { ...draft.discounts, [discount]: event.currentTarget.checked } })}
                                className="size-3.5 shrink-0 accent-primary" />
                            <span>{label}{(discount === "gsa" || discount === "bda") && !flags.policy && " (with policy)"}</span>
                            {kind !== "city" && owned && <span className="text-muted-foreground">· current</span>}
                        </label>)}
                </div>
            </details>
        </fieldset>
        <div className="flex flex-wrap items-center gap-1.5">
            {kind === "city" ? <>
                <CommandActionButton command={["city", "cost"]} args={cityCost} label="Calculate cost" disabled={target === null}
                    classes="!ms-0 [@media(pointer:coarse)]:min-h-9" showResultDialog={false}
                    onStart={() => { cityIssued.current = quoteStart; begin(); }}
                    onPendingChange={next => { if (!next) end(); }}
                    presentResult={result => {
                        if (cityIssued.current && (result.status === "output" || result.status === "success"))
                            save("city", { ...cityIssued.current, value: moneyText(result) ?? undefined, cost: quotedCash(moneyText(result) ?? ""), result });
                        else if (cityIssued.current) setQuotes(old => ({ ...old, city: undefined }));
                    }} />
                <CommandDialogButton title="City cost calculator" commandPath={["city", "cost"]} initialValues={cityCost}
                    size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-9" disabled={pending}>Custom city counts</CommandDialogButton>
            </> : <>
                <Button size="sm" className="[@media(pointer:coarse)]:min-h-9" disabled={target === null || !completeCities || pending} onClick={calculateAggregate}>Calculate all-city cost</Button>
                {!completeCities && <CommandDialogButton title={`${growthNames[kind]} cost calculator`} commandPath={kind === "infra" ? ["infra", "cost"] : ["land", "cost"]}
                    initialValues={manual ?? {}} size="sm" variant="ghost" disabled={pending}>Custom levels &amp; city count</CommandDialogButton>}
            </>}
        </div>
        <QuoteDisplay nationId={nation.id} quote={quote} pending={pendingScope === "total"} current={quote?.key === key} />
        {kind !== "city" && completeCities && chosen && <div className="border-t border-border/60 pt-2 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="inline-flex min-w-0 items-center gap-1.5 text-xs">Selected city
                    <Select aria-label="Selected city" disabled={pending} value={chosen.id} onChange={event => setSelectedId(Number(event.target.value))}
                        className="w-auto text-xs tabular-nums">
                        {cities.map(c => <option key={c.id} value={c.id}>#{c.id} · {num(c[kind])} {kind}</option>)}
                    </Select>
                </label>
                <a href={cityUrl(chosen.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Open city <ExternalLink className="size-3" /></a>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-9"
                    disabled={target === null || pending} onClick={calculateSelected}>Calculate city cost</Button>
                {roi ? <CommandDialogButton commandPath={kind === "infra" ? ["infra", "roi"] : ["land", "roi"]} title={`${growthNames[kind]} marginal payback`}
                    initialValues={roi} variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-9" disabled={pending}><TrendingUp className="size-3.5" /> Last 50 {kind} payback</CommandDialogButton>
                    : <span className="text-xs text-muted-foreground">Payback targets: 600–{kind === "infra" ? "3,500 whole infra" : "10,000 land"}</span>}
            </div>
            <QuoteDisplay nationId={nation.id} quote={activeSelectedQuote} pending={pendingScope === "selected"}
                current={activeSelectedQuote?.key === selectedKey(chosen[kind])} label="Selected city cost" />
            <div className="flex flex-wrap items-center gap-1">
                <CommandDialogButton title={`${growthNames[kind]} cost calculator`} commandPath={kind === "infra" ? ["infra", "cost"] : ["land", "cost"]}
                    initialValues={manual ?? {}} size="sm" variant="ghost" className="px-1 [@media(pointer:coarse)]:min-h-9" disabled={pending}>
                    Custom levels &amp; city count
                </CommandDialogButton>
            </div>
            {(flags.bda && flags.policy || !Number.isInteger(chosen[kind]) || (target !== null && !Number.isInteger(target)) || discountRows.some(row => !row.owned && flags[row.key])) && <div className="text-xs text-muted-foreground">
                {[
                    flags.bda && flags.policy ? "Custom cost excludes BDA" : null,
                    discountRows.some(row => !row.owned && flags[row.key]) ? "Payback uses current purchase discounts" : null,
                    !Number.isInteger(chosen[kind]) || (target !== null && !Number.isInteger(target)) ? "Custom cost needs whole levels" : null,
                ].filter(Boolean).join(" · ")}
            </div>}
        </div>}
    </div>;
}

function GrowthWorkspace({ nation, startKind = "city", startTarget, startDiscounts, initialValues }: Omit<GrowthProps, "nationId" | "knownCityCount"> & { nation: GrowthNation }) {
    const [asset, setAsset] = useState<GrowthAsset>(startKind);
    const [levelKind, setLevelKind] = useState<GrowthKind>(isLevelAsset(startKind) ? startKind : "city");
    const [levelBusy, setLevelBusy] = useState(false);
    const [visited, setVisited] = useState(() => ({ project: startKind === "project", research: startKind === "research" }));
    const cityQuery = useQuery({ ...bulkQueryOptions(TABLE.endpoint, growthCityArgs(nation.id), false), enabled: asset === "infra" || asset === "land", refetchOnWindowFocus: false, retry: false });
    const cities = useMemo(() => { try { return readGrowthCities(cityQuery.data?.data, nation.id); } catch { return undefined; } }, [cityQuery.data, nation.id]);
    const choose = (next: GrowthAsset) => {
        if (levelBusy) return;
        if (isLevelAsset(next)) setLevelKind(next);
        else setVisited(old => ({ ...old, [next]: true }));
        setAsset(next);
    };
    return <div className="min-w-0 space-y-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="min-w-0 font-medium truncate">{nation.name} <span className="text-xs font-normal text-muted-foreground">· {nation.count} cities</span></div>
            <a href={nationUrl(nation.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Nation in P&amp;W <ExternalLink className="size-3" /></a>
        </div>
        <Tabs value={asset} onValueChange={value => choose(value as GrowthAsset)}>
            <TabsList aria-label="Upgrade type">
                {kinds.map(({ value, label }) => <TabsTrigger key={value} value={value} disabled={levelBusy} className="px-1.5 text-xs sm:px-2">{label}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={levelKind} forceMount>
                <GrowthChoice nation={nation} cities={cities ?? []} cityPending={cityQuery.isPending} cityError={cityQuery.isError || !cities} retryCities={() => void cityQuery.refetch()}
                    kind={levelKind} onBusyChange={setLevelBusy} startKind={isLevelAsset(startKind) ? startKind : "city"} startTarget={startTarget} startDiscounts={startDiscounts} />
            </TabsContent>
            {visited.project && <TabsContent value="project" forceMount data-growth-project-workspace={asset === "project" ? "" : undefined}><GrowthProjects nation={nation} initialValues={startKind === "project" ? initialValues : undefined} active={asset === "project"} /></TabsContent>}
            {visited.research && <TabsContent value="research" forceMount><GrowthResearch nationId={nation.id} initialValues={startKind === "research" ? initialValues : undefined} active={asset === "research"} /></TabsContent>}
        </Tabs>
    </div>;
}

export function GrowthCosts({ nationId, knownCityCount, startKind = "city", startTarget, startDiscounts, initialValues }: GrowthProps) {
    const scope = useScopeGeneration();
    const nationQuery = useQuery({ ...bulkQueryOptions(TABLE.endpoint, growthNationArgs(nationId), false), refetchOnWindowFocus: false, retry: false });
    const nation = useMemo(() => { try { return readGrowthNation(nationQuery.data?.data, nationId); } catch { return undefined; } }, [nationQuery.data, nationId]);
    if (nationQuery.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading nation…</p>;
    if (!nation || nationQuery.isError) {
        if (!isLevelAsset(startKind)) {
            const manual = { ...initialValues };
            if (startKind === "project") { delete manual.sheet; manual.nations = String(nationId); }
            else { delete manual.start_level; manual.nation = String(nationId); }
            return <div className="space-y-2"><p role="alert" className="text-sm">Nation upgrade information unavailable.</p>
                <div className="flex flex-wrap gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => void nationQuery.refetch()}>Retry</Button>
                    <CommandDialogButton title={startKind === "project" ? "Project cost sheet" : "Research cost calculator"}
                        commandPath={[startKind, "cost"]} initialValues={manual} size="sm" variant="outline">{startKind === "project" ? "Project cost sheet" : "Custom research levels"}</CommandDialogButton>
                </div>
            </div>;
        }
        const typedTarget = startTarget === undefined ? null : targetValue(startKind, startTarget, 0);
        const flags = startDiscounts ?? {};
        // Without the nation projection, do not guess its current levels or owned discounts.
        const manual = startKind === "city" ?
            cityCostArgs(knownCityCount ?? null, typedTarget ?? (knownCityCount && knownCityCount < 100 ? knownCityCount + 1 : null), flags) :
            manualCostArgs(startKind, undefined, typedTarget, flags);
        return <div className="space-y-2">
            <p role="alert" className="text-sm">Nation upgrade information unavailable.</p>
            <div className="flex flex-wrap gap-1.5">
                <Button variant="outline" size="sm" onClick={() => void nationQuery.refetch()}>Retry</Button>
                <CommandDialogButton title={`${growthNames[startKind]} cost calculator`}
                    commandPath={startKind === "city" ? ["city", "cost"] : startKind === "infra" ? ["infra", "cost"] : ["land", "cost"]}
                    size="sm" variant="outline" initialValues={manual}>{startKind === "city" ? "Custom city counts" : "Custom levels & city count"}</CommandDialogButton>
            </div>
        </div>;
    }
    return <GrowthWorkspace key={`${scope}:${nationId}`} nation={nation} startKind={startKind} startTarget={startTarget} startDiscounts={startDiscounts} initialValues={initialValues} />;
}
