import type { ReactNode } from "react";
import type { CommandMessage } from "@/components/cmd/useCommandExecution";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import type { DiscordEmbed } from "@/components/ui/markupRenderPlan";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";
import { RequestParty } from "./requestGrid";
import { resourceKeys } from "./requestModel";

type ReviewParty = { type: 1 | 2; id: number; name: string };

function readParty(text: string): { party: ReviewParty; rest: string } | undefined {
    const match = /^\[([^\]\r\n]+)\]\((<https:\/\/politicsandwar\.com\/(?:nation|alliance)\/id=\d+>|https:\/\/politicsandwar\.com\/(?:nation|alliance)\/id=\d+)\)(.*)$/.exec(text);
    if (!match) return;
    const url = /\/(nation|alliance)\/id=(\d+)/.exec(match[2])!;
    const id = Number(url[2]);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    return { party: { type: url[1] === "nation" ? 1 : 2, id, name: match[1] }, rest: match[3] };
}

function readReceiver(text: string) {
    const first = readParty(text);
    if (!first) return;
    const second = first.rest.startsWith(" | ") ? readParty(first.rest.slice(3)) : undefined;
    return { party: first.party, alliance: second?.party, rest: second?.rest ?? first.rest };
}

// The hook replaces the whole message body. Opt in only when the single
// text embed can be represented completely. Unrecognized frames stay with the
// ordinary renderer, including supplementary fields and attachments.
export function readRequestReview(message: CommandMessage) {
    const frame = message as unknown as DiscordEmbed;
    if (frame.content != null && (typeof frame.content !== "string" || frame.content.trim()) || frame.embed && frame.embeds?.length ||
        frame.files && Object.keys(frame.files).length || frame.images && Object.keys(frame.images).length || frame.tables?.length) return;
    const embed = frame.embed ?? (frame.embeds?.length === 1 ? frame.embeds[0] : undefined);
    if (!embed || typeof embed.title !== "string" || typeof embed.description !== "string" ||
        embed.author || embed.thumbnail || embed.image || embed.footer || embed.fields?.length || embed.url || embed.timestamp || embed.color != null) return;
    const lines = embed.description.split(/\r?\n/);
    const receiverIndex = lines.findIndex(line => /^\*\*Receiver(?: AA)?:\*\*/.test(line));
    const amountIndex = lines.findIndex(line => line.startsWith("**Amount:**"));
    const noteIndex = lines.findIndex(line => line.startsWith("**Note:**"));
    if (receiverIndex < 0 || amountIndex <= receiverIndex || noteIndex <= amountIndex ||
        lines.filter(line => /^\*\*(?:Receiver(?: AA)?|Amount|Note):\*\*/.test(line)).length !== 3) return;
    const amountMatch = /^\*\*Amount:\*\*\s*(?:\x60(\{[^{}]+\})\x60|(\{[^{}]+\}))(?: worth: ~(\$[0-9,.]+))?$/.exec(lines[amountIndex]);
    if (!amountMatch) return;
    const rawMap = amountMatch[1] ?? amountMatch[2];
    // Use the shared complete-map validator before reading any quantities.
    // Unknown/duplicate/malformed entries must not disappear from a review.
    if (formatResourceMapText(rawMap) === "—" || rawMap.slice(1, -1).split(/,(?=\s*[A-Za-z]+\s*=)/).some(pair =>
        !resourceKeys.includes(pair.split("=")[0].trim().toUpperCase()))) return;
    const record = parseResourceMap(rawMap);
    if (!Object.keys(record).length || Object.values(record).some(value => value < 0)) return;
    const entries = Object.entries(record).map(([key, value]) => ({ key: key.toUpperCase(), label: key[0].toUpperCase() + key.slice(1), value }));
    const receiverLabel = lines[receiverIndex].startsWith("**Receiver AA:") ? "Receiver alliance" : "Receiver";
    const receiver = lines[receiverIndex].replace(/^\*\*Receiver(?: AA)?:\*\*\s*/, "");
    const note = lines[noteIndex].slice("**Note:**".length).trimStart();
    return { frame, title: embed.title, lines, receiverIndex, receiverLabel, receiver, amountIndex, worth: amountMatch[3], entries, noteIndex, note };
}

function ReviewIdentity({ text, frame, receiver = false }: { text: string; frame: DiscordEmbed; receiver?: boolean }) {
    const result = receiver ? readReceiver(text) : readParty(text);
    if (!result) return <div className="min-w-0 break-words whitespace-pre-wrap"><MarkupRenderer content={text} embed={frame} /></div>;
    const alliance = "alliance" in result ? result.alliance as ReviewParty | undefined : undefined;
    return <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <RequestParty {...result.party} wrap />
        {alliance && <><span className="text-muted-foreground">·</span><RequestParty {...alliance} wrap /></>}
        {result.rest && <MarkupRenderer content={result.rest} embed={frame} />}
    </div>;
}

export function renderRequestReview(message: CommandMessage) {
    const review = readRequestReview(message);
    if (!review) return undefined;
    const { frame, title, lines, receiverIndex, receiverLabel, receiver, amountIndex, worth, entries, noteIndex, note } = review;
    const identity = readReceiver(receiver);
    const kind = identity?.party.type === 1 ? "nation" : "alliance";
    // Locutus' standard title repeats the reviewed receiver and estimated worth.
    // Keep other titles (including any discrepancy) rather than interpreting them.
    const repeatedTitle = identity && worth && !identity.rest &&
        title === "Send (worth: " + worth + ") to " + kind + ":" + identity.party.name +
            (identity.alliance ? " | " + identity.alliance.name : "");
    const renderLines = (from: number, to: number) => {
        const parts = lines.slice(from, to);
        if (!parts.some(line => line.trim())) return null;
        // Preserve all warning/source/term lines, including new labels and prose.
        // Known funding accounts share aligned terms; recognized links retain identity inspection.
        const rendered: ReactNode[] = [];
        let markup: string[] = [];
        const flush = () => {
            if (markup.some(line => line.trim())) rendered.push(<MarkupRenderer key={"text-" + rendered.length} content={markup.join("\n")} embed={frame} />);
            markup = [];
        };
        for (const line of parts) {
            const account = /^- (Banker|Nation Account|Alliance Account|Sender Guild|Tax Account): (.*)$/.exec(line);
            if (account) {
                flush();
                rendered.push(<div key={"party-" + rendered.length} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-2">
                    <span className="text-xs text-muted-foreground">{account[1]}</span>
                    <ReviewIdentity text={account[2]} frame={frame} />
                </div>);
            } else markup.push(line);
        }
        flush();
        return <div className="space-y-0.5">{rendered}</div>;
    };
    return <section aria-label="Transfer review" className="min-w-0 space-y-2 text-sm">
        {!repeatedTitle && <h3 className="font-medium break-words">{title}</h3>}
        {renderLines(0, receiverIndex)}
        <div>
            <div className="text-xs text-muted-foreground">{receiverLabel}</div>
            <ReviewIdentity text={receiver} frame={frame} receiver />
        </div>
        {renderLines(receiverIndex + 1, amountIndex)}
        <div className="rounded-md border border-border/60 p-2 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xs font-medium">Reviewed amount</span>
                {worth && <span className="text-xs text-muted-foreground">Worth ~{worth}</span>}
            </div>
            <ResourceBreakdownPanel title="Reviewed amount" entries={entries} compact layout="strip" resourceIcons showEntryCount={false} />
        </div>
        {renderLines(amountIndex + 1, noteIndex)}
        <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs text-muted-foreground">Note</span>
            <MarkupRenderer content={note} embed={frame} />
        </div>
        {renderLines(noteIndex + 1, lines.length)}
    </section>;
}
