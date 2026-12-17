import { describe, expect, it } from "vitest";
import { decodeSavedTableView, encodeSavedTableView, readSavedTableViews, removeTableView, saveTableView } from "./savedViewDefinition";
import type { PlaceholderTabsState } from "./PlaceholderTabs";
import { LAYOUT_RENDERERS } from "@/lib/layoutRenderers";
import { resolveLayoutColumnTemplate } from "@/lib/layouts";
import { bindColumnRenderers, exactRendererKey, resolveColumnRendererInput, retainColumnRenderers } from "./columnRendererBindings";
import { getQueryString, getTableColumnRenderersFromParams, getTableSelectionFromParams } from "./tableCore";
import { createWebTableColumnsInfo } from "./legacyTableAdapter";
import { createConfigColumnCellModel } from "./legacyRendererNormalization";

const definition: PlaceholderTabsState = {
    type: "DBNation",
    selection: { "": "AA:91001,#cities>=15", snapshot: "2026-12-01", include: "" },
    columns: new Map([["{getnation}", "Nation"], ["{getcities}", "City tier"], ["{getscore}", "Score; current"]]),
    sort: [{ idx: 1, dir: "desc" }, { idx: 2, dir: "asc" }],
    columnRenderers: undefined,
};

describe("reusable applied table definitions", () => {
    it("round-trips literal selectors, modifiers, ordered columns, aliases and sort via the share format", () => {
        const query = encodeSavedTableView(definition);
        const restored = decodeSavedTableView(query);
        expect(restored).toEqual(definition);
        expect([...restored!.columns]).toEqual([...definition.columns]);
        expect(new URLSearchParams(query).get("sel")).toBe(definition.selection[""]);
        expect(decodeSavedTableView(encodeSavedTableView({ ...definition, sort: [] }))?.sort).toEqual([]);
    });

    it("does not silently change unsupported expressions or load incomplete/corrupt queries", () => {
        expect(() => encodeSavedTableView({ ...definition, columns: new Map([["{expr;arg}", null]]) })).toThrow();
        expect(decodeSavedTableView("type=Unknown&sel=*&col=id")).toBeUndefined();
        expect(decodeSavedTableView("type=DBNation&sel=&col=id")).toBeUndefined();
        expect(decodeSavedTableView("type=DBNation&sel=*&col=id&sort=2;asc")).toBeUndefined();
    });

    it("preserves a vetted packed renderer across reorder, rename, share and saved reload", () => {
        const tier = '{countnations(filter:#cities>=30)}|~|{countnations(filter:#cities>=30,timestamp:30d)}';
        const other = '{countnations(filter:#cities>=40)}|~|{countnations(filter:#cities>=40,timestamp:30d)}';
        const initialColumns = new Map([["{getmarkdownurl}", "Alliance"], [tier, "c30+"]]);
        const columnRenderers = bindColumnRenderers({"c30+": LAYOUT_RENDERERS.numberWithDeltaFromBaseline}, initialColumns);
        const columns = new Map([[tier, "Renamed"], ["{getmarkdownurl}", "Alliance"], [other, "c30+"]]);
        const next = { ...definition, type: "DBAlliance" as const, columns, sort: [{idx: 0, dir: "desc" as const}],
            columnRenderers: retainColumnRenderers(columnRenderers, initialColumns, columns) };
        const saved = decodeSavedTableView(encodeSavedTableView(next))!;
        const params = new URLSearchParams(getQueryString({ type: next.type, selAndModifiers: next.selection, columns, sort: next.sort, columnRenderers: next.columnRenderers }));
        expect(params.getAll("renderer")).toEqual(["0;layout:number_with_delta_from_baseline"]);
        expect(getTableSelectionFromParams(params)).toEqual(next.selection);
        expect(getTableColumnRenderersFromParams(params)).toEqual(saved.columnRenderers);
        expect(saved.columnRenderers).toEqual({[exactRendererKey(tier)]: LAYOUT_RENDERERS.numberWithDeltaFromBaseline});
        expect(resolveColumnRendererInput(saved.columnRenderers, other, "Renamed")).toBeUndefined();

        const tableColumns = createWebTableColumnsInfo({
            placeholderType: next.type,
            requestedColumns: saved.columns,
            columnRenderers: saved.columnRenderers,
            webTable: {cells: [[...columns.keys()], ["120|~|115", "Example", "80|~|70"]], renderers: ["text", "normal", "text"], errors: []},
        });
        const row = ["120|~|115", "Example", "80|~|70"];
        const cells = tableColumns.map((column, index) => createConfigColumnCellModel(row[index], {row, rowId: 1, rowIdx: 0, column, columnKey: String(index)}));
        expect(cells[0].view).toMatchObject({kind: "text", text: "120 (+5)"});
        expect(cells[2].view).toMatchObject({kind: "text", text: "80|~|70"});
    });

    it("ignores unknown renderer ids and does not serialize callback renderers", () => {
        const columnRenderers = { [exactRendererKey("{getnation}")]: {display: () => "Custom"}, [exactRendererKey("{getcities}")]: "comma" as const };
        const query = encodeSavedTableView({...definition, columnRenderers});
        const params = new URLSearchParams(query);
        expect(params.getAll("renderer")).toEqual(["1;comma"]);
        params.append("renderer", "0;not-a-renderer");
        params.append("renderer", "20;comma");
        params.append("renderer", "2x;comma");
        expect(getTableColumnRenderersFromParams(params)).toEqual({ [exactRendererKey("{getcities}")]: "comma" });
        expect(getTableSelectionFromParams(params)).toEqual(definition.selection);
    });

    it("recovers exact old tier definitions without trusting their display headers", () => {
        const preset = resolveLayoutColumnTemplate("DBAlliance", "City Tier Change (30d)", {baseline: "90d", current: "0d"})!;
        const columns = new Map(preset.value.map((column, i): [string, string] => [typeof column === "string" ? column : column[0], "Renamed " + i]));
        const old = getQueryString({ type: "DBAlliance", sel: "*", columns, sort: preset.sort });
        expect(new URLSearchParams(old).has("renderer")).toBe(false);
        const decoded = decodeSavedTableView(old)!;
        expect(Object.keys(decoded.columnRenderers!)).toHaveLength(columns.size - 1);
        for (const expression of [...columns.keys()].slice(1)) {
            expect(resolveColumnRendererInput(decoded.columnRenderers, expression, columns.get(expression))).toBe(LAYOUT_RENDERERS.numberWithDeltaFromBaseline);
        }
        const changedColumns = new Map(columns);
        changedColumns.delete([...columns.keys()][1]);
        changedColumns.set("{id}", "Members (+change)");
        const changed = getQueryString({ type: "DBAlliance", sel: "*", columns: changedColumns, sort: preset.sort });
        expect(decodeSavedTableView(changed)?.columnRenderers).toBeUndefined();
    });

    it("updates and removes named definitions without exposing another scope or storing results", () => {
        const values = new Map<string, string>();
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => { values.set(key, value); },
        };
        const query = encodeSavedTableView(definition);
        expect(saveTableView(storage, "scope-A", { name: "City tiers", query })).toEqual([{ name: "City tiers", query }]);
        expect(readSavedTableViews(storage, "scope-B")).toEqual([]);
        const updated = encodeSavedTableView({ ...definition, selection: { "": "AA:91002" } });
        expect(saveTableView(storage, "scope-A", { name: "City tiers", query: updated })).toEqual([{ name: "City tiers", query: updated }]);
        expect(JSON.parse(values.get("scope-A")!)).toEqual([{ name: "City tiers", query: updated }]);
        expect(removeTableView(storage, "scope-A", "City tiers")).toEqual([]);
    });
});
