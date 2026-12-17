import { useState } from "react";
import { ArrowDown, ArrowRight } from "lucide-react";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cellText, ledgerDate, nonzeroResources, quantityText, resourceLabel, type Party, type RecordRow } from "./recordsModel";

const rowColumns = "lg:grid-cols-[7.5rem_minmax(0,1.15fr)_minmax(0,1.55fr)_minmax(0,0.85fr)]";

function PartyIdentity({ party, banker = false }: { party: Party; banker?: boolean }) {
    return <div className="min-w-0">
        {party.url ? <GridEntityIdentity kind={party.type === "1" ? "nation" : "alliance"} id={Number(party.id)} name={party.label} gameLinkLabel={party.label} /> : <span className="font-semibold break-words">{party.label}</span>}
        {(party.name || banker) && <div className="text-xs text-muted-foreground break-words">{party.name && <span>{party.kind} #{party.id}</span>}{party.name && banker && <span> · </span>}{banker && <span>Banker</span>}</div>}
    </div>;
}

function RecordParties({ row }: { row: RecordRow }) {
    const hasBanker = Boolean(row.banker.id && row.banker.id !== "0");
    const senderBanker = hasBanker && row.sender.type === row.banker.type && row.sender.id === row.banker.id;
    const receiverBanker = hasBanker && !senderBanker && row.receiver.type === row.banker.type && row.receiver.id === row.banker.id;
    return <div className="min-w-0 col-span-3 row-start-2 lg:col-span-1 lg:col-start-2 lg:row-start-1">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 lg:flex lg:flex-col lg:gap-1 xl:grid xl:gap-2">
            <div className="min-w-0">
                <div className="text-xs text-muted-foreground">From</div><PartyIdentity party={row.sender} banker={senderBanker} />
            </div>
            <ArrowRight size={15} aria-hidden className="text-muted-foreground mt-5 lg:hidden xl:block" />
            <ArrowDown size={15} aria-hidden className="hidden text-muted-foreground lg:block xl:hidden" />
            <div className="min-w-0">
                <div className="text-xs text-muted-foreground">To</div><PartyIdentity party={row.receiver} banker={receiverBanker} />
            </div>
        </div>
        {hasBanker && !senderBanker && !receiverBanker && <div className="flex flex-wrap items-baseline gap-x-2 mt-2 text-xs">
            <span className="text-muted-foreground">Banker</span><PartyIdentity party={row.banker} />
        </div>}
    </div>;
}

function RecordAmounts({ row, selectedResource }: { row: RecordRow; selectedResource: string }) {
    const [all, setAll] = useState(false);
    const nonzero = nonzeroResources(row);
    const omitted = row.resources.length - nonzero.length;
    const amounts = all ? row.resources : nonzero;
    const ordered = selectedResource ? [...amounts].sort((a, b) => Number(b.key === selectedResource) - Number(a.key === selectedResource)) : amounts;
    return <div className="col-span-3 row-start-4 lg:col-span-1 lg:col-start-3 lg:row-start-1 min-w-0">
        <div className={`flex justify-between items-baseline gap-2 mb-1 ${omitted ? "" : "lg:hidden"}`}>
            <h3 className="text-xs text-muted-foreground font-medium lg:sr-only">Resources</h3>
            {omitted > 0 && <button type="button" aria-pressed={all} onClick={() => setAll(value => !value)} className="text-xs text-primary hover:underline rounded min-h-8 sm:min-h-6 px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {all ? "Nonzero only" : "All amounts"}
            </button>}
        </div>
        {ordered.length ? <dl className="grid grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-1.5 text-xs tabular-nums">
            {ordered.map(({ key, value }) => <div key={key} className={`flex flex-wrap min-w-0 justify-between items-baseline gap-x-2 gap-y-0.5 rounded-sm ${key === selectedResource ? "bg-primary/10 border-l-2 border-primary px-1.5 py-1 -mx-1" : "border-b border-border/40 py-1"}`}>
                <dt className={key === selectedResource ? "font-semibold text-foreground" : "text-muted-foreground"}>{resourceLabel(key)}</dt>
                <dd className={`min-w-0 break-all text-right ml-auto font-semibold text-sm ${value == null ? "text-muted-foreground" : ""}`}>{quantityText(key, value)}</dd>
            </div>)}
        </dl> : <span className="text-muted-foreground text-xs">No nonzero amounts</span>}
    </div>;
}

function RecordNote({ row }: { row: RecordRow }) {
    const [showBytes, setShowBytes] = useState(false);
    if (!row.note.text && !row.note.undecoded && !row.note.encoded) return null;
    return <div className="col-span-3 row-start-3 lg:col-span-1 lg:col-start-4 lg:row-start-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0">
            <div className="min-w-0 flex-1 lg:flex-none lg:w-full">
                <h3 className="text-xs font-medium text-muted-foreground inline mr-1.5 whitespace-nowrap">{row.note.encoded ? "Note tags" : "Note"}</h3>
                {row.note.text ? <span className="whitespace-pre-wrap break-words text-sm">{row.note.text}</span>
                    : <span className="text-xs text-muted-foreground">{row.note.undecoded ? "Note unavailable" : "—"}</span>}
            </div>
            <div className="ml-auto lg:ml-0 shrink-0 flex items-center gap-1">
                {row.note.encoded && <button type="button" aria-expanded={showBytes} onClick={() => setShowBytes(value => !value)} className="text-xs text-muted-foreground hover:text-foreground hover:underline rounded min-h-9 sm:min-h-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Note bytes</button>}
                {row.note.text && <BlockCopyButton type="button" variant="ghost" className="h-9 w-9 sm:h-7 sm:w-7 shrink-0 [&_svg]:size-3.5" aria-label="Copy note" getText={() => row.note.text} />}
            </div>
        </div>
        {row.note.encoded && showBytes && <div className="flex items-start gap-1">
            <code className="text-xs break-all min-w-0">{row.note.encoded}</code>
            <BlockCopyButton type="button" variant="ghost" className="h-9 w-9 sm:h-7 sm:w-7 -mt-1 shrink-0 [&_svg]:size-3.5" aria-label="Copy note bytes" getText={() => row.note.encoded} />
        </div>}
    </div>;
}

export function RecordDetails({ row, selectedResource }: { row: RecordRow; selectedResource: string }) {
    const time = row.date.length >= 19 ? row.date.slice(11, 19) : row.date.slice(11);
    const date = ledgerDate(row.date);
    return <TooltipProvider>
        <div className={`sticky left-0 grid min-w-0 max-w-[min(64rem,calc(100cqw-1rem))] grid-cols-3 ${rowColumns} items-start gap-x-3 gap-y-2 py-1 text-sm`}>
        <div className="col-span-3 row-start-1 lg:col-span-1 lg:col-start-1 lg:row-start-1 min-w-0 text-sm tabular-nums flex flex-wrap items-start justify-between gap-x-2 lg:block">
            <div><div className="font-semibold">{date}</div>
            {time && <div className="text-xs text-muted-foreground">{time} UTC</div>}</div>
            <div className="flex flex-wrap items-baseline gap-x-1 lg:block">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1 lg:mt-3 text-xs text-muted-foreground">
                    <span>{row.type === "INTERNAL" ? "Internal" : row.type === "BANK" ? "Bank" : row.type === "TAX" ? "Tax" : row.type}</span>
                    <span className="break-all" title="Record ID">#{row.id}</span>
                </div>
                <span className="inline-flex items-center text-xs text-muted-foreground"><BlockCopyButton type="button" variant="ghost" className="h-9 w-9 sm:h-7 sm:w-7 -ml-1.5 [&_svg]:size-3.5" aria-label="Copy raw record" getText={() => JSON.stringify(row.raw, (_, value: unknown) => value instanceof Uint8Array ? Array.from(value) : value)} /> Raw record</span>
            </div>
        </div>
        <RecordParties row={row} />
        <RecordAmounts row={row} selectedResource={selectedResource} />
        <RecordNote row={row} />
        {row.extra.length > 0 && <dl className="col-span-3 lg:col-span-4 row-start-5 border-t border-border/60 pt-2 flex flex-wrap gap-4 text-xs">
            {row.extra.map(({ name, value }) => <div key={name} className="min-w-0"><dt className="text-muted-foreground">{name}</dt><dd className="break-all">{cellText(value)}</dd></div>)}
        </dl>}
        </div>
    </TooltipProvider>
}

