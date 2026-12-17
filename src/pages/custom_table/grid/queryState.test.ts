import { describe, expect, it } from "vitest";
import type { TableQueryState } from "./types";
import {
    createTableQueryStateOverride,
    parseTablePageSizeQueryState,
    parseTableQueryState,
    serializeTableDataQueryState,
    serializeTablePageSizeQueryState,
    serializeTableQueryState,
} from "./queryState";

const DEFAULTS: Partial<TableQueryState> = {
    sort: { key: "end", dir: "desc" },
    filters: {},
    pageSize: 10,
    visibleColumnKeys: ["name", "start", "end"],
    columnOrderKeys: ["name", "start", "end", "status"],
};

function createState(overrides?: Partial<TableQueryState>): TableQueryState {
    return {
        sort: { key: "end", dir: "desc" },
        filters: {},
        pageIndex: 0,
        pageSize: 10,
        visibleColumnKeys: ["name", "start", "end"],
        columnOrderKeys: ["name", "start", "end", "status"],
        expandedRowIds: [],
        selectedRowIds: [],
        ...overrides,
    };
}

describe("grid query state", () => {
    it("round-trips ordered criteria and explicit clearing; precedence affects the data key", () => {
        const sort = [{ key: "wars", dir: "asc" as const }, { key: "end", dir: "desc" as const }];
        const state = createState({ sort });
        expect(parseTableQueryState(serializeTableQueryState(state, DEFAULTS))?.sort).toEqual(sort);
        expect(serializeTableDataQueryState(state)).not.toBe(serializeTableDataQueryState({ ...state, sort: [...sort].reverse() }));
        expect(parseTableQueryState(serializeTableQueryState({ sort: null }, DEFAULTS))).toEqual({ sort: null });
    });

    it("drops default and transient controller fields", () => {
        const state = createState({
            pageIndex: 4,
            expandedRowIds: [101],
            selectedRowIds: [202],
        });

        expect(createTableQueryStateOverride(state, DEFAULTS)).toBeNull();
        expect(serializeTableQueryState(state, DEFAULTS)).toBeNull();
    });

    it("round-trips non-default sort, filters, page size, and column state", () => {
        const state = createState({
            sort: { key: "wars", dir: "asc" },
            filters: {
                category: "  GREAT ",
                name: "Epic",
                ignored: "   ",
            },
            pageSize: "all",
            visibleColumnKeys: ["name", "total", "name"],
            columnOrderKeys: ["total", "name", "status", "name"],
            selectedRowIds: [42],
        });

        const serialized = serializeTableQueryState(state, DEFAULTS);

        expect(serialized).not.toBeNull();
        expect(parseTableQueryState(serialized)).toEqual({
            sort: { key: "wars", dir: "asc" },
            filters: {
                category: "GREAT",
                name: "Epic",
            },
            pageSize: "all",
            visibleColumnKeys: ["name", "total"],
            columnOrderKeys: ["total", "name", "status"],
        });
    });

    it("ignores invalid payloads", () => {
        expect(parseTableQueryState("{")).toBeNull();
        expect(
            parseTableQueryState(
                JSON.stringify({
                    sort: { key: "", dir: "sideways" },
                    filters: { category: "   " },
                    pageSize: 15,
                    visibleColumnKeys: [],
                    columnOrderKeys: [1, 2, 3],
                }),
            ),
        ).toBeNull();
    });

    it("round-trips page-size-only route persistence", () => {
        expect(serializeTablePageSizeQueryState(10)).toBeNull();

        const serialized = serializeTablePageSizeQueryState("all");

        expect(serialized).toBe(JSON.stringify({ pageSize: "all" }));
        expect(parseTablePageSizeQueryState(serialized)).toBe("all");
        expect(
            parseTablePageSizeQueryState(
                JSON.stringify({
                    sort: { key: "wars", dir: "asc" },
                    pageSize: 25,
                }),
            ),
        ).toBe(25);
    });

    it("includes viewport and page state in the internal data-query signature", () => {
        const baseState = createState({
            pageSize: "all",
            viewport: { start: 0, end: 40 },
        });
        const nextViewportState = createState({
            pageSize: "all",
            viewport: { start: 40, end: 80 },
        });
        const nextPageState = createState({
            pageIndex: 2,
            pageSize: 25,
        });

        expect(serializeTableDataQueryState(baseState)).not.toBeNull();
        expect(serializeTableDataQueryState(baseState)).not.toBe(serializeTableQueryState(baseState, DEFAULTS));
        expect(serializeTableDataQueryState(baseState)).not.toBe(serializeTableDataQueryState(nextViewportState));
        expect(serializeTableDataQueryState(baseState)).not.toBe(serializeTableDataQueryState(nextPageState));
    });
});
