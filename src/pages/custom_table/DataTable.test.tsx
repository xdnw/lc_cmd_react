import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable, type ConfigColumns, type DataTableHandle, type TableRenderModel, type TableRowSelection } from "./DataTable";
import type { TableBootstrapResult, TableDataProvider, TablePageResult, TableQueryState, TableRowId } from "./grid/types";
import { getConfigColumnDisplayText, renderConfigColumnValue } from "./legacyRendererNormalization";

vi.mock("react-virtuoso", () => ({
  TableVirtuoso: ({ totalCount, fixedHeaderContent, itemContent, components, rangeChanged, computeItemKey, fixedItemHeight }: {
    totalCount: number;
    fixedHeaderContent?: () => React.ReactNode;
    itemContent: (index: number) => React.ReactNode;
    rangeChanged?: (range: { startIndex: number; endIndex: number }) => void;
    computeItemKey?: (index: number) => React.Key;
    fixedItemHeight?: number;
    components?: {
      Table?: React.ComponentType<React.TableHTMLAttributes<HTMLTableElement>>;
      Scroller?: React.ComponentType<React.HTMLAttributes<HTMLDivElement>>;
      TableRow?: React.ComponentType<React.HTMLAttributes<HTMLTableRowElement>>;
    };
  }) => {
    const Table = components?.Table ?? ((props: React.TableHTMLAttributes<HTMLTableElement>) => <table {...props} />);
    const Scroller = components?.Scroller ?? ((props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />);
    const TableRow = components?.TableRow ?? ((props: React.HTMLAttributes<HTMLTableRowElement>) => <tr {...props} />);
    function handleRangeChangeClick() {
      rangeChanged?.({ startIndex: 40, endIndex: 80 });
    }
    return (
      <Scroller data-fixed-item-height={fixedItemHeight}>
        {rangeChanged ? (
          // eslint-disable-next-line react/jsx-no-bind -- Test mock exposes a synthetic Virtuoso range event.
          <button type="button" onClick={handleRangeChangeClick}>
            trigger-range-change
          </button>
        ) : null}
        <Table>
          <thead>{fixedHeaderContent?.()}</thead>
          <tbody>
            {Array.from({ length: totalCount }, (_, index) => (
              <TableRow key={String(computeItemKey?.(index) ?? index)} data-index={index} data-virtuoso-key={String(computeItemKey?.(index) ?? index)}>
                {itemContent(index)}
              </TableRow>
            ))}
          </tbody>
        </Table>
      </Scroller>
    );
  },
}));

const showDialogMock = vi.fn();

vi.mock("@/components/layout/DialogContext", () => ({
  useDialog: () => ({
    showDialog: showDialogMock,
  }),
}));

describe("legacyRendererNormalization", () => {
  beforeEach(() => {
    showDialogMock.mockReset();
  });

  it("renders plain text cells through the normalized column helper", () => {
    render(<>{renderConfigColumnValue("Alpha Beta", {
      row: ["Alpha Beta"],
      rowIdx: 0,
      rowId: "row-1",
      column: {
        title: "Name",
        index: 0,
        source: "client",
      },
      columnKey: "client:name",
    })}</>);

    expect(screen.getByText("Alpha Beta")).toBeTruthy();
  });

  it("returns rendered string labels while keeping raw inspect text available", () => {
    const display = getConfigColumnDisplayText(1234567, {
      row: [1234567],
      rowIdx: 0,
      rowId: "row-1",
      column: {
        title: "Status",
        index: 0,
        source: "client",
        cell: () => ({
          view: { kind: "text", text: "Rendered value" },
          inspectText: "1234567",
          copyText: "1234567",
          exportText: "1234567",
        }),
      },
      columnKey: "client:status",
    });

    expect(display).toBe("Rendered value");
  });
});

function createBootstrap(): TableBootstrapResult {
  return {
    columns: [
      {
        key: "placeholder:name",
        title: "Name",
        sortable: "text",
        filterable: true,
      },
    ],
    defaultSort: null,
    defaultVisibleColumnKeys: ["placeholder:name"],
    rowCount: 100,
  };
}

function createPageResult(overrides?: Partial<TablePageResult>): TablePageResult {
  return {
    totalRowCount: 100,
    filteredRowCount: 100,
    allFilteredRowsSelected: false,
    filteredRowIds: Array.from({ length: 100 }, (_, index) => `row-${index + 1}`),
    rows: [
      {
        id: "row-1",
        cells: {
          "placeholder:name": {
            view: { kind: "text", text: "Alpha" },
          },
        },
      },
    ],
    summaryByColumnKey: {},
    ...overrides,
  };
}

function createModel(provider: TableDataProvider, rawRow: string[] = ["Alpha"]): TableRenderModel {
  const columnsInfo: ConfigColumns[] = [
    {
      title: "Name",
      index: 0,
      key: "name",
      columnId: "placeholder:name",
      source: "placeholder",
      sortable: true,
      draggable: true,
    },
  ];

  return {
    provider,
    columnsInfo,
    getColumnKey: (column) => column.columnId ?? column.key ?? String(column.index),
    getColumnByKey: (columnKey) => columnsInfo.find((column) => (column.columnId ?? column.key) === columnKey),
    getRawRowById: () => rawRow,
    getSourceRowIndex: () => 0,
    renderCustomCell: () => null,
  };
}

function createSelection(selectedIds: ReadonlySet<TableRowId> = new Set()): TableRowSelection {
  return {
    getRowId: (_row, rowIdx) => rowIdx,
    selectedIds,
    onSelectedIdsChange: vi.fn(),
  };
}

function renderProviderBackedRowDetails({ details }: Parameters<NonNullable<React.ComponentProps<typeof DataTable>["renderRowDetails"]>>[0]) {
  if (details.status === "loading") {
    return <div>Loading row details...</div>;
  }

  if (details.status === "ready" && details.detailsRow?.cells["placeholder:name"]?.view.kind === "text") {
    return <div>{details.detailsRow.cells["placeholder:name"].view.text}</div>;
  }

  return <div>{details.status}</div>;
}

function renderStaticRowDetails() {
  return <div>details</div>;
}

describe("DataTable", () => {
  it("shows a loading state before the initial query resolves", async () => {
    let resolveQuery: ((result: TablePageResult) => void) | null = null;
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockImplementation(() => new Promise<TablePageResult>((resolve) => {
        resolveQuery = resolve;
      })),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    expect(screen.getByText("Loading table data...")).toBeTruthy();
    expect(screen.queryByText("No data to display")).toBeNull();

    await waitFor(() => {
      expect(resolveQuery).toBeTypeOf("function");
    });

    await act(async () => {
      resolveQuery?.(createPageResult());
    });

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });
  });

  it("does not rerun provider query for equivalent query state on rerender", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };
    const model = createModel(provider);
    const setColumns = vi.fn();
    const setSort = vi.fn();

    const { rerender } = render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={model}
        searchSet={new Set()}
        rowSelection={createSelection(new Set(["row-9"]))}
        setColumns={setColumns}
        setSort={setSort}
      />,
    );

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    rerender(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={model}
        searchSet={new Set()}
        rowSelection={createSelection(new Set(["row-9"]))}
        setColumns={setColumns}
        setSort={setSort}
      />,
    );

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
    });
  });

  it("does not rerun provider query when selection changes", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    function SelectionHarness() {
      const [selectedIds, setSelectedIds] = React.useState<Set<TableRowId>>(new Set());

      return (
        <DataTable
          table={{ current: null } as React.RefObject<DataTableHandle | null>}
          model={createModel(provider)}
          searchSet={new Set()}
          rowSelection={{
            ...createSelection(selectedIds),
            onSelectedIdsChange: setSelectedIds,
          }}
          setColumns={vi.fn()}
          setSort={vi.fn()}
        />
      );
    }

    render(<SelectionHarness />);

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("checkbox", { name: /toggle selection for row-1/i }));

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
    });
  });

  it("loads and renders expanded row details only after the user opens a row", async () => {
    let resolveRowDetails: ((result: NonNullable<Awaited<ReturnType<TableDataProvider["getRowDetails"]>>>) => void) | null = null;
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockImplementation(() => new Promise((resolve) => {
        resolveRowDetails = resolve;
      })),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        renderRowDetails={renderProviderBackedRowDetails}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    expect(provider.getRowDetails).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /show details for row-1/i }));
    });

    expect(screen.getByText("Loading row details...")).toBeTruthy();

    await act(async () => {
      resolveRowDetails?.({
        id: "row-1",
        cells: {
          "placeholder:name": {
            view: { kind: "text", text: "Alpha details" },
          },
        },
      });
    });

    await waitFor(() => {
      expect(provider.getRowDetails).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Alpha details")).toBeTruthy();
    });
  });

  it("keeps row-detail tables bounded to the virtual viewport", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockImplementation(async (state: TableQueryState) => {
        const start = state.viewport?.start ?? 0;
        const end = state.viewport?.end ?? 0;
        const rows: TablePageResult["rows"] = Array.from({ length: Math.max(0, end - start) }, (_, index) => {
          const rowNumber = start + index + 1;
          return {
            id: `row-${rowNumber}`,
            cells: {
              "placeholder:name": {
                view: { kind: "text", text: `Row ${rowNumber}` },
              },
            },
          };
        });

        return createPageResult({
          rows,
        });
      }),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(Array.from({ length: 100 }, (_, index) => `row-${index + 1}`)),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        renderRowDetails={renderStaticRowDetails}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Row 41")).toBeTruthy();
    });
    expect(screen.queryByText("Row 100")).toBeNull();
  });

  it("loads expanded row details only for loaded viewport rows", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockImplementation(async (state: TableQueryState) => {
        const start = state.viewport?.start ?? 0;
        const end = state.viewport?.end ?? 0;
        return createPageResult({
          rows: Array.from({ length: Math.max(0, end - start) }, (_, index) => {
            const rowNumber = start + index + 1;
            return {
              id: `row-${rowNumber}`,
              cells: {
                "placeholder:name": {
                  view: { kind: "text", text: `Row ${rowNumber}` },
                },
              },
            };
          }),
        });
      }),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(Array.from({ length: 100 }, (_, index) => `row-${index + 1}`)),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        renderRowDetails={renderStaticRowDetails}
        expandedRowIds={Array.from({ length: 100 }, (_, index) => `row-${index + 1}`)}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Row 41")).toBeTruthy();
    });

    await waitFor(() => {
      expect(provider.getRowDetails).toHaveBeenCalledTimes(41);
    });
  });

  it("keeps the table mounted during follow-up queries after the first page resolves", async () => {
    let resolveInitialQuery: ((result: TablePageResult) => void) | null = null;
    let resolveSecondQuery: ((result: TablePageResult) => void) | null = null;
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn()
        .mockImplementationOnce(() => new Promise<TablePageResult>((resolve) => {
          resolveInitialQuery = resolve;
        }))
        .mockImplementationOnce(() => new Promise<TablePageResult>((resolve) => {
          resolveSecondQuery = resolve;
        })),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(resolveInitialQuery).toBeTypeOf("function");
    });

    await act(async () => {
      resolveInitialQuery?.(createPageResult());
    });

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /name/i }));

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(2);
      expect(resolveSecondQuery).toBeTypeOf("function");
    });

    expect(screen.queryByText("Loading table data...")).toBeNull();
    expect(screen.getByRole("button", { name: /name/i })).toBeTruthy();

    await act(async () => {
      resolveSecondQuery?.(createPageResult());
    });

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });
  });

  it("preserves rendered rows during opted-in provider swaps until replacement rows resolve", async () => {
    let resolveSecondQuery: ((result: TablePageResult) => void) | null = null;
    const firstProvider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };
    const secondProvider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockImplementation(() => new Promise<TablePageResult>((resolve) => {
        resolveSecondQuery = resolve;
      })),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Beta"]] }),
    };

    const { rerender } = render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(firstProvider, ["Alpha"])}
        searchSet={new Set()}
        preserveRowsDuringModelUpdates
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    rerender(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(secondProvider, ["Beta"])}
        searchSet={new Set()}
        preserveRowsDuringModelUpdates
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(resolveSecondQuery).toBeTypeOf("function");
    });
    expect(screen.queryByText("Loading table data...")).toBeNull();
    expect(screen.getByText("Alpha")).toBeTruthy();

    await act(async () => {
      resolveSecondQuery?.(createPageResult({
        filteredRowIds: ["row-1"],
        rows: [
          {
            id: "row-1",
            cells: {
              "placeholder:name": {
                view: { kind: "text", text: "Beta" },
              },
            },
          },
        ],
      }));
    });

    await waitFor(() => {
      expect(screen.getByText("Beta")).toBeTruthy();
    });
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("does not publish a new table snapshot when only controlled expansion changes", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };
    const onSnapshotChange = vi.fn();
    const model = createModel(provider);

    const { rerender } = render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={model}
        searchSet={new Set()}
        renderRowDetails={renderStaticRowDetails}
        rowDetailsMode="client"
        expandedRowIds={[]}
        setColumns={vi.fn()}
        setSort={vi.fn()}
        onSnapshotChange={onSnapshotChange}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
      expect(onSnapshotChange).toHaveBeenCalled();
    });
    const snapshotCallsAfterInitialLoad = onSnapshotChange.mock.calls.length;

    await act(async () => {
      rerender(
        <DataTable
          table={{ current: null } as React.RefObject<DataTableHandle | null>}
          model={model}
          searchSet={new Set()}
          renderRowDetails={renderStaticRowDetails}
          rowDetailsMode="client"
          expandedRowIds={["row-1"]}
          setColumns={vi.fn()}
          setSort={vi.fn()}
          onSnapshotChange={onSnapshotChange}
        />,
      );
    });

    expect(screen.getByText("details")).toBeTruthy();
    expect(provider.query).toHaveBeenCalledTimes(1);
    expect(onSnapshotChange).toHaveBeenCalledTimes(snapshotCallsAfterInitialLoad);
  });

  it("reruns the provider query with a buffered window when the virtualized viewport reaches the edge", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(Array.from({ length: 100 }, (_, index) => `row-${index + 1}`)),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /trigger-range-change/i }));

    await waitFor(() => {
      expect(provider.query).toHaveBeenCalledTimes(2);
    });

    const secondCall = vi.mocked(provider.query).mock.calls[1]?.[0];
    expect(secondCall?.viewport).toEqual({ start: 0, end: 100 });
  });

  it("refreshes rendered cells when a new provider returns the same row ids with different cell content", async () => {
    const createProvider = (text: string): TableDataProvider => ({
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult({
        filteredRowIds: ["row-1"],
        rows: [
          {
            id: "row-1",
            cells: {
              "placeholder:name": {
                view: { kind: "text", text },
              },
            },
          },
        ],
      })),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [[text]] }),
    });

    const { rerender } = render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(createProvider("Alpha"), ["Alpha"])}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    rerender(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(createProvider("Beta"), ["Beta"])}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Beta")).toBeTruthy();
    });
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("opens the cell dialog with inspect text instead of the truncated display text", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult({
        filteredRowIds: ["row-1"],
        rows: [
          {
            id: "row-1",
            cells: {
              "placeholder:name": {
                view: { kind: "text", text: "1.2M" },
                inspectText: "1234567",
                exportText: "1234567",
                copyText: "1234567",
              },
            },
          },
        ],
      })),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["1234567"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider, ["1234567"])}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1.2M" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "1.2M" }));

    expect(showDialogMock).toHaveBeenCalledTimes(1);
    const dialogBody = showDialogMock.mock.calls[0]?.[1];
    expect(React.isValidElement(dialogBody)).toBe(true);
    if (React.isValidElement(dialogBody)) {
      expect((dialogBody as React.ReactElement<{ text: string }>).props.text).toBe("1234567");
    }
  });

  it("uses fixed index-owned virtual row geometry so scrollbar math does not depend on loaded data", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue(createBootstrap()),
      query: vi.fn().mockResolvedValue(createPageResult()),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(Array.from({ length: 100 }, (_, index) => `row-${index + 1}`)),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    const { container } = render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    expect(container.querySelector("[data-fixed-item-height=\"28\"]")).not.toBeNull();
    expect(container.querySelector('tr[data-virtuoso-key="0"]')).not.toBeNull();
    expect(container.querySelector('tr[data-virtuoso-key="row-1"]')).toBeNull();
  });

  it("renders short tables without the virtualized 70vh shell", async () => {
    const provider: TableDataProvider = {
      bootstrap: vi.fn().mockResolvedValue({
        ...createBootstrap(),
        rowCount: 1,
      }),
      query: vi.fn().mockResolvedValue(createPageResult({
        totalRowCount: 1,
        filteredRowCount: 1,
        filteredRowIds: ["row-1"],
      })),
      querySummary: vi.fn().mockResolvedValue({}),
      getRowDetails: vi.fn().mockResolvedValue(null),
      getFilteredRowIds: vi.fn().mockResolvedValue(["row-1"]),
      exportRows: vi.fn().mockResolvedValue({ columns: ["Name"], rows: [["Alpha"]] }),
    };

    render(
      <DataTable
        table={{ current: null } as React.RefObject<DataTableHandle | null>}
        model={createModel(provider)}
        searchSet={new Set()}
        setColumns={vi.fn()}
        setSort={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Alpha")).toBeTruthy();
    });

    expect(screen.queryByRole("button", { name: /trigger-range-change/i })).toBeNull();
  });
});
