/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import type { RankingResult } from "@/lib/apitypes";

import { RankingResultTable } from "./RankingResultTable";

vi.mock("./rankingHydration", () => ({
  createRankingHydrationRequest: () => null,
  parseRankingHydrationTable: () => ({
    nationNamesById: new Map<number, string>(),
    allianceNamesByNationId: new Map<number, string>(),
    allianceNamesById: new Map<number, string>(),
  }),
  EMPTY_RANKING_HYDRATION_LOOKUP: {
    nationNamesById: new Map<number, string>(),
    allianceNamesByNationId: new Map<number, string>(),
    allianceNamesById: new Map<number, string>(),
  },
}));

vi.mock("@/pages/custom_table/DataTable", () => ({
  DataTable: ({
    columnsInfo,
    data,
    rowClassName,
    rowSelection,
    setData,
  }: {
    columnsInfo: Array<{ title: string }>;
    data: unknown[][];
    rowClassName?: (row: unknown[], rowIdx: number) => string | undefined;
    rowSelection?: {
      getRowId: (row: unknown[], rowIdx: number) => number | string | null | undefined;
      selectedIds: ReadonlySet<number | string>;
      onSelectedIdsChange: (selectedIds: Set<number | string>) => void;
    };
    setData: (nextData: unknown[][]) => void;
  }) => {
    const toggleSelection = (row: unknown[], rowIdx: number) => {
      if (!rowSelection) {
        return;
      }

      const rowId = rowSelection.getRowId(row, rowIdx);
      if (rowId == null) {
        return;
      }

      const nextSelectedIds = new Set(rowSelection.selectedIds);
      if (nextSelectedIds.has(rowId)) {
        nextSelectedIds.delete(rowId);
      } else {
        nextSelectedIds.add(rowId);
      }

      rowSelection.onSelectedIdsChange(nextSelectedIds);
    };

    return (
      <div>
        <div data-testid="columns-titles">{columnsInfo.map((column) => column.title).join("|")}</div>
        <button type="button" onClick={() => setData([...data].reverse())}>reverse rows</button>
        {data.map((row, rowIdx) => {
          const rowLabel = String(row[0]);
          const rowCssClass = rowClassName?.(row, rowIdx) ?? "";
          return (
            <div key={`${rowLabel}-${rowIdx}`} data-testid={`row-${rowLabel}`} className={rowCssClass}>
              <span>{rowLabel}</span>
              {rowSelection ? (
                <button
                  type="button"
                  onClick={() => toggleSelection(row, rowIdx)}
                >
                  toggle {rowSelection.getRowId(row, rowIdx)}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  },
}));

vi.mock("@/pages/custom_table/TableToolbar", () => ({
  TableToolbar: ({
    rowSelection,
    columnCustomization,
    leadingActions,
  }: {
    rowSelection?: {
      selectedIds: ReadonlySet<number | string>;
      copySelection?: {
        label?: string;
        serialize: (selectedIds: ReadonlySet<number | string>) => string;
      };
    };
    columnCustomization?: {
      items: Array<{ id: string; title: string; rawTitle?: string | null }>;
      availableItems?: Array<{ id: string; title: string; rawTitle?: string | null }>;
      onApply: (items: Array<{ id: string; title: string; rawTitle?: string | null }>) => void;
    };
    leadingActions?: ReactNode;
  }) => {
    const hideAmountColumn = () => {
      if (!columnCustomization) {
        return;
      }

      const nextItems = columnCustomization.items.filter((item) => {
        const title = (item.rawTitle ?? item.title).trim();
        return title !== "Amount";
      });
      columnCustomization.onApply(nextItems);
    };

    const resetColumns = () => {
      if (!columnCustomization?.availableItems) {
        return;
      }

      columnCustomization.onApply(columnCustomization.availableItems.map((item) => ({ ...item })));
    };

    return (
      <div>
        {leadingActions}
        {rowSelection?.copySelection ? (
          <div data-testid="selected-copy">
            {(rowSelection.copySelection.label ?? "Copy selected rows")}:{rowSelection.copySelection.serialize(rowSelection.selectedIds)}
          </div>
        ) : null}
        {columnCustomization ? (
          <>
            <button type="button" onClick={hideAmountColumn}>hide amount</button>
            <button type="button" onClick={resetColumns}>reset columns</button>
          </>
        ) : null}
      </div>
    );
  },
}));

function createBaseResult(overrides?: Partial<RankingResult>): RankingResult {
  return {
    kind: "NATION_ATTRIBUTE",
    keyType: "NATION",
    keyIds: [1, 2],
    valueColumns: [
      {
        kind: "PRIMARY",
        format: "NUMBER",
        values: [10, 20],
      },
    ],
    sectionRanges: [
      {
        kind: "NATIONS",
        rowOffset: 0,
        rowCount: 2,
      },
    ],
    highlightedIds: [2],
    asOfMs: 0,
    ...overrides,
  };
}

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function renderSubject(result: RankingResult, queryClient = createQueryClient()) {
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <RankingResultTable
        endpointLabel="Ranking"
        result={result}
        args={{ known: "1" }}
      />
    </QueryClientProvider>,
  );

  return {
    ...rendered,
    queryClient,
  };
}

describe("RankingResultTable interactions", () => {
  it("serializes selected nation ids and alliance ids using shared copy-selection wiring", () => {
    const nationRender = renderSubject(createBaseResult({ keyType: "NATION", keyIds: [5, 1] }));

    fireEvent.click(screen.getByRole("button", { name: /toggle 5/i }));
    fireEvent.click(screen.getByRole("button", { name: /toggle 1/i }));

    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:1,5");

    nationRender.unmount();

    renderSubject(createBaseResult({ keyType: "ALLIANCE", keyIds: [7, 2], highlightedIds: [] }));

    fireEvent.click(screen.getByRole("button", { name: /toggle 7/i }));
    fireEvent.click(screen.getByRole("button", { name: /toggle 2/i }));

    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected alliances:AA:2,AA:7");
  });

  it("keeps multi-value columns distinct across customization and rerender", () => {
    const result = createBaseResult({
      keyIds: [1],
      valueColumns: [
        { kind: "PRIMARY", format: "NUMBER", values: [10] },
        { kind: "AMOUNT", format: "COUNT", values: [3] },
        { kind: "PRICE_PER_UNIT", format: "MONEY", values: [5] },
      ],
      sectionRanges: [{ kind: "NATIONS", rowOffset: 0, rowCount: 1 }],
      highlightedIds: [],
    });

    const queryClient = createQueryClient();
    const { rerender } = renderSubject(result, queryClient);

    expect(screen.getByTestId("columns-titles").textContent).toContain("Nation|Ranking|Amount|Price Per Unit");

    fireEvent.click(screen.getByRole("button", { name: /hide amount/i }));
    expect(screen.getByTestId("columns-titles").textContent).toContain("Nation|Ranking|Price Per Unit");
    expect(screen.getByTestId("columns-titles").textContent).not.toContain("Price Per UnitAmount");

    rerender(
      <QueryClientProvider client={queryClient}>
        <RankingResultTable
          endpointLabel="Ranking"
          result={{
            ...result,
            valueColumns: result.valueColumns.map((column) => ({ ...column })),
          }}
          args={{ known: "1" }}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /reset columns/i }));
    expect(screen.getByTestId("columns-titles").textContent).toContain("Nation|Ranking|Amount|Price Per Unit");
  });

  it("keeps highlighted rows highlighted after shared-table reorder", () => {
    renderSubject(createBaseResult({ keyIds: [1, 2], highlightedIds: [2] }));

    expect(screen.getByTestId("row-Nation #2").className).toContain("bg-blue-100/80");

    fireEvent.click(screen.getByRole("button", { name: /reverse rows/i }));

    expect(screen.getByTestId("row-Nation #2").className).toContain("bg-blue-100/80");
  });
});
