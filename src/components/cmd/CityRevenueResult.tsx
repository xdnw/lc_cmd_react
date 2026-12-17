import type { ReactNode } from "react";
import { COMMANDS } from "@/lib/commands";
import { ResourceBreakdownPanel } from "../ui/ResourceBreakdownPanel";
import { ResourceVectorCopyButton, formatResourceMapText, parseResourceMap } from "../ui/resourceMap";
import { formatResourceQuantity } from "../ui/resourceQuantity";
import { BlockCopyButton } from "../ui/block-copy-button";
import { returnedCityRevenue } from "./cityBuildResults";
import { parseCityBuildInput } from "./cityBuildInputUtils";
import type { CommandActionResult } from "./useCommandExecution";

/** An evaluated city quote, not a new estimate. Original output remains
 * accessible (including all server metrics and any unexpected details). */
export default function CityRevenueResult({ result, values, children }: {
    result: CommandActionResult;
    values: Record<string, string | string[]>;
    children: ReactNode;
}) {
    const quote = returnedCityRevenue(result.messages);
    if (!quote?.resourceMap || formatResourceMapText(quote.resourceMap) === "—") return <>{children}</>;

    const map = parseResourceMap(quote.resourceMap);
    const keys = Object.keys(map);
    if (keys.some(key => !COMMANDS.options.ResourceType.options.some(resource => resource.toLowerCase() === key))) return <>{children}</>;
    const entries = keys.map(key => ({ key, label: key[0].toUpperCase() + key.slice(1), value: map[key] }));
    const city = typeof values.city === "string" ? parseCityBuildInput(values.city).cityId : undefined;
    const nation = typeof values.nation === "string" ? values.nation : undefined;
    const nationId = nation?.match(/^(?:nation:|https:\/\/politicsandwar\.com\/nation\/id=)?(\d+)$/i)?.[1];
    const noBonus = /^(true|1)$/i.test(String(values.excludeNationBonus ?? ""));
    const format = (amount: number) => amount.toLocaleString("en-US", { maximumFractionDigits: 20 });

    return <section aria-label="Daily city revenue" className="space-y-2 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
                <h3 className="text-xs font-medium text-muted-foreground">{city ? `City #${city} · ` : ""}Daily city revenue</h3>
                <div className={`text-xl font-semibold tabular-nums ${quote.total < 0 ? "text-destructive" : ""}`}>
                    {formatResourceQuantity("money", quote.total)}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">/day · converted total</span>
                </div>
            </div>
            <BlockCopyButton getText={() => quote.json} variant="outline" size="sm"
                className="gap-1 max-sm:min-h-8" aria-label="Copy build JSON">Copy build JSON</BlockCopyButton>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
            <span>Age {format(quote.age)} days</span>
            <span>· Land {format(quote.land)}</span>
            {quote.damagedInfra !== undefined && <span className="text-amber-700 dark:text-amber-300">· Damaged infra {format(quote.damagedInfra)}</span>}
            {quote.powered === false && <span className="font-medium text-destructive">Unpowered</span>}
            {nation && <span className="break-all">· {nationId ? `Nation #${nationId}` : nation}</span>}
            {noBonus && <span>· New nation bonus excluded</span>}
        </div>
        <ResourceBreakdownPanel title="Net resources per day" entries={entries} tone="net" compact
            showEntryCount={false} emptyLabel="No net resource movement" layout="strip" className="max-w-2xl"
            headerActions={<ResourceVectorCopyButton values={keys.map(key => map[key])} resourceKeys={keys} label="Copy daily resource amounts" />} />
        {!!quote.metrics?.length && <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-3 gap-y-1 border-t border-border/60 pt-1 text-xs">
            {quote.metrics.map(({ label, value }, i) => <div key={i} className="flex justify-between gap-1">
                <dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{label === "Nuked" ? value : formatResourceQuantity(label, Number(value.replace(/,/g, "")))}</dd>
            </div>)}
        </dl>}
        <details className="border-t border-border/60 pt-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer">Build JSON</summary>
            <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-muted/40 p-2 text-xs text-foreground">{quote.json}</pre>
        </details>
        {quote.originalMatches ? <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Original result</summary>
            <div className="mt-2 text-sm text-foreground">{children}</div>
        </details> : children}
    </section>;
}
