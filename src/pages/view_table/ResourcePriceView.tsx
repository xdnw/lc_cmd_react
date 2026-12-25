import { Suspense, useCallback, useMemo, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Link } from "react-router-dom";
import { Bell, ExternalLink } from "lucide-react";
import { BulkQueryWrapper, renderEndpointFallback } from "@/components/api/bulkwrapper";
import Loading from "@/components/ui/loading";
import CommandDialogButton from "@/components/cmd/CommandDialogButton";
import { Button } from "@/components/ui/button";
import { TABLE, TRADEPRICEBYDAY, TRADEVOLUMEBYDAY } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { AbstractTableWithButtons, type TableProps } from "@/pages/custom_table/AbstractTable";
import type { WebTablePresentation } from "@/pages/custom_table/useLoadedWebTableModel";
import type { PlaceholderTabsState } from "@/pages/custom_table/PlaceholderTabs";
import type { ConfigColumns, OrderIdx } from "@/pages/custom_table/DataTable";
import { StaticViewGraph } from "@/pages/graphs/view_graph";
import { adaptPrices, priceExpressions, resourceLabel, resourceName, resourcePriceHref, tradeHref, priceAlertArgs, priceAlertPath } from "./resourcePriceModel";

const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const priceText = (value: JSONValue | undefined) => typeof value === "number" ? money.format(value) : "—";
const listPath: ["alerts", "trade", "list"] = ["alerts", "trade", "list"];
const removePath: ["alerts", "trade", "unsubscribe"] = ["alerts", "trade", "unsubscribe"];
const noArgs = {};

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

function ResourceDetails({ resource, close }: { resource: string; close: () => void }) {
    const args = useMemo(() => ({ type: "ResourceType", selection_str: resource, columns: priceExpressions }), [resource]);
    const fallbackRender = useCallback((props: { error: unknown; resetErrorBoundary: () => void }) =>
        renderEndpointFallback({ ...props, endpoint: TABLE.endpoint.name, query: args }), [args]);
    return <ErrorBoundary fallbackRender={fallbackRender} resetKeys={[resource]}>
        <Suspense fallback={<Loading variant="ripple" />}>
            <BulkQueryWrapper endpoint={TABLE.endpoint} query={args} is_post={TABLE.endpoint.isPost} cache_duration={30000}>
                {({ result }) => {
                    const row = result.data && adaptPrices(result.data).rows.find(row => row[0] === resource);
                    return row ? <ResourceDetail row={row} close={close} /> : <p role="alert">No market prices for this resource.</p>;
                }}
            </BulkQueryWrapper>
        </Suspense>
    </ErrorBoundary>;
}

export default function ResourcePriceView({ selection, columns, sort, onGenerated }: {
    selection: Record<string, string>; columns: Map<string, string | null>; sort: OrderIdx | OrderIdx[];
    onGenerated: (definition: PlaceholderTabsState) => void;
}) {
    const [selected, setSelected] = useState<string | null>(null);
    const [definition, setDefinition] = useState({ columns, sort, selection });
    const select = useCallback((resource: string) => {
        setSelected(resource);
        requestAnimationFrame(() => {
            const detail = document.getElementById("resource-market-detail");
            if (detail && detail.getBoundingClientRect().top > window.innerHeight - 120) detail.scrollIntoView({ block: "start" });
        });
    }, []);
    const close = useCallback(() => setSelected(null), []);
    const presentation = useMemo<WebTablePresentation>(() => ({
        requiredColumns: ["{getname}"],
        filterRows: (rows, sourceExpressions) => {
            const index = sourceExpressions.findIndex(expression => expression.toLowerCase() === "{getname}");
            return rows.filter(row => { const resource = resourceName(row[index]); return resource != null && resource !== "MONEY"; });
        },
        configureColumns: (columns: ConfigColumns[]) => columns.map(column => column.key?.toLowerCase() === "{getname}" ? {
            ...column, type: "string", pinIdentity: true, width: 126,
            cell: (value: JSONValue) => {
                const resource = resourceName(value);
                const name = resource ? resourceLabel(resource) : String(value ?? "");
                return { view: { kind: "action", actionId: "resource-history", args: { resource }, text: name,
                    disabled: !resource, title: `View ${name} prices and history` }, sortValue: name, filterText: name, exportText: name };
            },
            onCellAction: action => { const resource = resourceName(action.args?.resource); if (resource) select(resource); },
        } : column),
        showIndexColumn: false, editSelection: true, shareParams: "&market=1",
    }), [select]);
    const getTableProps = useCallback((): TableProps => ({ type: "ResourceType", selection, columns, sort, presentation }), [selection, columns, sort, presentation]);
    const generated = useCallback((next: PlaceholderTabsState) => {
        setDefinition({columns: next.columns, sort: next.sort ?? [], selection: next.selection});
        if (next.selection[""] !== definition.selection[""]) setSelected(null);
        onGenerated(next);
    }, [definition.selection, onGenerated]);
    return <main className="min-w-0 space-y-2 px-2 py-2 sm:px-3">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-lg font-semibold">Trade prices</h1>
            <div className="flex gap-1" aria-label="Resource group">{[["All", "*"], ["Raw", "raws"], ["Manufactured", "manu"]].map(([label, value]) =>
                <Button key={value} size="sm" variant={definition.selection[""] === value ? "secondary" : "ghost"} aria-pressed={definition.selection[""] === value} asChild>
                    <Link to={resourcePriceHref(value, false, definition.columns, definition.sort)}>{label}</Link>
                </Button>)}</div>
            <CommandDialogButton size="sm" variant="outline" commandPath={listPath} initialValues={noArgs}
                title="My trade alerts" runLabel="List alerts"><Bell size={14} aria-hidden="true" /> My alerts</CommandDialogButton>
        </header>
        <div className={selected ? "grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(25rem,5fr)_minmax(0,7fr)]" : "min-w-0"}>
            <div className="min-w-0"><AbstractTableWithButtons getTableProps={getTableProps} load onGenerated={generated} /></div>
            {selected && <div id="resource-market-detail" className="min-w-0 scroll-mt-12"><ResourceDetails resource={selected} close={close} /></div>}
        </div>
    </main>;
}
