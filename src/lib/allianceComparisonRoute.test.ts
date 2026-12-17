import { describe, expect, it } from "vitest";
import { ALLIANCE_COMPARISONS, ALLIANCE_PERIOD_PRESETS, allianceComparisonHref, allianceComparisonIds, alliancePeriodComparisons, readAllianceDirectorySelection } from "./allianceComparisonRoute";

import { resolveLayoutColumnTemplate } from "@/lib/layouts";
import { toColumnMap } from "@/pages/custom_table/table_util";
import { bindColumnRenderers } from "@/pages/custom_table/columnRendererBindings";
import { getComparisonPeriod } from "@/pages/custom_table/comparisonPeriod";
import { getTableQueryParams, getTableColumnsFromParams, getTableSortFromParams, getTableTypeFromParams, getTableSelectionFromParams, getTableColumnRenderersFromParams } from "@/pages/custom_table/tableCore";

describe("alliance directory comparison handoff", () => {
    it("uses exact typed alliance IDs and actual metric keys in the existing routes", () => {
        for (const {metric} of ALLIANCE_COMPARISONS) {
            const url = new URL(allianceComparisonHref([42, 7], metric)!, "https://fixture.invalid");
            expect(url.pathname).toBe("/view_graph/metric_compare_by_turn");
            expect(Object.fromEntries(url.searchParams)).toEqual({
                alliances: "AA:7,AA:42", metric, start: "30d",
            });
        }
        const editor = new URL(allianceComparisonHref([7, 42])!, "https://fixture.invalid");
        expect(editor.pathname).toBe("/edit_graph/metric_compare_by_turn");
        expect(editor.searchParams.get("alliances")).toBe("AA:7,AA:42");
    });

    it("never generates a wildcard or silently drops an invalid requested ID", () => {
        expect(allianceComparisonHref([])).toBeUndefined();
        expect(allianceComparisonHref([7, 0])).toBeUndefined();
        expect(allianceComparisonHref([7, 7])).toBeUndefined();
        expect(allianceComparisonIds([42, 7, 7, "7", 0, NaN])).toEqual([7, 42]);
    });

    it("restores only the exact explicit set in chart navigation state", () => {
        expect(readAllianceDirectorySelection({ allianceDirectorySelection: [42, 7] })).toEqual([7, 42]);
        expect(readAllianceDirectorySelection({ allianceDirectorySelection: [7, "42"] })).toBeUndefined();
        expect(readAllianceDirectorySelection({ allianceDirectorySelection: [7, 7] })).toBeUndefined();
        expect(readAllianceDirectorySelection({ allianceDirectorySelection: [] })).toBeUndefined();
        expect(readAllianceDirectorySelection({ returnTo: "/anything" })).toBeUndefined();
    });
});

describe("period table comparison handoff", () => {
    it("opens each existing loaded preset with an exact population, default period, ordered expressions, sort and renderer binding", () => {
        const choices = alliancePeriodComparisons([42, 7]);
        expect(choices.map(choice => choice.preset)).toEqual([...ALLIANCE_PERIOD_PRESETS]);
        for (const {preset, href} of choices) {
            expect(href?.split("?")[0]).toMatch(/view_table$/);
            const params = getTableQueryParams(href!.split("?")[1]);
            const type = getTableTypeFromParams(params)!;
            const columns = getTableColumnsFromParams(params)!;
            const layout = resolveLayoutColumnTemplate("DBAlliance", preset)!;
            const expectedColumns = toColumnMap(layout.value);
            expect(type).toBe("DBAlliance");
            expect(getTableSelectionFromParams(params)).toEqual({"": "AA:7,AA:42"});
            expect([...columns]).toEqual([...expectedColumns]);
            expect(getTableSortFromParams(params)).toEqual(Array.isArray(layout.sort) ? layout.sort : [layout.sort]);
            expect(getTableColumnRenderersFromParams(params, columns)).toEqual(bindColumnRenderers(layout.columnRenderers, expectedColumns));
            const period = getComparisonPeriod({type: "DBAlliance", columns});
            expect(period?.preset).toBe(preset);
            expect(period?.values[period.startKey]).toBe("30d");
            expect(period?.values[period.endKey]).toBe("0d");
        }
    });

    it("offers period names without generating a request for an invalid or empty selection", () => {
        for (const ids of [[], [7, 0], [7, 7], [2147483648], [NaN]]) {
            expect(alliancePeriodComparisons(ids).every(choice => choice.href === undefined)).toBe(true);
        }
    });
});
