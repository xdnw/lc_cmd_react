import type {
  RankingEntityType,
  RankingResult,
  RankingSectionRange,
  RankingValueColumn,
  RankingValueFormat,
} from "@/lib/apitypes";
import { getRenderer } from "@/components/ui/renderers";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { createTableCellModel } from "@/pages/custom_table/grid/types";
import type { TableSourceSelectionCopy } from "@/pages/custom_table/TableToolbar";

import type { RankingHydrationLookup } from "./rankingHydration";

export type RankingTableAdapterOptions = {
  endpointLabel?: string;
  primaryValueTitleOverride?: string;
};

export type AdaptedRankingTable = {
  columnsInfo: ConfigColumns[];
  rows: JSONValue[][];
  rowIdIndex: number;
  highlightedIds: ReadonlySet<number>;
  sourceSelection?: TableSourceSelectionCopy;
  sectionCount: number;
};

export type RankingTableAdapterResult =
  | {
      ok: true;
      value: AdaptedRankingTable;
    }
  | {
      ok: false;
      message: string;
    };

function toTitleCase(text: string): string {
  return text
    .toLowerCase()
    .split("_")
    .map((part) => (part.length > 0 ? `${part.charAt(0).toUpperCase()}${part.slice(1)}` : ""))
    .join(" ");
}

function getKeyColumnTitle(keyType: RankingEntityType): string {
  if (keyType === "NATION") {
    return "Nation";
  }

  if (keyType === "ALLIANCE") {
    return "Alliance";
  }

  return toTitleCase(keyType);
}

function getFallbackEntityLabel(keyType: RankingEntityType, id: number): string {
  if (keyType === "NATION") {
    return `Nation #${id}`;
  }

  if (keyType === "ALLIANCE") {
    return `Alliance #${id}`;
  }

  return `${toTitleCase(keyType)} #${id}`;
}

function parseStableEntityId(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.trunc(parsed);
}

function dedupeIdsPreservingOrder(ids: readonly number[]): number[] {
  const seen = new Set<number>();
  const normalized: number[] = [];

  ids.forEach((id) => {
    const parsed = parseStableEntityId(id);
    if (parsed == null || seen.has(parsed)) {
      return;
    }

    seen.add(parsed);
    normalized.push(parsed);
  });

  return normalized;
}

function mapValueFormatToRenderer(format: RankingValueFormat) {
  switch (format) {
    case "MONEY":
      return getRenderer("money");
    case "PERCENT":
      return getRenderer("percent_100");
    case "NUMBER":
    case "COUNT":
    default:
      return getRenderer("comma");
  }
}

function toRendererText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return "-";
}

function createRankingValueCell(format: RankingValueFormat, rawValue: JSONValue) {
  const numericValue = typeof rawValue === "number" ? rawValue : Number(rawValue ?? Number.NaN);
  if (!Number.isFinite(numericValue)) {
    return createTableCellModel({
      view: { kind: "empty" },
      sortValue: null,
      exportText: "",
      inspectText: "",
      copyText: "",
    });
  }

  const formattedText = toRendererText(mapValueFormatToRenderer(format)?.display(numericValue));

  if (format === "MONEY") {
    return createTableCellModel({
      view: { kind: "money", text: formattedText, value: numericValue },
      sortValue: numericValue,
      exportText: String(numericValue),
      inspectText: String(numericValue),
      copyText: String(numericValue),
    });
  }

  if (format === "NUMBER" || format === "COUNT") {
    return createTableCellModel({
      view: { kind: "number", text: formattedText, value: numericValue },
      sortValue: numericValue,
      exportText: String(numericValue),
      inspectText: String(numericValue),
      copyText: String(numericValue),
    });
  }

  return createTableCellModel({
    view: { kind: "text", text: formattedText },
    sortValue: numericValue,
    exportText: String(numericValue),
    inspectText: String(numericValue),
    copyText: String(numericValue),
  });
}

function buildSourceSelectionValue(keyType: RankingEntityType, ids: readonly number[]): string {
  if (keyType === "ALLIANCE") {
    return ids.map((id) => `AA:${id}`).join(",");
  }

  return ids.join(",");
}

export function serializeRankingSelection(keyType: RankingEntityType, ids: ReadonlySet<number>): string {
  const sortedIds = Array.from(ids).filter((id) => Number.isFinite(id) && id > 0).sort((left, right) => left - right);
  return buildSourceSelectionValue(keyType, sortedIds);
}

function getSourceSelectionLabel(keyType: RankingEntityType): string | null {
  if (keyType === "NATION") {
    return "Copy all nations";
  }

  if (keyType === "ALLIANCE") {
    return "Copy all alliances";
  }

  return null;
}

function validateValueColumns(valueColumns: readonly RankingValueColumn[], rowCount: number): string | null {
  const invalidColumnIndex = valueColumns.findIndex((column) => column.values.length !== rowCount);
  if (invalidColumnIndex >= 0) {
    return `Invalid ranking payload: value column ${invalidColumnIndex + 1} has ${valueColumns[invalidColumnIndex].values.length} values for ${rowCount} rows.`;
  }

  return null;
}

function validateSectionRanges(sectionRanges: readonly RankingSectionRange[], rowCount: number): string | null {
  if (sectionRanges.length === 0) {
    return null;
  }

  let cursor = 0;
  for (let index = 0; index < sectionRanges.length; index += 1) {
    const range = sectionRanges[index];
    if (range.rowCount < 0) {
      return `Invalid ranking payload: section ${index + 1} has a negative row count.`;
    }

    if (range.rowOffset !== cursor) {
      return `Invalid ranking payload: section ${index + 1} is non-contiguous.`;
    }

    cursor += range.rowCount;
    if (cursor > rowCount) {
      return `Invalid ranking payload: section ${index + 1} extends beyond available rows.`;
    }
  }

  if (cursor !== rowCount) {
    return "Invalid ranking payload: section ranges do not cover the full row set.";
  }

  return null;
}

function buildSectionLabelsByRow(sectionRanges: readonly RankingSectionRange[], rowCount: number): (string | null)[] {
  if (sectionRanges.length <= 1) {
    return Array.from({ length: rowCount }, () => null);
  }

  const labels = Array.from({ length: rowCount }, () => null as string | null);
  sectionRanges.forEach((range) => {
    const label = toTitleCase(range.kind);
    for (let rowIndex = range.rowOffset; rowIndex < range.rowOffset + range.rowCount; rowIndex += 1) {
      labels[rowIndex] = label;
    }
  });
  return labels;
}

function resolvePrimaryColumnTitle(result: RankingResult, options?: RankingTableAdapterOptions): string {
  if (options?.primaryValueTitleOverride?.trim()) {
    return options.primaryValueTitleOverride.trim();
  }

  if (options?.endpointLabel?.trim()) {
    return options.endpointLabel.trim();
  }

  return toTitleCase(result.kind);
}

function resolveValueColumnTitle(
  result: RankingResult,
  column: RankingValueColumn,
  index: number,
  options?: RankingTableAdapterOptions,
): string {
  switch (column.kind) {
    case "AMOUNT":
      return "Amount";
    case "PRICE_PER_UNIT":
      return "Price Per Unit";
    case "PRIMARY":
    default: {
      const baseTitle = resolvePrimaryColumnTitle(result, options);
      const hasMultiplePrimary = result.valueColumns.filter((candidate) => candidate.kind === "PRIMARY").length > 1;
      if (!hasMultiplePrimary) {
        return baseTitle;
      }

      const primaryOrdinal = result.valueColumns
        .slice(0, index + 1)
        .filter((candidate) => candidate.kind === "PRIMARY").length;
      return `${baseTitle} ${primaryOrdinal}`;
    }
  }
}

export function adaptRankingToPreparedTable(
  result: RankingResult,
  hydration: RankingHydrationLookup,
  options?: RankingTableAdapterOptions,
): RankingTableAdapterResult {
  const rowCount = result.keyIds.length;
  const parsedKeyIds = result.keyIds.map((id) => parseStableEntityId(id));
  const invalidKeyIdIndex = parsedKeyIds.findIndex((id) => id == null);

  if (invalidKeyIdIndex >= 0) {
    return {
      ok: false,
      message: `Invalid ranking payload: key id ${invalidKeyIdIndex + 1} is missing or invalid.`,
    };
  }

  const invalidValuesMessage = validateValueColumns(result.valueColumns, rowCount);
  if (invalidValuesMessage) {
    return {
      ok: false,
      message: invalidValuesMessage,
    };
  }

  const invalidSectionsMessage = validateSectionRanges(result.sectionRanges, rowCount);
  if (invalidSectionsMessage) {
    return {
      ok: false,
      message: invalidSectionsMessage,
    };
  }

  const keyIds = parsedKeyIds as number[];
  const knownIds = new Set<number>(keyIds.filter((id) => id > 0));
  const highlightedIds = new Set<number>(
    result.highlightedIds
      .map((id) => parseStableEntityId(id))
      .filter((id): id is number => id != null && knownIds.has(id)),
  );

  const hasNationAllianceHydration = result.keyType === "NATION" && hydration.allianceNamesByNationId.size > 0;
  const sectionLabelsByRow = buildSectionLabelsByRow(result.sectionRanges, rowCount);
  const hasSectionColumn = sectionLabelsByRow.some((label) => label != null);

  const columnsInfo: ConfigColumns[] = [];
  let nextColumnIndex = 0;

  const keyLabelIndex = nextColumnIndex;
  columnsInfo.push({
    title: getKeyColumnTitle(result.keyType),
    index: nextColumnIndex,
    key: "ranking_key_label",
    editable: false,
  });
  nextColumnIndex += 1;

  let nationAllianceLabelIndex: number | null = null;
  if (hasNationAllianceHydration) {
    nationAllianceLabelIndex = nextColumnIndex;
    columnsInfo.push({
      title: "Alliance",
      index: nextColumnIndex,
      key: "ranking_alliance_label",
      editable: false,
    });
    nextColumnIndex += 1;
  }

  let sectionLabelIndex: number | null = null;
  if (hasSectionColumn) {
    sectionLabelIndex = nextColumnIndex;
    columnsInfo.push({
      title: "Section",
      index: nextColumnIndex,
      key: "ranking_section",
      editable: false,
    });
    nextColumnIndex += 1;
  }

  const valueColumnIndexes: number[] = [];
  result.valueColumns.forEach((column, columnIndex) => {
    const title = resolveValueColumnTitle(result, column, columnIndex, options);
    valueColumnIndexes.push(nextColumnIndex);
    columnsInfo.push({
      title,
      index: nextColumnIndex,
      key: `ranking_value_${columnIndex}`,
      editable: false,
      cell: (value) => createRankingValueCell(column.format, value),
    });
    nextColumnIndex += 1;
  });

  const rowIdIndex = nextColumnIndex;
  const rows: JSONValue[][] = [];

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const id = keyIds[rowIndex];
    const row = Array.from({ length: rowIdIndex + 1 }, () => null as JSONValue);

    row[rowIdIndex] = id;

    if (result.keyType === "NATION") {
      row[keyLabelIndex] = hydration.nationNamesById.get(id) ?? getFallbackEntityLabel(result.keyType, id);
      if (nationAllianceLabelIndex != null) {
        row[nationAllianceLabelIndex] = hydration.allianceNamesByNationId.get(id) ?? "-";
      }
    } else {
      row[keyLabelIndex] = hydration.allianceNamesById.get(id) ?? getFallbackEntityLabel(result.keyType, id);
    }

    if (sectionLabelIndex != null) {
      row[sectionLabelIndex] = sectionLabelsByRow[rowIndex] ?? "-";
    }

    result.valueColumns.forEach((column, valueIndex) => {
      row[valueColumnIndexes[valueIndex]] = column.values[rowIndex];
    });

    rows.push(row);
  }

  const sourceIds = dedupeIdsPreservingOrder(result.keyIds);
  const sourceSelectionLabel = getSourceSelectionLabel(result.keyType);
  const sourceSelection = sourceIds.length > 0 && sourceSelectionLabel
    ? {
        label: sourceSelectionLabel,
        value: buildSourceSelectionValue(result.keyType, sourceIds),
      }
    : undefined;

  return {
    ok: true,
    value: {
      columnsInfo,
      rows,
      rowIdIndex,
      highlightedIds,
      sourceSelection,
      sectionCount: Math.max(result.sectionRanges.length, rowCount > 0 ? 1 : 0),
    },
  };
}
