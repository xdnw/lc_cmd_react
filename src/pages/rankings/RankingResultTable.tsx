import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { RankingResult } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { TableRowSelectionId } from "@/pages/custom_table/DataTable";

import { adaptRankingToPreparedTable, serializeRankingSelection } from "./rankingTableAdapter";
import {
  createRankingHydrationRequest,
  EMPTY_RANKING_HYDRATION_LOOKUP,
  parseRankingHydrationTable,
} from "./rankingHydration";
import type { EndpointArgValues } from "./rankingRouteArgs";

type RankingEndpointArgumentMap = Record<string, {
  name: string;
  arg: {
    desc?: string;
    type: string;
  };
}>;

function humanizeLabel(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((part) => (part.length > 0 ? `${part.charAt(0).toUpperCase()}${part.slice(1).toLowerCase()}` : ""))
    .join(" ");
}

function parseTimestampMs(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const timestampMatch = /^timestamp:(\d+)$/.exec(trimmed);
  const normalized = timestampMatch ? timestampMatch[1] : trimmed;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
}

function formatTimestampLabel(value: unknown): string | null {
  const asOfMs = parseTimestampMs(value);
  if (asOfMs == null) {
    return null;
  }

  try {
    return new Date(asOfMs).toLocaleString();
  } catch {
    return null;
  }
}

function formatSummaryValue(value: string, type: string): string {
  if (/timestamp/i.test(type)) {
    return formatTimestampLabel(value) ?? value;
  }

  if (value === "true") {
    return "Yes";
  }

  if (value === "false") {
    return "No";
  }

  return value;
}

function summarizeActiveArgs(endpointArgs: RankingEndpointArgumentMap | undefined, args: EndpointArgValues): string[] {
  if (!endpointArgs) {
    return [];
  }

  return Object.values(endpointArgs).flatMap((argument) => {
    const rawValue = args[argument.name];
    if (rawValue == null) {
      return [];
    }

    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    const description = argument.arg.desc?.trim();

    if (values.length === 1 && values[0] === "true") {
      return [description || humanizeLabel(argument.name)];
    }

    const label = description || humanizeLabel(argument.name);
    return [`${label}: ${values.map((value) => formatSummaryValue(value, argument.arg.type)).join(", ")}`];
  });
}

export function RankingResultTable({
  endpointLabel,
  endpointDescription,
  endpointArgs,
  showTitle = true,
  showDescription = true,
  result,
  args,
}: {
  endpointLabel: string;
  endpointDescription?: string;
  endpointArgs?: RankingEndpointArgumentMap;
  showTitle?: boolean;
  showDescription?: boolean;
  result: RankingResult;
  args: EndpointArgValues;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set<number>());

  const hydrationRequest = useMemo(() => createRankingHydrationRequest(result), [result]);

  const hydrationQuery = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, hydrationRequest?.args ?? {}),
    enabled: hydrationRequest != null,
  });

  const hydrationLookup = useMemo(() => {
    if (!hydrationRequest) {
      return EMPTY_RANKING_HYDRATION_LOOKUP;
    }

    return parseRankingHydrationTable(hydrationRequest.keyType, hydrationQuery.data?.data);
  }, [hydrationQuery.data?.data, hydrationRequest]);

  const adapted = useMemo(() => adaptRankingToPreparedTable(result, hydrationLookup, {
    endpointLabel,
  }), [endpointLabel, hydrationLookup, result]);
  const asOfLabel = useMemo(() => formatTimestampLabel(result.asOfMs), [result.asOfMs]);
  const activeArgSummary = useMemo(() => summarizeActiveArgs(endpointArgs, args), [args, endpointArgs]);
  const resultSelectionKey = useMemo(
    () => `${result.keyType}:${result.keyIds.join(",")}`,
    [result.keyIds, result.keyType],
  );
  const getRankingRowId = useCallback((row: JSONValue[]) => {
    if (!adapted.ok || (result.keyType !== "NATION" && result.keyType !== "ALLIANCE")) {
      return null;
    }

    const rowId = Number(row[adapted.value.rowIdIndex]);
    return Number.isFinite(rowId) && rowId > 0 ? rowId : null;
  }, [adapted, result.keyType]);

  const rowSelection = useMemo(() => {
    if (!adapted.ok || (result.keyType !== "NATION" && result.keyType !== "ALLIANCE")) {
      return undefined;
    }

    return {
      selectedIds,
      onSelectedIdsChange: (nextSelectedIds: Set<TableRowSelectionId>) => {
        setSelectedIds(new Set(Array.from(nextSelectedIds).filter((id): id is number => typeof id === "number" && Number.isFinite(id) && id > 0)));
      },
      getLabel: (id: TableRowSelectionId) => typeof id === "number" && selectedIds.has(id)
        ? `Deselect ${result.keyType === "ALLIANCE" ? "alliance" : "nation"} ${id}`
        : `Select ${result.keyType === "ALLIANCE" ? "alliance" : "nation"} ${id}`,
      copySelection: {
        label: result.keyType === "ALLIANCE" ? "Copy selected alliances" : "Copy selected nations",
        serialize: (nextSelectedIds: ReadonlySet<TableRowSelectionId>) => serializeRankingSelection(
          result.keyType,
          new Set(Array.from(nextSelectedIds).filter((id): id is number => typeof id === "number" && Number.isFinite(id) && id > 0)),
        ),
      },
    };
  }, [adapted, result.keyType, selectedIds]);

  const rowClassName = useCallback((row: JSONValue[]) => {
    if (!adapted.ok) {
      return undefined;
    }

    const rowId = Number(row[adapted.value.rowIdIndex]);
    return adapted.value.highlightedIds.has(rowId) ? "bg-blue-100/80 dark:bg-blue-900/30" : undefined;
  }, [adapted]);

  useEffect(() => {
    setSelectedIds(new Set<number>());
  }, [resultSelectionKey]);

  if (!adapted.ok) {
    return (
      <div className="rounded border border-destructive/60 bg-destructive/10 p-2 text-sm">
        {adapted.message}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      <div className="space-y-1">
        {showTitle ? <h2 className="text-2xl font-semibold tracking-tight">{endpointLabel}</h2> : null}
        {showDescription && endpointDescription ? <p className="text-sm text-muted-foreground">{endpointDescription}</p> : null}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{result.keyIds.length} {humanizeLabel(result.keyType).toLowerCase()}{result.keyIds.length === 1 ? "" : "s"}</span>
          {adapted.value.sectionCount > 1 ? <span>{adapted.value.sectionCount} sections</span> : null}
          {asOfLabel ? <span>Updated {asOfLabel}</span> : null}
          {activeArgSummary.map((summary) => <span key={summary}>{summary}</span>)}
        </div>
      </div>
      {hydrationQuery.error ? (
        <div className="rounded border border-yellow-700/60 bg-yellow-500/10 p-2 text-sm">
          Name hydration failed. Showing fallback entity labels.
        </div>
      ) : null}
      <InMemoryDataTable
        columnsInfo={adapted.value.columnsInfo}
        data={adapted.value.rows}
        rowClassName={rowClassName}
        getRowId={getRankingRowId}
        rowSelection={rowSelection}
        sourceSelection={adapted.value.sourceSelection}
      />
    </div>
  );
}
