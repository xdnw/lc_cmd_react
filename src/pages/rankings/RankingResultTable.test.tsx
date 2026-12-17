/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { useEffect, useState, type ReactNode } from "react";

import type { RankingResult } from "@/lib/apitypes";

import { RankingResultTable } from "./RankingResultTable";

vi.mock("./rankingHydration", () => ({
  createRankingHydrationRequest: () => null,
  parseRankingHydrationTable: () => ({
    nationNamesById: new Map<number, string>(),
    allianceNamesByNationId: new Map<number, string>(),
    allianceIdsByNationId: new Map<number, number>(),
    allianceNamesById: new Map<number, string>(),
  }),
  EMPTY_RANKING_HYDRATION_LOOKUP: {
    nationNamesById: new Map<number, string>(),
    allianceNamesByNationId: new Map<number, string>(),
    allianceIdsByNationId: new Map<number, number>(),
    allianceNamesById: new Map<number, string>(),
  },
}));

vi.mock("@/pages/custom_table/InMemoryDataTable", () => ({
  InMemoryDataTable: ({
    columnsInfo,
    data,
    getRowId,
    rowClassName,
    rowSelection,
    sourceSelection,
  }: {
    columnsInfo: Array<{ title: string; columnId?: string; key?: string; index: number }>;
    data: unknown[][];
    getRowId?: (row: unknown[], rowIdx: number) => number | string | null | undefined;
    rowClassName?: (row: unknown[], rowIdx: number) => string | undefined;
    rowSelection?: {
      selectedIds: ReadonlySet<number | string>;
      onSelectedIdsChange: (selectedIds: Set<number | string>) => void;
      copySelection?: {
        label?: string;
        serialize: (selectedIds: ReadonlySet<number | string>) => string;
      };
    };
    sourceSelection?: {
      value: string;
      label?: string;
    };
  }) => {
    const [rowsState, setRowsState] = useState(data);
    const [columnsState, setColumnsState] = useState(columnsInfo);

    useEffect(() => {
      setRowsState(data);
    }, [data]);

    useEffect(() => {
      setColumnsState(columnsInfo);
    }, [columnsInfo]);

    const toggleSelection = (row: unknown[], rowIdx: number) => {
      if (!rowSelection) {
        return;
      }

      const rowId = getRowId?.(row, rowIdx);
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

    const hideAmountColumn = () => {
      setColumnsState((current) => current.filter((column) => column.title !== "Amount"));
    };

    const resetColumns = () => {
      setColumnsState(columnsInfo);
    };

    return (
      <div>
        <div data-testid="columns-titles">{columnsState.map((column) => column.title).join("|")}</div>
        {sourceSelection ? <div data-testid="source-selection">{sourceSelection.label}:{sourceSelection.value}</div> : null}
        {rowSelection?.copySelection ? (
          <div data-testid="selected-copy">
            {(rowSelection.copySelection.label ?? "Copy selected rows")}:{rowSelection.copySelection.serialize(rowSelection.selectedIds)}
          </div>
        ) : null}
        <button type="button" onClick={hideAmountColumn}>hide amount</button>
        <button type="button" onClick={resetColumns}>reset columns</button>
        <button type="button" onClick={() => setRowsState((current) => [...current].reverse())}>reverse rows</button>
        {rowsState.map((row, rowIdx) => {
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
                  toggle {getRowId?.(row, rowIdx)}
                </button>
              ) : null}
            </div>
          );
        })}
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
        endpointDescription="Rank nations by something useful"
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
  it("normalizes stringified as-of timestamps and renders a heading summary", () => {
    renderSubject(createBaseResult({ asOfMs: "1767652918000" as unknown as number }));

    expect(screen.getByRole("heading", { name: "Ranking" })).toBeTruthy();
    expect(screen.getByText(/As of /i)).toBeTruthy();
    expect(screen.queryByText(/Kind:/i)).toBeNull();
    expect(screen.queryByText(/As Of:/i)).toBeNull();
  });

  it("can render summary metadata without repeating the page title", () => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RankingResultTable
          endpointLabel="Ranking"
          endpointDescription="Rank nations by something useful"
          showTitle={false}
          showDescription={false}
          result={createBaseResult({ asOfMs: "1767652918000" as unknown as number })}
          args={{}}
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole("heading", { name: "Ranking" })).toBeNull();
    expect(screen.queryByText("Rank nations by something useful")).toBeNull();
    expect(screen.getByText(/As of /i)).toBeTruthy();
  });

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

    expect(screen.getByTestId("columns-titles").textContent).toContain("Nation|Rank|Ranking|Amount|Price Per Unit|Alliance");

    fireEvent.click(screen.getByRole("button", { name: /hide amount/i }));
    expect(screen.getByTestId("columns-titles").textContent).toContain("Nation|Rank|Ranking|Price Per Unit|Alliance");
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
    expect(screen.getByTestId("columns-titles").textContent).toContain("Nation|Rank|Ranking|Amount|Price Per Unit|Alliance");
  });

  it("retains checked identities across an actual source reorder, clears a changed population", () => {
    const client = createQueryClient();
    const { rerender } = renderSubject(createBaseResult(), client);
    fireEvent.click(screen.getByRole("button", { name: "toggle 2" }));
    const update = (result: RankingResult, args = { known: "1" }) => rerender(
      <QueryClientProvider client={client}><RankingResultTable endpointLabel="Ranking" result={result} args={args} /></QueryClientProvider>,
    );
    update(createBaseResult({ keyIds: [2, 1], valueColumns: [{ kind: "PRIMARY", format: "NUMBER", values: [20, 10] }] }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:2");
    update(createBaseResult({ keyIds: [2, 3] }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:");
    fireEvent.click(screen.getByRole("button", { name: "toggle 2" }));
    update(createBaseResult({ keyIds: [2, 3], keyType: "ALLIANCE" }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected alliances:");
  });

  it("clears grouped selection when the contributing population changes despite identical alliance IDs", () => {
    const client = createQueryClient();
    const result = createBaseResult({ keyType: "ALLIANCE" });
    const subject = (nations: string) => <QueryClientProvider client={client}>
      <RankingResultTable endpointLabel="Ranking" result={result} args={{nations}} />
    </QueryClientProvider>;
    const {rerender} = render(subject("1,2"));
    fireEvent.click(screen.getByRole("button", {name: "toggle 2"}));
    rerender(subject("2,1"));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected alliances:AA:2");
    rerender(subject("1,3"));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected alliances:");
  });

  it("keeps war-cost checks on metric changes and coalition reorder, but not changed roles or restrictions", () => {
    const client = createQueryClient();
    const result = createBaseResult({ kind: "WAR_COST" });
    const subject = (args: Record<string, string>) => <QueryClientProvider client={client}>
      <RankingResultTable endpointLabel="War cost" result={result} args={args} />
    </QueryClientProvider>;
    const original = { coalition1: "nation:1,nation:2", coalition2: "AA:5", allowed_alliances: "AA:4,AA:5", stat: "VALUE" };
    const { rerender } = render(subject(original));
    fireEvent.click(screen.getByRole("button", { name: "toggle 2" }));
    rerender(subject({ ...original, coalition1: "nation:2, nation:1", stat: "INFRA" }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:2");
    rerender(subject({ ...original, coalition2: "AA:6" }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:");
    fireEvent.click(screen.getByRole("button", { name: "toggle 2" }));
    rerender(subject({ ...original, coalition2: "AA:6", allowed_alliances: "AA:4" }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:");
    fireEvent.click(screen.getByRole("button", { name: "toggle 2" }));
    rerender(subject({ ...original, coalition2: "AA:6", allowed_alliances: "AA:4", onlyRankCoalition1: "True" }));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected nations:");
  });

  it("clears grouped production checks when a new snapshot represents a different contributing population", () => {
    const client = createQueryClient();
    const result = createBaseResult({ kind: "PRODUCTION", keyType: "ALLIANCE" });
    const subject = (snapshotDate: string) => <QueryClientProvider client={client}>
      <RankingResultTable endpointLabel="Production" result={result} args={{ nationList: "AA:5", snapshotDate }} />
    </QueryClientProvider>;
    const { rerender } = render(subject("timestamp:1767652918000"));
    fireEvent.click(screen.getByRole("button", { name: "toggle 2" }));
    rerender(subject("timestamp:1767739318000"));
    expect(screen.getByTestId("selected-copy").textContent).toBe("Copy selected alliances:");
  });

  it("keeps highlighted rows highlighted after shared-table reorder", () => {
    renderSubject(createBaseResult({ keyIds: [1, 2], highlightedIds: [2] }));

    expect(screen.getByTestId("row-Nation #2").className).toContain("bg-blue-100/80");

    fireEvent.click(screen.getByRole("button", { name: /reverse rows/i }));

    expect(screen.getByTestId("row-Nation #2").className).toContain("bg-blue-100/80");
  });
});
