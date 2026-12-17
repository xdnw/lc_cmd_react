import { placeholderColumns } from "@/lib/placeholders";
import { getQueryString } from "@/pages/custom_table/tableCore";
import { rosterHref } from "../nations/rosterModel";

const nationColumns = new Map(placeholderColumns("DBNation", ["getnation", "getleader", "getposition", "getcities", "getactive_m", "getscore"])
    .map((key, i) => [key, ["Nation", "Leader", "Position", "Cities", "Last active (minutes)", "Score"][i]]));

// Prefer the ordinary anonymous roster only when its existing selector parser
// admits the exact population. The expert table remains the fallback.
export function alliancePopulationHref(allianceId: number, filter: string): string {
    const selector = `AA:${allianceId},${filter}`;
    return rosterHref(selector) ?? "/view_table?" + encodeURIComponent(getQueryString({
        type: "DBNation",
        sel: selector,
        columns: nationColumns,
        sort: { idx: 0, dir: "asc" },
    }));
}
