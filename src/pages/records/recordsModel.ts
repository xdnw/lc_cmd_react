import type { WebSession, WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { decodeTransactionNoteText, parseTransactionNote } from "@/lib/transactionNotes";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";

const fields = ["id", "type", "date", "sender_id", "sender_type", "receiver_id", "receiver_type", "banker", "note"];
const resourceNames = new Set<string>(COMMANDS.options.ResourceType.options);
export const resourceLabel = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).toLowerCase();

export function cellText(value: unknown): string {
    if (value == null) return "";
    if (value instanceof Uint8Array) return JSON.stringify(Array.from(value));
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
}

export function quantityText(key: string, value: unknown): string {
    if (typeof value !== "number" || !Number.isFinite(value)) return cellText(value) || "—";
    return formatResourceQuantity(key, value);
}

export type Party = { id: string; type: string; kind: string; label: string; name?: string; url?: string };
type Identity = Pick<WebSession, "nation" | "nation_name" | "alliance" | "alliance_name" | "guild" | "guild_name" | "guild_alliances" | "guild_alliances_names">;

function party(idValue: unknown, typeValue: unknown, context: Identity): Party {
    const id = cellText(idValue);
    const type = cellText(typeValue);
    const kind = ({ "0": "None", "1": "Nation", "2": "Alliance", "3": "Server", "4": "Tax bracket" } as Record<string, string>)[type] || `Type ${type || "unknown"}`;
    let name: string | undefined;
    if (type === "1" && id === String(context.nation)) name = context.nation_name;
    if (type === "2") {
        const idx = context.guild_alliances?.findIndex(a => String(a) === id) ?? -1;
        name = (idx >= 0 ? context.guild_alliances_names?.[idx] : undefined) || (id === String(context.alliance) ? context.alliance_name : undefined);
    }
    if (type === "3" && id === context.guild) name = context.guild_name;
    const url = /^[1-9]\d*$/.test(id) && (type === "1" || type === "2")
        ? `https://politicsandwar.com/${type === "1" ? "nation" : "alliance"}/id=${id}` : undefined;
    return { id, type, kind, name, label: name || (type === "0" && (!id || id === "0") ? "None" : `${kind} #${id || "—"}`), url };
}

function readNote(value: unknown) {
    const bytes = value instanceof Uint8Array ? Array.from(value)
        : Array.isArray(value) && value.every(b => typeof b === "number") ? value as number[] : undefined;
    const text = typeof value === "string" ? value : bytes ? decodeTransactionNoteText(bytes) : "";
    const encoded = bytes ? JSON.stringify(bytes) : "";
    const undecoded = !text && (bytes ? bytes.length > 0 && (bytes[0] & 1) !== 0 : value != null && typeof value !== "string");
    const tags = [...new Set(parseTransactionNote(text).badges.filter(tag => tag.rawKey.startsWith("#")).map(tag => tag.key))];
    return { text, encoded, undecoded, tags };
}

export type RecordRow = {
    key: string; raw: unknown[]; id: string; type: string; date: string;
    sender: Party; receiver: Party; banker: Party; note: ReturnType<typeof readNote>;
    resources: { key: string; value: unknown }[];
    extra: { name: string; value: unknown }[]; search: string;
};
export type RecordsModel = { headers: string[]; rows: RecordRow[]; resourceKeys: string[]; subjectNationId: string };

export function ledgerDate(date: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (!match) return date || "—";
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(match[2]) - 1];
    return month ? `${Number(match[3])} ${month} ${match[1]}` : date;
}

export function counterpart(row: RecordRow, subjectNationId: string) {
    const fromSelf = row.sender.type === "1" && row.sender.id === subjectNationId;
    const toSelf = row.receiver.type === "1" && row.receiver.id === subjectNationId;
    if (fromSelf && !toSelf) return { direction: "To", party: row.receiver } as const;
    if (toSelf && !fromSelf) return { direction: "From", party: row.sender } as const;
    return { direction: "Between", party: null } as const;
}

export function nonzeroResources(row: RecordRow) {
    return row.resources.filter(resource => resource.value != null && resource.value !== 0);
}

export function readRecords(table: WebTable, context: Identity, subjectNationId = String(context.nation ?? "")): RecordsModel {
    if (!Array.isArray(table.cells)) throw new Error("The server did not return a records table.");
    if (table.cells.length === 0) return { headers: [], rows: [], resourceKeys: [], subjectNationId };
    const [header, ...cells] = table.cells;
    if (!Array.isArray(header) || header.some(name => typeof name !== "string")) throw new Error("The records table has an invalid header.");
    const headers: string[] = header;
    const positions = new Map(headers.map((name, index) => [name.toLowerCase(), index]));
    if (positions.size !== headers.length || fields.some(field => !positions.has(field))) throw new Error("The server returned an unexpected records table layout.");
    const resourceKeys = headers.filter(name => resourceNames.has(name.toUpperCase())).map(name => name.toUpperCase());
    const occurrences = new Map<string, number>();
    const rows = cells.map((raw): RecordRow => {
        if (!Array.isArray(raw) || raw.length !== headers.length) throw new Error("The server returned an incomplete record.");
        const get = (key: string): unknown => raw[positions.get(key.toLowerCase())!];
        const id = cellText(get("id"));
        const type = cellText(get("type"));
        const date = cellText(get("date"));
        const sender = party(get("sender_id"), get("sender_type"), context);
        const receiver = party(get("receiver_id"), get("receiver_type"), context);
        const banker = party(get("banker"), 1, context);
        const note = readNote(get("note"));
        const resources = resourceKeys.map(key => ({ key, value: get(key) }));
        const extra = headers.filter(name => !fields.includes(name.toLowerCase()) && !resourceNames.has(name.toUpperCase()))
            .map(name => ({ name, value: get(name) }));
        const search = [id, type, date, ledgerDate(date), sender.label, sender.kind, sender.id, receiver.label, receiver.kind, receiver.id,
            banker.label, banker.id, note.text, note.encoded,
            ...resources.filter(r => r.value !== 0 && r.value != null).map(r => `${r.key} ${cellText(r.value)} ${quantityText(r.key, r.value)}`),
            ...extra.map(e => `${e.name} ${cellText(e.value)}`)].join(" ").toLowerCase();
        const signature = JSON.stringify(raw.map(cellText));
        const occurrence = occurrences.get(signature) ?? 0;
        occurrences.set(signature, occurrence + 1);
        return { key: signature + ":" + occurrence, raw, id, type, date, sender, receiver, banker, note, resources, extra, search };
    });
    return { headers, rows, resourceKeys, subjectNationId };
}

// Only resolve distinct unknown game parties from the returned records. Discord
// guild and tax IDs cannot be used as game selectors. Keep stale/deleted IDs usable.
export const PARTY_LOOKUP_COLUMNS = ["{getid}", "{getname}"];
export type PartyLookupRequest = { type: "1" | "2"; ids: string[]; args: { type: "DBNation" | "DBAlliance"; selection_str: string; columns: string[] } };

export function partyLookupRequests(model: RecordsModel): PartyLookupRequest[] {
    const groups = { "1": new Set<string>(), "2": new Set<string>() };
    for (const row of model.rows) for (const party of [row.sender, row.receiver]) {
        if (!party.name && (party.type === "1" || party.type === "2") && /^[1-9]\d*$/.test(party.id) && Number.isSafeInteger(Number(party.id))) {
            groups[party.type].add(party.id);
        }
    }
    return (["1", "2"] as const).flatMap(type => {
        const ids = Array.from(groups[type]).sort();
        // Bound selector length, not coverage. A query is a batch of distinct IDs,
        // regardless of how many records include one of these entities.
        const result: PartyLookupRequest[] = [];
        for (let offset = 0; offset < ids.length; offset += 200) {
            const batch = ids.slice(offset, offset + 200);
            result.push({ type, ids: batch, args: { type: type === "1" ? "DBNation" : "DBAlliance",
                selection_str: batch.map(id => type === "2" ? "AA:" + id : id).join(","), columns: PARTY_LOOKUP_COLUMNS } });
        }
        return result;
    });
}

export function resolvePartyNames(model: RecordsModel, results: { request: PartyLookupRequest; table?: WebTable }[]): RecordsModel {
    const names = new Map<string, string>();
    for (const { request, table } of results) {
        const expected = new Set(request.ids);
        for (const row of Array.isArray(table?.cells) ? table.cells.slice(1) : []) {
            if (!Array.isArray(row)) continue;
            const id = cellText(row[0]);
            const name = typeof row[1] === "string" ? row[1].trim() : "";
            if (expected.has(id) && name) names.set(request.type + ":" + id, name);
        }
    }
    if (!names.size) return model;
    const resolve = (party: Party) => {
        const name = party.name || names.get(party.type + ":" + party.id);
        return name ? { ...party, name, label: name } : party;
    };
    return { ...model, rows: model.rows.map(row => {
        const sender = resolve(row.sender), receiver = resolve(row.receiver), banker = resolve(row.banker);
        return { ...row, sender, receiver, banker, search: [row.search, sender.label, receiver.label, banker.label].join(" ").toLowerCase() };
    }) };
}

export type RecordFilters = { search: string; period: string; resource: string; type: string; note: string; direction: "" | "incoming" | "outgoing" };
export const defaultFilters: RecordFilters = { search: "", period: "", resource: "", type: "", note: "", direction: "" };

// Contextual links initialize the same general transactions viewer; the
// inspected nation is exact and distinct from the authenticated actor.
export function recordsRoute(params: URLSearchParams, actorNationId: number) {
    const subjects = params.getAll("nation");
    const raw = subjects[0];
    if (subjects.length > 1 || (raw !== undefined && (!/^[1-9]\d*$/.test(raw) || Number(raw) > 2147483647))) {
        return undefined;
    }
    const subjectNationId = raw ?? String(actorNationId);
    const note = (params.get("note") ?? "").replace(/^#/, "").trim().toLowerCase();
    const period = params.get("period") ?? "";
    const direction = params.get("direction");
    const filters: RecordFilters = {
        ...defaultFilters, note: note.length <= 64 && !/[\s=]/.test(note) ? note : "",
        period: ["7", "30", "90"].includes(period) ? period : "",
        direction: direction === "incoming" || direction === "outgoing" ? direction : "",
    };
    return { subjectNationId, filters };
}

export function filterRecords(rows: RecordRow[], filters: RecordFilters, now = Date.now(), subjectNationId = "") {
    const terms = filters.search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const cutoff = filters.period ? new Date(now - (Number(filters.period) - 1) * 86400000).toISOString().slice(0, 10) : "";
    const matches = rows.filter(row =>
        (!cutoff || (/^\d{4}-\d{2}-\d{2}/.test(row.date) && row.date.slice(0, 10) >= cutoff)) &&
        (!filters.type || row.type === filters.type) &&
        (!filters.note || row.note.tags.includes(filters.note)) &&
        (!filters.direction || counterpart(row, subjectNationId).direction === (filters.direction === "incoming" ? "From" : "To")) &&
        (!filters.resource || row.resources.some(r => r.key === filters.resource && r.value != null && Number(r.value) !== 0)) &&
        terms.every(term => row.search.includes(term))
    );
    return matches;
}

export function exportRows(model: RecordsModel, rows: RecordRow[]): string[][] {
    if (!model.headers.length) return [];
    const noteIndex = model.headers.findIndex(name => name.toLowerCase() === "note");
    return [[...model.headers, "note_bytes"], ...rows.map(row => [
        ...row.raw.map((value, i) => i === noteIndex ? row.note.text || (row.note.undecoded && !row.note.encoded ? cellText(value) : "") : cellText(value)),
        row.note.encoded,
    ])];
}

