import { createElement, isValidElement } from "react";
import { describe, expect, it } from "vitest";

import { createWebTableColumnsInfo, queryAllRows } from "./legacyTableAdapter";
import { createInMemoryDataTableModel } from "./inMemoryTableModel";
import type { ConfigColumns } from "./DataTable";
import { createLegacyRendererColumnBridge, getLegacyRendererCustomCellKey } from "./legacyRendererNormalization";

describe("createInMemoryDataTableModel", () => {
  it("maps primitive, html, and rich renderer cells onto table cell models", async () => {
    const columnsInfo: ConfigColumns[] = [
      {
        title: "Name",
        index: 0,
        key: "name",
        sortable: true,
      },
      {
        title: "Html",
        index: 1,
        key: "html",
        sortable: true,
        ...createLegacyRendererColumnBridge({
          columnKey: "placeholder:html",
          renderer: {
            isHtml: true,
            display: (value) => String(value),
          },
        }),
      },
      {
        title: "Rich",
        index: 2,
        key: "rich",
        sortable: false,
        ...createLegacyRendererColumnBridge({
          columnKey: "placeholder:rich",
          renderer: {
            display: (value: unknown) => createElement("strong", null, String(value)),
          },
        }),
      },
    ];

    const adapter = createInMemoryDataTableModel({
      data: [["Alpha", "<b>safe</b>", "Badge"]],
      columnsInfo,
    });

    const page = await queryAllRows(adapter.provider);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]?.cells[adapter.getColumnKey(columnsInfo[0])]?.view).toEqual({
      kind: "text",
      text: "Alpha",
    });
    expect(page.rows[0]?.cells[adapter.getColumnKey(columnsInfo[1])]?.view).toEqual({
      kind: "html",
      html: "<b>safe</b>",
    });

    const richCell = page.rows[0]?.cells[adapter.getColumnKey(columnsInfo[2])];
    expect(richCell?.view.kind).toBe("custom");
    if (richCell?.view.kind !== "custom") {
      throw new Error("Expected a custom rich cell view");
    }
    expect(richCell.view.rendererKey).toBe(getLegacyRendererCustomCellKey("placeholder:rich"));

    const rendered = adapter.renderCustomCell(richCell.view.rendererKey, richCell.view.props);
    expect(isValidElement(rendered)).toBe(true);
  });

  it("preserves raw row lookup by provider row id", async () => {
    const columnsInfo: ConfigColumns[] = [
      {
        title: "Id",
        index: 0,
        key: "id",
        sortable: true,
      },
    ];

    const adapter = createInMemoryDataTableModel({
      data: [[42], [84]],
      columnsInfo,
      getRowId: (row) => Number(row[0]),
    });

    const page = await queryAllRows(adapter.provider);
    expect(page.rows.map((row) => row.id)).toEqual([42, 84]);
    expect(adapter.getRawRowById(84)).toEqual([84]);
    expect(adapter.getSourceRowIndex(84)).toBe(1);
  });

  it("ignores invalid backend renderer names instead of throwing", () => {
    const columnsInfo = createWebTableColumnsInfo({
      webTable: {
        cells: [["Name"], ["Alpha"]],
        renderers: ["enum:DefinitelyMissingRendererOption"],
        errors: [],
      },
      requestedColumns: new Map([["{getname}", null]]),
    });

    expect(columnsInfo).toHaveLength(1);
    expect(columnsInfo[0]?.cell).toBeUndefined();
    expect(columnsInfo[0]?.customCellRenderers).toBeUndefined();
  });
});