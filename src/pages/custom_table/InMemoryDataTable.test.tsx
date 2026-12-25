/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InMemoryDataTable } from "./InMemoryDataTable";
import type { ConfigColumns, OrderIdx, TableRowSelection } from "./DataTable";
import { createTableCellModel } from "./grid/types";

const { createInMemoryDataTableModelMock } = vi.hoisted(() => ({
  createInMemoryDataTableModelMock: vi.fn(({ columnsInfo }: { columnsInfo: Array<{ title: string }> }) => ({
    columnsInfo,
  })),
}));

vi.mock("./tableCore", async importOriginal => ({
  ...await importOriginal<typeof import("./tableCore")>(),
  getStableConfigColumnId: (column: { columnId?: string; key?: string; index: number }) => column.columnId ?? column.key ?? `column:${column.index}`,
  ensureConfigColumnIds: (columnsInfo: Array<{ columnId?: string; key?: string; index: number }>) => columnsInfo.map((column) => ({
    ...column,
    columnId: column.columnId ?? column.key ?? `column:${column.index}`,
  })),
  createGenericColumnCustomizationItems: (columnsInfo: Array<{ title: string; key?: string; columnId?: string; index: number; source?: string }>) => columnsInfo.map((column) => ({
    id: column.columnId ?? column.key ?? `column:${column.index}`,
    source: column.source ?? "column",
    title: column.title,
    rawTitle: column.title,
    value: column.key,
    titleEditable: true,
    removable: true,
  })),
  applyGenericColumnCustomization: (
    columnsInfo: Array<{ title: string; key?: string; columnId?: string; index: number }>,
    items: Array<{ id: string; rawTitle?: string; title: string }>,
    availableColumnsInfo?: Array<{ title: string; key?: string; columnId?: string; index: number }>,
  ) => {
    const sourceColumns = availableColumnsInfo ?? columnsInfo;
    const columnsById = new Map(sourceColumns.map((column) => [column.columnId ?? column.key ?? `column:${column.index}`, column]));
    return items
      .map((item) => {
        const column = columnsById.get(item.id);
        return column ? {
          ...column,
          title: (item.rawTitle ?? item.title).trim() || column.title,
        } : null;
      })
      .filter(Boolean);
  },
}));

vi.mock("./DataTable", () => ({
  DataTable: function MockDataTable({
    model,
    tableHeight,
    sort,
  }: {
    model: { columnsInfo: Array<{ title: string }> };
    tableHeight?: string;
    sort?: OrderIdx | OrderIdx[];
  }) {
    return (
      <div data-testid="prepared-columns" data-table-height={tableHeight ?? "default"} data-sort={JSON.stringify(sort)}>
        {model.columnsInfo.map((column) => column.title).join("|")}
      </div>
    );
  },
}));

vi.mock("./inMemoryTableModel", () => ({
  createInMemoryDataTableModel: createInMemoryDataTableModelMock,
}));

vi.mock("./TableToolbar", () => ({
  TableToolbar: function MockTableToolbar({
    columnCustomization,
    leadingActions,
  }: {
    columnCustomization?: {
      items: Array<{ id: string }>;
      availableItems?: Array<{ id: string }>;
      onApply: (items: Array<{ id: string }>) => void;
    };
    leadingActions?: React.ReactNode;
  }) {
    const handleApply = () => {
      if (!columnCustomization) {
        return;
      }

      columnCustomization.onApply(columnCustomization.items.slice(0, 1));
    };

    const handleAddHiddenColumn = () => {
      if (!columnCustomization?.availableItems) {
        return;
      }

      const visibleIds = new Set(columnCustomization.items.map((item) => item.id));
      const hiddenItem = columnCustomization.availableItems.find((item) => !visibleIds.has(item.id));
      if (!hiddenItem) {
        return;
      }

      columnCustomization.onApply([...columnCustomization.items, hiddenItem]);
    };

    if (!columnCustomization && !leadingActions) {
      return null;
    }

    return (
      <div>
        {leadingActions}
        {columnCustomization ? (
          <button type="button" onClick={handleApply}>
            apply-customization
          </button>
        ) : null}
        {columnCustomization?.availableItems ? (
          <button type="button" onClick={handleAddHiddenColumn}>
            add-hidden-column
          </button>
        ) : null}
      </div>
    );
  },
}));

function createColumns(renderSuffix: string): ConfigColumns[] {
  return [
    {
      title: "First",
      index: 0,
      key: "first",
      source: "client",
      sortable: true,
      editable: false,
      draggable: false,
      cell: (value) => createTableCellModel({ view: { kind: "text", text: `${String(value)}-${renderSuffix}` } }),
    },
    {
      title: "Second",
      index: 1,
      key: "second",
      source: "client",
      sortable: true,
      editable: false,
      draggable: false,
      cell: (value) => createTableCellModel({ view: { kind: "text", text: `${String(value)}-${renderSuffix}` } }),
    },
  ];
}

describe("InMemoryDataTable", () => {
  beforeEach(() => {
    createInMemoryDataTableModelMock.mockClear();
  });

  it("does not rebuild the prepared model when selection changes but row identity is stable", () => {
    const columns = createColumns("first");
    const data = [[1, "b"]];
    const getRowId = vi.fn((row: unknown[]) => Number(row[0] ?? -1));
    const onSelectedIdsChange = vi.fn();
    const initialSelection: TableRowSelection = {
      selectedIds: new Set<number>(),
      onSelectedIdsChange,
    };

    const { rerender } = render(
      <InMemoryDataTable
        columnsInfo={columns}
        data={data}
        getRowId={getRowId}
        rowSelection={initialSelection}
      />,
    );

    expect(createInMemoryDataTableModelMock).toHaveBeenCalledTimes(1);

    const nextSelection: TableRowSelection = {
      selectedIds: new Set<number>([1]),
      onSelectedIdsChange,
    };

    rerender(
      <InMemoryDataTable
        columnsInfo={columns}
        data={data}
        getRowId={getRowId}
        rowSelection={nextSelection}
      />,
    );

    expect(createInMemoryDataTableModelMock).toHaveBeenCalledTimes(1);
  });

  it("preserves customized columns when parent rerenders refresh render-function refs", () => {
    const { rerender } = render(
      <InMemoryDataTable
        columnsInfo={createColumns("first")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize
      />,
    );

    expect(screen.getByTestId("prepared-columns").textContent).toBe("First|Second");

    fireEvent.click(screen.getByRole("button", { name: /apply-customization/i }));
    expect(screen.getByTestId("prepared-columns").textContent).toBe("First");

    rerender(
      <InMemoryDataTable
        columnsInfo={createColumns("second")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize
      />,
    );

    expect(screen.getByTestId("prepared-columns").textContent).toBe("First");
  });

  it("commits an explicit native projection change instead of preserving an outdated local order or alias", () => {
    const initial = createColumns("initial");
    const { rerender } = render(<InMemoryDataTable columnsInfo={initial} data={[[1, "two"]]} showCustomize />);
    fireEvent.click(screen.getByRole("button", { name: /apply-customization/i }));
    expect(screen.getByTestId("prepared-columns").textContent).toBe("First");
    const replacement = [{ ...initial[1], title: "Second updated", index: 0 }, { ...initial[0], index: 1 }];
    const rows = [["two", 1]];
    rerender(<InMemoryDataTable columnsInfo={replacement} data={rows} showCustomize />);
    expect(screen.getByTestId("prepared-columns").textContent).toBe("Second updated|First");
    expect(createInMemoryDataTableModelMock.mock.lastCall?.[0]).toMatchObject({
      data: rows, columnsInfo: [{ key: "second", index: 0 }, { key: "first", index: 1 }],
    });
  });

  it("passes toolbar leading actions through to the shared table toolbar", () => {
    render(
      <InMemoryDataTable
        columnsInfo={createColumns("first")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize={false}
        toolbarLeadingActions={<button type="button">Select all rows</button>}
      />,
    );

    expect(screen.getByRole("button", { name: /select all rows/i })).toBeTruthy();
  });

  it("can fill the available height when used inside constrained layouts", () => {
    render(
      <InMemoryDataTable
        columnsInfo={createColumns("first")}
        data={[["a", "b"]]}
        fillAvailableHeight
      />,
    );

    expect(screen.getByTestId("prepared-columns").getAttribute("data-table-height")).toBe("100%");
  });

  it("can re-add hidden columns from the shared customization catalog", () => {
    const { rerender } = render(
      <InMemoryDataTable
        columnsInfo={createColumns("first")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /apply-customization/i }));
    expect(screen.getByTestId("prepared-columns").textContent).toBe("First");

    fireEvent.click(screen.getByRole("button", { name: /add-hidden-column/i }));
    expect(screen.getByTestId("prepared-columns").textContent).toBe("First|Second");

    rerender(
      <InMemoryDataTable
        columnsInfo={createColumns("second")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize
      />,
    );

    expect(screen.getByTestId("prepared-columns").textContent).toBe("First|Second");
  });
  it("applies a changed semantic default at the same projection index", () => {
    const initial = createColumns("initial");
    const sort: OrderIdx = {idx: 1, dir: "asc"};
    const { rerender } = render(<InMemoryDataTable columnsInfo={initial} data={[[1, 2]]} sort={sort} />);
    const replacement = [initial[0], {...initial[1], key: "total", title: "Total"}];
    rerender(<InMemoryDataTable columnsInfo={replacement} data={[[1, 20]]} sort={sort} />);
    expect(screen.getByTestId("prepared-columns").getAttribute("data-sort")).toBe(JSON.stringify(sort));
  });

});
