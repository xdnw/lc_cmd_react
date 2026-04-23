import { describe, expect, it } from "vitest";
import {
    areTableCellModelsEqual,
    areTableCellViewsEqual,
    areTablePageResultsEqual,
    areTableSummaryByColumnKeyEqual,
} from "./renderState";
import type { TablePageResult, TableSummaryByColumnKey } from "./types";

function createCell(view: TablePageResult["rows"][number]["cells"][string]) {
    return view;
}

function createResult(overrides?: Partial<TablePageResult>): TablePageResult {
    return {
        totalRowCount: 4,
        filteredRowCount: 2,
        allFilteredRowsSelected: false,
        rows: [
            {
                id: 101,
                rowClass: "active",
                cells: {
                    name: createCell({
                        view: { kind: "text", text: "Rose" },
                        filterText: "Rose",
                        exportText: "Rose",
                    }),
                    damage: createCell({
                        view: { kind: "number", text: "123", value: 123 },
                        sortValue: 123,
                        filterText: "123",
                        exportText: "123",
                    }),
                    meta: createCell({
                        view: {
                            kind: "stack",
                            items: [
                                { kind: "link", text: "Wiki", href: "/wiki" },
                                {
                                    kind: "action",
                                    text: "Open",
                                    actionId: "open",
                                    args: { id: 101 },
                                },
                            ],
                        },
                        filterText: "Wiki Open",
                        exportText: "Wiki | Open",
                    }),
                },
            },
        ],
        summaryByColumnKey: {},
        ...overrides,
    };
}

describe("grid render state", () => {
    it("treats equal page results as reusable", () => {
        const left = createResult();
        const right = createResult({
            rows: [
                {
                    id: 101,
                    rowClass: "active",
                    cells: {
                        name: createCell({
                            view: { kind: "text", text: "Rose" },
                            filterText: "Rose",
                            exportText: "Rose",
                        }),
                        damage: createCell({
                            view: { kind: "number", text: "123", value: 123 },
                            sortValue: 123,
                            filterText: "123",
                            exportText: "123",
                        }),
                        meta: createCell({
                            view: {
                                kind: "stack",
                                items: [
                                    { kind: "link", text: "Wiki", href: "/wiki" },
                                    {
                                        kind: "action",
                                        text: "Open",
                                        actionId: "open",
                                        args: { id: 101 },
                                    },
                                ],
                            },
                            filterText: "Wiki Open",
                            exportText: "Wiki | Open",
                        }),
                    },
                },
            ],
        });

        expect(areTablePageResultsEqual(left, right)).toBe(true);
    });

    it("detects meaningful row content changes", () => {
        const left = createResult();
        const right = createResult({
            rows: [
                {
                    id: 101,
                    rowClass: "active",
                    cells: {
                        name: createCell({
                            view: { kind: "text", text: "Rose" },
                            filterText: "Rose",
                            exportText: "Rose",
                        }),
                        damage: createCell({
                            view: { kind: "number", text: "124", value: 124 },
                            sortValue: 124,
                            filterText: "124",
                            exportText: "124",
                        }),
                        meta: createCell({
                            view: {
                                kind: "stack",
                                items: [
                                    { kind: "link", text: "Wiki", href: "/wiki" },
                                    {
                                        kind: "action",
                                        text: "Open",
                                        actionId: "open",
                                        args: { id: 101 },
                                    },
                                ],
                            },
                            filterText: "Wiki Open",
                            exportText: "Wiki | Open",
                        }),
                    },
                },
            ],
        });

        expect(areTablePageResultsEqual(left, right)).toBe(false);
    });

    it("compares summaries and cell views structurally", () => {
        const leftSummary: TableSummaryByColumnKey = {
            damage: { sum: 100, avg: 50 },
        };
        const rightSummary: TableSummaryByColumnKey = {
            damage: { sum: 100, avg: 50 },
        };

        expect(areTableSummaryByColumnKeyEqual(leftSummary, rightSummary)).toBe(
            true,
        );
        expect(
            areTableCellViewsEqual(
                {
                    kind: "action",
                    text: "Open",
                    actionId: "open",
                    args: { id: 101, enabled: true },
                },
                {
                    kind: "action",
                    text: "Open",
                    actionId: "open",
                    args: { enabled: true, id: 101 },
                },
            ),
        ).toBe(true);
        expect(
            areTableCellModelsEqual(
                {
                    view: { kind: "text", text: "Rose" },
                    filterText: "Rose",
                    exportText: "Rose",
                },
                {
                    view: { kind: "text", text: "Rose" },
                    filterText: "Rose",
                    exportText: "Rose",
                },
            ),
        ).toBe(true);
    });
});
