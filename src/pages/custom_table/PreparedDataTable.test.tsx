/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PreparedDataTable } from "./PreparedDataTable";
import type { ConfigColumns, TableRowSelection } from "./DataTable";

const { createPreparedTableModelMock } = vi.hoisted(() => ({
  createPreparedTableModelMock: vi.fn(({ columnsInfo }: { columnsInfo: Array<{ title: string }> }) => ({
    columnsInfo,
  })),
}));

vi.mock("./tableCore", () => ({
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
  }: {
    model: { columnsInfo: Array<{ title: string }> };
    tableHeight?: string;
  }) {
    return (
      <div data-testid="prepared-columns" data-table-height={tableHeight ?? "default"}>
        {model.columnsInfo.map((column) => column.title).join("|")}
      </div>
    );
  },
}));

vi.mock("./preparedTableModel", () => ({
  createPreparedTableModel: createPreparedTableModelMock,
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
      render: {
        display: (value) => `${String(value)}-${renderSuffix}`,
      },
    },
    {
      title: "Second",
      index: 1,
      key: "second",
      source: "client",
      sortable: true,
      editable: false,
      draggable: false,
      render: {
        display: (value) => `${String(value)}-${renderSuffix}`,
      },
    },
  ];
}

describe("PreparedDataTable", () => {
  beforeEach(() => {
    createPreparedTableModelMock.mockClear();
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
      <PreparedDataTable
        columnsInfo={columns}
        data={data}
        getRowId={getRowId}
        rowSelection={initialSelection}
      />,
    );

    expect(createPreparedTableModelMock).toHaveBeenCalledTimes(1);

    const nextSelection: TableRowSelection = {
      selectedIds: new Set<number>([1]),
      onSelectedIdsChange,
    };

    rerender(
      <PreparedDataTable
        columnsInfo={columns}
        data={data}
        getRowId={getRowId}
        rowSelection={nextSelection}
      />,
    );

    expect(createPreparedTableModelMock).toHaveBeenCalledTimes(1);
  });

  it("preserves customized columns when parent rerenders refresh render-function refs", () => {
    const { rerender } = render(
      <PreparedDataTable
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
      <PreparedDataTable
        columnsInfo={createColumns("second")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize
      />,
    );

    expect(screen.getByTestId("prepared-columns").textContent).toBe("First");
  });

  it("passes toolbar leading actions through to the shared table toolbar", () => {
    render(
      <PreparedDataTable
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
      <PreparedDataTable
        columnsInfo={createColumns("first")}
        data={[["a", "b"]]}
        fillAvailableHeight
      />,
    );

    expect(screen.getByTestId("prepared-columns").getAttribute("data-table-height")).toBe("100%");
  });

  it("can re-add hidden columns from the shared customization catalog", () => {
    const { rerender } = render(
      <PreparedDataTable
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
      <PreparedDataTable
        columnsInfo={createColumns("second")}
        data={[["a", "b"]]}
        showExports={false}
        showCustomize
      />,
    );

    expect(screen.getByTestId("prepared-columns").textContent).toBe("First|Second");
  });
});
