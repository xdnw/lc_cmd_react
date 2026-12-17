import type { JSONValue } from "@/lib/internaltypes";
import { COMMANDS } from "@/lib/commands";
import type { RendererType } from "@/components/ui/renderers";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { getConfigColumnDisplayText, renderConfigColumnValue } from "@/pages/custom_table/legacyRendererNormalization";
import { CM } from "@/utils/Command";
import type { ReactNode } from "react";
import { isOpenEndedTurn } from "./conflictsPageRules";

export type ConflictRow = {
    id: number;
    name: string;
    category: string;
    c1Name: string;
    c2Name: string;
    status: string;
    wiki: string;
    start: number;
    end: number;
    casusBelli: string;
    raw: JSONValue[];
};

type ConflictDataKey = Exclude<keyof ConflictRow, "raw">;
type ConflictPlaceholderCommand = keyof typeof COMMANDS.placeholders["Conflict"]["commands"];

type ConflictColumnSchemaEntry = {
    key: ConflictDataKey;
    placeholder: {
        cmd: ConflictPlaceholderCommand;
        alias: string;
        args?: Record<string, string>;
    };
    renderer?: "turn_to_date";
};

const CONFLICT_COLUMN_SCHEMA = [
    { key: "id", placeholder: { cmd: "getid", alias: "ID" } },
    { key: "name", placeholder: { cmd: "getname", alias: "Name" } },
    { key: "c1Name", placeholder: { cmd: "getcoalitionname", args: { side: "true" }, alias: "Side 1" } },
    { key: "c2Name", placeholder: { cmd: "getcoalitionname", args: { side: "false" }, alias: "Side 2" } },
    { key: "start", placeholder: { cmd: "getstartturn", alias: "Start" }, renderer: "turn_to_date" },
    { key: "end", placeholder: { cmd: "getendturn", alias: "End" }, renderer: "turn_to_date" },
    { key: "category", placeholder: { cmd: "getcategory", alias: "Category" } },
    { key: "status", placeholder: { cmd: "getstatusdesc", alias: "Status" } },
    { key: "wiki", placeholder: { cmd: "getwiki", alias: "Wiki" } },
    { key: "casusBelli", placeholder: { cmd: "getcasusbelli", alias: "Casus belli" } },
] as const satisfies readonly ConflictColumnSchemaEntry[];

export type ConflictColumnKey = (typeof CONFLICT_COLUMN_SCHEMA)[number]["key"];

export const conflictPlaceholderColumns = CONFLICT_COLUMN_SCHEMA.reduce(
    (builder, column) => {
        const args = "args" in column.placeholder ? column.placeholder.args : undefined;
        const placeholder = args
            ? `{${column.placeholder.cmd}(${Object.entries(args).map(([key, value]) => `${key}: ${value}`).join(" ")})}`
            : `{${column.placeholder.cmd}}`;
        return builder.addRaw(placeholder, column.placeholder.alias);
    },
    CM.placeholders("Conflict").aliased(),
);

export const featuredConflictTableArgs = {
    type: "Conflict",
    selection_str: "*",
    columns: conflictPlaceholderColumns.array(),
} as const;

// "My alliance" depends on recorded participation, not creator or permission.
// Only fetch this two-column projection when the user chooses the filter.
export function featuredMembershipTableArgs(allianceId: number) {
    return { type: "Conflict", selection_str: "*", columns: ["{getid}", `{isparticipant(alliance: ${allianceId})}`] };
}

const conflictColumnEntries: Array<ConflictColumnSchemaEntry & { index: number }> = CONFLICT_COLUMN_SCHEMA.map((column, index) => ({
    ...column,
    index,
}));

const conflictColumnEntryByKey = Object.fromEntries(
    conflictColumnEntries.map((column) => [column.key, column]),
) as Record<ConflictColumnKey, (typeof conflictColumnEntries)[number]>;

export const conflictColumnRenderers = Object.fromEntries(
    conflictColumnEntries
        .filter((column): column is ConflictColumnSchemaEntry & { index: number; renderer: "turn_to_date" } =>
            typeof column.renderer === "string",
        )
        .map((column) => [column.placeholder.cmd, column.renderer]),
) as Record<string, RendererType>;

function getConflictColumnIndex(key: ConflictColumnKey): number {
    return conflictColumnEntryByKey[key].index;
}

export function toConflictId(value: JSONValue): number | null {
    const id = Number(value);
    return Number.isFinite(id) ? id : null;
}

export function getConflictRawValue(row: JSONValue[], key: ConflictColumnKey): JSONValue {
    return row[getConflictColumnIndex(key)];
}

export function createConflictRow(raw: JSONValue[]): ConflictRow {
    const id = Number(getConflictRawValue(raw, "id"));

    return {
        id: Number.isFinite(id) ? id : -1,
        name: String(getConflictRawValue(raw, "name") ?? getConflictRawValue(raw, "id") ?? "Conflict"),
        category: String(getConflictRawValue(raw, "category") ?? ""),
        c1Name: String(getConflictRawValue(raw, "c1Name") ?? ""),
        c2Name: String(getConflictRawValue(raw, "c2Name") ?? ""),
        status: String(getConflictRawValue(raw, "status") ?? ""),
        wiki: String(getConflictRawValue(raw, "wiki") ?? ""),
        start: Number(getConflictRawValue(raw, "start") ?? 0),
        end: Number(getConflictRawValue(raw, "end") ?? 0),
        casusBelli: String(getConflictRawValue(raw, "casusBelli") ?? ""),
        raw,
    };
}

export function isConflictRow(value: JSONValue): value is ConflictRow {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const raw = (value as { raw?: JSONValue }).raw;
    const id = (value as { id?: JSONValue }).id;
    return Array.isArray(raw) && Number.isFinite(Number(id));
}

function getColumnByKey(key: ConflictColumnKey, columnsInfo?: ConfigColumns[]): ConfigColumns | undefined {
    return columnsInfo?.find((value) => value.index === getConflictColumnIndex(key));
}

export function renderConflictCell(row: ConflictRow, key: ConflictColumnKey, columnsInfo?: ConfigColumns[]): ReactNode {
    const idx = getConflictColumnIndex(key);
    const rawValue = row.raw[idx];
    const column = getColumnByKey(key, columnsInfo);

    if (column) {
        return renderConfigColumnValue(rawValue, {
            row: row.raw,
            rowIdx: 0,
            column,
            rowId: row.id,
            columnKey: column.columnId ?? column.key ?? `column:${column.index}`,
        });
    }

    return String(rawValue);
}

export function toPlainString(value: ReactNode): string | null {
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
    return null;
}

export function resolveConflictEnumLabel(
    row: ConflictRow,
    key: ConflictColumnKey,
    columnsInfo?: ConfigColumns[],
): string | null {
    const column = getColumnByKey(key, columnsInfo);
    if (!column) {
        return null;
    }

    const display = getConfigColumnDisplayText(getConflictRawValue(row.raw, key), {
        row: row.raw,
        rowIdx: 0,
        rowId: row.id,
        column,
        columnKey: column.columnId ?? column.key ?? `column:${column.index}`,
    }).trim();

    return display ? display : null;
}

export function turnToTimestampPrefill(turn: number): string {
    if (isOpenEndedTurn(turn)) return "-1";
    if (!Number.isFinite(turn)) return "";
    const turnsPerDay = process.env.TEST ? 24 : 12;
    const timeMillis = (turn / turnsPerDay) * 24 * 60 * 60 * 1000;
    if (!Number.isFinite(timeMillis)) return "";
    return `timestamp:${Math.floor(timeMillis)}`;
}
