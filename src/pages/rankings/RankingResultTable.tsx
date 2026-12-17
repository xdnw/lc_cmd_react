import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import type { RankingResult } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { Link } from "react-router-dom";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import EntityReportInspect from "@/components/cmd/EntityReportInspect";
import { ContextualNationActionsButton, ContextualSubjectActionsButton, SelectedNationActionsButton, SelectedNationReadButton } from "@/components/cmd/NationContextActionButtons";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { comparisonMetricLabel } from "@/pages/graphs/AnalysisQueryActions";
import { alliancePath } from "@/pages/a2/alliances/allianceDirectoryModel";
import type { TableRowSelectionId, ConfigColumns } from "@/pages/custom_table/DataTable";

import { adaptRankingToPreparedTable, serializeRankingSelection } from "./rankingTableAdapter";
import {
  createRankingHydrationRequest,
  EMPTY_RANKING_HYDRATION_LOOKUP,
  parseRankingHydrationTable,
} from "./rankingHydration";
import type { EndpointArgValues } from "./rankingRouteArgs";

const EMPTY_SELECTION = new Set<TableRowSelectionId>();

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
    return new Date(asOfMs).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return null;
  }
}

function rankingValueTitle(result: RankingResult, args: EndpointArgValues): string | undefined {
  if ((result.kind === "ALLIANCE_METRIC" || result.kind === "ALLIANCE_METRIC_DELTA") && typeof args.metric === "string") {
    const metric = comparisonMetricLabel(args.metric);
    return result.kind === "ALLIANCE_METRIC_DELTA" ? `Change in ${metric.toLowerCase()}` : metric;
  }
  const attribute = typeof args.attribute === "string" ? args.attribute.trim().toLowerCase() : "";
  if (!attribute) return undefined;
  const label = attribute === "{getcities}" ? "Cities" : attribute === "{getscore}" ? "Score"
    : attribute === "{getestimatedstockpilevalue}" ? "Estimated bank stockpile ($)"
    : attribute === "{getnumtreasures}" || attribute === "{numtreasures}" ? "Treasures" : String(args.attribute);
  if (result.kind === "NATION_ATTRIBUTE" && result.keyType === "ALLIANCE") {
    return `${String(args.total).toLowerCase() === "true" ? "Total" : "Average"} ${label === "Cities" || label === "Score" ? label.toLowerCase() : label}`;
  }
  return label;
}

export function RankingResultTable({
  endpointLabel,
  endpointDescription,
  showTitle = true,
  showDescription = true,
  result,
  args,
  children,
  canInspect = false,
}: {
  endpointLabel: string;
  endpointDescription?: string;
  showTitle?: boolean;
  showDescription?: boolean;
  result: RankingResult;
  args: EndpointArgValues;
  children?: ReactNode;
  canInspect?: boolean;
}) {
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

  const identityRenderers = useMemo<NonNullable<ConfigColumns["customCellRenderers"]>>(() => ({
    "ranking-identity": ({ id, name, kind }) => {
      const entityId = Number(id);
      const label = String(name);
      if (kind === "alliance") return <GridEntityIdentity kind="alliance" id={entityId} name={label}
        actions={canInspect ? <ContextualSubjectActionsButton key={entityId} context={{kind: "alliance", id: entityId, name: label}} /> : undefined}
        inspect={canInspect ? <EntityReportInspect key={entityId} kind="alliance" id={entityId} name={label} /> : <Link to={alliancePath(entityId)} className="block truncate rounded-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:py-2" title={label}>{label}</Link>} />;
      return <GridEntityIdentity kind="nation" id={entityId} name={label}
        inspect={canInspect ? <EntityReportInspect key={entityId} id={entityId} name={label} /> : undefined}
        actions={canInspect ? <ContextualNationActionsButton key={entityId} id={entityId} name={label} /> : undefined} />;
    },
  }), [canInspect]);
  const adapted = useMemo(() => adaptRankingToPreparedTable(result, hydrationLookup, {
    endpointLabel,
    identityRenderers,
    historicalAffiliation: Boolean(args.snapshotDate),
    primaryValueTitleOverride: rankingValueTitle(result, args),
  }), [args, endpointLabel, hydrationLookup, identityRenderers, result]);
  const measureTitle = rankingValueTitle(result, args);
  const entityCount = useMemo(() => new Set(result.keyIds).size, [result.keyIds]);
  const resultTitle = measureTitle ? measureTitle + " ranking" : endpointLabel;
  const asOfLabel = useMemo(() => formatTimestampLabel(result.asOfMs), [result.asOfMs]);
  // A source row may recur in different ranking sections. Keep checks by
  // compatible row identity, and translate them to unique actual entities for actions.
  const rowsByKey = adapted.ok ? adapted.value.entityByRowKey : null;
  const resultSelectionKey = useMemo(() => {
    // Grouped results can keep the same alliance IDs while their contributing
    // member population changes. Two-sided rankings also depend on who occupies
    // each role, even when the returned nation or alliance IDs are identical.
    const populationKeys = result.keyType === "ALLIANCE" ? ["nations", "nationList", "alliance"] : [];
    if (result.kind === "WAR_COST") populationKeys.push("coalition1", "coalition2", "allowed_alliances");
    if (result.kind === "WAR_COUNT" || result.kind === "WAR_STATUS") populationKeys.push("attackers", "defenders");
    const side = result.kind === "WAR_COST" ? args.onlyRankCoalition1
      : result.kind === "WAR_COUNT" ? args.only_rank_attackers : undefined;
    const snapshot = result.keyType === "ALLIANCE" && (result.kind === "NATION_ATTRIBUTE" || result.kind === "PRODUCTION")
      ? args.snapshotDate ?? null : null;
    return JSON.stringify([
      result.kind, result.keyType, snapshot, String(side).toLowerCase() === "true",
      populationKeys.map(key => {
        const value = args[key];
        if (typeof value === "string") {
          const tokens = value.split(",").map(token => token.trim().toLowerCase());
          // Normalize only unambiguous ID lists, not arbitrary selector syntax.
          if (tokens.every(token => /^(?:aa:|nation:)?\d+$/.test(token))) return [...new Set(tokens)].sort().join(",");
        }
        return value ?? null;
      }),
      rowsByKey ? [...rowsByKey.keys()].sort((a,b) => String(a).localeCompare(String(b))) : [],
    ]);
  }, [args, result.kind, result.keyType, rowsByKey]);
  const [selection, setSelection] = useState(() => ({ key: resultSelectionKey, ids: new Set<TableRowSelectionId>(), review: false }));
  if (selection.key !== resultSelectionKey) setSelection({ key: resultSelectionKey, ids: new Set(), review: false });
  const selectedIds = selection.key === resultSelectionKey ? selection.ids : EMPTY_SELECTION;
  const getRankingRowId = useCallback((row: JSONValue[]) => {
    if (!adapted.ok) return null;
    const key = row[adapted.value.rowKeyIndex];
    return typeof key === "number" || typeof key === "string" ? key : null;
  }, [adapted]);
  const selectedEntityIds = useMemo(() => [...new Set([...selectedIds].flatMap(key => {
    const id = rowsByKey?.get(key);
    return id === undefined ? [] : [id];
  }))].sort((a,b) => a-b), [selectedIds, rowsByKey]);
  const rowSelection = useMemo(() => {
    if (!rowsByKey) return undefined;
    return {
      selectedIds,
      showRowNumber: false,
      onSelectedIdsChange: (next: Set<TableRowSelectionId>) => setSelection(current => current.key === resultSelectionKey
        ? { ...current, ids: new Set([...next].filter(key => rowsByKey.has(key))) } : current),
      getLabel: (key: TableRowSelectionId) => {
        const id = rowsByKey.get(key);
        const name = id === undefined ? undefined : (result.keyType === "NATION" ? hydrationLookup.nationNamesById : hydrationLookup.allianceNamesById).get(id);
        return `${selectedIds.has(key) ? "Deselect" : "Select"} ${name ?? `${result.keyType.toLowerCase()} ${id}`}`;
      },
      copySelection: {
        label: result.keyType === "ALLIANCE" ? "Copy selected alliances" : "Copy selected nations",
        serialize: (next: ReadonlySet<TableRowSelectionId>) => serializeRankingSelection(result.keyType,
          new Set([...next].flatMap(key => { const id = rowsByKey.get(key); return id === undefined ? [] : [id]; }))),
      },
    };
  }, [rowsByKey, selectedIds, resultSelectionKey, result.keyType, hydrationLookup]);
  const toggleReview = useCallback(() => setSelection(current => ({ ...current, review: !current.review })), []);
  const review = selection.key === resultSelectionKey && selection.review;
  const visibleRows = useMemo(() => !adapted.ok ? [] : review
    ? adapted.value.rows.filter(row => selectedIds.has(row[adapted.value.rowKeyIndex] as TableRowSelectionId))
    : adapted.value.rows, [adapted, review, selectedIds]);
  const rowClassName = useCallback((row: JSONValue[]) => {
    if (!adapted.ok) {
      return undefined;
    }

    const rowId = Number(row[adapted.value.rowIdIndex]);
    return adapted.value.highlightedIds.has(rowId) ? "bg-blue-100/80 dark:bg-blue-900/30" : undefined;
  }, [adapted]);

  if (!adapted.ok) {
    return (
      <div className="rounded border border-destructive/60 bg-destructive/10 p-2 text-sm">
        {adapted.message}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          {showTitle && <h2 className="break-words text-lg font-semibold tracking-tight">{resultTitle}</h2>}
          {showDescription && endpointDescription && <p className="text-sm text-muted-foreground">{endpointDescription}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span>{entityCount.toLocaleString()} {humanizeLabel(result.keyType).toLowerCase()}{entityCount === 1 ? "" : "s"}</span>
            {asOfLabel && <span>As of {asOfLabel}</span>}
            {String(args.reverseOrder).toLowerCase() === "true" && <span>Source: lowest first</span>}
          </div>
        </div>
        {children}
      </div>
      {result.keyIds.length === 0 && <p className="py-4 text-sm text-muted-foreground">No matching entities.</p>}
      {hydrationQuery.error && <p className="text-sm text-muted-foreground">Some names are unavailable.</p>}
      {/* The shared table retains custom titles for stable columns. A new ranking measure or aggregation changes column meaning. */}
      <InMemoryDataTable
        key={JSON.stringify([result.kind, result.keyType, measureTitle])}
        columnsInfo={adapted.value.columnsInfo}
        data={visibleRows}
        rowClassName={rowClassName}
        getRowId={getRankingRowId}
        rowSelection={rowSelection}
        density="default"
        showFilters
        searchLabel="Search rankings"
        selectionReview={{ active: review, toggle: toggleReview }}
        selectionActions={canInspect && selectedEntityIds.length > 0 ? result.keyType === "NATION" ? <>
          <SelectedNationReadButton ids={selectedEntityIds} />
          <SelectedNationActionsButton ids={selectedEntityIds} names={selectedEntityIds.map(id => hydrationLookup.nationNamesById.get(id) ?? `Nation #${id}`)} />
        </> : <><CommandLauncherButton commandPath={["who"]} initialValues={{ nationOrAlliances: serializeRankingSelection("ALLIANCE", new Set(selectedEntityIds)) }} variant="outline" size="sm">Look up selected</CommandLauncherButton><ContextualSubjectActionsButton key={selectedEntityIds.join(",")} context={{kind: "alliances", ids: selectedEntityIds, names: selectedEntityIds.map(id => hydrationLookup.allianceNamesById.get(id) ?? `Alliance #${id}`)}} showLabel omitFromCommonPaths={["who"]} /></> : undefined}
        sourceSelection={adapted.value.sourceSelection}
      />
    </div>
  );
}
