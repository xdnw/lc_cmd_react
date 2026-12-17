import { createElement, isValidElement } from "react";
import { describe, expect, it } from "vitest";
import { resolveLayoutColumnTemplate } from "@/lib/layouts";
import { getComparisonPeriod, recoverComparisonRenderers } from "./comparisonPeriod";

import { createLegacyWebTableAdapter, createWebTableColumnsInfo, queryAllRows } from "./legacyTableAdapter";
import { createInMemoryDataTableModel } from "./inMemoryTableModel";
import type { ConfigColumns } from "./DataTable";
import type { TableQueryState } from "./grid/types";
import { getPlaceholderValueSemantic } from "./placeholderValueSemantics";
import { createConfigColumnCellModel, createLegacyRendererColumnBridge, getLegacyRendererCustomCellKey } from "./legacyRendererNormalization";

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

describe("typed placeholder identifiers and positions", () => {
  it("uses source getter and owner, not the column heading or numeric return type", () => {
    expect(getPlaceholderValueSemantic("DBNation", "{getalliance_id}")).toBe("identifier");
    expect(getPlaceholderValueSemantic("DBAlliance", "{getId}")).toBe("identifier");
    expect(getPlaceholderValueSemantic("DBNation", "{getalliance.getid}")).toBe("identifier");
    expect(getPlaceholderValueSemantic("DBNation", "{getpositionlevel}")).toBe("identifier");
    expect(getPlaceholderValueSemantic("DBNation", "{getposition}")).toBe("alliance-position");
    expect(getPlaceholderValueSemantic("TextChannelWrapper", "{getposition}")).toBeUndefined();
    expect(getPlaceholderValueSemantic("DBNation", "{getpositionenum}")).toBeUndefined();
    expect(getPlaceholderValueSemantic("DBNation", "{getcities}")).toBeUndefined();
    expect(getPlaceholderValueSemantic("DBNation", "{getalliance_id} + 1")).toBeUndefined();
    expect(getPlaceholderValueSemantic("DBNation", "{getposition} {getcities}")).toBeUndefined();
    expect(getPlaceholderValueSemantic(undefined, "{getposition}")).toBeUndefined();
  });

  it("keeps exact IDs, readable membership labels, raw numeric operators and exports", async () => {
    const requestedColumns = new Map([
      ["{getalliance_id}", "Renamed"], ["{getposition}", "Membership"],
      ["{getcities}", "Alliance ID"], ["{getpositionlevel}", "Position level"],
    ]);
    const rows = [[91001, 2, 91001, 91001], [999, 1, 4200, 3], [10000, 3, 5500, 9],
      [0, 0, 0, 0], [91002, 99, 6000, 4], [null, null, null, null]];
    const columns = createWebTableColumnsInfo({
      placeholderType: "DBNation",
      webTable: { cells: [[...requestedColumns.keys()], ...rows], renderers: ["comma", "comma", "comma", "comma"], errors: [] },
      requestedColumns,
    });
    const adapter = createLegacyWebTableAdapter({ rows, columnsInfo: columns });
    const keys = columns.map(adapter.getColumnKey);
    const [idKey, rankKey, quantityKey, levelKey] = keys;
    const page = await queryAllRows(adapter.provider);
    const first = page.rows[0].cells;
    expect(first[idKey]).toMatchObject({ view: {kind: "number", text: "91001"}, sortValue: 91001,
      filterText: "91001", exportText: "91001", copyText: "91001" });
    expect(first[rankKey]).toMatchObject({ view: {kind: "text", text: "Member"}, sortValue: 2,
      filterText: "Member 2", exportText: "2", copyText: "2" });
    expect(first[quantityKey].view).toMatchObject({kind: "number", text: "91.00k"});
    expect(first[levelKey].view).toMatchObject({kind: "number", text: "91001"});
    expect(page.rows[3].cells[rankKey].view).toMatchObject({text: "Unaffiliated"});
    expect(page.rows[4].cells[rankKey]).toMatchObject({view: {text: "Unknown (99)"}, sortValue: 99, exportText: "99"});
    expect(page.rows[5].cells[rankKey]).toMatchObject({view: {kind: "empty"}, sortValue: null, filterText: "-", exportText: "-"});
    expect(page.rows[5].cells[idKey]).toMatchObject({view: {kind: "empty"}, sortValue: null});

    const state: TableQueryState = {
      sort: { key: rankKey, dir: "asc" }, filters: {}, pageIndex: 0, pageSize: "all",
      visibleColumnKeys: keys, columnOrderKeys: keys, expandedRowIds: [], selectedRowIds: [],
    };
    expect((await adapter.provider.query(state)).rows.map(r => r.cells[rankKey].sortValue)).toEqual([0, 1, 2, 3, 99, null]);
    expect((await adapter.provider.query({...state, sort:{key:idKey,dir:"asc"}})).rows.map(r => r.cells[idKey].sortValue)).toEqual([0, 999, 10000, 91001, 91002, null]);
    for (const [key, term] of [[rankKey,"=2"], [rankKey,"Member"], [idKey,"=91001"]]) {
      const result = await adapter.provider.query({...state, filters:{[key]:term}});
      expect(result.rows.map(r => r.cells[rankKey].sortValue)).toEqual([2]);
    }
    expect((await adapter.provider.exportRows({...state, filters:{[rankKey]:"Member"}})).rows).toEqual([["91001","2","91001","91001"]]);
  });

  it("leaves a real enum renderer and explicit format overrides alone", () => {
    const columns = createWebTableColumnsInfo({
      placeholderType: "DBNation",
      requestedColumns: new Map([["{getpositionenum}", "Position"], ["{getalliance_id}", "ID"]]),
      webTable: {cells: [["Enum", "ID"], [0, 91001]], renderers: ["enum:Rank", "comma"], errors: [] },
      columnRenderers: {"{getalliance_id}": "comma"},
    });
    const row = [0, 91001];
    const cells = columns.map((column, index) => createConfigColumnCellModel(row[index], { row, rowId:1, rowIdx:0, column, columnKey:String(index) }));
    expect(cells[0]).toMatchObject({view:{kind:"badge",text:"LEADER"},sortValue:0,exportText:"0"});
    expect(cells[1].view).toMatchObject({kind:"number",text:"91.00k"});
  });
});

describe("applied period comparison geometry", () => {
  it("fits the existing leading comparison measures, retaining identity and full titles", () => {
    const type = "DBAlliance" as const;
    const preset = resolveLayoutColumnTemplate(type, "Asset Change (30d)")!;
    const requestedColumns = new Map(preset.value.map(column => typeof column === "string" ? [column, null] : column));
    const comparisonPeriod = getComparisonPeriod({ type, columns: requestedColumns })!;
    expect(comparisonPeriod.name).toBe("Asset Change");
    const columns = createWebTableColumnsInfo({
      placeholderType: type,
      requestedColumns,
      comparisonPeriod,
      webTable: { cells: [[...requestedColumns.keys()]], renderers: ["normal"], errors: [] },
    });
    expect(columns[0]).toMatchObject({ title: "Alliance", pinIdentity: true, narrowWidth: 114 });
    expect(columns[2]).toMatchObject({ title: "Members Δ", narrowTitle: "Mbrs Δ" });
    expect(columns.slice(0, 4).reduce((sum, column) => sum + (column.narrowWidth ?? 999), 0)).toBeLessThan(363);
  });

  it("keeps expert aliases and additional measures intact and uses restored tier renderer bindings", async () => {
    const type = "DBAlliance" as const;
    const preset = resolveLayoutColumnTemplate(type, "City Tier Change (30d)", { baseline: "90d", current: "15d" })!;
    const requestedColumns = new Map(preset.value.map(column => typeof column === "string" ? [column, null] : column));
    const keys = [...requestedColumns.keys()];
    requestedColumns.set(keys[3], "Custom band heading");
    requestedColumns.set("{getscore}", "Members (+change)"); // same alias; not a tier expression.
    const comparisonPeriod = getComparisonPeriod({ type, columns: requestedColumns })!;
    const row = ["[C](https://politicsandwar.com/alliance/id=1)", "25|~|30", "3|~|2", "5|~|6", "0|~|0", "0|~|0", "0|~|0", "0|~|0", 300];
    const columns = createWebTableColumnsInfo({
      placeholderType: type, requestedColumns, comparisonPeriod,
      columnRenderers: recoverComparisonRenderers(type, requestedColumns),
      webTable: { cells: [[...requestedColumns.keys()], row], renderers: ["normal"], errors: [] },
    });
    expect(columns[1]).toMatchObject({ title: "Members (+change)", narrowTitle: "Members ±", sortable: true });
    expect(columns[2].narrowWidth).toBeLessThan(90);
    expect(columns[3].title).toBe("Custom band heading");
    expect(columns[3].narrowWidth).toBeUndefined();
    expect(columns[columns.length - 1]?.title).toBe("Members (+change)");
    expect(columns[columns.length - 1]?.narrowTitle).toBeUndefined();
    const adapter = createLegacyWebTableAdapter({ rows: [row], columnsInfo: columns });
    expect((await queryAllRows(adapter.provider)).rows[0].cells[adapter.getColumnKey(columns[1])]).toMatchObject({
      sortValue: 25, exportText: "25|~|30",
    });
  });
});
