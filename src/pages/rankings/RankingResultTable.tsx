import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { RankingResult } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import { PreparedDataTable } from "@/pages/custom_table/PreparedDataTable";
import type { TableRowSelectionId } from "@/pages/custom_table/DataTable";

import { adaptRankingToPreparedTable, serializeRankingSelection } from "./rankingTableAdapter";
import {
  createRankingHydrationRequest,
  EMPTY_RANKING_HYDRATION_LOOKUP,
  parseRankingHydrationTable,
} from "./rankingHydration";
import type { EndpointArgValues } from "./rankingRouteArgs";

function formatAsOfTimestamp(asOfMs: number): string {
  if (!Number.isFinite(asOfMs) || asOfMs <= 0) {
    return "-";
  }

  try {
    return new Date(asOfMs).toLocaleString();
  } catch {
    return "-";
  }
}

export function RankingResultTable({
  endpointLabel,
  result,
  args,
}: {
  endpointLabel: string;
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
      <div className="rounded border border-border/70 bg-muted/20 p-2 text-sm">
        <div><strong>Kind:</strong> {result.kind}</div>
        <div><strong>Key Type:</strong> {result.keyType}</div>
        <div><strong>Rows:</strong> {result.keyIds.length}</div>
        {adapted.value.sectionCount > 1 ? <div><strong>Sections:</strong> {adapted.value.sectionCount}</div> : null}
        <div><strong>As Of:</strong> {formatAsOfTimestamp(result.asOfMs)}</div>
        {Object.keys(args).length > 0 ? <div><strong>Args:</strong> {Object.keys(args).length}</div> : null}
      </div>
      {hydrationQuery.error ? (
        <div className="rounded border border-yellow-700/60 bg-yellow-500/10 p-2 text-sm">
          Name hydration failed. Showing fallback entity labels.
        </div>
      ) : null}
      <PreparedDataTable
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
