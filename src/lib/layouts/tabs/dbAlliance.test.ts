import { describe, expect, it } from "vitest";
import { LAYOUT_RENDERERS } from "@/lib/layoutRenderers";
import { DEFAULT_TABS, resolveLayoutColumnTemplate } from "@/lib/layouts";
import { createLegacyWebTableAdapter, createWebTableColumnsInfo, queryAllRows } from "@/pages/custom_table/legacyTableAdapter";
import type { TableQueryState } from "@/pages/custom_table/grid/types";
import { recoverComparisonRenderers } from "@/pages/custom_table/comparisonPeriod";
import { exactRendererKey } from "@/pages/custom_table/columnRendererBindings";

function columns(name: string, values?: Record<string, string>) {
    const preset = resolveLayoutColumnTemplate("DBAlliance", name, values)!;
    return new Map(preset.value.map(column => Array.isArray(column) ? [column[1], column[0]] : [column, column]));
}

describe("alliance period presets", () => {
    it("separates snapshot changes from retained purchases without losing the component measures", () => {
        const names = Object.keys(DEFAULT_TABS.DBAlliance!.columns);
        expect(names).toContain("City Growth (30d)");
        expect(names).not.toContain("Growth (30d)");
        expect(names).not.toContain("Normalized Growth (30d)");
        const assets = columns("Asset Change (30d)", { start: "60d", end: "30d" });
        expect(assets.get("Members now")).toBe("{countmembers}");
        expect(assets.get("Score now")).toBe("{getscore}");
        expect(assets.get("Members Δ")).toBe("{getnetmembersacquired(start: 60d end: 30d)}");
        expect(assets.get("Assets Δ $")).toBe("{getnetassetvalue(asset: * start: 60d end: 30d)}");
        for (const [heading, asset] of [["Cities Δ $", "cities"], ["Projects Δ $", "projects"], ["Land Δ $", "land"], ["Infra Δ $", "infra"]]) {
            expect(assets.get(heading)).toBe(`{getnetassetvalue(asset: ${asset} start: 60d end: 30d)}`);
        }
        expect(assets.size).toBe(10);
        expect([...assets.keys()].slice(0, 2)).toEqual(["Alliance", "Assets Δ $"]);
        expect(resolveLayoutColumnTemplate("DBAlliance", "Asset Change (30d)")?.sort).toEqual({ idx: 1, dir: "desc" });
    });

    it("uses the selected period's non-VM end membership for both per-member ratios and guards nonpositive denominators", () => {
        const investment = columns("Retained Investment (30d)", { start: "60d", end: "15d" });
        const members = "{getnations(filter: #ismember timestamp: 15d).countnations}";
        const cityBuys = "{geteffectiveboughtassetcount(assets: cities start: 60d end: 15d)}";
        const spend = "{geteffectivespendingvalue(assets: cities,projects,land start: 60d end: 15d)}";
        const revenue = "{getcumulativerevenuevalue(start: 60d end: 15d)}";
        expect(investment.get("End members")).toBe(members);
        expect([...investment.keys()].slice(0, 2)).toEqual(["Alliance", "City buys/member"]);
        expect(resolveLayoutColumnTemplate("DBAlliance", "Retained Investment (30d)")?.sort).toEqual({ idx: 1, dir: "desc" });
        expect(investment.get("City buys/member")).toBe(`${cityBuys}/(${members}>0?${members}:NA)`);
        expect(investment.get("Retained $/member")).toBe(`${spend}/(${members}>0?${members}:NA)`);
        expect(investment.get("Retained/revenue")).toBe(`${spend}/(${revenue}>0?${revenue}:NA)`);
        expect(investment.get("City+proj+land $")).toBe(spend);
        expect(investment.get("Revenue value $")).toBe(revenue);
        expect(investment.get("Infra net $")).toBe("{geteffectivespendingvalue(assets: infra start: 60d end: 15d)}");
        expect(columns("Retained Investment (30d)").get("End members")).toContain("timestamp: 0d");
    });

    it("prioritizes net changes without turning reason buckets into signed deltas", () => {
        const city = resolveLayoutColumnTemplate("DBAlliance", "City Growth (30d)")!;
        const cityColumns = columns("City Growth (30d)");
        expect([...cityColumns.keys()].slice(0, 5)).toEqual(["Alliance", "Net cities", "Net members", "Cities bought", "Retained city buys"]);
        expect(city.sort).toEqual({ idx: 1, dir: "desc" });
        expect(cityColumns.get("Net cities")).toBe("{getnetasset(asset: cities start: 30d end: 0d)}");
        expect(cityColumns.get("VM return cities")).toBe("{getmembershipchangeassetcount(reasons: vm_returned assets: cities start: 30d end: 0d)}");
        expect(city.columnRenderers?.["Net cities"]).toBe(LAYOUT_RENDERERS.signedQuantity);
        expect(city.columnRenderers?.["Net city value $"]).toBe(LAYOUT_RENDERERS.signedMoney);
        expect(city.columnRenderers?.["Departing cities"]).toBeUndefined();
        const membership = resolveLayoutColumnTemplate("DBAlliance", "Membership Changes (30d)")!;
        expect([...columns("Membership Changes (30d)").keys()].slice(0, 3)).toEqual(["Alliance", "Net members", "Members now"]);
        expect(membership.columnRenderers?.["Net members"]).toBe(LAYOUT_RENDERERS.signedQuantity);
        expect(membership.columnRenderers?.["Left"]).toBeUndefined();
    });

    it("applies the same start and end to cumulative revenue value and resource columns", () => {
        const revenue = columns("Cumulative Revenue (30d)", { start: "90d", end: "20d" });
        expect(revenue.get("Revenue $")).toBe("{getcumulativerevenuevalue(start: 90d end: 20d)}");
        expect(revenue.get("MONEY")).toBe("{getcumulativerevenue(start: 90d end: 20d).MONEY}");
        expect(revenue.get("FOOD")).toBe("{getcumulativerevenue(start: 90d end: 20d).FOOD}");
    });
});

describe("alliance ratio result", () => {
    it("preserves zero separately from unavailable numeric values in the shared grid and export", async () => {
        const expression = columns("Retained Investment (30d)").get("City buys/member")!;
        const requestedColumns = new Map([[expression, "City buys/member"]]);
        const rows = [[0.8], [0], [null], [Infinity]];
        const columnsInfo = createWebTableColumnsInfo({
            webTable: { cells: [[expression], ...rows], renderers: ["comma"], errors: [] },
            placeholderType: "DBAlliance",
            requestedColumns,
        });
        const adapter = createLegacyWebTableAdapter({ rows, columnsInfo });
        const key = adapter.getColumnKey(columnsInfo[0]);
        const page = await queryAllRows(adapter.provider);
        expect(page.rows.map(row => row.cells[key].view)).toEqual([
            { kind: "number", value: 0.8, text: "0.80" },
            { kind: "number", value: 0, text: "0" },
            { kind: "text", text: "—" },
            { kind: "text", text: "—" },
        ]);
        const state: TableQueryState = {
            sort: {key, dir: "desc"}, filters: {}, pageIndex: 0, pageSize: "all",
            visibleColumnKeys: [key], columnOrderKeys: [key], expandedRowIds: [], selectedRowIds: [],
        };
        expect((await adapter.provider.query(state)).rows.map(row => row.cells[key].sortValue)).toEqual([0.8, 0, null, null]);
        expect((await adapter.provider.exportRows(state)).rows).toEqual([["0.8"], ["0"], [""], [""]]);
    });
});

describe("city tier comparison", () => {
    it("preserves one complete tier preset with a valid current-member default sort", () => {
        const names = Object.keys(DEFAULT_TABS.DBAlliance!.columns);
        expect(names).not.toContain("Tier Delta (30d)");
        expect(names).not.toContain("Tier Bands (30d)");
        const values = { baseline: "90d", current: "15d" };
        const preset = resolveLayoutColumnTemplate("DBAlliance", "City Tier Change (30d)", values)!;
        const tiers = columns("City Tier Change (30d)", values);
        expect([...tiers.keys()]).toEqual(["Alliance", "Members (+change)", "c1-c9", "c10-c19", "c20-c29", "c30-c39", "c40-c49", "c50+"]);
        expect(preset.sort).toEqual({ idx: 1, dir: "desc" });
        expect(tiers.get("Members (+change)")).toBe("{getnations(filter: #ismember timestamp: 15d).countnations}|~|{getnations(filter: #ismember timestamp: 90d).countnations}");
        expect(tiers.get("c20-c29")).toBe("{getnations(filter: #ismember,#cities>=20,#cities<=29 timestamp: 15d).countnations}|~|{getnations(filter: #ismember,#cities>=20,#cities<=29 timestamp: 90d).countnations}");
        for (const heading of [...tiers.keys()].slice(1)) {
            expect(preset.columnRenderers?.[heading]).toBe(LAYOUT_RENDERERS.numberWithDeltaFromBaseline);
        }
    });

    it("sorts current numbers numerically without losing their rendered delta or exact raw output", async () => {
        const expression = columns("City Tier Change (30d)").get("Members (+change)")!;
        const requestedColumns = new Map([[expression, "Members (+change)"]]);
        const rows = [["9|~|4"], ["101|~|95"], ["0|~|0"], ["|~|3"], ["10|~|NA"]];
        const columnsInfo = createWebTableColumnsInfo({
            webTable: { cells: [[expression], ...rows], renderers: ["normal"], errors: [] },
            placeholderType: "DBAlliance",
            requestedColumns,
            columnRenderers: { [expression]: LAYOUT_RENDERERS.numberWithDeltaFromBaseline },
        });
        const adapter = createLegacyWebTableAdapter({ rows, columnsInfo });
        const key = adapter.getColumnKey(columnsInfo[0]);
        const state: TableQueryState = {
            sort: {key, dir: "desc"}, filters: {}, pageIndex: 0, pageSize: "all",
            visibleColumnKeys: [key], columnOrderKeys: [key], expandedRowIds: [], selectedRowIds: [],
        };
        const sorted = (await adapter.provider.query(state)).rows;
        expect(sorted.map(row => row.cells[key].sortValue)).toEqual([101, 10, 9, 0, null]);
        expect(sorted.map(row => row.cells[key].view)).toEqual([
            { kind: "text", text: "101 (+6)" },
            { kind: "text", text: "10 (—)" },
            { kind: "text", text: "9 (+5)" },
            { kind: "text", text: "0 (0)" },
            { kind: "text", text: "—" },
        ]);
        expect(sorted[0].cells[key]).toMatchObject({ inspectText: "Current: 101\nBaseline: 95\nChange: +6", copyText: "101|~|95" });
        expect(sorted[1].cells[key]).toMatchObject({ inspectText: "Current: 10\nBaseline: —\nChange: —", copyText: "10|~|NA" });
        expect((await adapter.provider.exportRows(state)).rows).toEqual([
            ["101|~|95"], ["10|~|NA"], ["9|~|4"], ["0|~|0"], ["|~|3"],
        ]);
    });
});

describe("source-bound signed comparison cells", () => {
    it("keeps signed cues after renaming and preserves numeric order, missing values and raw export", async () => {
        const preset = resolveLayoutColumnTemplate("DBAlliance", "Asset Change (30d)")!;
        const requestedColumns = new Map(preset.value.map(column => typeof column === "string" ? [column, null] : column));
        const [amount, members] = [...requestedColumns.keys()].slice(1, 3);
        requestedColumns.set(amount, "Custom renamed measure");
        requestedColumns.set("{getscore}", "Members Δ");
        const renderers = recoverComparisonRenderers("DBAlliance", requestedColumns);
        expect(renderers?.[exactRendererKey(amount)]).toBe(LAYOUT_RENDERERS.signedMoney);
        expect(renderers?.[exactRendererKey(members)]).toBe(LAYOUT_RENDERERS.signedQuantity);
        expect(renderers?.[exactRendererKey("{getscore}")]).toBeUndefined();
        const subset = new Map([[amount, "My value"], ["{getscore}", "Members Δ"]]);
        const rows = [[1250000, 5], [-800000, 2], [0, 0], [null, null]];
        const columnsInfo = createWebTableColumnsInfo({
            webTable: { cells: [[...subset.keys()], ...rows], renderers: ["comma", "comma"], errors: [] },
            placeholderType: "DBAlliance", requestedColumns: subset, columnRenderers: renderers,
        });
        const adapter = createLegacyWebTableAdapter({ rows, columnsInfo });
        const [key, scoreKey] = columnsInfo.map(adapter.getColumnKey);
        const result = await queryAllRows(adapter.provider);
        expect(result.rows.map(row => row.cells[key].view)).toEqual([
            { kind: "money", value: 1250000, text: "+$1.25M", tone: "default" },
            { kind: "money", value: -800000, text: "-$800k", tone: "danger" },
            { kind: "money", value: 0, text: "$0", tone: "muted" },
            { kind: "text", text: "—" },
        ]);
        expect(result.rows[0].cells[scoreKey].view).toEqual({kind:"number",value:5,text:"5"});
        const state: TableQueryState = {
            sort: {key, dir:"asc"}, filters:{}, pageIndex:0, pageSize:"all",
            visibleColumnKeys:[key], columnOrderKeys:[key, scoreKey], expandedRowIds:[], selectedRowIds:[],
        };
        expect((await adapter.provider.query(state)).rows.map(row => row.cells[key].sortValue)).toEqual([-800000, 0, 1250000, null]);
        expect((await adapter.provider.exportRows(state)).rows).toEqual([["-800000"],["0"],["1250000"],[""]]);
    });
});
