/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AbstractTableWithButtons, type TableProps } from "./AbstractTable";
import { BackendError } from "@/lib/queries";

vi.mock("@tanstack/react-query", async () => ({
  ...await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query"),
  useQuery: () => ({ data: undefined, error: null }),
}));

vi.mock("@/components/layout/DialogContext", () => ({
  useDialog: () => ({
    showDialog: vi.fn(),
  }),
}));

vi.mock("./PlaceholderTabs", () => ({
  PlaceholderTabs: ({ defSelection }: { defSelection: Record<string, string> }) => <div data-testid="inline-draft">{defSelection[""]}</div>,
}));

vi.mock("./DataTable", () => ({
  DataTable: function MockDataTable({ model }: { model: { columnsInfo: Array<{ title: string }>; getRawRowById: (id: number) => unknown } }) {
    return <><div data-testid="data-table-columns">{model.columnsInfo.map((column) => column.title).join("|")}</div><div data-testid="data-table-row">{JSON.stringify(model.getRawRowById(0))}</div></>;
  },
}));

vi.mock("./TableToolbar", () => ({
  TableToolbar: function MockTableToolbar({ columnCustomization, leadingActions }: { columnCustomization?: { items: Array<{ removable?: boolean }>; onApply: (items: unknown[]) => void }; leadingActions?: React.ReactNode }) {
    const handleApply = () => {
      if (!columnCustomization) {
        return;
      }

      if (columnCustomization.items.some(item => item.removable)) columnCustomization.onApply(columnCustomization.items.slice(0, 1));
      else columnCustomization.onApply([...columnCustomization.items, { id: "placeholder:{getscore}", source: "placeholder", value: "{getscore}", rawTitle: "Score", title: "Score" }]);
    };

    return (
      <div>
        {leadingActions}
        {columnCustomization ? (
          <button
            type="button"
            onClick={handleApply}
          >
            apply-customization
          </button>
        ) : null}
      </div>
    );
  },
}));

vi.mock("./GoogleSheetsAction", () => ({
  GoogleSheets: () => null,
}));

function createTableProps({ rowSelection }: { rowSelection?: TableProps["rowSelection"] } = {}): TableProps {
  return {
    type: "Conflict",
    selection: { "": "*" },
    columns: new Map([
      ["{getid}", "ID"],
      ["{getname}", "Name"],
    ]),
    sort: undefined,
    rowSelection,
  };
}

function createRowSelection(tag: string): NonNullable<TableProps["rowSelection"]> {
  return {
    getRowId: () => null,
    selectedIds: new Set(),
    onSelectedIdsChange: () => undefined,
    debugTagPrefix: tag,
  };
}

function renderSubject(getTableProps: () => TableProps = createTableProps, load = true, initial?: unknown) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  const fetch = vi.spyOn(queryClient, "fetchQuery");
  if (load) {
    if (initial) fetch.mockResolvedValueOnce(initial as never);
    else fetch.mockRejectedValueOnce(new BackendError("manager is null"));
  }
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AbstractTableWithButtons load={load} getTableProps={getTableProps} />
      </MemoryRouter>
    </QueryClientProvider>
  );

  return {
    ...rendered,
    queryClient,
    fetch,
  };
}

describe("AbstractTableWithButtons", () => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("retains the committed table during Generate and commits replacement, addition, reorder and aliases together", async () => {
    let props = createTableProps();
    const { fetch } = renderSubject(() => props, false);
    fetch.mockResolvedValueOnce({
      data: { cells: [["{getid}", "{getname}"], [1, "Alice"]] },
    } as never);
    fireEvent.click(screen.getByRole("button", { name: "Generate Table" }));
    await waitFor(() => expect(screen.getByTestId("data-table-row").textContent).toBe('[1,"Alice"]'));

    props = { ...props, columns: new Map([["{getname}", "Nation"], ["{getscore}", "Score"], ["{getid}", "Number"]]) };
    let resolve!: (value: unknown) => void;
    fetch.mockReturnValueOnce(new Promise(r => { resolve = r; }) as never);
    fireEvent.click(screen.getByRole("button", { name: "Generate Table" }));
    expect(screen.getByTestId("data-table-columns").textContent).toBe("ID|Name");
    expect(screen.getByTestId("data-table-row").textContent).toBe('[1,"Alice"]');
    await act(async () => resolve({ data: { cells: [["{getname}", "{getscore}", "{getid}"], ["Alice", 42, 1]] } }));
    await waitFor(() => expect(screen.getByTestId("data-table-columns").textContent).toBe("Nation|Score|Number"));
    expect(screen.getByTestId("data-table-row").textContent).toBe('["Alice",42,1]');
    // Pure reordering must not be swallowed by order-insensitive Map equality.
    props = { ...props, columns: new Map([["{getscore}", "Score"], ["{getname}", "Nation"], ["{getid}", "Number"]]) };
    fetch.mockResolvedValueOnce({ data: { cells: [["{getscore}", "{getname}", "{getid}"], [42, "Alice", 1]] } } as never);
    fireEvent.click(screen.getByRole("button", { name: "Generate Table" }));
    await waitFor(() => expect(screen.getByTestId("data-table-columns").textContent).toBe("Score|Nation|Number"));
    expect(screen.getByTestId("data-table-row").textContent).toBe('[42,"Alice",1]');
    // A response for another projection cannot overwrite the committed result.
    props = { ...props, columns: new Map([["{getname}", "Changed"]]) };
    fetch.mockResolvedValueOnce({ data: { cells: [["{getscore}"], [42]] } } as never);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Generate Table" })));
    expect(screen.getByTestId("data-table-columns").textContent).toBe("Score|Nation|Number");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("renders an inline retryable backend error instead of crashing the route", async () => {
    renderSubject();
    expect((await screen.findByRole("alert")).textContent).toContain("manager is null");
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
  });

  it("keeps load-mode result during customization, including failures; commits a valid empty replacement", async () => {
    const { fetch } = renderSubject(createTableProps, true, {
      data: { cells: [["{getid}", "{getname}"], [1, "Alice"]] },
    });
    await screen.findByTestId("data-table-row");
    let resolve!: (value: unknown) => void;
    fetch.mockReturnValueOnce(new Promise(r => { resolve = r; }) as never);
    fireEvent.click(screen.getByRole("button", { name: "apply-customization" }));
    expect(screen.getByTestId("data-table-columns").textContent).toBe("ID|Name");
    expect(screen.getByTestId("data-table-row").textContent).toBe('[1,"Alice"]');
    await act(async () => resolve({ data: { cells: [["{getid}"], [null]], errors: [{ col: 0, row: null, msg: "Invalid measure" }] } }));
    expect((await screen.findByRole("alert")).textContent).toContain("Invalid measure");
    expect(screen.getByTestId("data-table-columns").textContent).toBe("ID|Name");
    fetch.mockResolvedValueOnce({ data: { cells: [["{getid}"]] } } as never);
    fireEvent.click(screen.getByRole("button", { name: "apply-customization" }));
    await waitFor(() => expect(screen.getByTestId("data-table-columns").textContent).toBe("ID"));
  });

  it("preserves customized columns when load-mode parents rerender with new chrome props", async () => {
    const firstSelection = createRowSelection("first");
    const secondSelection = createRowSelection("second");
    const firstGetTableProps = () => createTableProps({ rowSelection: firstSelection });
    const secondGetTableProps = () => createTableProps({ rowSelection: secondSelection });
    const { queryClient, rerender, fetch } = renderSubject(firstGetTableProps, true, {
      data: { cells: [["{getid}", "{getname}"], [1, "Alice"]] },
    });
    await screen.findByTestId("data-table-columns");
    fetch.mockResolvedValueOnce({ data: { cells: [["{getid}", "{getname}", "{getscore}"], [1, "Alice", 15]] } } as never);
    fireEvent.click(screen.getByRole("button", { name: /apply-customization/i }));
    await waitFor(() => expect(screen.getByTestId("data-table-columns").textContent).toBe("ID|Name|Score"));
    rerender(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter><AbstractTableWithButtons load getTableProps={secondGetTableProps} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("data-table-columns").textContent).toBe("ID|Name|Score");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps checked identities on a failed replacement and reconciles only missing ones on success", async () => {
    const onSelectedIdsChange = vi.fn();
    const rowSelection: NonNullable<TableProps["rowSelection"]> = {
      getRowId: row => typeof row[0] === "number" ? row[0] : null,
      selectedIds: new Set([101, 102]),
      onSelectedIdsChange,
    };
    const { fetch } = renderSubject(() => createTableProps({ rowSelection }), true, {
      data: { cells: [["{getid}", "{getname}"], [101, "Alice"], [102, "Bob"]] },
    });
    await screen.findByTestId("data-table-columns");
    fetch.mockRejectedValueOnce(new Error("Selection unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "apply-customization" }));
    await screen.findByRole("alert");
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce({ data: { cells: [["{getid}", "{getname}", "{getscore}"], [102, "Bob", 10]] } } as never);
    fireEvent.click(screen.getByRole("button", { name: "apply-customization" }));
    await waitFor(() => expect(onSelectedIdsChange).toHaveBeenCalledWith(new Set([102])));
  });

  it("opens a standalone loaded table's applied draft without fetching or replacing its rows", async () => {
    const { fetch } = renderSubject(createTableProps, true, {
      data: { cells: [["{getid}", "{getname}"], [1, "Alice"]] },
    });
    await screen.findByTestId("data-table-row");
    fireEvent.click(screen.getByRole("button", { name: "Edit Table" }));
    expect((await screen.findByTestId("inline-draft")).textContent).toBe("*");
    expect(screen.getByTestId("data-table-row").textContent).toBe('[1,"Alice"]');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
