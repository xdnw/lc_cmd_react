import { dbNationTab } from "@/lib/layouts/tabs/dbNation";
import { DBNATION_MMR_CAPS } from "@/lib/layouts/tabs/dbNationReadiness";
import { formatSi } from "@/utils/StringUtil";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import { ROSTER_FIELDS } from "./rosterModel";

export const readinessCaps = new Map([
    ["{getsoldiers}", DBNATION_MMR_CAPS.SOLDIER],
    ["{gettanks}", DBNATION_MMR_CAPS.TANK],
    ["{getaircraft}", DBNATION_MMR_CAPS.AIRCRAFT],
    ["{getships}", DBNATION_MMR_CAPS.SHIP],
    ["{getspies}", "{getspycap}"],
]);
const capColumns = new Set(readinessCaps.values());

export function readinessMeasures(showAffiliation: boolean, includeStandaloneCaps = false): TableColumnCustomizationItem[] {
    return dbNationTab.columns.MMR.value.flatMap(entry => {
        if (!Array.isArray(entry)) return [];
        let [key] = entry;
        const title = entry[1];
        if (!includeStandaloneCaps && capColumns.has(key)) return [];
        if (key === "{lastactivems}") key = ROSTER_FIELDS.activity;
        if (key === "{getmarkdownurl}") key = ROSTER_FIELDS.nation;
        if (key === "{getallianceurlmarkup}") {
            if (!showAffiliation) return [];
            key = ROSTER_FIELDS.alliance;
        }
        return [{ id: `placeholder:${key}`, source: "placeholder" as const, value: key, title, rawTitle: null,
            valueEditable: key !== ROSTER_FIELDS.nation, titleEditable: true, removable: key !== ROSTER_FIELDS.nation }];
    });
}

// Presentation of the canonical military measures in the shared roster.
export function readinessColumn(config: ConfigColumns, item: TableColumnCustomizationItem, mmrPreset: boolean,
    indexByExpression: ReadonlyMap<string, number>, visibleKeys: ReadonlySet<string>): ConfigColumns {
    const key = item.value!;
    const capKey = mmrPreset ? readinessCaps.get(key) : undefined;
    const capIndex = capKey ? indexByExpression.get(capKey) : undefined;
    const paired = capIndex !== undefined && !!capKey && !visibleKeys.has(capKey);
    if (paired) {
        config = { ...config, type: "number", width: key === "{getspies}" ? 90 : 106, align: "end",
            cell: (value, { row }) => {
                const count = typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
                const rawCap = row[capIndex];
                const cap = typeof rawCap === "number" && Number.isFinite(rawCap) && rawCap >= 0 ? rawCap : null;
                const text = `${count === null ? "—" : formatSi(count)} / ${cap === null ? "—" : formatSi(cap)}`;
                const exact = `${count?.toLocaleString() ?? "—"} / ${cap?.toLocaleString() ?? "—"}`;
                return { view: count === null ? { kind: "text", text } : { kind: "number", value: count, text }, sortValue: count,
                    exportText: `${count ?? ""} / ${cap ?? ""}`, inspectText: `${item.title}: ${exact} (current / capacity)`,
                    filterText: `${text} ${exact}`, align: "end" };
            } };
    } else if (key === "{getspies}" || /^\{dayssincelast(?:spy|soldier|tank|aircraft|ship)buy\}$/.test(key) || capColumns.has(key)) {
            config = { ...config, type: "number", align: "end", cell: value => {
                if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" };
                const text = value.toLocaleString();
                return { view: { kind: "number", value, text }, sortValue: value, exportText: String(value), inspectText: text, align: "end" };
            } };
    }
    if (mmrPreset) {
        if (key === "{getmmrbuildingdecimal}" || key === "{getmmrunitdecimal}") config = { ...config, width: 120, narrowWidth: key === "{getmmrbuildingdecimal}" ? 84 : 88, narrowTitle: !item.rawTitle?.trim() && key === "{getmmrbuildingdecimal}" ? "Build MMR" : undefined, cell: value => {
            if (typeof value !== "string" || !value) return { view: { kind: "empty" }, sortValue: null, exportText: "" };
            return { view: { kind: "text", text: value }, sortValue: value, exportText: value,
                inspectText: `${item.title} (Barracks / Factories / Hangars / Drydocks): ${value}` };
        } };
        if (key === ROSTER_FIELDS.nation) config = { ...config, width: 160, narrowWidth: 140 };
    }
    return { ...config, narrowTitle: item.rawTitle?.trim() ? undefined : config.narrowTitle, key, source: "placeholder" as const, columnId: `placeholder:${key}`,
        title: item.rawTitle?.trim() || (paired ? `${key === "{getspies}" ? "Spies" : item.title} / cap` : item.title), pinIdentity: key === ROSTER_FIELDS.nation };
}
