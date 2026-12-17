import { describe, expect, it } from "vitest";
import { createInMemoryTableProvider } from "./inMemoryProvider";
import type { TableQueryState } from "../types";

type Row = {
    id: number;
    name: string;
    score: number;
};

const ROWS: Row[] = Array.from({ length: 120 }, (_, index) => ({
    id: index + 1,
    name: `Row ${index + 1}`,
    score: 1000 - index,
}));

function createState(overrides?: Partial<TableQueryState>): TableQueryState {
    return {
        sort: { key: "score", dir: "desc" },
        filters: {},
        pageIndex: 0,
        pageSize: 10,
        visibleColumnKeys: ["name", "score"],
        columnOrderKeys: ["name", "score"],
        expandedRowIds: [],
        selectedRowIds: [],
        ...overrides,
    };
}

describe("inMemory grid provider", () => {
    it("applies every ordered criterion to paging, full IDs and export, including unknowns and stable ties", async () => {
        const rows = [
            { id: 1, score: 20, name: "Z" },
            { id: 2, score: 10, name: "B" },
            { id: 3, score: 10, name: "A" },
            { id: 4, score: 10, name: "A" },
            { id: 5, score: null, name: "Z" },
            { id: 6, score: NaN, name: "A" },
        ];
        const provider = createInMemoryTableProvider({
            rows, getRowId: row => row.id,
            columns: [
                { key: "score", title: "Score", sortable: "number", filterable: true,
                    getCell: row => ({ view: { kind: "text", text: String(row.score) }, sortValue: row.score }) },
                { key: "name", title: "Name", sortable: "text", filterable: true,
                    getCell: row => ({ view: { kind: "text", text: row.name }, sortValue: row.name, exportText: String(row.id) }) },
            ],
        });
        const asc = createState({ sort: [{ key: "score", dir: "desc" }, { key: "name", dir: "asc" }], pageSize: "all", viewport: { start: 0, end: 1 } });
        const desc = createState({ ...asc, sort: [{ key: "score", dir: "desc" }, { key: "name", dir: "desc" }] });
        expect((await provider.query(asc)).filteredRowIds).toEqual([1, 3, 4, 2, 6, 5]);
        // Same first page does not imply the full order is identical.
        expect((await provider.query(desc)).filteredRowIds).toEqual([1, 2, 3, 4, 5, 6]);
        expect(await provider.getFilteredRowIds(asc)).toEqual([1, 3, 4, 2, 6, 5]);
        expect((await provider.exportRows(desc)).rows.map(row => row[0])).toEqual(["1", "2", "3", "4", "5", "6"]);
        expect((await provider.query({ ...asc, sort: null })).filteredRowIds).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it("filters a numeric measure exactly and searches across columns before sorting and exporting", async () => {
        const rows = [{id: 1, name: "Cedar North", score: 100}, {id: 2, name: "Cedar South", score: 900},
            {id: 3, name: "North Coast", score: null}, {id: 4, name: "Cedar Far", score: 1200}];
        const provider = createInMemoryTableProvider({rows, getRowId: row => row.id, columns: [
            {key: "name", title: "Nation", filterable: true, sortable: "text",
                getCell: row => ({view: {kind: "text", text: row.name}})},
            {key: "score", title: "Score", filterable: true, sortable: "number",
                getCell: row => ({view: {kind: "text", text: String(row.score)}, sortValue: row.score, exportText: String(row.score)})},
        ]});
        const state = createState({filters: {"$search": "cedar", score: ">800"}, selectedRowIds: [1, 4]});
        expect((await provider.query(state)).filteredRowIds).toEqual([4, 2]);
        expect((await provider.exportRows(state)).rows).toEqual([["Cedar Far", "1200"], ["Cedar South", "900"]]);
        const restricted = { ...state, matchingRowIds: [2, 3] };
        expect((await provider.query(restricted)).filteredRowIds).toEqual([2]);
        expect((await provider.query(restricted)).totalRowCount).toBe(4);
        expect((await provider.exportRows(restricted)).rows).toEqual([["Cedar South", "900"]]);
        expect((await provider.exportRows(restricted, [1, 4])).rows).toEqual([["Cedar Far", "1200"], ["Cedar North", "100"]]);
        expect(await provider.getFilteredRowIds({ ...restricted, matchingRowIds: [] })).toEqual([]);
        await expect(provider.exportRows(restricted, [1, 99])).rejects.toThrow(/unavailable/);
        await expect(provider.exportRows(restricted, ["1"])).rejects.toThrow(/unavailable/);
        expect(await provider.getFilteredRowIds(createState({filters: {score: "!=100"}}))).toEqual([4, 2]);
    });

    it("keeps all-rows mode bounded to the requested viewport", async () => {
        const provider = createInMemoryTableProvider({
            rows: ROWS,
            getRowId: (row) => row.id,
            columns: [
                {
                    key: "name",
                    title: "Name",
                    sortable: "text",
                    filterable: true,
                    summary: null,
                    getCell: (row) => ({
                        view: { kind: "text", text: row.name },
                        filterText: row.name,
                        exportText: row.name,
                    }),
                },
                {
                    key: "score",
                    title: "Score",
                    sortable: "number",
                    filterable: false,
                    summary: "sum-avg",
                    getCell: (row) => ({
                        view: { kind: "number", text: String(row.score), value: row.score },
                        sortValue: row.score,
                        filterText: String(row.score),
                        exportText: String(row.score),
                    }),
                },
            ],
            defaultSort: { key: "score", dir: "desc" },
        });

        const result = await provider.query(
            createState({
                pageSize: "all",
                viewport: { start: 20, end: 36 },
            }),
        );

        expect(result.filteredRowCount).toBe(120);
        expect(result.rows).toHaveLength(16);
        expect(result.windowStart).toBe(20);
        expect(result.rows[0]?.id).toBe(21);
        expect(result.rows[result.rows.length - 1]?.id).toBe(36);
        const fallback = await provider.query(createState({ pageSize: "all", viewport: { start: 200, end: 240 } }));
        expect(fallback.windowStart).toBe(0);
        expect(fallback.rows[0]?.id).toBe(1);
        expect(fallback.filteredRowIds).toBe(result.filteredRowIds);
    });

    it("reuses query and summary results for equivalent filter matches", async () => {
        const provider = createInMemoryTableProvider({
            rows: ROWS,
            getRowId: (row) => row.id,
            columns: [
                {
                    key: "name",
                    title: "Name",
                    sortable: "text",
                    filterable: true,
                    summary: null,
                    getCell: (row) => ({
                        view: { kind: "text", text: row.name },
                        filterText: row.name,
                        exportText: row.name,
                    }),
                },
                {
                    key: "score",
                    title: "Score",
                    sortable: "number",
                    filterable: false,
                    summary: "sum-avg",
                    getCell: (row) => ({
                        view: { kind: "number", text: String(row.score), value: row.score },
                        sortValue: row.score,
                        filterText: String(row.score),
                        exportText: String(row.score),
                    }),
                },
            ],
            defaultSort: { key: "score", dir: "desc" },
        });

        const firstQuery = await provider.query(
            createState({ filters: { name: "r" } }),
        );
        const secondQuery = await provider.query(
            createState({ filters: { name: "ro" } }),
        );

        expect(secondQuery).toBe(firstQuery);

        const firstSummary = await provider.querySummary(
            createState({ filters: { name: "r" } }),
        );
        const secondSummary = await provider.querySummary(
            createState({ filters: { name: "ro" } }),
        );

        expect(secondSummary).toBe(firstSummary);
    });
});
