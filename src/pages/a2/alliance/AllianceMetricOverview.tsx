import type { ReactNode } from "react";
import { ChartLine } from "lucide-react";
import { Link } from "react-router-dom";
import { AnchoredInspection } from "@/components/ui/anchored-inspection";
import { Button } from "@/components/ui/button";
import { InspectableValue } from "@/components/ui/InspectableValue";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { formatResourceMapText, parseResourceMap, ResourceMapCopyButton } from "@/components/ui/resourceMap";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import Timestamp from "@/components/ui/timestamp";
import Color from "@/components/renderer/Color";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import type { JSONValue } from "@/lib/internaltypes";
import { profileComparisonState, type ProfileComparisonOrigin } from "@/lib/profileComparisonRoute";
import { buildArgsQueryString, type RouteArgValues } from "@/lib/routeArgs";
import { ALLIANCE_POPULATION_FILTERS as FILTERS } from "../nations/rosterModel";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const rounded = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });


export function metricNumber(value: unknown): number | null {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function displayQuantity(n: number, money: boolean) {
    const amount = Math.abs(n);
    return (n < 0 ? "-" : "") + (money ? "$" : "") + (amount >= 100_000 ? compact.format(amount) : rounded.format(amount));
}

function MetricValue({ id, label, value, money = false }: { id: number; label: string; value: unknown; money?: boolean }) {
    const number = metricNumber(value);
    if (number === null) return <span className="text-muted-foreground text-right">—</span>;
    return <InspectableValue text={displayQuantity(number, money)}
        inspectText={formatResourceQuantity(money ? "MONEY" : "quantity", number)}
        copyText={String(number)} subjectKey={id + ":" + label} align="end" label={label}
        className="font-medium" />;
}

type AnalysisLink = { kind: "graph" | "ranking"; endpoint: string; args: RouteArgValues; title: string };
function analysisHref({ kind, endpoint, args }: AnalysisLink) {
    return "/view_" + kind + "/" + endpoint + "?" + buildArgsQueryString(args);
}

function MetricLink({ origin, target, children }: { origin: ProfileComparisonOrigin; target: AnalysisLink; children: ReactNode }) {
    return <Button variant="ghost" size="sm" className="px-1.5 text-primary pointer-coarse:min-h-9" asChild>
        <Link to={analysisHref(target)} state={profileComparisonState(origin)} aria-label={target.title} title={target.title}>{children}</Link>
    </Button>;
}

function MetricMenu({ label, text = "Details", children }: { label: string; text?: string; children: ReactNode }) {
    return <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" aria-label={label}
            className="px-1.5 text-primary pointer-coarse:min-h-9">{text}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>;
}
function AnalysisMenuItem({ origin, target, children }: { origin: ProfileComparisonOrigin; target: AnalysisLink; children: ReactNode }) {
    return <DropdownMenuItem asChild><Link to={analysisHref(target)} state={profileComparisonState(origin)}>{children}</Link></DropdownMenuItem>;
}

function MetricRow({ label, value, children }: { label: ReactNode; value: ReactNode; children?: ReactNode }) {
    return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(4.25rem,auto)_6.75rem] items-center gap-x-1 border-b border-border/40 px-2 py-0.5 last:border-b-0">
        <dt className="min-w-0 text-sm leading-tight">{label}</dt>
        <dd className="min-w-0 text-right tabular-nums">{value}</dd>
        <dd className="flex items-center justify-end gap-0.5">{children}</dd>
    </div>;
}

function MetricGroup({ title, children }: { title: string; children: ReactNode }) {
    return <section aria-label={title} className="min-w-0">
        <h2 className="border-y border-border/50 bg-muted/25 px-2 py-1 text-xs font-semibold text-muted-foreground first:border-t-0">{title}</h2>
        <dl>{children}</dl>
    </section>;
}

export function stockpileSnapshot(raw: unknown, value: unknown) {
    const map = raw as JSONValue | undefined;
    const complete = formatResourceMapText(map) !== "—";
    const record = complete ? parseResourceMap(map) : {};
    const entries = Object.entries(record).map(([key, amount]) => ({ key, label: key[0].toUpperCase() + key.slice(1), value: amount }));
    // Backend omits all zero entries and also returns {} if no loot observation exists.
    const available = entries.length > 0;
    const number = metricNumber(value);
    return { map, entries, available, value: available || (number !== null && number !== 0) ? number : null };
}

function Stockpile({ id, raw, value }: { id: number; raw: unknown; value: unknown }) {
    const stockpile = stockpileSnapshot(raw, value);
    const total = stockpile.value;
    if (!stockpile.available) return <MetricValue id={id} label="Estimated bank stockpile" money value={total} />;
    return <AnchoredInspection subjectKey={id + ":stockpile"} label="Estimated bank resources" align="end"
        trigger={<button type="button" aria-label="Inspect estimated bank stockpile" className="font-medium tabular-nums underline decoration-dotted decoration-muted-foreground/60 underline-offset-2 hover:decoration-current focus-visible:outline-ring pointer-coarse:min-h-8">
            {total === null ? "Resources" : displayQuantity(total, true)}
        </button>} className="w-72">
        <ResourceBreakdownPanel title="Estimated bank resources" entries={stockpile.entries} resourceIcons compact showEntryCount={false}
            headerActions={<ResourceMapCopyButton value={stockpile.map} label="Copy" />} />
        {total !== null && <div className="mt-1 flex items-baseline justify-between gap-2 px-1 text-xs">
            <span className="text-muted-foreground">Market value</span>
            <span className="font-medium tabular-nums select-text">{formatResourceQuantity("MONEY", total)}</span>
        </div>}
    </AnchoredInspection>;
}

function CountLink({ value, href, label, origin }: { value: unknown; href: string; label: string; origin: ProfileComparisonOrigin }) {
    const n = metricNumber(value);
    return <Link to={href} state={profileComparisonState(origin)} aria-label={label + ": " + (n === null ? "unknown" : n)} className="inline-flex items-center text-primary font-medium tabular-nums hover:underline focus-visible:outline-ring pointer-coarse:min-h-9">
        {formatResourceQuantity("quantity", n)}
    </Link>;
}

export function AllianceMetricOverview({ row, origin, nationHref }: { row: Record<string, unknown>; origin: ProfileComparisonOrigin; nationHref: (filter: string) => string }) {
    const id = origin.id;
    const aa = "AA:" + id;
    const scalar = (label: string, value: unknown, money = false) => <MetricValue id={id} label={label} value={value} money={money} />;
    const history = (metric: string, label: string): AnalysisLink => ({ kind: "graph", endpoint: "metric_compare_by_turn", args: { metric, alliances: aa, start: "30d" }, title: label + " history · 30 days" });
    const revenueHistory: AnalysisLink = { kind: "graph", endpoint: "alliancestats", args: { metrics: "revenue", coalition: aa, start: "30d", end: "0" }, title: "Taxable revenue history · 30 days" };
    const tier = (metric: string, label: string): AnalysisLink => ({ kind: "graph", endpoint: "comparetierstats", args: { metric, groupBy: "{getCities}", coalition1: aa, total: "false", includeInactive: "true" }, title: label + " by city count" });
    const ranking = (attribute: string, label: string): AnalysisLink => ({ kind: "ranking", endpoint: "allianceattributeranking", args: { attribute, highlight: aa }, title: label + " alliance ranking" });
    const lootRanking: AnalysisLink = { kind: "ranking", endpoint: "alliancelootranking", args: { time: "30d", highlight: aa }, title: "Bank loot estimates observed within 30 days" };
    const lossesRanking: AnalysisLink = { kind: "ranking", endpoint: "warcostranking", args: { timeStart: "30d", timeEnd: "0", type: "LOSSES", stat: "WAR_VALUE", allowedAttacks: "A_LOOT", groupByAlliance: "true", highlight: aa }, title: "Alliance bank loot losses · 30 days" };
    const producerRanking: AnalysisLink = { kind: "ranking", endpoint: "producerranking", args: { resources: "*", includeNegative: "true", highlight: aa }, title: "Net resource production ranking" };
    const chart = (target: AnalysisLink) => <MetricLink origin={origin} target={target}><ChartLine className="size-3.5" aria-hidden="true" />30d</MetricLink>;
    const rank = (attribute: string, label: string) => <MetricLink origin={origin} target={ranking(attribute, label)}>Rank</MetricLink>;
    const byTier = (metric: string, label: string) => <MetricLink origin={origin} target={tier(metric, label)}>By tier</MetricLink>;
    const stockpile = stockpileSnapshot(row.stockpile, row.stockpileValue);
    const loot = metricNumber(row.lootValue);
    const gray = metricNumber(row.grayCount);
    const activeGray = metricNumber(row.activeGrayCount);
    const grayFraction = gray !== null && activeGray !== null && gray > 0 && activeGray >= 0 && activeGray <= gray ? activeGray / gray : null;
    const treasures = metricNumber(row.treasures);
    const date = metricNumber(row.dateCreated);
    return <section className="min-w-0 self-start overflow-hidden rounded-md border bg-card lg:order-1" aria-label="Alliance metrics">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 py-1.5 text-xs text-muted-foreground">
            <span>Founded {date !== null && date > 0 ? <Timestamp millis={date} compact /> : "—"}</span>
            {typeof row.color === "string" && row.color && <span className="inline-flex items-center gap-1"><Color colorId={row.color} />{row.color[0].toUpperCase() + row.color.slice(1).toLowerCase()}</span>}
        </div>
        <MetricGroup title="Size & development">
            <MetricRow label="Score" value={scalar("Score", row.score)}>{chart(history("SCORE", "Score"))}{rank("{getscore}", "Score")}</MetricRow>
            <MetricRow label="Member cities" value={scalar("Member cities", row.cities)}>{chart(history("CITY", "Cities"))}{rank("{getcities}", "Cities")}</MetricRow>
            <MetricRow label={<>Infrastructure / city <span className="text-xs text-muted-foreground">(avg. nation)</span></>} value={scalar("Mean nation infrastructure per city", row.infra_avg)}>{chart(history("INFRA_AVG", "City-weighted infrastructure per city"))}{byTier("{getAvg_infra}", "Infrastructure per city")}</MetricRow>
            <MetricRow label={<>Land / city <span className="text-xs text-muted-foreground">(avg. nation)</span></>} value={scalar("Mean nation land per city", row.land_avg)}>{chart(history("LAND_AVG", "City-weighted land per city"))}{byTier("{getAvgLand}", "Land per city")}</MetricRow>
        </MetricGroup>
        <MetricGroup title="Economy">
            <MetricRow label="Taxable revenue / day" value={scalar("Taxable revenue per day", row.revenue, true)}>
                {chart(revenueHistory)}
                <MetricMenu label="Revenue details">
                    <AnalysisMenuItem origin={origin} target={producerRanking}>Net production ranking</AnalysisMenuItem>
                    <DropdownMenuItem asChild><CommandLauncherButton commandPath={["alliance", "revenue"]} initialValues={{ nations: aa }} variant="ghost" className="w-full justify-start">Resource revenue</CommandLauncherButton></DropdownMenuItem>
                </MetricMenu>
            </MetricRow>
            <MetricRow label="Member asset value" value={scalar("Member asset value", row.cost, true)}>
                <CommandLauncherButton commandPath={["alliance", "cost"]} initialValues={{ nations: aa }} variant="ghost" size="sm"
                    aria-label="Member asset value breakdown" className="px-1.5 text-primary pointer-coarse:min-h-9">Breakdown</CommandLauncherButton>
            </MetricRow>
            <MetricRow label="Bank stockpile (est.)" value={<Stockpile id={id} raw={row.stockpile} value={row.stockpileValue} />}>{rank("{getestimatedstockpilevalue}", "Estimated bank stockpile")}</MetricRow>
            <MetricRow label="Bank loot / score (est.)" value={scalar("Estimated bank loot at attacker score 1", loot === 0 && !stockpile.available ? null : loot, true)}>
                <MetricMenu label="Bank loot details" text="Ranks">
                    <AnalysisMenuItem origin={origin} target={lootRanking}>Loot estimates (seen in last 30d)</AnalysisMenuItem>
                    <AnalysisMenuItem origin={origin} target={lossesRanking}>Bank loot losses (30d)</AnalysisMenuItem>
                </MetricMenu>
            </MetricRow>
            <MetricRow label={<span>Treasures {treasures !== null && treasures > 0 && <span className="text-xs text-muted-foreground">(+{rounded.format(2 * Math.sqrt(treasures))}% income)</span>}</span>}
                value={scalar("Treasures", row.treasures)}>{chart(history("TREASURE", "Treasures"))}{rank("{getnumtreasures}", "Treasures")}</MetricRow>
        </MetricGroup>
        <MetricGroup title="Nation activity">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-2 py-1 text-sm border-b border-border/40">
                <dt>Gray nations <span className="text-xs text-muted-foreground">(non-VM)</span></dt>
                <dd><CountLink origin={origin} value={gray} href={nationHref(FILTERS.gray)} label="Gray nations excluding vacation mode" /></dd>
                <dt className="flex items-center gap-2 pl-2 text-xs text-muted-foreground">
                    {grayFraction !== null && <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full bg-primary/65" style={{width: (grayFraction * 100) + "%"}} /></span>}
                    Active within 5 days
                </dt>
                <dd><CountLink origin={origin} value={activeGray} href={nationHref(FILTERS.activeGray)} label="Gray nations active within 5 days" /></dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-2 py-1 text-sm">
                <dt>Under 10 cities · free offensive slots</dt>
                <dd><CountLink origin={origin} value={row.c10WithoutRaids} href={nationHref(FILTERS.freeOffensiveSlots)} label="Nations under 10 cities with free offensive slots (excluding blockaded beige)" /></dd>
            </div>
        </MetricGroup>
    </section>;
}
