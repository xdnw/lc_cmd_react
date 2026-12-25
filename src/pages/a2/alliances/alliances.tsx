import { useCallback, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChartNoAxesCombined, ChevronDown } from "lucide-react";

import { ContextualSubjectActionsButton } from "@/components/cmd/NationContextActionButtons";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns, TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import { AbstractTableWithButtons, type TableProps } from "@/pages/custom_table/AbstractTable";
import type { WebTablePresentation } from "@/pages/custom_table/useLoadedWebTableModel";
import {
    ALLIANCE_DIRECTORY_COLUMNS, allianceMemberPath, alliancePath, allianceSearchText, projectAllianceRows,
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
// The visual projection is editable; required identity fields remain in the
// request even when their displayed column is removed or moved.
const initialColumns = new Map(columns.map(column => [ALLIANCE_DIRECTORY_COLUMNS[column.index], column.title]));
const sort = { idx: 1, dir: "desc" } as const;
const allSelection = { "": "*" };
const sourceIndices = (expressions: readonly string[]) => ALLIANCE_DIRECTORY_COLUMNS.map(key => expressions.indexOf(key));
const alliancePresentation: WebTablePresentation = {
    requiredColumns: ALLIANCE_DIRECTORY_COLUMNS.slice(0,3),
    fixedVisibleColumns: ["{getname}"], fixedSelection: true,
    getRowIdentity: expressions => { const index = expressions.indexOf("{getid}"); return row => Number(row[index]); },
    filterRows: (rows, expressions) => projectAllianceRows(rows, expressions).rows,
    configureColumns: (current, expressions) => {
        const indices = sourceIndices(expressions);
        return current.map(column => {
            const original = columns.find(candidate => ALLIANCE_DIRECTORY_COLUMNS[candidate.index] === column.key);
            if (!original) return column;
            const cell = original.cell;
            return {...column, ...original, index: column.index, key: column.key, source: column.source, columnId: column.columnId, title: column.title,
                cell: cell ? (value, context) => cell(value, {...context, row: indices.map(index => context.row[index] ?? null)}) : column.cell};
        });
    },
};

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
    const [rowsById, setRowsById] = useState(new Map<number, string>());
    const [omitted, setOmitted] = useState(0);
    const announced = useCallback((rows: JSONValue[][], expressions: readonly string[], sourceCount: number) => {
        const [id, name] = sourceIndices(expressions);
        setRowsById(new Map(rows.map(row => [Number(row[id]), String(row[name])])));
        setOmitted(sourceCount - rows.length);
    }, []);
    const presentation = useMemo(() => ({ ...alliancePresentation, onRowsLoaded: announced }), [announced]);
    const selectedIds = useMemo(() => allianceComparisonIds(selected), [selected]);
    const canCompare = selectedIds.length > 0 && selectedIds.every(id => rowsById.has(id));
    const rowSelection = useMemo<TableRowSelection>(() => ({
        selectedIds: selected, onSelectedIdsChange: setSelected, showRowNumber: false,
        getLabel: id => `${selected.has(id) ? "Deselect" : "Select"} ${typeof id === "number" ? rowsById.get(id) ?? id : id}`,
    }), [selected, setSelected, rowsById]);
    const selectionReview = useMemo(() => ({ active: review, toggle: toggleReview, returnLabel: "Back to alliances" }), [review, toggleReview]);
    const selectionActions = useMemo(() => <><CompareSelected ids={selectedIds} disabled={!canCompare} />
        <ContextualSubjectActionsButton key={selectedIds.join(",")} context={{kind: "alliances", ids: selectedIds, names: selectedIds.map(id => rowsById.get(id) ?? `Alliance #${id}`)}} disabled={!canCompare} showLabel /></>,
    [selectedIds, canCompare, rowsById]);
    const getTableProps = useCallback((): TableProps => ({
        type: "DBAlliance", selection: allSelection, columns: initialColumns, sort, presentation, publicTable: true,
        rowSelection, selectionReview, selectionActions,
    }), [presentation, rowSelection, selectionReview, selectionActions]);
    return <div className="flex w-full min-w-0 flex-col gap-2 p-2 sm:p-3">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="text-lg font-semibold">Alliances</h1>
            {rowsById.size > 0 && <span className="text-xs tabular-nums text-muted-foreground">{rowsById.size.toLocaleString()} alliances</span>}
        </header>
        {omitted > 0 && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{omitted} alliances unavailable.</p>}
        <section aria-label="Alliance directory" className="min-w-0">
            <AbstractTableWithButtons getTableProps={getTableProps} load />
        </section>
    </div>;
}
