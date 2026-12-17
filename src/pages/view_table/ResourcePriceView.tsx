import { Suspense, useCallback, useMemo, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Link } from "react-router-dom";
import { Bell, ChartNoAxesCombined, ExternalLink, RefreshCw } from "lucide-react";
import { BulkQueryWrapper, renderEndpointFallback } from "@/components/api/bulkwrapper";
import Loading from "@/components/ui/loading";
import CommandDialogButton from "@/components/cmd/CommandDialogButton";
import { Button } from "@/components/ui/button";
import { TABLE, TRADEPRICEBYDAY, TRADEVOLUMEBYDAY } from "@/lib/endpoints";
import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, OrderIdx } from "@/pages/custom_table/DataTable";
import { StaticViewGraph } from "@/pages/graphs/view_graph";
import { toSelAndModifierString } from "@/lib/selection";
import { adaptPrices, priceExpressions, resourceLabel, resourceName, resourcePriceHref, tradeHref, priceAlertArgs, priceAlertPath } from "./resourcePriceModel";

const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const priceText = (value: JSONValue | undefined) => typeof value === "number" ? money.format(value) : "—";
const priceColumn = (index: number, title: string): ConfigColumns => ({
    index, title, key: priceExpressions[index], type: "number", align: "end", width: index === 3 ? 90 : 80,
    cell: value => typeof value === "number"
        ? { view: { kind: "number", value, text: priceText(value) }, sortValue: value, exportText: String(value), align: "end" }
        : { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" },
});
const quoteColumns = [priceColumn(1, "Buy $/unit"), priceColumn(2, "Sell $/unit"), priceColumn(3, "Spread $/unit")];
const listPath: ["alerts", "trade", "list"] = ["alerts", "trade", "list"];
const removePath: ["alerts", "trade", "unsubscribe"] = ["alerts", "trade", "unsubscribe"];
const noArgs = {};
const rowId = (row: JSONValue[]) => resourceName(row[0]);

function ResourceHistory({ resource }: { resource: string }) {
    const [days, setDays] = useState(30);
    const [mode, setMode] = useState<"price" | "volume">("price");
    const priceArgs = useMemo(() => ({ resources: resource, numDays: String(days) }), [resource, days]);
    const volumeArgs = useMemo(() => ({ resource, start: `timestamp:${Math.floor(Date.now() / 86400000) * 86400000 - days * 86400000}` }), [resource, days]);
    if (resource === "CREDITS") return null;
    return <section aria-label={`${resourceLabel(resource)} history`} className="min-w-0 space-y-2 border-t border-border pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1" aria-label="History measure">
                <Button size="sm" variant={mode === "price" ? "secondary" : "ghost"} aria-pressed={mode === "price"} onClick={() => setMode("price")}>Avg. price</Button>
                <Button size="sm" variant={mode === "volume" ? "secondary" : "ghost"} aria-pressed={mode === "volume"} onClick={() => setMode("volume")}>Volume</Button>
            </div>
            <div className="flex gap-1" aria-label="History interval">
                {[7, 30, 90].map(d => <Button key={d} size="sm" variant={days === d ? "secondary" : "ghost"} aria-pressed={days === d} onClick={() => setDays(d)}>{d}d</Button>)}
            </div>
        </div>
        <p className="text-xs text-muted-foreground">{mode === "price" ? "Recorded weekly weighted price ($/unit)" : "Recorded daily volume (units)"}</p>
        {mode === "price"
            ? <StaticViewGraph endpoint={TRADEPRICEBYDAY} args={priceArgs} />
            : <StaticViewGraph endpoint={TRADEVOLUMEBYDAY} args={volumeArgs} />}
    </section>;
}

function ResourceDetail({ row, close }: { row: JSONValue[]; close: () => void }) {
    const resource = String(row[0]);
    const name = resourceLabel(resource);
    return <section aria-label={`${name} market details`} className="min-w-0 space-y-2 rounded-md border bg-card p-2.5">
        <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{name}</h2>
            <Button size="sm" variant="ghost" onClick={close}>Close</Button>
        </div>
        <div className="grid grid-cols-2 divide-x divide-border border-y border-border">
            {(["buy", "sell"] as const).map((side, i) => {
                const quote = row[i + 1];
                const label = side === "buy" ? "Buy" : "Sell";
                return <div key={side} className="min-w-0 space-y-1 px-2 py-2">
                    <div className="text-xs text-muted-foreground">{label} $/unit</div>
                    <div className="text-xl font-semibold tabular-nums">{priceText(quote)}</div>
                    <div className="flex flex-wrap items-center gap-1">
                        <Button size="sm" variant="outline" asChild><a href={tradeHref(resource, side)} target="_blank" rel="noreferrer">{label} on P&W <ExternalLink aria-hidden="true" size={12} /></a></Button>
                        <CommandDialogButton size="sm" variant="ghost" title={`${name} · ${label.toLowerCase()} price alert`}
                            commandPath={priceAlertPath} initialValues={priceAlertArgs(resource, side, typeof quote === "number" ? quote : null)}
                            description={`${side === "buy" ? "SELL offers are prices you pay." : "BUY offers are prices you can sell into."} Use a positive duration up to 30 days (expires after setting; ignore the generic date preview). A matching resource, offer side and direction replaces the existing rule. Delivery uses your nation's configured Discord trade-alert channel.`}
                            runLabel="Set alert"><Bell size={14} aria-hidden="true" /> {label} alert</CommandDialogButton>
                    </div>
                </div>;
            })}
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Spread: {priceText(row[3])} $/unit</span>
            <CommandDialogButton size="sm" variant="ghost" commandPath={removePath}
                initialValues={{resource}} title={`Remove ${name} alerts`} description={`Removes all of your ${name} trade alerts.`} runLabel="Remove resource alerts">Remove alerts</CommandDialogButton>
        </div>
        <ResourceHistory key={resource} resource={resource} />
    </section>;
}

function PriceResult({ data, reload, isRefetching, selection, sort }: {
    data: WebTable; reload: () => void; isRefetching: boolean; selection: Record<string, string>; sort: OrderIdx | OrderIdx[];
}) {
    const { rows, incomplete } = useMemo(() => adaptPrices(data), [data]);
    const [selected, setSelected] = useState<string | null>(null);
    const active = rows.find(row => row[0] === selected);
    const select = useCallback((resource: string) => {
        setSelected(resource);
        // On narrow screens keep the selected context in reach without losing the table.
        requestAnimationFrame(() => {
            const detail = document.getElementById("resource-market-detail");
            if (detail && detail.getBoundingClientRect().top > window.innerHeight - 120) {
                detail.scrollIntoView({ block: "start" });
            }
        });
    }, []);
    const close = useCallback(() => setSelected(null), []);
    const columns = useMemo<ConfigColumns[]>(() => [{
        index: 0, key: priceExpressions[0], title: "Resource", type: "string", pinIdentity: true, width: 90,
        cell: value => {
            const name = resourceLabel(String(value));
            return { view: { kind: "action", actionId: "resource-history", text: name, title: `View ${name} prices and history` },
                sortValue: name, filterText: name, exportText: name };
        },
        onCellAction: (_action, id) => { const resource = resourceName(id); if (resource) select(resource); },
    }, ...quoteColumns], [select]);
    const rowClassName = useCallback((row: JSONValue[]) => row[0] === selected ? "bg-primary/10" : undefined, [selected]);
    const selectionText = selection[""] ?? "*";
    const actions = <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" onClick={reload} disabled={isRefetching} aria-label="Refresh market prices"><RefreshCw size={14} aria-hidden="true" /> Refresh</Button>
        <Button size="sm" variant="ghost" asChild><Link to={resourcePriceHref(selectionText, true)}>Edit table</Link></Button>
        <CommandDialogButton size="sm" variant="outline" commandPath={listPath} initialValues={noArgs}
            title="My trade alerts" runLabel="List alerts"><Bell size={14} aria-hidden="true" /> My alerts</CommandDialogButton>
    </div>;
    return <div className="min-w-0 space-y-2">
        {incomplete && <p role="alert" className="text-sm text-muted-foreground">Some market prices are unavailable.</p>}
        <div className={active ? "grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(25rem,5fr)_minmax(0,7fr)]" : "min-w-0 max-w-3xl"}>
            <div className="min-w-0">
                <InMemoryDataTable columnsInfo={columns} data={rows} sort={sort} getRowId={rowId}
                    rowClassName={rowClassName} showIndexColumn={false} density="compact" toolbarLeadingActions={actions} />
                {rows.length === 0 && <p className="p-2 text-sm text-muted-foreground">No market resources in this selection.</p>}
                {!active && rows.length > 0 && <p className="flex items-center gap-1.5 pt-2 text-xs text-muted-foreground"><ChartNoAxesCombined size={14} aria-hidden="true" /> Choose a resource for its history and alerts.</p>}
            </div>
            {active && <div id="resource-market-detail" className="min-w-0 scroll-mt-12"><ResourceDetail row={active} close={close} /></div>}
        </div>
    </div>;
}

export default function ResourcePriceView({ selection, sort }: { selection: Record<string, string>; sort: OrderIdx | OrderIdx[] }) {
    const args = useMemo(() => ({ type: "ResourceType", selection_str: toSelAndModifierString(selection)!, columns: priceExpressions }), [selection]);
    const fallbackRender = useCallback((props: { error: unknown; resetErrorBoundary: () => void }) => renderEndpointFallback({ ...props, endpoint: TABLE.endpoint.name, query: args }), [args]);
    return <main className="min-w-0 space-y-2 px-2 py-2 sm:px-3">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-lg font-semibold">Trade prices</h1>
            <div className="flex gap-1" aria-label="Resource group">{[["All", "*"], ["Raw", "raws"], ["Manufactured", "manu"]].map(([label, value]) =>
                <Button key={value} size="sm" variant={selection[""] === value ? "secondary" : "ghost"} aria-pressed={selection[""] === value} asChild>
                    <Link to={resourcePriceHref(value)}>{label}</Link>
                </Button>)}</div>
        </header>
        <ErrorBoundary fallbackRender={fallbackRender} resetKeys={[args.selection_str]}>
            <Suspense fallback={<Loading variant="ripple" />}>
                <BulkQueryWrapper endpoint={TABLE.endpoint} query={args} is_post={TABLE.endpoint.isPost} cache_duration={30000}>
                    {({ result, reload, isRefetching }) => result.data ? <PriceResult data={result.data} reload={reload} isRefetching={isRefetching} selection={selection} sort={sort} /> : <p role="alert">No price data returned.</p>}
                </BulkQueryWrapper>
            </Suspense>
        </ErrorBoundary>
    </main>;
}
