import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/layouts", () => ({
    DEFAULT_TABS: {},
}));

import type { ConfigColumns } from "./DataTable";
import { getTableQueryParams, getTableColumnsFromParams } from "./tableCore";

import {
    applyColumnOrder,
    getQueryString,
    getUrl,
    getViewTableUrl,
    getSelectionFromUrl,
    getSortFromUrl,
    moveColumnOrderItem,
    normalizePlaceholderColumnExpression,
    remapSortByColumnIds,
    reorderColumnMap,
    toClientColumnId,
    toLegacySelection,
    toPlaceholderColumnId,
} from "./table_util";

describe("toLegacySelection", () => {
    it("keeps selections without modifiers unchanged", () => {
        expect(toLegacySelection("DBNation", { "": "*" })).toBe("DBNation:*");
    });

    it("formats modifiers inline after the type", () => {
        expect(toLegacySelection("DBNation", { "": "*", allow_deleted: "True" })).toBe("DBNation(allow_deleted:True):*");
    });

    it("joins multiple modifiers with commas", () => {
        expect(toLegacySelection("DBNation", {
            "": "*",
            allow_deleted: "True",
            load_snapshot_vm: "False",
        })).toBe("DBNation(allow_deleted:True,load_snapshot_vm:False):*");
    });
});

describe("column order helpers", () => {
    it("normalizes bare placeholder commands while leaving formatted expressions intact", () => {
        expect(normalizePlaceholderColumnExpression("getname")).toBe("{getname}");
        expect(normalizePlaceholderColumnExpression(" {getscore} ")).toBe("{getscore}");
    });

    it("reorders mixed placeholder and client columns by stable ids", () => {
        const nameId = toPlaceholderColumnId("{name}");
        const scoreId = toPlaceholderColumnId("{score}");
        const actionsId = toClientColumnId("actions");
        const columnsInfo: ConfigColumns[] = [
            { title: "Name", index: 0, key: "{name}", columnId: nameId, source: "placeholder" },
            { title: "Actions", index: 2, key: "actions", columnId: actionsId, source: "client" },
            { title: "Score", index: 1, key: "{score}", columnId: scoreId, source: "placeholder" },
        ];

        const ordered = applyColumnOrder(columnsInfo, [actionsId, scoreId, nameId]);

        expect(ordered.map((column) => column.title)).toEqual(["Actions", "Score", "Name"]);
    });

    it("reorders only placeholder columns in the query map and leaves non-placeholder ids alone", () => {
        const reordered = reorderColumnMap(new Map([
            ["{name}", null],
            ["{score}", null],
            ["{cities}", "Cities"],
        ]), [
            toClientColumnId("actions"),
            toPlaceholderColumnId("{cities}"),
            toPlaceholderColumnId("{name}"),
        ]);

        expect(Array.from(reordered.entries())).toEqual([
            ["{cities}", "Cities"],
            ["{name}", null],
            ["{score}", null],
        ]);
    });

    it("moves a stable column id between positions without dropping other ids", () => {
        const nameId = toPlaceholderColumnId("{name}");
        const scoreId = toPlaceholderColumnId("{score}");
        const actionsId = toClientColumnId("actions");

        expect(moveColumnOrderItem([nameId, actionsId, scoreId], scoreId, nameId)).toEqual([
            scoreId,
            nameId,
            actionsId,
        ]);
    });

    it("remaps sort indices by stable ids after reorder and removal", () => {
        const before = [
            toPlaceholderColumnId("{name}"),
            toPlaceholderColumnId("{score}"),
            toPlaceholderColumnId("{cities}"),
        ];
        const after = [
            toPlaceholderColumnId("{cities}"),
            toPlaceholderColumnId("{name}"),
        ];

        expect(remapSortByColumnIds({ idx: 1, dir: "desc" }, before, after)).toBeUndefined();
        expect(remapSortByColumnIds([{ idx: 0, dir: "asc" }, { idx: 2, dir: "desc" }], before, after)).toEqual([
            { idx: 1, dir: "asc" },
            { idx: 0, dir: "desc" },
        ]);
    });
});
describe("custom table sort URL", () => {
    it("keeps an explicitly configured table unsorted after clearing its sort", () => {
        const params = new URLSearchParams(getQueryString({
            type: "DBNation", sel: "*", columns: new Map([["{getnation}", "Nation"]]), sort: undefined,
        }));
        expect(getSortFromUrl(params)).toEqual([]);
    });

    it("only an unconfigured table inherits the preset sort", () => {
        expect(getSortFromUrl(new URLSearchParams("type=DBNation&sel=*"))).toBeUndefined();
    });

    it("round trips ordered sorts for explicit columns", () => {
        const sort = [{ idx: 1, dir: "desc" }, { idx: 0, dir: "asc" }] as const;
        const params = new URLSearchParams(getQueryString({
            type: "DBNation", sel: "*",
            columns: new Map([["{getnation}", "Nation"], ["{getscore}", "Score"]]),
            sort: sort.map(item => ({ ...item })),
        }));
        expect(getSortFromUrl(params)).toEqual(sort);
    });
});

describe("table links", () => {
    it("decodes literal and whole-query encoded routes once, including expert expressions and aliases", () => {
        const columns = new Map([["{getcities}+{getscore}", "Cities + score & 100%"]]);
        const selection = "*,#score>=1000";
        const query = getQueryString({ type:"DBNation", sel:selection, columns, sort:[] });
        for (const path of [query, encodeURIComponent(query)]) {
            const params = getTableQueryParams("?" + path);
            expect(getTableColumnsFromParams(params)).toEqual(columns);
            expect(params.get("sel")).toBe(selection);
        }
    });
    it("keeps plain view links and custom links compatible, and supports a vetted renderer", () => {
        const plain = getViewTableUrl({ type: "DBNation", sel: "*", columns: ["{getnation}"], sort: {idx: 0, dir: "asc"} });
        expect(new URLSearchParams(plain.split("?")[1]).get("sel")).toBe("*");
        const edit = getUrl("DBNation", "*", ["{getnation}"]);
        expect(new URLSearchParams(edit.split("?")[1]).get("col")).toBe("{getnation}");
        const styled = getViewTableUrl({
            type: "DBNation", sel: "*", columns: ["{getcities}"], columnRenderers: {"{getcities}": "comma"},
        });
        const params = new URLSearchParams(styled.split("?")[1]);
        expect(params.get("renderer")).toBe("0;comma");
        expect(getSelectionFromUrl(params, "DBNation")).toEqual({"": "*"});
    });
});
