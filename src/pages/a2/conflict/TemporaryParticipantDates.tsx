import TimeInput from "@/components/cmd/TimeInput";
import { Button } from "@/components/ui/button";
import { parseTimestampMs } from "@/lib/temporal";
import { useEffect, useRef } from "react";
import { CalendarDays, PencilLine } from "lucide-react";
import { formatConflictDate, type ParticipantDateDraft } from "./temporaryConflictActions";

const emptyDates = { start: "", end: "" };

function windowSummary(date: ParticipantDateDraft[string]) {
    const start = date.start ? formatConflictDate(parseTimestampMs(date.start) ?? 0, true) : "Comparison start";
    const end = date.end ? formatConflictDate(parseTimestampMs(date.end) ?? 0, true) : "Comparison end";
    return `${start} – ${end}`;
}

/** Each side exposes only its actual date exceptions and one way to choose
 * another participant. Membership is still owned by the shared selector. */
export function ParticipantDateChoices({ side, ids, dates, names, active, onChoose, invalid }: {
    side: number;
    ids: number[];
    dates: ParticipantDateDraft;
    names: Record<string, string>;
    active: number | null;
    onChoose: (id: number | null, trigger: HTMLElement) => void;
    invalid: number | null;
}) {
    if (!ids.length) return null;
    const custom = ids.filter(id => dates[id]?.start || dates[id]?.end);
    return <div className="space-y-1 border-t border-border/60 pt-1.5">
        {custom.map(id => <button key={id} type="button" onClick={e => onChoose(id, e.currentTarget)}
            aria-label={`Adjust dates for ${names[id] || `Alliance ${id}`}`} aria-expanded={active === id}
            className={`flex w-full items-start gap-1.5 text-left rounded px-1 py-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary ${invalid === id ? "text-destructive" : ""}`}>
            <CalendarDays className="size-3.5 shrink-0 mt-0.5 text-muted-foreground" />
            <span className="min-w-0 flex-1 text-xs"><span className="font-medium block truncate">{names[id] || `Alliance ${id}`}</span>
                <span className="text-muted-foreground break-words tabular-nums">{windowSummary(dates[id])}</span></span>
            <PencilLine className="size-3 shrink-0 mt-0.5" />
        </button>)}
        {ids.length === 1 ? (!custom.length && <Button type="button" variant="ghost" size="sm" className="w-full justify-start px-1 text-xs"
            aria-expanded={active === ids[0]} onClick={e => onChoose(ids[0], e.currentTarget)}><CalendarDays className="size-3.5" /> Adjust participant dates</Button>) :
            <select aria-label={`Adjust participant dates for Coalition ${side}`}
                className="w-full min-w-0 rounded border border-border bg-background px-1.5 py-1 text-xs"
                value={active != null && ids.includes(active) ? String(active) : ""}
                onChange={e => onChoose(e.target.value ? Number(e.target.value) : null, e.currentTarget)}>
                <option value="">Adjust participant dates…</option>
                {ids.map(id => <option key={id} value={id}>{names[id] || `Alliance ${id}`}</option>)}
            </select>}
    </div>;
}

/** One focused interval editor shared by the two sides, with independent
 * start/end inheritance. Empty overrides are never materialized as dates. */
export function ParticipantDateEditor({ id, side, name, dates = emptyDates, start, end, onChange, onDone, invalid }: {
    id: number; side: number; name: string; dates?: ParticipantDateDraft[string];
    start: number | null; end: number | null;
    onChange: (bound: "start" | "end", value: string) => void;
    onDone: () => void; invalid: boolean;
}) {
    const panel = useRef<HTMLElement>(null);
    useEffect(() => {
        // Open the chosen interval in view, including inside a narrow dialog.
        panel.current?.focus({ preventScroll: true });
        panel.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, []);
    return <section ref={panel} tabIndex={-1} aria-label={`Participant dates for ${name}`}
        className={`rounded-md border bg-muted/10 p-2.5 space-y-2 ${invalid ? "border-destructive/70" : "border-primary/40"}`}>
        <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="text-sm font-semibold"><span className="text-muted-foreground text-xs font-normal">Coalition {side} · </span>{name}</h3>
            <Button variant="ghost" size="sm" type="button" onClick={onDone}>Done</Button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(["start", "end"] as const).map(bound => {
                const label = bound === "start" ? "Start" : "End";
                const value = dates[bound];
                const inherited = bound === "start" ? start : end;
                return <div key={bound} className="space-y-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-1">
                        <span className="text-xs font-medium">{label}</span>
                        {value && <Button type="button" variant="link" size="sm" className="p-0 h-auto text-xs" onClick={() => onChange(bound, "")}>Use comparison {bound}</Button>}
                    </div>
                    <label className="block"><span className="sr-only">Participant {bound} date and time</span><TimeInput argName={`Alliance ${id} ${bound}`}
                        initialValue={value} setOutputValue={(_, next) => onChange(bound, next)} compact /></label>
                    <div className="text-xs text-muted-foreground tabular-nums">{value ? "Comparison" : "Inherits"}: {inherited == null ? "—" : formatConflictDate(inherited, true)}</div>
                </div>;
            })}
        </div>
    </section>;
}
