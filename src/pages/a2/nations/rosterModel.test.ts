import { describe, expect, it } from "vitest";
import { alliancePopulationHref } from "../alliance/alliancePopulationRoute";
import { readinessCaps, readinessMeasures } from "./readinessMeasures";
import { LAYOUT_RENDERERS, LAYOUT_RENDERER_DISPLAYS } from "@/lib/layoutRenderers";
import { dbNationTab } from "@/lib/layouts/tabs/dbNation";
import { createLegacyWebTableAdapter, createWebTableColumnsInfo } from "@/pages/custom_table/legacyTableAdapter";
import type { TableQueryState } from "@/pages/custom_table/grid/types";
import {
    ROSTER_FIELDS, ROSTER_REQUIRED_COLUMNS, rosterProjection, decodeRoster, matchesRosterActivity, matchesRosterFilter, parseExplicitRoster, rosterHref, rosterSelection, rosterSelector,
    fixedPublicMembership, isMmrException, hasFinanceMeasures, withExcludedApplicants,
} from "./rosterModel";

const table = (...rows: unknown[][]) => ({ cells: [ROSTER_REQUIRED_COLUMNS, ...rows] });
const make = (id: number, aa: number, rank: number, inactive: number | null, vm: number | null) =>
    [id, "Nation " + id, "Leader " + id, aa, "Copper", rank, inactive, vm];

describe("alliance roster", () => {
    it("only queries explicit positive registered alliance IDs", () => {
        expect(rosterSelector([])).toBeNull();
        expect(rosterSelector([0, -1, NaN])).toBeNull();
        expect(rosterSelector([30, 10, 30, 0])).toBe("AA:10,AA:30");
        expect(rosterSelector([1])).toBe("AA:01");
    });
    it("uses game position, includes vacation members, and does not treat unknown activity as active", () => {
        const { rows } = decodeRoster(table(
            make(1, 30, 1, 10, 0), make(2, 30, 1, 1440, 0), make(3, 30, 1, null, 0),
            make(4, 30, 1, 5, 1), make(5, 30, 2, 7201, 48), make(6, 30, 4, 7200, 0),
        ), [30]);
        const ids = (filter: Parameters<typeof matchesRosterFilter>[1], activity: Parameters<typeof matchesRosterActivity>[1] = "all") =>
            rows.filter(row => matchesRosterFilter(row, filter) && matchesRosterActivity(row, activity)).map(row => row.id);
        expect(ids("members")).toEqual([5, 6]);
        expect(ids("applicants")).toEqual([1, 2, 3, 4]);
        expect(ids("applicants", "active")).toEqual([1]);
        expect(ids("members", "inactive")).toEqual([5]);
    });
    it("rejects ambiguous identity, duplicate, and out-of-scope rows instead of selecting an index", () => {
        const { rows, omitted } = decodeRoster(table(
            make(10, 30, 2, 10, 0), make(10, 30, 2, 10, 0),
            make(11, 99, 2, 10, 0), make(0, 30, 2, 10, 0), make(12, 30, 0, 10, 0),
            [null, "Missing", "Leader", 30, "Copper", 1],
        ), [30]);
        expect(rows.map(row => row.id)).toEqual([10]);
        expect(omitted).toBe(5);
        expect(() => decodeRoster({ cells: [["unexpected"], [10]] }, [30])).toThrow(/columns/);
    });
    it("validates the actual requested projection, retains raw measures, and fences scope independently", () => {
        const columns = [...ROSTER_REQUIRED_COLUMNS, "{getaircraft}"];
        const cells = [columns, [...make(12, 30, 2, 10, 0), 900], [...make(13, 99, 2, 10, 0), 700], [...make(14, 30, 2, 10, 0), null]];
        const result = decodeRoster({ cells }, [30], [], columns);
        expect(result.rows.map(row => row.id)).toEqual([12, 14]);
        expect(result.rawRows.map(row => row[8])).toEqual([900, null]);
        expect(result.omitted).toBe(1);
        expect(() => decodeRoster({ cells }, [30], [], [...ROSTER_REQUIRED_COLUMNS, "{gettanks}"])).toThrow(/columns/);
        const reordered = [ROSTER_FIELDS.allianceId, ...columns.filter(key => key !== ROSTER_FIELDS.allianceId)];
        const data = cells[1];
        const reorderedRow = reordered.map(key => data[columns.indexOf(key)]);
        const reorderedResult = decodeRoster({ cells: [reordered, reorderedRow] }, [30], [], reordered);
        expect(reorderedResult.rows.map(row => row.id)).toEqual([12]);
        expect(reorderedResult.rawRows[0][reorderedResult.indexByExpression.get("{getaircraft}")!]).toBe(900);
        expect(() => decodeRoster({ cells: [reordered, reorderedRow] }, [30], [], columns)).toThrow(/columns/);
    });
    it("requests only compulsory fields and distinct chosen expressions", () => {
        const expression = "{getunitcap(unit:soldier)}";
        const columns = rosterProjection([ROSTER_FIELDS.nation, expression, expression]);
        expect(columns).toEqual([...ROSTER_REQUIRED_COLUMNS, expression]);
        expect(columns).not.toContain(ROSTER_FIELDS.cities);
        expect(columns).not.toContain(ROSTER_FIELDS.score);
        expect(rosterProjection([ROSTER_FIELDS.score])).toContain(ROSTER_FIELDS.score);
        expect(rosterProjection([expression, ROSTER_FIELDS.score])).toEqual(rosterProjection([ROSTER_FIELDS.score, expression]));
    });
    it("rejects a column-wide formatter failure but retains valid rows with individual missing cells", () => {
        const columns = [...ROSTER_REQUIRED_COLUMNS, "{getspies}"];
        const cells = [columns, [...make(12, 30, 2, 10, 0), null], [...make(13, 30, 2, 10, 0), 5]];
        expect(() => decodeRoster({ cells, errors: [{ col: 8, msg: "Unavailable" }] }, [30], [], columns))
            .toThrow(/column is unavailable/);
        const result = decodeRoster({ cells, errors: [{ col: 8, row: 0, msg: "Unavailable" }] }, [30], [], columns);
        expect(result.rows.map(row => row.id)).toEqual([12, 13]);
        expect(result.rawRows.map(row => row[8])).toEqual([null, 5]);
        expect(result.errors).toHaveLength(1);
    });
    it("keeps encoded public alliance and explicit nation selections separate from guild scope", () => {
        const input = "AA:99,#position>1,#vm_turns=0";
        expect(rosterHref(input)).toBe("/nations/" + encodeURIComponent(input));
        expect(parseExplicitRoster(input)).toEqual({
            selector: input, allianceIds: [99], nationIds: [], population: "Members (excluding VM)",
        });
        expect(parseExplicitRoster("AA:99,#isTaxable")?.population).toBe("Taxable nations");
        expect(parseExplicitRoster("AA:99,(#position=1|#position=2)")?.selector).toBe("AA:99,(#position=1|#position=2)");
        expect(parseExplicitRoster("AA:99,#position=1|AA:55")).toBeNull();
        expect(parseExplicitRoster("AA:99,(#position=1,AA:55)")).toBeNull();
        expect(parseExplicitRoster("AA:99,#isin(AA:55,AA:66)=1")).not.toBeNull();
        expect(parseExplicitRoster("AA:1")?.selector).toBe("AA:01");
        const explicit = parseExplicitRoster("nation:12,https://politicsandwar.com/nation/id=13")!;
        expect(explicit.nationIds).toEqual([12, 13]);
        expect(explicit.selector).toBe("https://politicsandwar.com/nation/id=12,https://politicsandwar.com/nation/id=13");
        const { rows, omitted } = decodeRoster(table(
            make(12, 0, 0, 10, 0), make(13, 99, 2, 10, 0), make(14, 99, 2, 10, 0)
        ), explicit.allianceIds, explicit.nationIds);
        expect(rows.map(row => row.id)).toEqual([12, 13]);
        expect(omitted).toBe(1);
    });
    it.each([
        ["#position>1,#vm_turns=0", "Members (excluding VM)"],
        ["#position=1", "Applicants"],
        ["#isTaxable", "Taxable nations"],
        ["#color=gray,#vm_turns=0", "Gray nations (non-VM)"],
        ["#color=gray,#vm_turns=0,#active_m<7200", "Active gray nations (<5d)"],
        ["#cities<10,#FreeOffensiveSlots>0,(#color!=beige|#isblockaded=0)", "Under 10 cities · free offensive slots"],
    ])("keeps the complete profile predicate %s in its named public continuation", (filter, population) => {
        const selector = "AA:99," + filter;
        expect(alliancePopulationHref(99, filter)).toBe("/nations/" + encodeURIComponent(selector));
        expect(parseExplicitRoster(selector)).toEqual({ selector, population, allianceIds: [99], nationIds: [] });
    });
    it("retains expert table syntax rather than widening an unsupported population", () => {
        const href = alliancePopulationHref(99, "#position=1,AA:55");
        expect(href).toMatch(/^\/view_table\?/);
        const params = new URLSearchParams(decodeURIComponent(href.split("?")[1]));
        expect(params.get("sel")).toBe("AA:99,#position=1,AA:55");
        expect(params.getAll("col")).toHaveLength(6);
        expect(parseExplicitRoster("AA:99,#position=1,AA:55")).toBeNull();
    });
    it("does not broaden invalid or implicit global populations", () => {
        for (const selection of [undefined, "", "*", "#position=1", "AA:0", "AA:99,*", "AA:99,#position=1,*", "AA:99,#position=1,AA:55", "AA:99,#position=1|AA:55", "AA:99,#position=1^AA:55", "AA:99,#position=1,%guild_alliances%", "AA:99,typo"]) {
            expect(parseExplicitRoster(selection)).toBeNull();
            expect(rosterHref(selection)).toBeNull();
        }
    });
    it("copies only selected explicit nation URLs, not current filter or alliance IDs", () => {
        expect(rosterSelection(new Set([12, 10]))).toBe("https://politicsandwar.com/nation/id=10,https://politicsandwar.com/nation/id=12");
        expect(rosterSelection(new Set())).toBe("");
    });
});

describe("military readiness", () => {
    it("uses the canonical preset and requests matching built capacity", () => {
        const keys = readinessMeasures(false).map(m => m.value);
        expect(keys).toContain("{getmmrbuildingdecimal}");
        expect(keys).toContain("{getmmrunitdecimal}");
        expect(keys).toContain("{getactive_m}");
        expect(keys).not.toContain("{getallianceurlmarkup}");
        for (const [unit, cap] of readinessCaps) {
            expect(keys).toContain(unit);
            expect(readinessMeasures(true, true).map(m => m.value)).toContain(cap);
        }
    });
    it("displays the same source sentinels as unavailable in the expert MMR layout", () => {
        expect(LAYOUT_RENDERER_DISPLAYS[LAYOUT_RENDERERS.knownSpies](0)).toBe("0");
        expect(LAYOUT_RENDERER_DISPLAYS[LAYOUT_RENDERERS.lastSpyBuy](Number(9223372036854775807n))).toBe("—");
        expect(LAYOUT_RENDERER_DISPLAYS[LAYOUT_RENDERERS.lastSpyBuy](0)).toBe("0");
        expect(LAYOUT_RENDERER_DISPLAYS[LAYOUT_RENDERERS.lastActive](0)).toBe("—");
        expect(LAYOUT_RENDERER_DISPLAYS[LAYOUT_RENDERERS.buildingMmr]("NaN/NaN/NaN/NaN")).toBe("—");
    });
    it("sorts, searches and exports expert MMR layout sentinel cells as missing", async () => {
        const columns = new Map([
            ["{getspies}", "Spies"], ["{dayssincelastspybuy}", "Last spy buy (days)"],
            ["{lastactivems}", "Last active"], ["{getmmrbuildingdecimal}", "Building MMR"],
        ]);
        const rows = [
            [0, Number(9223372036854775807n), 0, "NaN/NaN/NaN/NaN"],
            [0, 0, 123456789, "5/5/5/3"],
            [20, 4, 123456789, "3/4/5/1"],
        ];
        const columnsInfo = createWebTableColumnsInfo({
            webTable: { cells: [[...columns.values()], ...rows], renderers: [], errors: [] },
            requestedColumns: columns, columnRenderers: dbNationTab.columns.MMR.columnRenderers,
        });
        const model = createLegacyWebTableAdapter({ rows, columnsInfo });
        const keys = columnsInfo.map(model.getColumnKey);
        const age = keys[1];
        const state: TableQueryState = {
            sort: { key: age, dir: "desc" }, filters: {}, pageIndex: 0, pageSize: "all",
            visibleColumnKeys: keys, columnOrderKeys: keys, expandedRowIds: [], selectedRowIds: [],
        };
        const page = await model.provider.query(state);
        expect(page.filteredRowIds).toEqual([2, 1, 0]);
        expect(await model.provider.getFilteredRowIds({ ...state, sort: { key: age, dir: "asc" } })).toEqual([1, 2, 0]);
        expect(await model.provider.getFilteredRowIds({ ...state, filters: { "$search": "922337" } })).toEqual([]);
        expect(await model.provider.getFilteredRowIds({ ...state, filters: { "$search": "NaN" } })).toEqual([]);
        expect((await model.provider.exportRows(state)).rows).toEqual([
            ["20", "4", "123456789", "3/4/5/1"],
            ["0", "0", "123456789", "5/5/5/3"],
            ["0", "", "", ""],
        ]);
        const missing = page.rows.find(row => row.id === 0)?.cells[age];
        expect(missing).toMatchObject({ view: { kind: "text", text: "—" }, sortValue: null, filterText: "", exportText: "", copyText: "", inspectText: "" });
        // Raw response is preserved for consumers that explicitly ask for it.
        expect(model.getRawRowById(0)).toEqual(rows[0]);
    });
    it("keeps known zero age and counts separate from source sentinels", () => {
        const columns = [...ROSTER_REQUIRED_COLUMNS, "{lastactivems}", "{getspies}", "{dayssincelastspybuy}", "{getmmrbuildingdecimal}", "{getmmrunitdecimal}", "{getships}", readinessCaps.get("{getships}")!];
        const result = decodeRoster({ cells: [columns,
            [...make(1, 30, 2, 29800000, 0), 0, 0, Number(9223372036854775807n), "NaN/NaN/NaN/NaN", "2/0/1/0", 0, 0],
            [...make(2, 30, 2, 5, 0), 123456789, 20, 0, "5/5/5/3", "2/3/4/1", 1, 15],
        ] }, [30], [], columns);
        expect(result.rows[0].inactiveMinutes).toBeNull();
        expect(result.rawRows[0].slice(9)).toEqual([0, null, null, "2/0/1/0", 0, null]);
        expect(result.rawRows[1].slice(9)).toEqual([20, 0, "5/5/5/3", "2/3/4/1", 1, 15]);
    });
});

describe("managed comparison scopes", () => {
    it("reviews only actual false for eligible non-VM members, never coerces unknown or exemption", () => {
        const columns = [...ROSTER_REQUIRED_COLUMNS, ROSTER_FIELDS.mmrReview];
        const result = decodeRoster({ cells: [columns,
            [...make(1, 30, 2, 10, 0), false],
            [...make(2, 30, 2, 10, 0), true],
            [...make(3, 30, 1, 10, 0), false],
            [...make(4, 30, 2, 10, 12), false],
            [...make(5, 30, 2, 10, null), false],
            [...make(6, 30, 2, 10, 0), null],
            [...make(7, 30, 2, 10, 0), "false"],
            [...make(8, 30, 2, 10, 0), false],
        ], errors: [{ row: 7, col: 8, msg: "not evaluated" }] }, [30], [], columns);
        expect(result.rows.filter((row, i) => isMmrException(row, result.rawRows[i][8])).map(row => row.id)).toEqual([1]);
        expect(() => decodeRoster({ cells: [columns], errors: [{ col: 8, msg: "denied" }] }, [30], [], columns)).toThrow(/unavailable/);
    });
    it("preserves zero and negative policy-net measures, rejects unknown/zero-city per-city and applicant finance cells", () => {
        const columns = [...ROSTER_REQUIRED_COLUMNS, ROSTER_FIELDS.cities, ROSTER_FIELDS.depositPerCity, ROSTER_FIELDS.depositValue];
        expect(hasFinanceMeasures(columns)).toBe(true);
        expect(hasFinanceMeasures(ROSTER_REQUIRED_COLUMNS)).toBe(false);
        const result = decodeRoster({ cells: [columns,
            [...make(1, 30, 2, 10, 0), 10, -10, -100],
            [...make(2, 30, 2, 10, 0), 12, 0, 0],
            [...make(3, 30, 2, 10, 0), 0, 0, 55],
            [...make(4, 30, 2, 10, 0), 12, Infinity, null],
            [...make(5, 30, 1, 10, 0), 10, 13, 130],
            [...make(6, 30, 2, 10, 0), 12, 0, 0],
        ], errors: [{row: 5, col: 9, msg: "unavailable"}] }, [30], [], columns);
        expect(result.rows.map(row => row.id)).toEqual([1, 2, 3, 4, 6]);
        expect(result.rawRows.map(row => row.slice(9))).toEqual([[-10, -100], [0, 0], [null, 55], [null, null], [null, 0]]);
        const prior = decodeRoster(table(make(5, 30, 1, 10, 0), make(7, 30, 2, 10, 0)), [30]);
        const combined = withExcludedApplicants(result, prior);
        expect(combined.rows.map(row => row.id)).toEqual([1, 2, 3, 4, 6, 5]);
        expect(combined.rawRows[5].slice(8)).toEqual([null, null, null]);
    });
    it("only removes membership refinement on profile populations that fix rank", () => {
        expect(["#position>1,#vm_turns=0", "#position=1", "#isTaxable"].map(x => fixedPublicMembership("AA:30," + x))).toEqual([true, true, true]);
        for (const suffix of ["", ",#color=gray,#vm_turns=0", ",#color=gray,#vm_turns=0,#active_m<7200", ",#cities<10,#FreeOffensiveSlots>0,(#color!=beige|#isblockaded=0)"])
            expect(fixedPublicMembership("AA:30" + suffix)).toBe(false);
    });
});
