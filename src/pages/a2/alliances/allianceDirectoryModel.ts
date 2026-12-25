import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import { placeholderColumns } from "@/lib/placeholders";
import { rosterHref } from "../nations/rosterModel";

// One small projection of the real alliance population. In particular, do not
// request getRank per alliance: an uncached rank computes global rankings.
export const ALLIANCE_DIRECTORY_COLUMNS = placeholderColumns("DBAlliance", [
    "getid", "getname", "getacronym", "getscore", "getcities", "countmembers",
]);

export const ALLIANCE_DIRECTORY_QUERY = {
    type: "DBAlliance",
    selection_str: "*",
    columns: ALLIANCE_DIRECTORY_COLUMNS,
};

const numberOrNull = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** Identity and default-value normalization for any directory projection.
 * Hidden identity dependencies are addressed by expression, never visual order. */
export function projectAllianceRows(source: JSONValue[][], expressions: readonly string[]) {
    const [idIndex, nameIndex, acronymIndex, scoreIndex, citiesIndex, membersIndex] =
        ALLIANCE_DIRECTORY_COLUMNS.map(key => expressions.indexOf(key));
    const rows: JSONValue[][] = [];
    const ids = new Set<number>();
    let omitted = 0;
    for (const row of source) {
        if (!Array.isArray(row) || row.length !== expressions.length) { omitted++; continue; }
        const id = row[idIndex], name = row[nameIndex];
        if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || ids.has(id) ||
            typeof name !== "string" || !name.trim()) { omitted++; continue; }
        ids.add(id);
        rows.push(row.map((value,index) => index === acronymIndex ? typeof value === "string" && value.trim() ? value : null
            : [scoreIndex,citiesIndex,membersIndex].includes(index) ? numberOrNull(value) : value));
    }
    return { rows, omitted };
}
export function decodeAllianceDirectory(table: WebTable | null | undefined) {
    const columns = ALLIANCE_DIRECTORY_COLUMNS;
    const header = table?.cells?.[0];
    if (!Array.isArray(header) || header.length !== columns.length ||
        !columns.every((column, index) => header[index] === column)) {
        throw new Error("Unexpected alliance table");
    }
    return {...projectAllianceRows(table!.cells.slice(1) as JSONValue[][], columns), errors: table!.errors ?? []};
}

export const alliancePath = (id: number) => `/alliance/${id}`;
export const allianceMemberPath = (id: number) => rosterHref(`AA:${id},#position>1,#vm_turns=0`);
export const allianceSearchText = (id: number, name: string, acronym: JSONValue) =>
    `${name} ${acronym ?? ""} ${id} AA:${id} https://politicsandwar.com/alliance/id=${id}`;
