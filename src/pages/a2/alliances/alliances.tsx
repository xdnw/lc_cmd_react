import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { ChartNoAxesCombined, ChevronDown, RefreshCw } from "lucide-react";

import { ContextualSubjectActionsButton } from "@/components/cmd/NationContextActionButtons";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns, TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import {
    ALLIANCE_DIRECTORY_QUERY, allianceMemberPath, alliancePath, allianceSearchText, decodeAllianceDirectory,
} from "./allianceDirectoryModel";
import { allianceTierHref } from "@/lib/profileComparisonRoute";
import { ALLIANCE_COMPARISONS, allianceComparisonHref, allianceComparisonIds, alliancePeriodComparisons, readAllianceDirectorySelection } from "@/lib/allianceComparisonRoute";

const scoreFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const columns: ConfigColumns[] = [
    {
        index: 1, title: "Alliance", type: "string", width: 220, pinIdentity: true,
        cell: (value, { row }) => ({
            view: { kind: "custom", rendererKey: "alliance-directory-identity", props: { id: row[0], name: value } },
            sortValue: String(value),
            filterText: allianceSearchText(Number(row[0]), String(value), row[2]),
            exportText: String(value),
        }),
        customCellRenderers: {
            "alliance-directory-identity": ({ id, name }) =>
                <GridEntityIdentity kind="alliance" id={Number(id)} name={String(name)}
                    actions={<ContextualSubjectActionsButton context={{kind: "alliance", id: Number(id), name: String(name)}} />}
                    inspect={<Link to={alliancePath(Number(id))}
                        className="block truncate rounded-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:py-2"
                        title={String(name)}>{String(name)}</Link>} />,
        },
    },
    {
        index: 3, title: "Score", type: "number", width: 96, align: "end",
        cell: value => typeof value === "number" ? ({
            view: { kind: "number", text: scoreFormat.format(value), value },
            sortValue: value, filterText: String(value), exportText: String(value),
            inspectText: String(value), copyText: String(value), align: "end",
        }) : ({ view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" }),
    },
    {
        index: 5, title: "Members", headerTitle: "Members (excluding vacation mode)", type: "number", width: 82, align: "end",
        cell: (value, { row }) => typeof value === "number" ? ({
            view: { kind: "custom", rendererKey: "alliance-directory-members", props: { id: row[0], name: row[1], count: value } },
            sortValue: value, filterText: String(value), exportText: String(value), align: "end",
        }) : ({ view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" }),
        customCellRenderers: {
            "alliance-directory-members": ({ id, name, count }) => {
                const path = allianceMemberPath(Number(id));
                return path && Number(count) > 0 ?
                    <Link to={path} aria-label={`View ${count} members of ${name}`}
                        className="font-medium tabular-nums text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:items-center">
                        {Number(count).toLocaleString()}
                    </Link> : <span className="tabular-nums">{Number(count).toLocaleString()}</span>;
            },
        },
    },
    { index: 4, title: "Cities", type: "number", width: 92 },
    { index: 2, title: "Acronym", type: "string", width: 78 },
    {
        index: 0, title: "ID", type: "number", width: 82,
        cell: value => ({
            view: { kind: "text", text: String(value), monospace: true },
            sortValue: Number(value), filterText: String(value), exportText: String(value), align: "end",
        }),
    },
];
const sort = { idx: 3, dir: "desc" } as const;
const getRowId = (row: JSONValue[]) => Number(row[0]);

function CompareSelected({ ids, disabled }: { ids: number[]; disabled: boolean }) {
    const state = { allianceDirectorySelection: ids };
    const tierHref = allianceTierHref(ids);
    return <DropdownMenu>
        <DropdownMenuTrigger asChild>
            <Button size="sm" variant="default" className="pointer-coarse:min-h-9" disabled={disabled}>
                <ChartNoAxesCombined className="size-3.5" aria-hidden="true" /> Compare <ChevronDown className="size-3.5" aria-hidden="true" />
            </Button>
        </DropdownMenuTrigger>
        {!disabled && <DropdownMenuContent align="start">
            <DropdownMenuLabel>Period tables · 30 days</DropdownMenuLabel>
            {alliancePeriodComparisons(ids).map(({ preset, label, href }) => href && <DropdownMenuItem key={preset} asChild>
                <Link to={href} state={state}>{label}</Link>
            </DropdownMenuItem>)}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Charts</DropdownMenuLabel>
            {ALLIANCE_COMPARISONS.map(({ label, metric }) => <DropdownMenuItem key={metric} asChild>
                <Link to={allianceComparisonHref(ids, metric)!} state={state}>{label}</Link>
            </DropdownMenuItem>)}
            <DropdownMenuSeparator />
            {tierHref ? <DropdownMenuItem asChild><Link to={tierHref} state={state}>City tiers…</Link></DropdownMenuItem>
                : <DropdownMenuItem disabled>City tiers (up to 10 alliances)</DropdownMenuItem>}
            <DropdownMenuItem asChild><Link to={allianceComparisonHref(ids)!} state={state}>Choose measure &amp; period…</Link></DropdownMenuItem>
        </DropdownMenuContent>}
    </DropdownMenu>;
}

export default function Alliances() {
    const location = useLocation();
    const [selection, setSelection] = useState(() => ({
        locationKey: location.key,
        ids: new Set<TableRowSelectionId>(readAllianceDirectorySelection(location.state)),
    }));
    const [review, setReview] = useState(false);
    // Returning via the chart's directory link restores its original checked set,
    // even when the recent-page cache has been evicted. Ordinary cached Back
    // retains search, sort and checked state without any route churn per click.
    if (location.key !== selection.locationKey) {
        const restored = readAllianceDirectorySelection(location.state);
        setSelection({ locationKey: location.key, ids: restored ? new Set(restored) : selection.ids });
    }
    const selected = selection.ids;
    const setSelected = useCallback((ids: Set<TableRowSelectionId>) => {
        setSelection(current => ({ ...current, ids }));
    }, []);
    const toggleReview = useCallback(() => setReview(value => !value), []);
    const query = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, ALLIANCE_DIRECTORY_QUERY, false),
        staleTime: 60_000,
        refetchOnWindowFocus: false,
    });
    const decoded = useMemo(() => {
        if (!query.data) return null;
        try {
            return { result: decodeAllianceDirectory(query.data.data), failed: false };
        } catch {
            return { result: null, failed: true };
        }
    }, [query.data]);
    const result = decoded?.result;
    const failed = query.isError || decoded?.failed;
    const refresh = () => { void query.refetch(); };
    const rowsById = useMemo(() => new Map(result?.rows.map(row => [Number(row[0]), String(row[1])])), [result]);
    const selectedIds = useMemo(() => allianceComparisonIds(selected), [selected]);
    const unavailable = [...selected].filter(id => typeof id !== "number" || !rowsById.has(id)).length;
    const canCompare = selectedIds.length > 0 && unavailable === 0 && !failed && !query.isFetching;
    const rowSelection = useMemo<TableRowSelection>(() => ({
        selectedIds: selected, onSelectedIdsChange: setSelected, getRowId, showRowNumber: false,
        getLabel: id => `${selected.has(id) ? "Deselect" : "Select"} ${typeof id === "number" ? rowsById.get(id) ?? id : id}`,
    }), [selected, setSelected, rowsById]);
    const matchingRowIds = useMemo(() => review ? [...selected] : undefined, [review, selected]);

    return <div className="flex w-full min-w-0 flex-col gap-2 p-2 sm:p-3">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="text-lg font-semibold">Alliances</h1>
            {result && <span className="text-xs tabular-nums text-muted-foreground">{result.rows.length.toLocaleString()} alliances</span>}
            <Button variant="ghost" size="sm" onClick={refresh} disabled={query.isFetching}
                aria-label="Refresh alliances">
                <RefreshCw className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh
            </Button>
        </header>
        {failed ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
            Could not {result ? "refresh" : "load"} alliances.
            <Button size="sm" variant="outline" onClick={refresh} disabled={query.isFetching}>Retry</Button>
        </div> : !result && <p role="status" className="text-sm text-muted-foreground">Loading alliances…</p>}
        {result && <section aria-label="Alliance directory" className="min-w-0">
            {(result.omitted > 0 || result.errors.length > 0) && <div role="alert" className="mb-1 text-xs text-amber-700 dark:text-amber-300">
                Some alliance data is unavailable.
            </div>}
            {unavailable > 0 && <div role="alert" className="mb-1 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                {unavailable} selected {unavailable === 1 ? "alliance is" : "alliances are"} unavailable.
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(selectedIds.filter(id => rowsById.has(id))))}>Remove missing</Button>
            </div>}
            <InMemoryDataTable columnsInfo={columns} data={result.rows} sort={sort} getRowId={getRowId}
                rowSelection={rowSelection} matchingRowIds={matchingRowIds}
                selectionReview={{ active: review, toggle: toggleReview, returnLabel: "Back to alliances" }}
                selectionActions={<><CompareSelected ids={selectedIds} disabled={!canCompare} /><ContextualSubjectActionsButton key={selectedIds.join(",")} context={{kind: "alliances", ids: selectedIds, names: selectedIds.map(id => rowsById.get(id) ?? `Alliance #${id}`)}} disabled={!canCompare} showLabel /></>}
                showFilters showIndexColumn density="default" />
            {result.rows.length === 0 && result.errors.length === 0 && result.omitted === 0 &&
                <p className="p-2 text-sm text-muted-foreground">No alliances found.</p>}
        </section>}
    </div>;
}
