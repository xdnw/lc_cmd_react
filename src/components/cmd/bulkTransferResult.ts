import { balanceResourceKeys } from "@/pages/balance/withdrawal";
import { formatResourceMapText } from "@/components/ui/resourceMap";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import type { DiscordEmbed, Embed } from "@/components/ui/markupRenderPlan";

export type BulkTransferResultRow = {
    id: number;
    kind: "nation" | "alliance";
    requested: string;
    vector: number[];
    rawAmount: string;
    status: string;
    response: string;
    detail?: string;
};

export const transferKey = (row: Pick<BulkTransferResultRow, "kind" | "id">) => `${row.kind}:${row.id}`;
const recipientPattern = /^https:\/\/(?:test\.)?politicsandwar\.com\/(nation|alliance)\/id=(\d+)$/;
const knownFailures = new Set(["BLOCKADE", "MULTI", "INSUFFICIENT_FUNDS", "INVALID_DESTINATION", "VACATION_MODE",
    "NOTHING_WITHDRAWN", "INVALID_API_KEY", "ALLIANCE_ACCESS", "APPLICANT", "INACTIVE", "BEIGE", "GRAY",
    "NOT_MEMBER", "INVALID_NOTE", "INVALID_TOKEN", "GRANT_REQUIREMENT", "AUTHORIZATION", "CONFIRMATION"]);
export type TransferOutcome = "sent" | "held" | "unconfirmed" | "failed";
export function transferOutcome(status: string): TransferOutcome {
    return status === "SUCCESS" ? "sent" : status === "ESCROWED" ? "held" : knownFailures.has(status) ? "failed" : "unconfirmed";
}
export const outcomeLabels: Record<TransferOutcome, string> = { sent: "Sent", held: "Held", unconfirmed: "Unconfirmed", failed: "Not sent" };
export function transferStatusLabel(status: string) {
    return status === "SUCCESS" ? "Sent" : status === "ESCROWED" ? "Held (escrow)" :
        status === "SENT_TO_ALLIANCE_BANK" ? "Incomplete route" : status === "OTHER" ? "Unconfirmed" :
        status.toLowerCase().replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
}

const unquote = (text: string) => text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;

// BankCommands writes headerless TSV plus a secondary, sometimes multiline
// failure detail record with its status joined to the recipient-kind flag.
export function parseBulkTransferReceipt(file: string) {
    const rows: BulkTransferResultRow[] = [];
    const byKey = new Map<string, BulkTransferResultRow>();
    const unmatched: string[] = [];
    const issues: { kind: BulkTransferResultRow["kind"]; id: number; status: string; response: string }[] = [];
    const lines = file.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const [url, flag, amount, status, ...rest] = line.split("\t");
        const recipient = recipientPattern.exec(url);
        const id = Number(recipient?.[2]);
        if (!recipient || !Number.isSafeInteger(id) || id <= 0) { unmatched.push(line); continue; }
        const kind = recipient[1] as BulkTransferResultRow["kind"];
        const key = transferKey({ kind, id });
        const expected = String(kind === "alliance");
        const secondary = /^(true|false)([A-Z][A-Z_0-9]+)$/.exec(flag ?? "");
        if (secondary && secondary[1] === expected) {
            let raw = line;
            let detail = line.slice(url.length + flag.length + 2);
            while (detail.startsWith('"') && !detail.endsWith('"') && i + 1 < lines.length && !recipientPattern.test(lines[i + 1].split("\t")[0])) {
                raw += "\n" + lines[++i]; detail += "\n" + lines[i];
            }
            const row = byKey.get(key);
            if (detail.startsWith('"') && detail.endsWith('"')) {
                if (row && row.status === secondary[2] && !row.detail) row.detail = unquote(detail);
                else if (!row || row.status !== secondary[2]) issues.push({ kind, id, status: secondary[2], response: unquote(detail) });
                else unmatched.push(raw);
            } else unmatched.push(raw);
            continue;
        }
        const vector = /^\{\s*(.*?)\s*\}$/.exec(amount ?? "")?.[1].split(",").map(value => value.trim() === "" ? NaN : Number(value));
        if (flag !== expected || !/^[A-Z][A-Z_0-9]+$/.test(status ?? "") || !rest.length || byKey.has(key) ||
            !vector || vector.length !== balanceResourceKeys.length || vector.some(value => !Number.isFinite(value))) {
            unmatched.push(line); continue;
        }
        const requested = vector.flatMap((value, index) => value === 0 ? [] : [
            balanceResourceKeys[index] === "MONEY" ? formatResourceQuantity("MONEY", value) : `${formatResourceQuantity(balanceResourceKeys[index], value)} ${balanceResourceKeys[index].toLowerCase()}`,
        ]).join(" · ") || "0";
        const row = { id, kind, requested, vector, rawAmount: amount, status, response: unquote(rest.join("\t")) };
        rows.push(row); byKey.set(key, row);
    }
    return { rows, issues, unmatched };
}

export function readBulkTransferResults(file: string): BulkTransferResultRow[] {
    return parseBulkTransferReceipt(file).rows;
}

export type TransferRecipientDetail = { name: string; note: string; response: string };

// Accept only the complete, source-shaped, noninteractive per-recipient embed.
// The leading recipient link (not its affiliate link or title) supplies identity.
function recipientEmbed(embed: Embed, rows: Map<string, BulkTransferResultRow>) {
    if (Object.keys(embed).some(key => !["title", "description", "color"].includes(key))) return;
    const description = embed.description ?? "";
    const match = /^\*\*Status:\*\* `([A-Z][A-Z_0-9]+)`\r?\n\*\*To:\*\* \[([^\]\r\n]+)\]\(<?(https:\/\/(?:test\.)?politicsandwar\.com\/(?:nation|alliance)\/id=\d+)>?\)(?: \| (?:\[[^\]\r\n]+\]\(<?https:\/\/(?:test\.)?politicsandwar\.com\/alliance\/id=\d+>?\)(?: \(applicant\))?|AA:0))?\r?\n\*\*(?:Requested amount|Amount):\*\* `[^`\r\n]+`\r?\n - worth: `[^`\r\n]+`\r?\n\*\*Note:\*\* `([^`\r\n]*)`\r?\n?(?:\*\*Response:\*\*\s*([\s\S]*))?$/.exec(description);
    if (!match) return;
    const [, status, name, url, note, response = ""] = match;
    const recipient = recipientPattern.exec(url)!;
    const key = `${recipient[1]}:${Number(recipient[2])}`;
    const row = rows.get(key);
    if (!row || row.status !== status || !["SUCCESS", "ESCROWED", "SENT_TO_ALLIANCE_BANK"].includes(status)) return;
    if (!/^(Successfully (?:transferred|escrowed)|Incomplete routed transfer) to (?:nation|aa|alliance):/i.test(embed.title)) return;
    return { key, detail: { name, note, response } };
}

export function matchedTransferFrames<T extends DiscordEmbed>(file: string, frames: readonly T[]) {
    const rows = new Map(readBulkTransferResults(file).map(row => [transferKey(row), row]));
    const details = new Map<string, TransferRecipientDetail>();
    const matched: T[] = [];
    for (const frame of frames) {
        if (Object.keys(frame).some(key => !["id", "timestamp", "content", "embeds", "embed", "success"].includes(key)) ||
            frame.content?.trim() || (frame as { success?: boolean }).success === false) continue;
        const embeds = [...(frame.embeds ?? []), ...(frame.embed ? [frame.embed] : [])];
        if (embeds.length !== 1) continue;
        const entry = recipientEmbed(embeds[0], rows);
        if (!entry || details.has(entry.key)) continue;
        details.set(entry.key, entry.detail);
        matched.push(frame);
    }
    return { matched, details };
}

// A requested vector has a meaningful scalar order only if every nonzero
// amount in the receipt belongs to the same resource. Zero is comparable too.
export function comparableTransferResource(rows: readonly BulkTransferResultRow[]): number | undefined {
    let resource: number | undefined;
    for (const row of rows) for (let index = 0; index < row.vector.length; index++) {
        if (row.vector[index] === 0) continue;
        if (resource !== undefined && resource !== index) return undefined;
        resource = index;
    }
    return resource;
}

export function readTransferAggregate(content: string) {
    const match = /(?:^|\r?\n)Done!\r?\nTotal sent: `(\{[^\r\n`]*\})` worth: (~\$-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?=\s*(?:\r?\n|$))/.exec(content);
    if (!match) return undefined;
    const [, amount, worth] = match;
    if (formatResourceMapText(amount) === "—" ||
        [...amount.matchAll(/(?:\{|,)\s*([A-Za-z]+)\s*=/g)].some(([, key]) => !balanceResourceKeys.some(resource => resource.toLowerCase() === key.toLowerCase()))) return undefined;
    return { amount, worth };
}

// Only collapse the redundant source summary when every reported failure
// matches the receipt and there is no unmatched attachment output.
export function redundantTransferSummary(content: string, file: string): boolean {
    const { rows, issues, unmatched } = parseBulkTransferReceipt(file);
    if (!rows.length || unmatched.length || !readTransferAggregate(content)) return false;
    const match = /^(?:Summary: `\{([^}]*)\}`\r?\n)?Done!\r?\nTotal sent: `\{[^\r\n`]*\}` worth: ~\$[^\r\n]+\s*$/.exec(content);
    if (!match) return false;
    const counts = new Map<string, number>();
    for (const row of rows) if (!["SUCCESS", "ESCROWED", "SENT_TO_ALLIANCE_BANK"].includes(row.status)) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    for (const issue of issues) counts.set(issue.status, (counts.get(issue.status) ?? 0) + 1);
    const reported = new Map<string, number>();
    if (match[1]) for (const item of match[1].split(",")) {
        const pair = /^\s*([A-Z][A-Z_0-9]+)=(\d+)\s*$/.exec(item);
        if (!pair || reported.has(pair[1])) return false;
        reported.set(pair[1], Number(pair[2]));
    }
    return counts.size === reported.size && [...counts].every(([status, count]) => reported.get(status) === count);
}

// The source sums requested vectors of accounting-success rows, including holds
// and incomplete routes. Never show those vectors as confirmed delivery.
export function bulkTransferSummary(content: string, file: string): string {
    if (!/(^|\n)Done!\r?\nTotal sent: /.test(content) ||
        !readBulkTransferResults(file).length) return content;
    return content.replace(/(^|\n)(Done!\r?\n)Total sent: /, "$1$2Total requested (processed transfers): ");
}
