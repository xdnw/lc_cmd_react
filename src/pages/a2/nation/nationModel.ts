import type { WebTable } from "@/lib/apitypes";
import { placeholderColumns } from "@/lib/placeholders";
import { nationUrl } from "../nations/rosterModel";

// All values are public DBNation fields. No city/history/private-account joins.
export const NATION_COLUMNS = placeholderColumns("DBNation", [
    "getnation_id", "getnation", "getleader", "getalliance_id", "getalliancename",
    "getposition", "getcities", "getactive_m", "getvm_turns", "getscore",
    "isbeige", "getoff", "getmaxoff", "getdef", "getmaxdef",
    "getsoldiers", "gettanks", "getaircraft", "getships",
]);

export function parseNationId(value: string | undefined | null): number | null {
    const match = /^(?:nation:|(?:https:\/\/politicsandwar\.com\/)?nation\/id=)?([0-9]+)\/?$/i.exec(value?.trim() ?? "");
    const id = Number(match?.[1]);
    return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

export function nationPath(id: number) {
    return `/nation/${id}`;
}

export function nationTableArgs(id: number) {
    return { type: "DBNation", selection_str: nationUrl(id), columns: NATION_COLUMNS };
}

const positiveId = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2147483647;
const nonnegative = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const count = (value: unknown): number | null =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
const name = (value: unknown): string | null =>
    typeof value === "string" && value.trim() ? value.trim() : null;

export function decodeNation(table: WebTable | undefined | null, expectedId: number) {
    if (!table || !Array.isArray(table.cells) || !Array.isArray(table.cells[0])
        || table.cells[0].length !== NATION_COLUMNS.length
        || !NATION_COLUMNS.every((column, index) => table.cells[0][index] === column)) {
        throw new Error("Could not read nation information.");
    }
    if (table.cells.length === 1) {
        if (table.errors?.length) throw new Error("Could not read nation information.");
        return null;
    }
    const row: unknown[] = table.cells[1];
    if (table.cells.length !== 2 || !Array.isArray(row) || row.length !== NATION_COLUMNS.length
        || row[0] !== expectedId || !positiveId(row[0]) || !name(row[1])) {
        throw new Error("Could not identify the requested nation.");
    }
    const allianceId = row[3] === 0 || positiveId(row[3]) ? row[3] : null;
    const rank = count(row[5]);
    return {
        id: row[0], name: name(row[1])!, leader: name(row[2]),
        allianceId, alliance: allianceId === 0 ? null : name(row[4]),
        rank: allianceId === 0 ? 0 : rank !== null && rank <= 5 ? rank : null,
        cities: count(row[6]), activityMinutes: count(row[7]), vacationTurns: count(row[8]),
        score: nonnegative(row[9]), beige: typeof row[10] === "boolean" ? row[10] : null,
        offensiveWars: count(row[11]), offensiveCap: count(row[12]),
        defensiveWars: count(row[13]), defensiveCap: count(row[14]),
        soldiers: count(row[15]), tanks: count(row[16]), aircraft: count(row[17]), ships: count(row[18]),
        partial: Boolean(table.errors?.length),
    };
}
export type NationSummary = NonNullable<ReturnType<typeof decodeNation>>;
