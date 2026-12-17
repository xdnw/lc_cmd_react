import React, { useCallback, useState, useMemo, useRef, useEffect, memo } from 'react';
import {
    Chart as ChartJS,
    Decimation,
    CategoryScale,
    LinearScale,
    BarElement,
    PointElement,
    LineElement,
    Title,
    Tooltip,
    Legend,
    Filler,
    ChartEvent,
    ActiveElement,
    Chart,
    ChartTypeRegistry,
    TooltipItem,
    ChartData,
    ChartOptions,
    ChartDataset,
    Plugin,
} from 'chart.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Bar, Line, Scatter } from 'react-chartjs-2';
import { WebGraph, GraphType, CoalitionGraph } from '../../lib/apitypes';
import {
    downloadCells,
    ExportType,
    ExportTypes,
    formatDate,
    getNumberFormatCallback,
    getTimeFormatCallback,
    isTime,
    toMillisFunction,
} from "../../utils/StringUtil";
import { Button } from "../../components/ui/button";
import { Link } from "react-router-dom";
import { ArrowUpRight, EyeOff } from "lucide-react";
import { useTheme } from "../../components/ui/theme-provider";
import { useDialog } from "../../components/layout/DialogContext";
import { invertData } from "../../utils/MathUtil";
import { tierChartLabels } from "@/lib/profileComparisonRoute";
import { parseTimestampMs } from "@/lib/temporal";
import { AnalysisViewLink, useAnalysisEditState, useComparisonSeries, comparisonMetricLabel } from "./AnalysisQueryActions";

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Title, Tooltip, Legend, Filler, Decimation);

// --- Types ---
interface ChartProps {
    graph: WebGraph;
    type?: GraphType;
    theme?: string;
    aspectRatio?: number;
    hideLegend?: boolean;
    hideDots?: boolean;
    minHeight?: string;
    height?: string;
    selectedPoint?: number;
    onPointSelect?: (index: number) => void;
    onPointHover?: (index: number) => void;
    selectedPointLabel?: string;
    hiddenSeries?: ReadonlySet<number>;
    /** Optional semantic series hues, preserving the chart theme contrast. */
    seriesHues?: readonly number[];
    zeroBaseline?: boolean;
    /** Tick precision for a semantically integral measure, not inferred from samples. */
    integerY?: boolean;
    maxHeight?: string;
    classes?: string;
    xTickLabelFormatter?: (params: {
        axisValue: number;
        graphValue: number | string | undefined;
        defaultLabel: string;
        graph: WebGraph;
    }) => string;
    tooltipTitleFormatter?: (params: {
        axisValue: number;
        dataIndex: number;
        graphValue: number | string | undefined;
        defaultLabel: string;
        graph: WebGraph;
    }) => string;
}

// --- Utility Functions ---

/**
 * Replaces chroma-js and distinct-colors.
 * Uses the Golden Angle to distribute hues evenly around the color wheel.
 */
function generateColor(index: number, theme: 'light' | 'dark' = 'light', alpha: number = 1, hues?: readonly number[]): string {
    const hue = (hues?.[index] ?? [210, 35, 165, 285, 6, 78][index] ?? (index * 137.508 + 210)) % 360; // Golden angle for maximum visual distance
    const saturation = 75; // Keep saturation high for vibrant chart lines
    // Lightness changes based on theme to ensure contrast against background
    const lightness = theme === 'dark' ? 65 : 45;
    return `hsla(${hue}, ${saturation}%, ${lightness}%, ${alpha})`;
}

function downloadGraph(graph: WebGraph, useClipboard: boolean, formatDates: boolean, type: ExportType): Promise<[string, string]> {
    const header: string[] = [graph.x, ...graph.labels];
    const data = invertData(graph.data as (number | string)[][]);
    if (graph.origin) {
        for (let i = 0; i < data.length; i++) {
            (data[i][0] as number) += graph.origin;
        }
    }
    if (formatDates && graph.time_format && isTime(graph.time_format)) {
        const toMillis = toMillisFunction(graph.time_format);
        for (let i = 0; i < data.length; i++) {
            data[i][0] = formatDate(toMillis(data[i][0] as number));
        }
    }

    const dataWithHeader = [header, ...data];
    return downloadCells(dataWithHeader, useClipboard, type);
}

// --- Components ---

export function CoalitionGraphComponent({ graph, type }: { graph: CoalitionGraph, type: GraphType }) {
    const [showAlliances, setShowAlliances] = useState(false);

    const toggleAlliances = useCallback(() => {
        setShowAlliances(f => !f);
    }, []);

    return (
        <div className="themeDiv bg-opacity-10 rounded my-2">
            <h2 className="text-xl font-bold">{graph.name}</h2>
            {graph.overall && (
                <div className="mb-2">
                    <SimpleChart graph={graph.overall} type={type} theme="light" aspectRatio={3} />
                </div>
            )}
            <div className="themeDiv bg-opacity-10 rounded mt-2">
                <Button
                    variant="ghost"
                    size="md"
                    className="text-xl w-full border-b border-secondary px-2 bg-primary/10 rounded-b justify-start"
                    onClick={toggleAlliances}
                >
                    {showAlliances ? 'Hide' : 'Show'} Alliance Graphs
                </Button>
                <div className={`transition-all duration-200 ease-in-out ${!showAlliances ? 'max-h-0 opacity-0 overflow-hidden' : 'p-2 opacity-100'}`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1">
                        {Object.entries(graph.alliances).map(([allianceName, allianceId]) => (
                            <div key={allianceId} className="mb-1">
                                <h3 className="text-lg font-semibold">
                                    <Link to={`https://politicsandwar.com/alliance/id=${allianceId}`}>
                                        {allianceName}
                                    </Link>
                                </h3>
                                <div className={`${!showAlliances ? 'hidden' : ''}`}>
                                    <ThemedChart graph={graph.by_alliance[allianceId]} type={type} aspectRatio={1} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

export function ChartWithButtons({ graph, endpointName, usedArgs, showViewLink = false, editHref, controls }: {
    graph: WebGraph,
    endpointName?: string,
    usedArgs?: { [key: string]: string | string[] | undefined },
    showViewLink?: boolean;
    editHref?: string;
    controls?: React.ReactNode;
}) {
    const { showDialog } = useDialog();
    const editState = useAnalysisEditState();
    const series = useComparisonSeries(endpointName, usedArgs, graph.labels);

    const downloadAction = useCallback(async (e: React.MouseEvent<HTMLDivElement>) => {
        const useClipboard = e.currentTarget.dataset.clipboard === "true";
        const typeKey = e.currentTarget.dataset.type as string;
        const type = typeKey && (typeKey in ExportTypes)
            ? ExportTypes[typeKey as keyof typeof ExportTypes]
            : ExportTypes.CSV;

        try {
            const [title, content] = await downloadGraph(graph, useClipboard, true, type);
            showDialog(title, content, true);
        } catch {
            showDialog(useClipboard ? "Copy failed" : "Download failed", useClipboard ? "Could not copy to clipboard. Try Download." : "Could not download the data.", true);
        }
    }, [graph, showDialog]);

    const metric = endpointName === "metric_compare_by_turn" ? comparisonMetricLabel(String(usedArgs?.metric ?? graph.y)) : undefined;
    const tierLabels = endpointName === "comparetierstats" ? tierChartLabels(usedArgs) : undefined;
    const missingGroups = series.missingLabels;
    const title = tierLabels?.title ?? (metric && /^\w+ by turn$/i.test(graph.title) ? `${metric} by alliance` : graph.title);
    const tierDistribution = tierLabels?.cityCount && graph.labels.length <= 4 && (graph.data[0]?.length ?? 0) <= 30;
    const plotGraph = useMemo(() => ({ ...graph, type: tierDistribution ? "SIDE_BY_SIDE_BAR" as const : graph.type, x: tierLabels?.x ?? graph.x, y: tierLabels?.y ?? metric ?? graph.y, labels: [...series.labels] }), [graph, metric, series.labels, tierLabels?.x, tierLabels?.y, tierDistribution]);

    const xValues = graph.data?.[0];
    // Same grouping, exact returned populations and contiguous tier domain: an explicitly pinned tier remains useful when the measure changes.
    const resultKey = tierLabels
        ? JSON.stringify([endpointName, graph.labels, usedArgs?.groupBy, graph.origin, xValues?.[0], xValues?.[xValues.length - 1], xValues?.length])
        : JSON.stringify([graph.title, graph.labels, xValues?.[0], xValues?.[xValues.length - 1], graph.origin, usedArgs]);
    const timeSeries = xValues?.length && graph.time_format && isTime(graph.time_format) && graph.type !== "SCATTER";
    const toMillis = toMillisFunction(graph.time_format ?? "SI_UNIT");
    const firstDate = timeSeries ? new Date(toMillis(Number(xValues[0]) + (graph.origin ?? 0))) : null;
    const lastDate = timeSeries ? new Date(toMillis(Number(xValues[xValues.length - 1]) + (graph.origin ?? 0))) : null;
    const fullDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
    const period = firstDate && lastDate && Number.isFinite(+firstDate) && Number.isFinite(+lastDate)
        ? fullDate.format(firstDate) === fullDate.format(lastDate) ? fullDate.format(lastDate)
            : `${(firstDate.getUTCFullYear() === lastDate.getUTCFullYear() ? shortDate : fullDate).format(firstDate)} – ${fullDate.format(lastDate)}`
        : null;
    const snapshotArg = tierLabels && typeof usedArgs?.snapshotDate === "string" ? usedArgs.snapshotDate.trim() : "";
    const snapshotMs = /^timestamp:/i.test(snapshotArg) ? parseTimestampMs(snapshotArg) : null;
    const snapshotLabel = snapshotArg ? `Snapshot: ${snapshotMs == null ? snapshotArg : fullDate.format(snapshotMs) + " UTC"}` : null;
    const exports = <>
        <DropdownMenuItem data-type="CSV" data-clipboard={false} onClick={downloadAction}>Download CSV</DropdownMenuItem>
        <DropdownMenuItem data-type="CSV" data-clipboard={true} onClick={downloadAction}>Copy CSV</DropdownMenuItem>
        <DropdownMenuItem data-type="TSV" data-clipboard={false} onClick={downloadAction}>Download TSV</DropdownMenuItem>
        <DropdownMenuItem data-type="TSV" data-clipboard={true} onClick={downloadAction}>Copy TSV</DropdownMenuItem>
    </>;
    return <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
                <h2 className="break-words text-lg font-semibold tracking-tight">{title}</h2>
                {(period ?? snapshotLabel) && <div className="text-xs text-muted-foreground">{period ?? snapshotLabel}</div>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
                {controls}
                {editHref && <Button size="sm" className="h-8" variant="outline" asChild><Link to={editHref} state={editState}>Edit</Link></Button>}
                {endpointName ? <AnalysisViewLink kind="graph" endpointName={endpointName} args={usedArgs ?? {}} showOpen={showViewLink}>{exports}</AnalysisViewLink> :
                    <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-8">Export</Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">{exports}</DropdownMenuContent></DropdownMenu>}
            </div>
        </div>
        {missingGroups.length > 0 && <p role="status" className="mb-2 text-xs text-muted-foreground">No series for {missingGroups.join(" · ")}.</p>}
        {graph.data?.[0]?.length && graph.labels.length ? <GraphResult key={resultKey} graph={plotGraph} allianceIds={series.ids} tier={tierLabels} /> : <p className="py-6 text-sm text-muted-foreground">No data for this selection.</p>}
    </div>;
}

// One inspector for the plotted sample: date is attached to the crosshair and
// the legend both controls visibility and reads the corresponding series values.
export function GraphResult({ graph, allianceIds = [], tier }: { graph: WebGraph; allianceIds?: readonly (number | undefined)[]; tier?: ReturnType<typeof tierChartLabels> }) {
    const xs = graph.data[0];
    const last = xs.length - 1;
    const [point, setPoint] = useState<number | null>(null);
    const [preview, setPreview] = useState<number | null>(null);
    const [hidden, setHidden] = useState<Set<number>>(() => new Set());
    // A distribution opens on a populated tier rather than its sparse upper tail.
    const inspectTier = tier != null;
    const countTier = tier?.count ?? false;
    const initialPoint = useMemo(() => {
        if (!inspectTier) return last;
        if (!countTier) return Math.floor(last / 2);
        let best = 0, largest = -Infinity;
        const seriesData = graph.data.slice(1);
        for (let i = 0; i <= last; i++) {
            const sum = seriesData.reduce((total, series) => total + Number(series[i] ?? 0), 0);
            if (sum > largest) { best = i; largest = sum; }
        }
        return best;
    }, [graph.data, last, countTier, inspectTier]);
    const pinned = Math.min(point ?? initialPoint, last);
    const index = Math.min(preview ?? pinned, last);
    const clampIndex = useCallback((next: number) => Math.max(0, Math.min(last, next)), [last]);
    const selectPoint = useCallback((next: number) => {
        setPoint(clampIndex(next));
        setPreview(null);
    }, [clampIndex]);
    const previewPoint = useCallback((next: number) => setPreview(clampIndex(next)), [clampIndex]);
    const endPreview = useCallback(() => setPreview(null), []);
    const onPoint = useCallback((event: React.ChangeEvent<HTMLInputElement>) => selectPoint(Number(event.target.value)), [selectPoint]);
    const onKey = useCallback((event: React.KeyboardEvent) => {
        let next: number;
        switch (event.key) {
            case "ArrowLeft": case "ArrowDown": next = pinned - 1; break;
            case "ArrowRight": case "ArrowUp": next = pinned + 1; break;
            case "Home": next = 0; break;
            case "End": next = last; break;
            default: return;
        }
        event.preventDefault();
        selectPoint(next);
    }, [last, pinned, selectPoint]);
    const { theme } = useTheme();
    const time = !!graph.time_format && isTime(graph.time_format) && graph.type !== "SCATTER" && graph.type !== "HORIZONTAL_BAR";
    const formatValue = getNumberFormatCallback(graph.number_format ?? "SI_UNIT");
    const pointDateFormat = useMemo(() => new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC", ...(graph.time_format === "DAYS_TO_DATE" ? {} : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) }), [graph.time_format]);
    const pointMillis = time ? toMillisFunction(graph.time_format ?? "SI_UNIT")(Number(xs[index]) + (graph.origin ?? 0)) : NaN;
    const x = Number(xs[index]) + (graph.origin ?? 0);
    const sample = time ? Number.isFinite(pointMillis) ? `${pointDateFormat.format(pointMillis)} UTC` : "—"
        : Number.isFinite(x) ? tier?.cityCount ? `${x} ${x === 1 ? "city" : "cities"}` : `${graph.x}: ${x.toLocaleString()}` : "—";
    const sampleLabel = time ? "Time point" : tier?.cityCount ? "City count" : "Group point";
    const axisFormatter = useMemo(() => {
        if (!time) return undefined;
        const toMillis = toMillisFunction(graph.time_format ?? "SI_UNIT");
        const origin = graph.origin ?? 0;
        const duration = Math.abs(toMillis(Number(xs[last]) + origin) - toMillis(Number(xs[0]) + origin));
        const dateFormat = new Intl.DateTimeFormat(undefined, duration <= 172800000 ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });
        return ({ graphValue, defaultLabel }: Parameters<NonNullable<ChartProps["xTickLabelFormatter"]>>[0]) => {
            const millis = toMillis(Number(graphValue) + origin);
            return Number.isFinite(millis) ? dateFormat.format(millis) : defaultLabel;
        };
    }, [graph.time_format, graph.origin, time, xs, last]);

    if (!time && !tier) return <ThemedChart graph={graph} height="clamp(260px, 38vh, 400px)" classes="rounded-md" />;
    const toggleSeries = (i: number) => setHidden(previous => {
        const next = new Set(previous);
        if (!next.delete(i)) next.add(i);
        return next;
    });
    return <div className="@container/graph-result flex min-w-0 flex-col rounded-md border border-border/50 bg-white dark:bg-slate-950">
        <div role="slider" tabIndex={0} aria-label={time ? "Plot time point" : `Plot ${sampleLabel.toLowerCase()}`} aria-valuemin={0} aria-valuemax={last} aria-valuenow={index} aria-valuetext={sample}
            onKeyDown={onKey} onMouseLeave={endPreview} className="rounded-sm [--graph-result-height:clamp(245px,33vh,285px)] @min-[650px]/graph-result:[--graph-result-height:clamp(285px,42vh,440px)] focus-visible:outline-2 focus-visible:outline-primary" aria-description="Select a point; arrow keys step through samples">
            <ThemedChart graph={graph} height="var(--graph-result-height)" classes="rounded-md cursor-crosshair"
                xTickLabelFormatter={axisFormatter} selectedPoint={index} selectedPointLabel={sample} onPointSelect={selectPoint} onPointHover={previewPoint} hiddenSeries={hidden} integerY={tier?.integerY} zeroBaseline={tier != null && (tier.count || graph.type === "SIDE_BY_SIDE_BAR")} />
        </div>
        <div className="px-3 pb-1 @min-[650px]/graph-result:hidden">
            <input type="range" aria-label={sampleLabel} aria-valuetext={sample} className="h-7 w-full accent-primary" min={0} max={last} value={index} onChange={onPoint} />
        </div>
        <div role="group" aria-label="Chart series" style={{ gridTemplateRows: `repeat(${Math.ceil(graph.labels.length / 2)}, auto)` }} className={`grid grid-flow-col grid-cols-2 max-h-36 items-center gap-x-1 gap-y-0.5 overflow-y-auto border-t border-border/50 px-1 py-1 @min-[650px]/graph-result:order-first @min-[650px]/graph-result:flex @min-[650px]/graph-result:max-h-32 @min-[650px]/graph-result:flex-wrap @min-[650px]/graph-result:gap-x-3 @min-[650px]/graph-result:border-t-0 @min-[650px]/graph-result:border-b @min-[650px]/graph-result:px-2 ${tier ? "order-first border-t-0 border-b" : ""}`}>
            {graph.labels.map((label, i) => {
                const value = graph.data[i + 1]?.[index];
                const visible = !hidden.has(i);
                const color = generateColor(i, theme === "dark" ? "dark" : "light");
                const valueText = typeof value === "number" && Number.isFinite(value)
                    ? (graph.number_format == null || graph.number_format === "SI_UNIT" ? value.toLocaleString(undefined, { maximumSignificantDigits: 15 }) : formatValue(value))
                    : value == null || typeof value === "number" ? "—" : String(value);
                const id = allianceIds[i];
                return <div key={i} className="flex min-w-0 items-center gap-0.5">
                    <button type="button" aria-pressed={visible} aria-label={`${label}: ${valueText}; ${visible ? "hide" : "show"} series`}
                        title={visible ? "Hide series" : "Show series"} onClick={() => toggleSeries(i)}
                        className={`grid flex-1 min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-1.5 gap-y-0 rounded px-1.5 py-0.5 text-xs leading-tight @min-[650px]/graph-result:py-1 @min-[650px]/graph-result:leading-normal @min-[650px]/graph-result:flex @min-[650px]/graph-result:flex-none @min-[650px]/graph-result:gap-1.5 hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-primary [@media(pointer:coarse)]:min-h-9 ${visible ? "" : "opacity-50"}`}>
                        {visible ? <span className={`${graph.type === "SIDE_BY_SIDE_BAR" || graph.type === "STACKED_BAR" ? "h-2.5 w-3 rounded-sm" : "h-0.5 w-4 rounded"} shrink-0`} style={{ backgroundColor: color }} /> : <EyeOff className="size-3.5 shrink-0" style={{ color }} />}
                        <span className="min-w-0 break-words text-left">{label}</span>
                        <span className="col-start-2 justify-self-start min-w-0 break-all text-left font-semibold tabular-nums @min-[650px]/graph-result:shrink-0 @min-[650px]/graph-result:break-normal" title={value == null ? undefined : String(value)}>{valueText}</span>
                    </button>
                    {id != null && <Link to={`/alliance/${id}`} target="_blank" rel="noreferrer" title={`Open ${label} in a new tab`} aria-label={`Open ${label}`}
                        className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 [@media(pointer:coarse)]:size-9"><ArrowUpRight className="size-3.5" /></Link>}
                </div>;
            })}
        </div>
    </div>;
}

export function ThemedChart(props: ChartProps) {
    const { theme } = useTheme();
    return <SimpleChart {...props} theme={theme} />;
}

// Wrapping in memo prevents re-renders when parent states change unnecessarily
const SimpleChart = memo(({
    graph,
    type: propType,
    theme = 'light',
    aspectRatio = 2,
    hideLegend,
    hideDots,
    minHeight,
    height,
    maxHeight,
    selectedPoint,
    onPointSelect,
    onPointHover,
    selectedPointLabel,
    hiddenSeries,
    seriesHues,
    zeroBaseline,
    integerY,
    classes,
    xTickLabelFormatter,
    tooltipTitleFormatter,
}: ChartProps) => {

    // Ref avoids React re-renders during high-frequency mouse hover events
    const previousActiveElements = useRef<ActiveElement[]>([]);
    const container = useRef<HTMLDivElement>(null);
    const pointRef = useRef({ index: selectedPoint, label: selectedPointLabel });
    useEffect(() => {
        pointRef.current = { index: selectedPoint, label: selectedPointLabel };
        const canvas = container.current?.querySelector('canvas');
        if (canvas) ChartJS.getChart(canvas)?.draw();
    }, [selectedPoint, selectedPointLabel]);
    const marker = useMemo(() => {
        const afterDatasetsDraw = <T extends "line" | "bar">(chart: Chart<T>) => {
            const { index, label } = pointRef.current;
            if (index == null || !chart.scales.x) return;
            const pixel = chart.scales.x.getPixelForValue(index);
            const { top, bottom, left, right } = chart.chartArea;
            if (!Number.isFinite(pixel) || pixel < left - 1 || pixel > right + 1) return;
            const x = Math.min(right, Math.max(left, pixel));
            const ctx = chart.ctx;
            ctx.save();
            ctx.strokeStyle = 'rgba(148,163,184,.85)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
            ctx.setLineDash([]);
            chart.data.datasets.forEach((dataset, i) => {
                const value = dataset.data[index];
                if (!chart.isDatasetVisible(i) || typeof value !== "number" || !Number.isFinite(value)) return;
                const element = chart.getDatasetMeta(i).data[index];
                if (!element || !Number.isFinite(element.x) || !Number.isFinite(element.y)) return;
                ctx.fillStyle = typeof dataset.borderColor === "string" ? dataset.borderColor : "#64748b";
                ctx.strokeStyle = theme === "dark" ? "#020617" : "#fff";
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(element.x, element.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            });
            if (label) {
                ctx.font = '600 11px system-ui, sans-serif';
                const width = ctx.measureText(label).width + 14;
                const labelX = Math.min(Math.max(x - width / 2, left), Math.max(left, right - width));
                ctx.fillStyle = theme === "dark" ? "#334155" : "#e2e8f0";
                ctx.beginPath(); ctx.roundRect(labelX, top - 23, width, 20, 4); ctx.fill();
                ctx.fillStyle = theme === "dark" ? "#f8fafc" : "#0f172a";
                ctx.textBaseline = 'middle';
                ctx.fillText(label, labelX + 7, top - 13);
            }
            ctx.restore();
        };
        return {
            line: [{ id: "selectedSample", afterDatasetsDraw }] satisfies Plugin<"line">[],
            bar: [{ id: "selectedSample", afterDatasetsDraw }] satisfies Plugin<"bar">[],
        };
    }, [theme]);

    const type: GraphType = propType ?? graph.type ?? "LINE";

    // Handle Chart Hover Events directly via Canvas API for performance
    const onHover = useCallback((evt: ChartEvent, activeElements: ActiveElement[], chart: Chart) => {
        if (onPointHover) {
            if (evt.native?.type === "mousemove" && evt.x != null && evt.y != null && chart.isPointInArea({ x: evt.x, y: evt.y })) {
                const index = chart.scales.x?.getValueForPixel(evt.x);
                if (index != null && Number.isFinite(index)) onPointHover(Math.round(index));
            }
            return;
        }
        if (hideDots) return;

        const lastActiveIds: Set<number> = new Set(previousActiveElements.current.map((el) => el.datasetIndex));
        const nowActiveIds: Set<number> = new Set(activeElements.map((el) => el.datasetIndex));

        if (lastActiveIds.size !== nowActiveIds.size || [...lastActiveIds].some((id) => !nowActiveIds.has(id))) {
            chart.data.datasets.forEach((dataset, index) => {
                if (lastActiveIds.has(index) && !nowActiveIds.has(index)) {
                    if (typeof dataset.backgroundColor === 'string') {
                        // Revert alpha to 0.5
                        dataset.backgroundColor = dataset.backgroundColor.replace(/[\d.]+\)$/g, '0.5)');
                    }
                    (dataset as ChartDataset<'line'>).pointRadius = 0;
                }
            });

            if (activeElements.length) {
                const datasetIndex = activeElements[0].datasetIndex;
                if (!lastActiveIds.has(datasetIndex)) {
                    const activeDataset = chart.data.datasets[datasetIndex] as ChartDataset<'line'>;
                    if (typeof activeDataset.backgroundColor === 'string') {
                        // Highlight alpha to 1
                        activeDataset.backgroundColor = activeDataset.backgroundColor.replace(/[\d.]+\)$/g, '1)');
                    }
                    activeDataset.pointRadius = 2;
                }
            }

            previousActiveElements.current = activeElements;
            chart.update(); // Update canvas without triggering React render
        }
    }, [hideDots, onPointHover]);

    // Compute Chart Data and Options only when graph data or configs change
    const { chartData, chartOptions } = useMemo(() => {
        const origin = graph.origin ?? 0;
        const timeFormat = graph.time_format ?? "SI_UNIT";
        const numberFormat = graph.number_format ?? "SI_UNIT";
        const isTimeBool = isTime(timeFormat);
        const toMillisFunc = toMillisFunction(timeFormat);

        let timeFormatFunc = getTimeFormatCallback(isTimeBool ? 'MILLIS_TO_DATE' : timeFormat);
        let minX, maxX, minY, maxY;

        if (isTimeBool) {
            minX = toMillisFunc((graph.data[0][0] as number) + origin);
            maxX = toMillisFunc((graph.data[0][graph.data[0].length - 1] as number) + origin);
        } else if (type === 'SCATTER') {
            minX = Math.min(...(graph.data[0] as number[]));
            maxX = Math.max(...(graph.data[0] as number[]));
        } else {
            minX = (graph.data[0][0] as number) + origin;
            maxX = (graph.data[0][graph.data[0].length - 1] as number) + origin;
        }

        if (numberFormat === "PERCENTAGE_ONE") {
            minY = 0;
            maxY = 1;
        } else {
            minY = Math.min(...graph.data.slice(1).map((dataSet) => Math.min(...(dataSet as number[]))));
            if (zeroBaseline) minY = Math.min(0, minY);
            maxY = Math.max(...graph.data.slice(1).map((dataSet) => Math.max(...(dataSet as number[]))));
            if (zeroBaseline) maxY = Math.max(0, maxY);
        }

        let parsedChartData: ChartData<keyof ChartTypeRegistry>;

        if (type === 'SCATTER') {
            parsedChartData = {
                datasets: graph.data.slice(1).map((dataSet, index) => {
                    const color = generateColor(index, theme as 'light' | 'dark', 1, seriesHues);
                    return {
                        label: graph.labels[index],
                        data: dataSet.map((yValue, i) => ({
                            x: toMillisFunc((graph.data[0][i] as number) + origin),
                            y: yValue as number
                        })),
                        backgroundColor: color,
                        borderColor: color,
                        borderWidth: hideDots ? 1 : 2,
                        pointRadius: hideDots ? 0 : 1,
                        pointHoverRadius: 5,
                        hitRadius: 100
                    };
                })
            };
        } else {
            const parentTimeCallback = isTimeBool ? getTimeFormatCallback(timeFormat) : timeFormatFunc;
            timeFormatFunc = (value: number) => parentTimeCallback((graph.data[0][value] as number) + origin);

            const labels = (graph.data[0] as number[]).map(value => toMillisFunc(value + origin));

            parsedChartData = {
                labels,
                datasets: graph.data.slice(1).map((dataSet, index) => {
                    const solidColor = generateColor(index, theme as 'light' | 'dark', 1, seriesHues);
                    const semiTransparentColor = generateColor(index, theme as 'light' | 'dark', 0.5, seriesHues);

                    return {
                        label: graph.labels[index],
                        hidden: hiddenSeries?.has(index) ?? false,
                        data: dataSet as number[],
                        backgroundColor: semiTransparentColor,
                        borderColor: solidColor,
                        borderWidth: hideDots ? 1 : onPointSelect ? 2 : 1,
                        pointRadius: type === "LINE" || hideDots ? 0 : 1,
                        fill: type === 'STACKED_LINE' || type === "FILLED_LINE" ? 'origin' : false,
                        pointHoverRadius: 5,
                        hitRadius: 100,
                        hoverBorderWidth: 3,
                    };
                })
            };
        }

        const yCallback = getNumberFormatCallback(numberFormat);
        const axisColor = theme === "dark" ? "#b8c2d4" : "#475569";
        const gridColor = theme === "dark" ? "rgba(148,163,184,0.12)" : "rgba(100,116,139,0.17)";
        const xTickCallback = (tickValue: string | number) => {
            const axisValue = typeof tickValue === 'number' ? tickValue : Number(tickValue);
            const dataIndex = Number.isFinite(axisValue) ? Math.round(axisValue) : -1;
            const graphValue = dataIndex >= 0 ? graph.data[0][dataIndex] : undefined;
            const defaultLabel = typeof tickValue === 'number'
                ? timeFormatFunc(tickValue)
                : Number.isFinite(axisValue)
                    ? timeFormatFunc(axisValue)
                    : String(tickValue);

            if (xTickLabelFormatter && Number.isFinite(axisValue)) {
                return xTickLabelFormatter({
                    axisValue,
                    graphValue,
                    defaultLabel,
                    graph,
                });
            }

            if (typeof tickValue === 'number') {
                return defaultLabel;
            }
            return Number.isFinite(axisValue) ? defaultLabel : String(tickValue);
        };
        const yTickCallback = (tickValue: string | number) => {
            if (typeof tickValue === 'number') {
                return yCallback(tickValue);
            }
            const parsed = Number(tickValue);
            return Number.isFinite(parsed) ? yCallback(parsed) : String(tickValue);
        };

        const parsedChartOptions: ChartOptions<keyof ChartTypeRegistry> = {
            resizeDelay: 20,
            animation: false,
            responsive: true,
            aspectRatio,
            maintainAspectRatio: false,
            normalized: true,
            interaction: {
                mode: isTimeBool && type === 'LINE' ? 'index' : 'nearest',
                intersect: !(isTimeBool && type === 'LINE'),
            },
            onHover: onHover,
            onClick: onPointSelect && type !== 'SCATTER' && type !== 'HORIZONTAL_BAR' ? (event, _elements, chart) => {
                if (event.x == null || event.y == null || !chart.isPointInArea({ x: event.x, y: event.y })) return;
                const index = chart.scales.x?.getValueForPixel(event.x);
                if (index != null && Number.isFinite(index)) onPointSelect(Math.round(index));
            } : undefined,
            scales: {
                x: {
                    beginAtZero: origin === 0,
                    stacked: type === 'STACKED_BAR' || type === 'STACKED_LINE',
                    min: type === "SCATTER" ? minX : undefined,
                    max: type === "SCATTER" ? maxX : undefined,
                    ticks: {
                        callback: xTickCallback,
                        autoSkip: true,
                        maxTicksLimit: isTimeBool ? onPointSelect ? 5 : 7 : 16,
                        color: axisColor,
                        minRotation: 0,
                        maxRotation: xTickLabelFormatter ? 0 : 45,
                        sampleSize: 10,
                        display: !hideLegend,
                    },
                    grid: { color: gridColor },
                    title: { display: !hideLegend && Boolean(graph.x) && type !== "HORIZONTAL_BAR", text: isTimeBool && onPointSelect ? "Date" : graph.x, color: axisColor },
                },
                y: {
                    beginAtZero: true,
                    stacked: type === 'STACKED_BAR' || type === 'STACKED_LINE',
                    min: minY,
                    max: maxY,
                    grid: { color: gridColor },
                    title: { display: !hideLegend && Boolean(graph.y) && type !== "HORIZONTAL_BAR", text: graph.y, color: axisColor },
                    ticks: {
                        callback: yTickCallback,
                        precision: integerY ? 0 : undefined,
                        autoSkip: true,
                        maxTicksLimit: 10,
                        color: axisColor,
                        sampleSize: 10,
                        display: !hideLegend,
                    },
                }
            },
            plugins: {
                decimation: {
                    enabled: true,
                    algorithm: 'lttb',
                    samples: 1000
                },
                tooltip: {
                    enabled: !onPointSelect,
                    callbacks: {
                        label: function (context: TooltipItem<keyof ChartTypeRegistry>) {
                            const label = context.dataset.label || '';
                            const value = context.parsed.y ?? 0;
                            return `${label}: ${yCallback(value)}`;
                        },
                        title: function (context: TooltipItem<keyof ChartTypeRegistry>[]) {
                            const x = context[0].parsed.x;
                            const xValue = typeof x === 'number' ? x : Number(x ?? 0);
                            const dataIndex = context[0].dataIndex;
                            const graphValue = dataIndex >= 0 ? graph.data[0][dataIndex] : undefined;
                            const defaultLabel = timeFormatFunc(Number.isFinite(xValue) ? xValue : 0);

                            if (tooltipTitleFormatter && Number.isFinite(xValue)) {
                                return tooltipTitleFormatter({
                                    axisValue: xValue,
                                    dataIndex,
                                    graphValue,
                                    defaultLabel,
                                    graph,
                                });
                            }

                            return defaultLabel;
                        }
                    }
                },
                legend: {
                    display: !hideLegend && !onPointSelect,
                    labels: { color: axisColor, usePointStyle: true },
                }
            },
            layout: {
                padding: hideLegend ? -100 : onPointSelect ? { top: 26, right: 8 } : undefined
            },
        };

        return { chartData: parsedChartData, chartOptions: parsedChartOptions };
    }, [aspectRatio, graph, hideDots, hideLegend, hiddenSeries, onHover, onPointSelect, seriesHues, theme, tooltipTitleFormatter, type, xTickLabelFormatter, zeroBaseline, integerY]);

    const canvasStyle: React.CSSProperties = useMemo(() => ({
        display: 'inline-block',
        maxHeight: maxHeight,
        minHeight: minHeight,
    }), [maxHeight, minHeight]);

    const renderChart = () => {
        switch (type) {
            case 'STACKED_BAR':
            case 'SIDE_BY_SIDE_BAR':
                return <Bar data={chartData as ChartData<'bar'>} options={chartOptions as ChartOptions<'bar'>} style={canvasStyle} plugins={onPointSelect ? marker.bar : undefined} />;
            case 'HORIZONTAL_BAR':
                return <Bar data={chartData as ChartData<'bar'>} options={{ ...chartOptions, indexAxis: 'y' } as ChartOptions<'bar'>} style={canvasStyle} />;
            case 'STACKED_LINE':
            case 'FILLED_LINE':
            case 'LINE':
                return <Line data={chartData as ChartData<'line'>} options={chartOptions as ChartOptions<'line'>} style={canvasStyle} plugins={onPointSelect ? marker.line : undefined} />;
            case 'SCATTER':
                return <Scatter data={chartData as ChartData<'scatter'>} options={chartOptions as ChartOptions<'scatter'>} style={canvasStyle} />;
            default:
                console.warn("Unknown chart type", type);
                return null;
        }
    };

    return (
        <div
            ref={container}
            className={`bg-white dark:bg-slate-950 ${classes || ''} chart-container relative`}
            style={{ aspectRatio: height ? undefined : aspectRatio, width: '100%', height: height ?? '100%', minHeight }}
        >
            {renderChart()}
        </div>
    );
});

SimpleChart.displayName = 'SimpleChart';

export default SimpleChart;
