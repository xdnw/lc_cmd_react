import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { ResourceBreakdownMatrix } from "../ui/ResourceBreakdownPanel";
import { formatResourceMapText, parseResourceMap } from "../ui/resourceMap";
import { runCommand, type CommandActionResult } from "./useCommandExecution";
import { returnedCityRevenue, sameBuildCounts, type BuildSource, type CityRevenueQuote } from "./cityBuildResults";
import { parseCityBuildInput } from "./cityBuildInputUtils";
import { useScopeGeneration } from "@/lib/sessionScope";

type Comparison = { current: CityRevenueQuote; target: CityRevenueQuote };
export const BuildRevenueCache = createContext<Map<string, Comparison> | undefined>(undefined);
const currency = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const successful = (result: CommandActionResult) => result.status === "output" || result.status === "success";
const infra = (json: string) => Number(parseCityBuildInput(json).modifiers.find(m => m.key === "infra_needed")?.value);

/** The two quotes use the inspected city's current age/land and the same
 * explicit nation. The target's required infrastructure remains its own.
 * No optimizer objective, stale group export age/land or local price law. */
export default function BuildRevenueComparison({ source, target, targetLabel }: {
    source: BuildSource; target: string; targetLabel: string;
}) {
    const generation = useScopeGeneration();
    const cache = useContext(BuildRevenueCache);
    const cacheKey = JSON.stringify([generation, source.cityId, source.nation, source.json, target]);
    const [comparison, setComparison] = useState<Comparison | undefined>(() => cache?.get(cacheKey));
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState(false);
    const inFlight = useRef<{ cancel?: () => void } | null>(null);
    useEffect(() => () => {
        const request = inFlight.current;
        inFlight.current = null;
        request?.cancel?.();
    }, [generation]);
    const compare = () => {
        if (!source.nation || inFlight.current) return;
        const nation = source.nation;
        const task: { cancel?: () => void } = {};
        inFlight.current = task;
        setBusy(true);
        setError(undefined);
        setComparison(undefined);
        cache?.delete(cacheKey);
        const finish = (next?: Comparison, message?: string) => {
            if (inFlight.current !== task) return;
            inFlight.current = null;
            setBusy(false);
            setComparison(next);
            if (next) cache?.set(cacheKey, next);
            setError(message);
        };
        const read = (values: Record<string, string>, done: (quote?: CityRevenueQuote) => void) => {
            const handle = runCommand({
                command: "city revenue", generation, values, onResponse: () => {},
                onDone: result => {
                    if (inFlight.current === task) done(successful(result) ? returnedCityRevenue(result.messages) : undefined);
                },
            });
            if (inFlight.current === task) task.cancel = handle.abort;
        };
        read({ city: `city/id=${source.cityId}`, nation }, current => {
            if (!current) return finish(undefined, "City revenue unavailable. Open City revenue to check the response.");
            if (!sameBuildCounts(current.json, source.json) || infra(current.json) !== infra(source.json))
                return finish(undefined, "Current city build changed. Refresh city builds before comparing.");
            read({ city: target, nation, age: String(current.age), land: String(current.land) }, quote => {
                if (!quote || quote.age !== current.age || quote.land !== current.land || !sameBuildCounts(quote.json, target) || infra(quote.json) !== infra(target))
                    return finish(undefined, "Target revenue unavailable for these city settings.");
                finish({ current, target: quote });
            });
        });
    };
    if (!source.nation) return null;
    const maps = comparison && [comparison.current.resourceMap, comparison.target.resourceMap].every(value => value && formatResourceMapText(value) !== "—")
        ? [parseResourceMap(comparison.current.resourceMap!), parseResourceMap(comparison.target.resourceMap!)] : undefined;
    const keys = maps ? [...new Set(maps.flatMap(map => Object.keys(map)))] : [];
    const change = comparison ? comparison.target.total - comparison.current.total : 0;
    return <section aria-label="Daily revenue comparison" className="space-y-2 border-t border-border/60 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold">Daily revenue</h4>
            <Button size="sm" type="button" variant="outline" disabled={busy} onClick={compare}>
                {busy ? "Calculating…" : comparison ? "Recalculate" : "Compare revenue"}
            </Button>
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        {comparison && <>
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div><div className="text-muted-foreground">Current</div><strong className="text-sm">{currency(comparison.current.total)}</strong>
                    {comparison.current.powered === false && <div className="text-destructive">Unpowered</div>}</div>
                <div><div className="text-muted-foreground">{targetLabel}</div><strong className="text-sm">{currency(comparison.target.total)}</strong>
                    {comparison.target.powered === false && <div className="text-destructive">Unpowered</div>}</div>
                <div><div className="text-muted-foreground">Change / day</div><strong className={change > 0 ? "text-sm text-emerald-600 dark:text-emerald-400" : change < 0 ? "text-sm text-destructive" : "text-sm"}>{change > 0 ? "+" : ""}{currency(change)}</strong></div>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">City #{source.cityId} · age {comparison.current.age} days · land {comparison.current.land.toLocaleString("en-US")} · build infra {infra(comparison.current.json)} / {infra(comparison.target.json)}</p>
            {maps && keys.length > 0 && <ResourceBreakdownMatrix label="Net resources per day" resourceKeys={keys}
                resources={keys.map((key, index) => ({ key, index, label: key[0].toUpperCase() + key.slice(1) }))}
                columns={[{ key: "current", label: "Current", values: keys.map(key => maps[0][key] ?? 0) },
                    { key: "target", label: targetLabel, values: keys.map(key => maps[1][key] ?? 0) }]} />}
        </>}
    </section>;
}
