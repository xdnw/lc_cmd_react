import { useMemo, useState } from "react";
import { ThemedChart } from "@/pages/graphs/SimpleChart";
import type { WebGraph } from "@/lib/apitypes";
import { cn } from "@/lib/utils";
import { BLITZ_DISPLAY_UNITS } from "./blitzMilitaryUnits";
import type { BlitzCampaignPoint, BlitzCampaignSide } from "./blitzState";

type Metric = { key: string; title: string; short: string; value: (side: BlitzCampaignSide) => number };
const UNIT_ORDER = ["AIRCRAFT", "SOLDIER", "TANK", "SHIP"];
const STOCKS: Metric[] = UNIT_ORDER.flatMap(name => {
  const unit = BLITZ_DISPLAY_UNITS.find(u => u.name === name);
  return unit ? [{ key: unit.name, title: `${unit.label} remaining`, short: unit.emoji, value: (s: BlitzCampaignSide) => s.units[unit.ordinal] ?? 0 }] : [];
});
const CONTROL: Metric[] = [
  { key: "air", title: "Air superiority (opposing wars)", short: "Air", value: s => s.airControl },
  { key: "ground", title: "Ground control (opposing wars)", short: "Ground", value: s => s.groundControl },
  { key: "blockades", title: "Blockades (opposing wars)", short: "Blockade", value: s => s.blockades },
];
const OUTCOMES: Metric[] = [
  { key: "wins", title: "Wars won", short: "Won", value: s => s.wins },
  { key: "infra", title: "Infrastructure lost", short: "Infra lost", value: s => s.infraLost },
];
const LOSSES: Metric[] = [
  ...BLITZ_DISPLAY_UNITS.map(unit => ({ key: `lost-${unit.name}`, title: `${unit.label} lost`, short: unit.emoji, value: (s: BlitzCampaignSide) => s.unitLosses[unit.ordinal] ?? 0 })),
  { key: "wars-lost", title: "Wars lost", short: "Lost", value: s => s.losses },
  { key: "wars-expired", title: "Wars expired", short: "Expired", value: s => s.expired },
];
const PRIMARY = [...STOCKS, ...CONTROL, ...OUTCOMES];
const METRICS = [...PRIMARY, ...LOSSES];
const SERIES_HUES = [199, 347] as const;
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const precise = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export const replayFrameLabel = (index: number) => index === 0 ? "Plan" : index === 1 ? "Opening" : `Turn ${index - 1}`;
const axisLabel = ({ axisValue }: { axisValue: number }) => axisValue <= 1 ? replayFrameLabel(axisValue) : String(axisValue - 1);

type Props = {
  points: readonly BlitzCampaignPoint[];
  frameIndex: number;
  onSeek: (index: number) => void;
};

/** One interactive plot, with the principal comparison values kept in view.
 * Changing metrics changes the plot, not the selected replay frame. */
export function BlitzCampaignTrend({ points, frameIndex, onSeek }: Props) {
  const [metricKey, setMetricKey] = useState("AIRCRAFT");
  const metric = METRICS.find(m => m.key === metricKey) ?? PRIMARY[0] ?? OUTCOMES[0];
  const graph = useMemo<WebGraph>(() => ({
    title: metric.title, x: "", y: "",
    labels: ["Attackers", "Defenders"], type: "LINE", number_format: "SI_UNIT",
    data: [points.map(p => p.frameIndex), points.map(p => metric.value(p.attackers)), points.map(p => metric.value(p.defenders))],
  }), [points, metric]);
  const point = points[Math.min(frameIndex, points.length - 1)];
  if (!point) return null;
  const metrics = PRIMARY.includes(metric) ? PRIMARY : [...PRIMARY, metric];
  const teamRows = [
    { name: "Attackers", side: point.attackers, tone: "bg-sky-500", text: "text-sky-600 dark:text-sky-400" },
    { name: "Defenders", side: point.defenders, tone: "bg-rose-500", text: "text-rose-600 dark:text-rose-400" },
  ];
  return <section aria-label="Campaign trend" className="min-w-0 border-y border-border/70 py-1.5">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
      <h3 className="text-sm font-semibold">Campaign</h3>
      <select aria-label="Campaign trend metric" value={metric.key} onChange={e => setMetricKey(e.target.value)} className="h-7 min-w-0 max-w-full rounded border border-input bg-background px-1.5 text-xs">
        <optgroup label="Military remaining">{STOCKS.map(m => <option key={m.key} value={m.key}>{m.title}</option>)}</optgroup>
        <optgroup label="Control">{CONTROL.map(m => <option key={m.key} value={m.key}>{m.title}</option>)}</optgroup>
        <optgroup label="Campaign outcomes">{[...OUTCOMES, ...LOSSES].map(m => <option key={m.key} value={m.key}>{m.title}</option>)}</optgroup>
      </select>
      <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums">
        <span className="text-muted-foreground text-[11px]">{point.attackers.activeOpposingWars} opposing wars</span>
        <span className="inline-flex items-center gap-1.5" title={`Attackers: ${precise.format(metric.value(point.attackers))}`}><span className="h-0.5 w-4 rounded bg-sky-500" />{compact.format(metric.value(point.attackers))}</span>
        <span className="inline-flex items-center gap-1.5" title={`Defenders: ${precise.format(metric.value(point.defenders))}`}><span className="h-0.5 w-4 rounded bg-rose-500" />{compact.format(metric.value(point.defenders))}</span>
      </div>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-xs tabular-nums" aria-label="Campaign side comparison">
        <thead><tr className="text-muted-foreground">
          <th className="sticky left-0 z-10 bg-background px-1 text-left font-normal">Side</th>
          {metrics.map(m => <th key={m.key} className={cn("min-w-12 text-right font-normal", m.key === metric.key && "bg-primary/10 text-foreground")}>
            <button type="button" title={m.title} aria-label={`Plot ${m.title}`} aria-pressed={m.key === metric.key}
              onClick={() => setMetricKey(m.key)} className="w-full px-1.5 py-1 text-right hover:bg-muted focus-visible:outline focus-visible:outline-1">{m.short}</button>
          </th>)}
        </tr></thead>
        <tbody>{teamRows.map(t => <tr key={t.name} className="border-t border-border/50">
          <th scope="row" className={cn("sticky left-0 z-10 bg-background px-1 py-1 text-left font-medium", t.text)}><span className="inline-flex items-center gap-1.5"><span className={cn("h-3 w-0.5 rounded", t.tone)} />{t.name}</span></th>
          {metrics.map(m => <td key={m.key} title={precise.format(m.value(t.side))} className={cn("px-1.5 py-1 text-right", m.key === metric.key && "bg-primary/10 font-semibold")}>{compact.format(m.value(t.side))}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div aria-label={`${metric.title} over campaign turns`} className="min-w-0">
      <ThemedChart graph={graph} selectedPoint={point.frameIndex} selectedPointLabel={replayFrameLabel(point.frameIndex)}
        onPointSelect={onSeek} xTickLabelFormatter={axisLabel} seriesHues={SERIES_HUES} zeroBaseline hideDots
        height="clamp(128px, 17vh, 180px)" classes="cursor-crosshair" />
    </div>
  </section>;
}
