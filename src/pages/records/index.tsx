import { useCallback, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronDown, Download, RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import BankAlertsButton from "@/components/cmd/BankAlertsButton";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { Button } from "@/components/ui/button";
import Loading from "@/components/ui/loading";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { applyGenericColumnCustomization, createGenericColumnCustomizationItems } from "@/pages/custom_table/tableCore";
import type { TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import type { DataTableRowDetailsRenderContext } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import type { JSONValue } from "@/lib/internaltypes";
import type { WebSession, WebTable } from "@/lib/apitypes";
import { RECORDS, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { defaultFilters, exportRows, filterRecords, partyLookupRequests, readRecords, recordsRoute, resolvePartyNames, resourceLabel, type RecordFilters, type RecordsModel } from "./recordsModel";
import { RecordDetails } from "./RecordItem";
import { downloadTextFile, serializeDelimited } from "@/utils/delimitedExport";
import { defaultRecordGridColumns, getRecordGridId, projectRecordGridRows, recordGridColumns } from "./recordsGrid";

const selectClass = "h-7 min-w-0 rounded-md border border-input bg-background px-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:h-9";


export default function Records() {
    const { session, isLoading, scopeVersion, scopeUnavailable } = useSession();
    const [params] = useSearchParams();
    const { state } = useLocation();
    if (isLoading) return <Loading variant="ripple" />;
    if (scopeUnavailable || !session?.nation || !session.guild) {
        return <p role="alert" className="p-3">Select a server and link your nation to view transactions.</p>;
    }
    const route = recordsRoute(params, session.nation);
    if (!route) return <p role="alert" className="p-3">Invalid nation. <Link to="/records" className="text-primary underline">My transactions</Link></p>;
    const knownName = state?.recordsSubjectId === route.subjectNationId && typeof state.recordsSubjectName === "string" ? state.recordsSubjectName : undefined;
    return <NationRecords key={JSON.stringify([scopeVersion, session.guild, session.nation, route])} session={session} {...route} knownName={knownName} />;
}

function NationRecords({ session, subjectNationId, filters, knownName }: { session: WebSession; subjectNationId: string; filters: RecordFilters; knownName?: string }) {
    // The server decides access to an explicit subject. Omit self to preserve
    // the existing ordinary read contract. Never substitute self on denial.
    const own = subjectNationId === String(session.nation);
    const args: Record<string, string> = own ? {} : { nation: subjectNationId };
    const query = useQuery({ ...bulkQueryOptions(RECORDS.endpoint, args), staleTime: 0, refetchOnMount: "always" });
    const table = query.isError && !own ? undefined : query.data?.data;
    return <section className="mx-auto min-w-0 space-y-2 p-2 sm:p-3">
        <header className="min-w-0 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <Link to={own ? "/balance/self" : "/records"} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline">
                    <ArrowLeft aria-hidden size={15} /> {own ? "My bank" : "My transactions"}
                </Link>
                <div className="flex items-center gap-1">{own && <BankAlertsButton subject={session.nation ? { kind: "nation", id: session.nation } : undefined} start="list" />}
                    <Button size="sm" className="h-9 sm:h-6" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
                        <RefreshCw aria-hidden size={15} className={query.isFetching ? "animate-spin" : ""} /> {query.isFetching ? "Refreshing…" : "Refresh"}
                    </Button>
                </div>
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h1 className="text-xl font-semibold">{own ? "My transactions" : "Transactions"}</h1>
                {own ? <p className="text-sm text-muted-foreground">{session.nation_name || `Nation #${session.nation}`}</p> :
                    <div className="text-sm"><GridEntityIdentity kind="nation" id={Number(subjectNationId)} name={knownName || `Nation #${subjectNationId}`} /></div>}
            </div>
        </header>       {query.isError && <p role="alert" className="rounded-md border border-destructive p-3 text-sm">{table ? "Refresh failed. Showing previously loaded records. " : "Could not load transactions. "}{query.error?.message && <span> {query.error.message}</span>}</p>}
        {table ? <RecordsView table={table} session={session} subjectNationId={subjectNationId} initialFilters={filters} /> : query.isPending ? <Loading variant="ripple" /> : null}
    </section>;
}

export function RecordsView({ table, session, subjectNationId = String(session.nation), initialFilters = defaultFilters }: { table: WebTable; session: WebSession; subjectNationId?: string; initialFilters?: RecordFilters }) {
    const result = useMemo(() => {
        try { return { model: readRecords(table, session, subjectNationId) }; }
        catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
    }, [table, session, subjectNationId]);
    if (!result.model) return <p role="alert" className="rounded-md border border-destructive p-3">{result.error}</p>;
    return <>
        {table.errors?.length ? <div role="alert" className="rounded-md border border-destructive p-3 text-sm">
            Some returned records may be incomplete: {table.errors.map(error => error.msg).join("; ")}
        </div> : null}
        <NamedRecordsList model={result.model} initialFilters={initialFilters} />
    </>;
}

function NamedRecordsList({ model, initialFilters }: { model: RecordsModel; initialFilters: RecordFilters }) {
    const requests = useMemo(() => partyLookupRequests(model), [model]);
    const queries = useQueries({ queries: requests.map(request => ({
        ...bulkQueryOptions(TABLE.endpoint, request.args),
        staleTime: 15 * 60 * 1000,
        retry: false,
    })) });
    const resolved = resolvePartyNames(model, requests.map((request, index) => ({ request, table: queries[index]?.data?.data ?? undefined })));
    return <RecordsList key={model.headers.join("\u0000")} model={resolved} initialFilters={initialFilters} />;
}

function RecordsList({ model, initialFilters }: { model: RecordsModel; initialFilters: RecordFilters }) {
    const [filters, setFilters] = useState<RecordFilters>(initialFilters);
    const [expanded, setExpanded] = useState<TableRowId[]>([]);
    const [feedback, setFeedback] = useState("");
    const [renderedRows, setRenderedRows] = useState<JSONValue[][]>([]);
    const byId = useMemo(() => new Map(model.rows.map(row => [row.key, row])), [model.rows]);
    const allColumns = useMemo(() => recordGridColumns(model.resourceKeys, model.subjectNationId, byId), [model.resourceKeys, model.subjectNationId, byId]);
    const allItems = useMemo(() => createGenericColumnCustomizationItems(allColumns), [allColumns]);
    const [items, setItems] = useState<TableColumnCustomizationItem[]>(() => createGenericColumnCustomizationItems(defaultRecordGridColumns(allColumns)));
    const columns = useMemo(() => applyGenericColumnCustomization(allColumns, items), [allColumns, items]);
    const customization = useMemo(() => ({
        items, availableItems: allItems, onApply: setItems,
    }), [allItems, items]);
    const matches = useMemo(() => filterRecords(model.rows, filters, Date.now(), model.subjectNationId), [model.rows, filters, model.subjectNationId]);
    const gridRows = useMemo(() => projectRecordGridRows(matches), [matches]);
    const gridRowsSet = useMemo(() => new Set(gridRows), [gridRows]);
    // The shared callback reports the complete resolved order, not its mounted
    // viewport. Until a replacement population resolves, export the new matching
    // rows (never a stale previous population).
    const exportMatches = useMemo(() => renderedRows.length === gridRows.length && renderedRows.every(row => gridRowsSet.has(row))
        ? renderedRows.map(row => byId.get(getRecordGridId(row))!)
        : matches, [renderedRows, gridRows, gridRowsSet, byId, matches]);
    const types = useMemo(() => [...new Set(model.rows.map(row => row.type))].filter(Boolean), [model.rows]);
    const noteTags = useMemo(() => [...new Set(model.rows.flatMap(row => row.note.tags))].sort(), [model.rows]);
    const hiddenFilterCount = [filters.period, filters.type, filters.direction, filters.note].filter(Boolean).length;
    const filtered = Boolean(filters.search || filters.resource || hiddenFilterCount);
    const dateColumn = allColumns.find(column => column.columnId === "date")!;
    const renderDetails = useCallback(({ row }: DataTableRowDetailsRenderContext) => {
        const record = byId.get(String(row.id));
        return record ? <RecordDetails key={record.key} row={record} selectedResource={filters.resource} /> : null;
    }, [byId, filters.resource]);
    const changeExpanded = useCallback((ids: TableRowId[]) => setExpanded(ids.slice(-1)), []);

    function changeFilters(update: Partial<RecordFilters>) {
        setFilters(old => ({ ...old, ...update }));
        setFeedback("");
        // A material being sought should be directly comparable, not merely
        // filtered into a list. Use the existing column configuration contract.
        if (update.resource) {
            const resource = allItems.find(item => item.id === "resource:" + update.resource);
            if (resource) setItems(old => {
                const existing = old.find(item => item.id === resource.id) ?? resource;
                const rest = old.filter(item => item.id !== resource.id);
                const firstMeasure = rest.findIndex(item => item.id.startsWith("resource:") || item.id === "type" || item.id === "note");
                const index = firstMeasure < 0 ? rest.length : firstMeasure;
                return [...rest.slice(0, index), existing, ...rest.slice(index)];
            });
        }
    }

    function exportFile(format: "csv" | "tsv" | "json") {
        try {
            if (format === "json") {
                const json = JSON.stringify([model.headers, ...exportMatches.map(row => row.raw)], (_, value: unknown) => value instanceof Uint8Array ? Array.from(value) : value, 2);
                downloadTextFile(json, "transaction-records.json", "application/json");
            } else {
                downloadTextFile(serializeDelimited(exportRows(model, exportMatches), format === "csv" ? "," : "\t"),
                    `transaction-records.${format}`, format === "csv" ? "text/csv;charset=utf-8" : "text/tab-separated-values;charset=utf-8");
            }
            setFeedback("");
        } catch (error) {
            setFeedback(`Export failed: ${String(error)}`);
        }
    }

    // Retain the existing exact-record export (including hidden columns and note
    // bytes). The generic shared export currently only joins visible cell strings,
    // so would lose record fields and break quoting of returned notes.
    async function copyExport(format: "CSV" | "TSV") {
        try {
            await navigator.clipboard.writeText(serializeDelimited(exportRows(model, exportMatches), format === "CSV" ? "," : "\t"));
            setFeedback(`Copied ${format}.`);
        } catch {
            setFeedback("Could not copy to clipboard. Use Download.");
        }
    }

    const controls = <>
        <select aria-label="Resource" className={selectClass} value={filters.resource} onChange={event => changeFilters({ resource: event.target.value })}>
            <option value="">All resources</option>{model.resourceKeys.map(key => <option key={key} value={key}>{resourceLabel(key)}</option>)}
        </select>
        <span aria-live="polite" className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">{matches.length.toLocaleString()} {filtered ? `of ${model.rows.length.toLocaleString()} ` : ""}{matches.length === 1 && !filtered ? "record" : "records"}</span>
        <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="[@media(pointer:coarse)]:h-9" aria-label="Export" disabled={!matches.length}><Download size={14} aria-hidden /><span className="@max-[480px]/toolbar:hidden">Export</span><ChevronDown size={13} aria-hidden /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem onSelect={() => exportFile("csv")}>Download CSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportFile("tsv")}>Download TSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void copyExport("CSV")}>Copy CSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void copyExport("TSV")}>Copy TSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportFile("json")}>Download raw records (JSON)</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
        {filtered && <Button variant="ghost" size="sm" aria-label="Clear filters" onClick={() => changeFilters(defaultFilters)}>Clear</Button>}
    </>;
    const filterControls = <>
        <select aria-label="Period" className={selectClass} value={filters.period} onChange={event => changeFilters({ period: event.target.value })}>
            <option value="">All dates</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
        </select>
        <select aria-label="Direction" className={selectClass} value={filters.direction} onChange={event => changeFilters({ direction: event.target.value as RecordFilters["direction"] })}>
            <option value="">Both directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option>
        </select>
        {(noteTags.length > 0 || filters.note) && <select aria-label="Note tag" className={selectClass} value={filters.note} onChange={event => changeFilters({ note: event.target.value })}>
            <option value="">All notes</option>
            {filters.note && !noteTags.includes(filters.note) && <option value={filters.note}>#{filters.note}</option>}
            {noteTags.map(tag => <option key={tag} value={tag}>#{tag}</option>)}
        </select>}
        {(types.length > 1 || filters.type) && <select aria-label="Record type" className={selectClass} value={filters.type} onChange={event => changeFilters({ type: event.target.value })}>
            <option value="">All types</option>{types.map(type => <option key={type} value={type}>{type === "INTERNAL" ? "Internal" : type === "BANK" ? "Bank" : type === "TAX" ? "Tax" : type}</option>)}
        </select>}

    </>;

    if (!model.rows.length) return <p className="p-4 text-sm text-muted-foreground">No transactions yet.</p>;
    return <div className="min-w-0 @container">
        <InMemoryDataTable
            columnsInfo={columns} data={gridRows} sort={{ idx: dateColumn.index, dir: "desc" }}
            getRowId={getRecordGridId} density="compact"
            showIndexColumn={false} showExports={false} showCustomize
            columnCustomization={customization} toolbarLeadingActions={controls}
            toolbarSearch={{ value: filters.search, onChange: search => changeFilters({ search }) }} searchLabel="Search records"
            toolbarFilterActions={filterControls} additionalFilterCount={hiddenFilterCount}
            renderRowDetails={renderDetails} rowDetailsMode="client" expandedRowIds={expanded} onExpandedRowIdsChange={changeExpanded}
            onRowsRendered={setRenderedRows}
        />
        {feedback && <p role="status" className="text-xs text-muted-foreground">{feedback}</p>}
    </div>;
}
