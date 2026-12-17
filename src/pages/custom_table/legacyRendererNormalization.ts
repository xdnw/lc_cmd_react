import type { ReactNode } from "react";

import { getRenderer, type RendererType } from "@/components/ui/renderers";
import { resolveColumnRendererInput } from "./columnRendererBindings";
import type { JSONValue } from "@/lib/internaltypes";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { inspectNumberWithDeltaFromBaseline, LAYOUT_RENDERER_CONFIGS, LAYOUT_RENDERERS } from "@/lib/layoutRenderers";
import { safeCellHref } from "./GridCell";

import { createTableCellModel, type TableCellModel, type TableCellScalar, type TableCellView } from "./grid/types";
import type {
  ConfigColumns,
  ObjectColumnRender,
  TableCellContext,
  TableCellModelFactory,
  TableCustomCellRenderers,
} from "./DataTable";

export type ColumnRendererInput = RendererType | ObjectColumnRender;

type ColumnSnapshot = {
  title: string;
  index: number;
  key: string | null;
  columnId: string | null;
  source: string | null;
  sortable: boolean | null;
  exportable: boolean | null;
  editable: boolean | null;
  draggable: boolean | null;
  width: number | null;
  align: NonNullable<TableCellModel["align"]> | null;
  pinIdentity: boolean | null;
  cellClassName: string | null;
  headerCellClassName: string | null;
  type: string | null;
};

type RendererCustomCellProps = {
  value?: JSONValue;
  row?: JSONValue;
  rowIdx?: JSONValue;
  columnSnapshot?: JSONValue;
};

function formatTableCellText(value: JSONValue): string {
  if (value === null) {
    return "-";
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function toPrimitiveSortValue(value: JSONValue): TableCellScalar | undefined {
  if (value === null) {
    return null;
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return undefined;
}

function toDefaultCellView(value: JSONValue, rawNumeric = false): TableCellView {
  if (value === null) {
    return { kind: "empty" };
  }

  if (typeof value === "string") {
    return { kind: "text", text: value };
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? { kind: "number", text: rawNumeric ? String(value) : formatResourceQuantity("quantity", value), value } : { kind: "empty" };
  }

  if (typeof value === "boolean") {
    return { kind: "boolean", value };
  }

  return { kind: "text", text: formatTableCellText(value), monospace: true };
}

function toRenderedPrimitiveView(rendered: string | number | boolean): TableCellView {
  if (typeof rendered === "string") {
    return { kind: "text", text: rendered };
  }

  if (typeof rendered === "number") {
    return { kind: "number", text: String(rendered), value: rendered };
  }

  return { kind: "boolean", value: rendered };
}

function createColumnSnapshot(column: ConfigColumns): ColumnSnapshot {
  return {
    title: column.title,
    index: column.index,
    key: column.key ?? null,
    columnId: column.columnId ?? null,
    source: column.source ?? null,
    sortable: column.sortable ?? null,
    exportable: column.exportable ?? null,
    editable: column.editable ?? null,
    draggable: column.draggable ?? null,
    width: column.width ?? null,
    align: column.align ?? null,
    pinIdentity: column.pinIdentity ?? null,
    cellClassName: column.cellClassName ?? null,
    headerCellClassName: column.headerCellClassName ?? null,
    type: column.type ?? null,
  };
}

function restoreColumnSnapshot(value: JSONValue | undefined): ConfigColumns {
  const snapshot = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<ColumnSnapshot>
    : {};

  return {
    title: typeof snapshot.title === "string" ? snapshot.title : "",
    index: typeof snapshot.index === "number" ? snapshot.index : 0,
    key: typeof snapshot.key === "string" ? snapshot.key : undefined,
    columnId: typeof snapshot.columnId === "string" ? snapshot.columnId : undefined,
    source: snapshot.source === "client" || snapshot.source === "placeholder" ? snapshot.source : undefined,
    sortable: typeof snapshot.sortable === "boolean" ? snapshot.sortable : undefined,
    exportable: typeof snapshot.exportable === "boolean" ? snapshot.exportable : undefined,
    editable: typeof snapshot.editable === "boolean" ? snapshot.editable : undefined,
    draggable: typeof snapshot.draggable === "boolean" ? snapshot.draggable : undefined,
    width: typeof snapshot.width === "number" ? snapshot.width : undefined,
    align: snapshot.align ?? undefined,
    pinIdentity: snapshot.pinIdentity ?? undefined,
    cellClassName: typeof snapshot.cellClassName === "string" ? snapshot.cellClassName : undefined,
    headerCellClassName: typeof snapshot.headerCellClassName === "string" ? snapshot.headerCellClassName : undefined,
    type: snapshot.type === "string" || snapshot.type === "number" || snapshot.type === "boolean" || snapshot.type === "mixed"
      ? snapshot.type
      : undefined,
  };
}

function createRendererBackedCellModel(
  value: JSONValue,
  context: TableCellContext,
  renderer: ObjectColumnRender,
  rendererKey: string,
): TableCellModel {
  if (renderer.normalizeValue) value = renderer.normalizeValue(value);
  const numeric = renderer.cellKind === "number" || renderer.cellKind === "money";
  if ((value === null && (renderer.normalizeValue || numeric)) ||
      (numeric && typeof value === "number" && !Number.isFinite(value))) {
    return createTableCellModel({
      view: { kind: "text", text: "—" },
      sortValue: null, filterText: "", exportText: "", inspectText: "", copyText: "",
    });
  }
  const sortValue = renderer.sortValue ? renderer.sortValue(value) : toPrimitiveSortValue(value);
  const fallbackText = formatTableCellText(value);

  if (renderer.isHtml && typeof value === "string") {
    return createTableCellModel({
      view: { kind: "html", html: value },
      sortValue,
      filterText: fallbackText,
      exportText: fallbackText,
      inspectText: fallbackText,
      copyText: fallbackText,
    });
  }

  // Backend 'normal' renderer carries literal Markdown links. Preserve the
  // raw cell for sort/filter/export, but navigate only via validated URLs.
  if (renderer.cellKind === "markdown" && typeof value === "string") {
    const markdown = /^\[([^\]\n]+)\]\((.*)\)$/.exec(value);
    const sheetLink = /^=HYPERLINK\("([^"]+)","([^"]*)"\)$/i.exec(value);
    if (markdown || sheetLink) {
      const label = markdown ? markdown[1] : sheetLink![2];
      const rawHref = markdown ? markdown[2] : sheetLink![1];
      const href = safeCellHref(rawHref.startsWith("<") && rawHref.endsWith(">") ? rawHref.slice(1,-1) : rawHref);
      return createTableCellModel({
        view: href ? {kind: "link", text: label, href, external: /^https?:/i.test(href)} : {kind: "text", text: label},
        sortValue, filterText: fallbackText, exportText: fallbackText, inspectText: fallbackText, copyText: fallbackText,
      });
    }
  }
  // These are vetted preset renderer IDs, never inferred from a heading.
  // Keep the existing shared numeric/inspection cell so the exact raw value
  // still drives sort, filtering, copy and export.
  const signed = renderer === LAYOUT_RENDERER_CONFIGS[LAYOUT_RENDERERS.signedQuantity]
    || renderer === LAYOUT_RENDERER_CONFIGS[LAYOUT_RENDERERS.signedMoney];
  const inspection = renderer === LAYOUT_RENDERER_CONFIGS[LAYOUT_RENDERERS.numberWithDeltaFromBaseline]
    ? inspectNumberWithDeltaFromBaseline(value) ?? fallbackText
    : fallbackText;
  const rendered = renderer.display(value, {
    row: context.row,
    rowIdx: context.rowIdx,
    column: context.column,
  });

  if (typeof rendered === "string" || typeof rendered === "number" || typeof rendered === "boolean") {
    return createTableCellModel({
      view: typeof value === "number" && Number.isFinite(value) && typeof rendered === "string"
        ? renderer.cellKind === "date-ms" || renderer.cellKind === "date-sec"
          ? {kind: "date", text: rendered, value: renderer.cellKind === "date-sec" ? value * 1000 : value}
          : renderer.cellKind === "badge" ? {kind: "badge", text: rendered}
          : renderer.cellKind === "money" || renderer.cellKind === "number" ? {kind: renderer.cellKind, text: rendered, value,
              ...(signed ? { tone: value < 0 ? "danger" : value === 0 ? "muted" : "default" } as const : {}) }
          : toRenderedPrimitiveView(rendered)
        : toRenderedPrimitiveView(rendered),
      sortValue,
      filterText: fallbackText,
      exportText: fallbackText,
      inspectText: inspection,
      copyText: fallbackText,
    });
  }

  if (rendered === null || rendered === undefined) {
    return createTableCellModel({
      view: toDefaultCellView(value),
      sortValue,
      exportText: fallbackText,
      inspectText: fallbackText,
      copyText: fallbackText,
    });
  }

  return createTableCellModel({
    view: {
      kind: "custom",
      rendererKey,
      props: {
        value,
        row: context.row,
        rowIdx: context.rowIdx,
        columnSnapshot: createColumnSnapshot(context.column),
      },
    },
    sortValue,
    filterText: fallbackText,
    exportText: fallbackText,
    inspectText: fallbackText,
    copyText: fallbackText,
  });
}

function createRendererBackedCustomRenderer(renderer: ObjectColumnRender) {
  return (props: Readonly<Record<string, JSONValue>>): ReactNode | null => {
    const resolved = props as RendererCustomCellProps;
    const row = Array.isArray(resolved.row) ? resolved.row as JSONValue[] : [];
    const rowIdx = typeof resolved.rowIdx === "number" ? resolved.rowIdx : 0;
    const column = restoreColumnSnapshot(resolved.columnSnapshot);

    return renderer.display(resolved.value ?? null, {
      row,
      rowIdx,
      column,
    });
  };
}

export function getLegacyRendererCustomCellKey(columnKey: string): string {
  return `legacy-renderer:${columnKey}`;
}

export function resolveObjectColumnRenderer(renderer: ColumnRendererInput | undefined): ObjectColumnRender | undefined {
  if (!renderer) {
    return undefined;
  }

  return typeof renderer === "string" ? getRenderer(renderer) : renderer;
}

export function resolveColumnRendererOverride(
  columnRenderers: Record<string, ColumnRendererInput> | undefined,
  columnKey: string | undefined,
  columnTitle: string | undefined,
): ObjectColumnRender | undefined {
  return resolveObjectColumnRenderer(resolveColumnRendererInput(columnRenderers, columnKey, columnTitle));
}

export function createLegacyRendererColumnBridge(options: {
  columnKey: string;
  renderer?: ColumnRendererInput;
  cell?: TableCellModelFactory;
  customCellRenderers?: TableCustomCellRenderers;
}): Pick<ConfigColumns, "cell" | "customCellRenderers"> {
  if (options.cell) {
    return {
      cell: options.cell,
      customCellRenderers: options.customCellRenderers,
    };
  }

  const renderer = resolveObjectColumnRenderer(options.renderer);
  if (!renderer) {
    return {
      cell: undefined,
      customCellRenderers: options.customCellRenderers,
    };
  }

  const rendererKey = getLegacyRendererCustomCellKey(options.columnKey);
  return {
    cell: (value, context) => createRendererBackedCellModel(value, context, renderer, rendererKey),
    customCellRenderers: {
      ...(options.customCellRenderers ?? {}),
      [rendererKey]: createRendererBackedCustomRenderer(renderer),
    },
  };
}

export function createConfigColumnCellModel(value: JSONValue, context: TableCellContext): TableCellModel {
  if (context.column.cell) {
    return createTableCellModel(context.column.cell(value, context));
  }

  const fallbackText = formatTableCellText(value);
  const key = context.column.key?.trim().toLowerCase().replace(/^\{|\}$/g, "") ?? "";
  const rawNumeric = /^(?:get)?(?:nation|alliance|city|war|guild|user)?_?id$/.test(key);
  return createTableCellModel({
    view: toDefaultCellView(value, rawNumeric),
    sortValue: toPrimitiveSortValue(value),
    exportText: fallbackText,
    inspectText: fallbackText,
    copyText: fallbackText,
  });
}

export function getConfigColumnDisplayText(value: JSONValue, context: TableCellContext): string {
  const cell = createConfigColumnCellModel(value, context);

  switch (cell.view.kind) {
    case "text":
    case "number":
    case "money":
    case "date":
    case "badge":
    case "link":
    case "action":
      return cell.view.text;
    case "boolean":
      return cell.view.value ? (cell.view.trueLabel ?? "True") : (cell.view.falseLabel ?? "False");
    case "html":
      return cell.inspectText ?? cell.copyText ?? cell.exportText ?? cell.view.html;
    case "stack":
      return cell.view.items.map((item) => {
        switch (item.kind) {
          case "text":
          case "number":
          case "money":
          case "date":
          case "badge":
          case "link":
          case "action":
            return item.text;
          case "boolean":
            return item.value ? (item.trueLabel ?? "True") : (item.falseLabel ?? "False");
          case "html":
            return item.html;
          default:
            return "";
        }
      }).join(" ");
    case "custom": {
      const rendered = context.column.customCellRenderers?.[cell.view.rendererKey]?.(cell.view.props);
      if (typeof rendered === "string" || typeof rendered === "number") {
        return String(rendered);
      }
      return cell.inspectText ?? cell.copyText ?? cell.exportText ?? formatTableCellText(value);
    }
    case "empty":
      return "-";
  }
}

export function renderConfigColumnValue(value: JSONValue, context: TableCellContext): ReactNode {
  const cell = createConfigColumnCellModel(value, context);

  switch (cell.view.kind) {
    case "text":
    case "number":
    case "money":
    case "date":
    case "badge":
    case "link":
    case "action":
      return cell.view.text;
    case "boolean":
      return cell.view.value ? (cell.view.trueLabel ?? "True") : (cell.view.falseLabel ?? "False");
    case "html":
      return cell.inspectText ?? cell.copyText ?? cell.exportText ?? cell.view.html;
    case "stack":
      return getConfigColumnDisplayText(value, context);
    case "custom":
      return context.column.customCellRenderers?.[cell.view.rendererKey]?.(cell.view.props)
        ?? getConfigColumnDisplayText(value, context);
    case "empty":
      return "-";
  }
}