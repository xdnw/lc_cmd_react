import { ArrowRight } from "lucide-react";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { createTableCellModel, type TableCellModel } from "@/pages/custom_table/grid/types";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { JSONValue } from "@/lib/internaltypes";
import { cellText, counterpart, ledgerDate, quantityText, resourceLabel, type Party, type RecordRow } from "./recordsModel";

const partyRendererKey = "record-party";
const partyIdentity = (party: Party) => [party.type, party.id, party.kind, party.label] satisfies JSONValue[];
const partyText = (party: Party) => party.name ? `${party.name} (${party.kind} #${party.id})` : party.label;

function PartyCell({ parties }: { parties: JSONValue[] }) {
    return <div className="flex min-w-0 items-center gap-1">
        {parties.map((value, i) => {
            if (!Array.isArray(value)) return null;
            const [type, id, kind, label] = value.map(cellText);
            return <div key={i} className="flex min-w-0 items-center gap-1">
                {i > 0 && <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
                {type === "1" || type === "2"
                    ? <GridEntityIdentity kind={type === "1" ? "nation" : "alliance"} id={Number(id)} name={label} gameLinkLabel={`${label} (${kind} #${id})`} />
                    : <span className="truncate" title={`${kind} #${id}: ${label}`}>{label}</span>}
            </div>;
        })}
    </div>;
}

function partyCell(parties: Party[]): TableCellModel {
    const exact = parties.map(partyText).join(" → ");
    return createTableCellModel({
        view: { kind: "custom", rendererKey: partyRendererKey, props: { parties: parties.map(partyIdentity) } },
        sortValue: parties.map(p => p.label).join(" → "),
        filterText: exact, inspectText: exact, exportText: exact,
    });
}

function dateCell(date: string): TableCellModel {
    // Locutus emits UTC without a timezone suffix. Never interpret it as local time.
    const parsed = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date) ? Date.parse(date.replace(" ", "T") + "Z") : NaN;
    const millis = Number.isFinite(parsed) ? parsed : null;
    const day = ledgerDate(date);
    const narrowText = millis == null ? undefined : date.slice(0, 4) === String(new Date().getUTCFullYear())
        ? `${day.slice(0, -5)} ${date.slice(11, 16)}` : `${day.slice(0, -5)} ’${date.slice(2, 4)}`;
    return createTableCellModel({
        view: { kind: "date", value: millis, text: millis == null ? date || "—" : `${day} ${date.slice(11, 16)}`, narrowText },
        sortValue: millis, exportText: date, copyText: date, inspectText: date, filterText: date + " " + ledgerDate(date),
    });
}

const compactQuantity = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 4 });

export function recordResourceCell(key: string, value: unknown): TableCellModel {
    const numeric = typeof value === "number" && Number.isFinite(value);
    const exact = cellText(value);
    const text = numeric ? quantityText(key, value) : exact;
    const narrowText = numeric && Math.abs(value) >= 1000 && text.length > 9
        ? (value < 0 ? "-" : "") + (key === "MONEY" ? "$" : "") + compactQuantity.format(Math.abs(value)) : undefined;
    return createTableCellModel({
        view: numeric ? { kind: key === "MONEY" ? "money" : "number", value, text, narrowText, tone: value === 0 ? "muted" : "default" }
            : value == null ? { kind: "empty" } : { kind: "text", text: exact || "—", tone: "muted" },
        sortValue: numeric ? value : null,
        align: "end", exportText: exact, copyText: exact, inspectText: numeric ? quantityText(key, value) : exact,
    });
}

const identityRenderers: ConfigColumns["customCellRenderers"] = {
    [partyRendererKey]: ({ parties }) => <PartyCell parties={Array.isArray(parties) ? parties : []} />,
};

export const getRecordGridId = (row: JSONValue[]) => String(row[0]);

// The provider's raw row carries the stable occurrence key, and all cell
// projections are derived from the same immutable RecordRow. No record discovery,
// re-decoding, lookup or deduplication occurs while rendering/sorting cells.
export function recordGridColumns(resourceKeys: string[], subjectNationId: string, byId: ReadonlyMap<string, RecordRow>): ConfigColumns[] {
    const columns: ConfigColumns[] = [];
    function add(id: string, title: string, width: number, project: (row: RecordRow) => TableCellModel, props: Partial<ConfigColumns> = {}) {
        columns.push({
            columnId: id, title, index: columns.length + 1, width, sortable: true, draggable: true,
            cell: (_value, { row }) => {
                const record = byId.get(getRecordGridId(row));
                return record ? project(record) : createTableCellModel({ view: { kind: "empty" } });
            }, ...props,
        });
    }
    const identity = { customCellRenderers: identityRenderers };
    add("party", "Party", 178, row => {
        const relative = counterpart(row, subjectNationId);
        return partyCell(relative.party ? [relative.party] : [row.sender, row.receiver]);
    }, { ...identity, pinIdentity: true, narrowWidth: 104 });
    add("direction", "Direction", 74, row => {
        const { direction } = counterpart(row, subjectNationId);
        const label = direction === "From" ? "↙ From" : direction === "To" ? "↗ To" : "Between";
        return createTableCellModel({
            view: { kind: "text", text: label, narrowText: direction === "Between" ? "↔" : direction },
            sortValue: direction, exportText: direction, filterText: direction, inspectText: label, copyText: label,
        });
    }, { narrowWidth: 40, narrowTitle: "Dir." });
    add("date", "Date (UTC)", 154, row => dateCell(row.date), { narrowWidth: 80, narrowTitle: "UTC" });
    add("type", "Type", 80, row => {
        const label = row.type === "INTERNAL" ? "Internal" : row.type === "BANK" ? "Bank" : row.type === "TAX" ? "Tax" : row.type;
        return createTableCellModel({ view: { kind: "text", text: label }, exportText: row.type, copyText: label, inspectText: label });
    });
    add("note", "Note", 210, row => createTableCellModel({
        view: { kind: "text", text: row.note.text || (row.note.undecoded ? "Unavailable" : "—"), tone: row.note.text ? "default" : "muted" },
        exportText: row.note.text, filterText: row.note.text + " " + row.note.encoded,
    }), { narrowWidth: 160 });
    for (const [offset, key] of resourceKeys.entries()) {
        add(`resource:${key}`, resourceLabel(key), key === "MONEY" ? 124 : 100,
            row => recordResourceCell(key, row.resources[offset]?.value), { type: "number", align: "end", narrowWidth: 82 });
    }
    add("sender", "Sender", 178, row => partyCell([row.sender]), identity);
    add("receiver", "Receiver", 178, row => partyCell([row.receiver]), identity);
    add("banker", "Banker", 150, row => partyCell([row.banker]), identity);
    add("id", "Record ID", 105, row => createTableCellModel({ view: { kind: "text", text: row.id, monospace: true }, exportText: row.id }));
    return columns;
}

export function defaultRecordGridColumns(columns: ConfigColumns[]): ConfigColumns[] {
    const ids = ["party", "direction", "date", "resource:MONEY", "type", "resource:STEEL", "resource:FOOD", "note"];
    return ids.flatMap(id => columns.filter(column => column.columnId === id));
}

export function projectRecordGridRows(rows: RecordRow[]): JSONValue[][] {
    return rows.map(row => [row.key]);
}
