import { useCallback, useMemo, useState, type ChangeEvent, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { ProfileComparisonReturnLink } from "../ProfileComparisonReturnLink";
import { useSession } from "@/components/api/SessionContext";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { MemberAccessButton, SelectedMemberAccessButton } from "@/components/cmd/MemberAccess";
import { ContextualNationActionsButton, SelectedNationReadButton, SelectedNationActionsButton } from "@/components/cmd/NationContextActionButtons";
import { Button } from "@/components/ui/button";
import { SelectedAnnouncementButton } from "@/pages/announcements/SelectedAnnouncementButton";
import { SelectedBulkTransferButton } from "@/components/cmd/SelectedBulkTransferButton";
import { SelectedNationAuditButton } from "@/components/cmd/SelectedNationAuditButton";
import EntityReportInspect from "@/components/cmd/EntityReportInspect";
import MultiCheckLink from "../nation/MultiCheckLink";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions, publicTableQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import type { WebTable } from "@/lib/apitypes";
import { createWebTableColumnsInfo } from "@/pages/custom_table/legacyTableAdapter";
import type { TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import type { ConfigColumns, TableRowSelection } from "@/pages/custom_table/DataTable";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { readinessCaps, readinessColumn, readinessMeasures } from "./readinessMeasures";
import { formatSi } from "@/utils/StringUtil";
import {
    ROSTER_FIELDS, rosterProjection, activityLabel, decodeRoster, matchesRosterActivity, matchesRosterFilter,
    parseExplicitRoster, rankLabel, rosterAllianceIds, rosterSelection, rosterSelector,
    fixedPublicMembership, hasFinanceMeasures, isFinanceField, isMmrException, withExcludedApplicants,
    type RosterActivity, type RosterFilter,
} from "./rosterModel";

type RowId = string | number;
type RosterPreset = "General" | "MMR" | "FinancePerCity" | "FinanceTotal" | "FinanceBoth";
const WHO: ["who"] = ["who"];
const EMPTY_IDS: number[] = [];
const filters: readonly { id: RosterFilter; name: string }[] = [
    { id: "all", name: "All" },
    { id: "members", name: "Members" },
    { id: "applicants", name: "Applicants" },
];

type RosterColumn = Omit<ConfigColumns, "index"> & { key: string };
const makeColumns = (showAffiliation: boolean, managed: boolean, indexByExpression?: ReadonlyMap<string, number>): RosterColumn[] => {
    const field = (row: JSONValue[], expression: string) => row[indexByExpression?.get(expression) ?? -1];
    return [
    {
        key: ROSTER_FIELDS.nation, title: "Nation", type: "string", width: 170, narrowWidth: 140, pinIdentity: true,
        cell: (value, { row }) => ({
            view: { kind: "custom", rendererKey: "roster-nation", props: { id: field(row, ROSTER_FIELDS.id), name: value, allianceId: field(row, ROSTER_FIELDS.allianceId), rank: field(row, ROSTER_FIELDS.rank) } },
            sortValue: String(value), filterText: `${value} ${field(row, ROSTER_FIELDS.leader) ?? ""} ${field(row, ROSTER_FIELDS.id)} ${field(row, ROSTER_FIELDS.alliance) ?? ""} ${field(row, ROSTER_FIELDS.allianceId) ?? ""} ${rankLabel(Number(field(row, ROSTER_FIELDS.rank)))}`,
            exportText: String(value), inspectText: String(value),
        }),
        customCellRenderers: {
            "roster-nation": ({ id, name, allianceId, rank }) => (
                <GridEntityIdentity kind="nation" id={Number(id)} name={String(name)} gameLinkInInspection={managed}
                    inspect={managed ? <EntityReportInspect key={Number(id)} id={Number(id)} name={String(name)} /> : <Link className="block truncate font-medium text-primary hover:underline" title={String(name)} to={`/nation/${id}`}>{String(name)}</Link>}
                    actions={managed ? <ContextualNationActionsButton key={Number(id)} id={Number(id)} name={String(name)} allianceId={Number(allianceId)} position={rankLabel(Number(rank))} /> : undefined} />
            ),
        },
    },
    {
        key: ROSTER_FIELDS.rank, title: "Position", type: "number", align: "start", width: 110,
        cell: (value, { row }) => {
            const rank = Number(value);
            const label = rankLabel(rank);
            const turns = field(row, ROSTER_FIELDS.vm);
            const vm = typeof turns === "number" && turns > 0;
            const text = vm ? `${label} · VM ${turns}t` : label;
            return {
                view: { kind: "badge", text, tone: vm ? "warning" : "default" },
                sortValue: rank, filterText: text, exportText: text,
            };
        },
    },
    {
        key: ROSTER_FIELDS.activity, title: "Last active", type: "number", width: 88, narrowWidth: 64, narrowTitle: "Active", align: "end",
        cell: (value) => {
            const minutes = typeof value === "number" ? value : null;
            const label = activityLabel(minutes);
            return minutes !== null ? {
                view: { kind: "number", value: minutes, text: label, tone: minutes > 7200 ? "danger" : "default" },
                sortValue: minutes, filterText: label, exportText: String(minutes),
                inspectText: `${minutes} minutes since last active`, align: "end",
            } : { view: {kind: "empty"}, sortValue: null, exportText: "", align: "end" };
        },
    },
    { key: ROSTER_FIELDS.cities, title: "Cities", type: "number", width: 58 },
    { key: ROSTER_FIELDS.score, title: "Score", type: "number", width: 94 },
    ...(showAffiliation ? [{
        key: ROSTER_FIELDS.alliance, title: "Alliance", type: "string" as const, width: 160,
        cell: (value, {row}) => ({view: {kind: "custom" as const, rendererKey: "roster-alliance", props: {id: field(row, ROSTER_FIELDS.allianceId), name: value ?? "No alliance"}}, sortValue: value == null ? null : String(value), exportText: value == null ? "" : String(value)}),
        customCellRenderers: {"roster-alliance": ({id, name}) => <GridEntityIdentity kind="alliance" id={Number(id)} name={String(name)} gameLinkInInspection={managed}
            inspect={Number(id) > 0 ? (managed ? <EntityReportInspect key={Number(id)} kind="alliance" id={Number(id)} name={String(name)} /> : <Link className="block truncate font-medium text-primary hover:underline" title={String(name)} to={`/alliance/${id}`}>{String(name)}</Link>) : undefined} />},
    } satisfies RosterColumn] : []),
    { key: ROSTER_FIELDS.leader, title: "Leader", type: "string", width: 126 },
    ...(managed ? financeColumns : []),
    ...([["{getaircraft}", "Aircraft"], ["{gettanks}", "Tanks"], ["{getsoldiers}", "Soldiers"], ["{getships}", "Ships"]] as const).map(([key, title]) =>
        ({ key, title, type: "number" as const, width: 94, narrowWidth: 82 })),
    ];
};
const financeColumns: RosterColumn[] = [
    { key: ROSTER_FIELDS.depositPerCity, title: "Net deposits / city", type: "number", width: 156, narrowWidth: 112, narrowTitle: "Net / city", align: "end" },
    { key: ROSTER_FIELDS.depositValue, title: "Net deposits", type: "number", width: 138, narrowWidth: 112, align: "end" },
].map<RosterColumn>(column => ({ ...column, type: "number", align: "end", cell: value => {
    if (typeof value !== "number" || !Number.isFinite(value)) return { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" };
    const sign = value < 0 ? "-$" : "$";
    const exact = sign + Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
    const text = sign + formatSi(Math.abs(value));
    return { view: { kind: "money", value, text }, sortValue: value, exportText: String(value), inspectText: exact, filterText: `${text} ${exact}`, align: "end" };
} }));

function financeMeasures(affiliation: boolean, ...keys: string[]): TableColumnCustomizationItem[] {
    const byKey = new Map(makeColumns(affiliation, true).map(column => [column.key, column]));
    return [ROSTER_FIELDS.nation, ...keys, ROSTER_FIELDS.cities, ROSTER_FIELDS.activity, ROSTER_FIELDS.alliance, ROSTER_FIELDS.rank].flatMap(value => {
        const column = byKey.get(value);
        return column ? [{ id: `placeholder:${value}`, source: "placeholder" as const, value, title: column.title, rawTitle: null,
            valueEditable: value !== ROSTER_FIELDS.nation, titleEditable: true, removable: value !== ROSTER_FIELDS.nation }] : [];
    });
}
const MILITARY_KEYS = ["{getaircraft}", "{gettanks}", "{getsoldiers}", "{getships}"];
const defaultMeasures = (affiliation: boolean, comparison: boolean, all = false): TableColumnCustomizationItem[] => {
    const columns = makeColumns(affiliation, false);
    const keys = !comparison ? columns.filter(column => !MILITARY_KEYS.includes(column.key)).map(column => column.key)
        : [ROSTER_FIELDS.nation, ROSTER_FIELDS.cities, ROSTER_FIELDS.score, ROSTER_FIELDS.alliance, ...MILITARY_KEYS, ROSTER_FIELDS.activity, ROSTER_FIELDS.rank];
    const ordered = all ? columns : keys.flatMap(key => columns.filter(column => column.key === key));
    return ordered.map(column => ({
        id: `placeholder:${column.key}`,
        source: "placeholder", value: column.key, title: column.title, rawTitle: null,
        valueEditable: column.key !== ROSTER_FIELDS.nation, titleEditable: true, removable: column.key !== ROSTER_FIELDS.nation,
    }));
};

function Roster({ allianceIds, nationIds = EMPTY_IDS, allianceNames, selector, population, managed }: {
    allianceIds: number[];
    nationIds?: number[];
    allianceNames?: string[];
    selector: string;
    population: string;
    managed: boolean;
}) {
    const { session } = useSession();
    const [filter, setFilter] = useState<RosterFilter>("all");
    const [activity, setActivity] = useState<RosterActivity>("all");
    const [showSelected, setShowSelected] = useState(false);
    const [selected, setSelected] = useState<Set<RowId>>(() => new Set());
    const comparison = !managed && (nationIds.length > 0 || allianceIds.length > 1);
    const showAffiliation = allianceIds.length !== 1 || nationIds.length > 0;
    const [preset, setPreset] = useState<RosterPreset>("General");
    const [reviewMmr, setReviewMmr] = useState(false);
    const reviewRequested = managed && preset === "MMR" && reviewMmr;
    const [drafts, setDrafts] = useState(() => ({
        General: defaultMeasures(showAffiliation, comparison), MMR: readinessMeasures(showAffiliation),
        FinancePerCity: financeMeasures(showAffiliation, ROSTER_FIELDS.depositPerCity),
        FinanceTotal: financeMeasures(showAffiliation, ROSTER_FIELDS.depositValue),
        FinanceBoth: financeMeasures(showAffiliation, ROSTER_FIELDS.depositPerCity, ROSTER_FIELDS.depositValue),
    }));
    const measures = drafts[preset];
    const setMeasures = useCallback((next: TableColumnCustomizationItem[]) => {
        setDrafts(previous => ({ ...previous, [preset]: next }));
    }, [preset]);
    const projection = useMemo(() => {
        const keys = measures.map(item => item.value!);
        const dependencies = preset === "MMR" ? ["{lastactivems}", ...keys.flatMap(key => readinessCaps.get(key) ?? [])] : [];
        if (reviewRequested) dependencies.push(ROSTER_FIELDS.mmrReview);
        if (keys.includes(ROSTER_FIELDS.depositPerCity)) dependencies.push(ROSTER_FIELDS.cities);
        return rosterProjection([...keys, ...dependencies]);
    }, [measures, preset, reviewRequested]);
    const financeRequested = managed && hasFinanceMeasures(projection);
    const tableQuery = useMemo(() => ({
        type: "DBNation", selection_str: financeRequested ? `${selector},#position>1` : selector, columns: projection,
    }), [selector, projection, financeRequested]);
    const query = useQuery({
        ...(managed ? bulkQueryOptions(TABLE.endpoint, tableQuery, false) : publicTableQueryOptions(TABLE.endpoint, tableQuery)),
        refetchOnWindowFocus: false,
        staleTime: financeRequested || reviewRequested ? 0 : 60_000,
    });
    const { refetch } = query;
    const refresh = useCallback(() => { void refetch(); }, [refetch]);
    const decoded = useMemo(() => {
        if (!query.data) return null;
        try {
            const table = query.data.data;
            return { table, result: decodeRoster(table, allianceIds, nationIds, projection), error: null };
        } catch (error) {
            return { table: null, result: null, error: error instanceof Error ? error.message : String(error) };
        }
    }, [allianceIds, nationIds, projection, query.data]);
    // Commit matching query, projection, and rows together. A failed new query
    // cannot relabel the preceding population or silently retarget checked IDs.
    const [committed, setCommitted] = useState<{
        table: WebTable; result: ReturnType<typeof decodeRoster>; measures: TableColumnCustomizationItem[]; projection: string[]; preset: RosterPreset;
        review: boolean; finance: boolean; fullRoster: ReturnType<typeof decodeRoster> | null;
    } | null>(null);
    if (!query.isFetching && !query.isError && decoded?.table && decoded.result && (committed?.result !== decoded.result || committed.measures !== measures || committed.preset !== preset || committed.review !== reviewRequested)) {
        setCommitted({ table: decoded.table, result: decoded.result, measures, projection, preset, review: reviewRequested, finance: financeRequested,
            fullRoster: financeRequested ? committed?.fullRoster ?? null : decoded.result });
    }
    const result = useMemo(() => committed?.finance ? withExcludedApplicants(committed.result, committed.fullRoster) : committed?.result, [committed]);
    const rows = useMemo(() => result?.rows ?? [], [result]);
    const rosterById = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows]);
    const columns = useMemo(() => {
        if (!committed) return [];
        const defaults = new Map(makeColumns(true, managed, committed.result.indexByExpression).map(column => [column.key, { ...column, index: committed.result.indexByExpression.get(column.key)! }]));
        const generic = new Map(createWebTableColumnsInfo({
            webTable: committed.table, placeholderType: "DBNation", requestedColumns: new Map(committed.projection.map(key => [key, null])),
        }).map(column => [column.key, column]));
        const visibleKeys = new Set(committed.measures.map(item => item.value!));
        return committed.measures.flatMap(item => {
            const key = item.value!;
            const config = defaults.get(key) ?? generic.get(key);
            return config ? [readinessColumn(config, item, committed.preset === "MMR", committed.result.indexByExpression, visibleKeys)] : [];
        });
    }, [committed, managed]);
    const cells = useMemo(() => result?.rawRows ?? [], [result]);
    const idIndex = result?.indexByExpression.get(ROSTER_FIELDS.id);
    const getRowId = useCallback((row: JSONValue[]) => Number(row[idIndex!]), [idIndex]);
    const financeSortKey = committed?.preset === "FinanceTotal" ? ROSTER_FIELDS.depositValue : ROSTER_FIELDS.depositPerCity;
    const sortIndex = (committed?.finance && committed.measures.some(item => item.value === financeSortKey) ? result?.indexByExpression.get(financeSortKey) : undefined)
        ?? result?.indexByExpression.get(ROSTER_FIELDS.nation);
    const sort = useMemo(() => sortIndex === undefined ? undefined : { idx: sortIndex, dir: "asc" as const }, [sortIndex]);
    const populationMatches = useMemo(() => {
        if (!committed?.finance && !committed?.review && filter === "all" && activity === "all") return undefined;
        const exceptionIndex = result?.indexByExpression.get(ROSTER_FIELDS.mmrReview);
        return rows.filter((row, index) => matchesRosterFilter(row, (committed?.finance || committed?.review) ? "members" : filter) && matchesRosterActivity(row, activity)
            && (!committed?.review || (exceptionIndex !== undefined && isMmrException(row, cells[index][exceptionIndex])))).map(row => row.id);
    }, [rows, filter, activity, committed?.finance, committed?.review, result, cells]);
    const matchingRowIds = useMemo(() => showSelected ? [...selected] : populationMatches, [showSelected, selected, populationMatches]);
    const missingComparisonIds = !managed && !/,\s*\(?#/.test(selector) && result ? nationIds.filter(id => !rosterById.has(id)) : [];
    const staleCount = [...selected].filter(id => typeof id !== "number" || !rosterById.has(id)).length;
    const pending = committed?.measures !== measures || committed?.preset !== preset || committed?.review !== reviewRequested || query.isFetching;
    const failed = query.isError || !!decoded?.error;
    const responseErrors = query.data?.data?.errors;
    const unavailableColumns = (Array.isArray(responseErrors) ? responseErrors : []).flatMap(error => error.row == null && error.col != null ? [projection[error.col]] : []);
    const unavailableMeasures = unavailableColumns.flatMap(key => key === ROSTER_FIELDS.depositValue ? ["Net deposits (ECON_STAFF required)"]
        : key === ROSTER_FIELDS.depositPerCity ? ["Net deposits / city (ECON required)"]
        : key === ROSTER_FIELDS.mmrReview ? ["MMR exceptions (MEMBER required)"] : []);
    const safeSelection = selected.size > 0 && staleCount === 0 && !pending && !failed;
    const selectedNationIds = useMemo(() => [...selected].filter((id): id is number => typeof id === "number").sort((a, b) => a - b), [selected]);
    const checkedNations = useMemo(() => selectedNationIds.map(id => ({ id, name: rosterById.get(id)?.nation ?? `Nation ${id}` })), [selectedNationIds, rosterById]);
    const getLabel = useCallback((id: RowId) => `Select ${(typeof id === "number" ? rosterById.get(id)?.nation : null) ?? id}`, [rosterById]);
    const removeMissing = useCallback(() => setSelected(previous =>
        new Set([...previous].filter(id => typeof id === "number" && rosterById.has(id)))), [rosterById]);
    const toggleSelectedView = useCallback(() => setShowSelected(value => !value), []);
    const rowSelection = useMemo<TableRowSelection>(() => ({
        getRowId, selectedIds: selected, onSelectedIdsChange: setSelected,
        getLabel, showRowNumber: false,
        copySelection: safeSelection ? { label: "Copy selected nation URLs", serialize: rosterSelection } : undefined,
    }), [getRowId, getLabel, safeSelection, selected]);
    const applyMeasures = useCallback((items: TableColumnCustomizationItem[]) => {
        const seen = new Set<string>();
        const next = items.flatMap(item => {
            const raw = item.value?.trim();
            const value = raw && (isFinanceField(raw) || raw.toLowerCase() === ROSTER_FIELDS.mmrReview) ? raw.toLowerCase() : raw;
            if (!value || seen.has(value) || (!managed && (isFinanceField(value) || value === ROSTER_FIELDS.mmrReview))) return [];
            seen.add(value);
            return [{ ...item, value, id: `placeholder:${value}` }];
        });
        // Keep a directly inspectable nation identity in the first preset.
        if (!next.some(item => item.value === ROSTER_FIELDS.nation)) return;
        setMeasures(next);
    }, [setMeasures, managed]);
    const customization = useMemo(() => committed ? ({
        items: committed.measures, availableItems: [...new Map([...defaultMeasures(true, comparison, true), ...readinessMeasures(true, true),
            ...(managed ? financeColumns.flatMap(column => financeMeasures(true, column.key).filter(item => item.value === column.key)) : [])].map(item => [item.id, item])).values()],
        composer: { placeholderType: "DBNation" as const }, onApply: applyMeasures, disabled: pending && !failed,
    }) : undefined, [committed, applyMeasures, pending, failed, managed, comparison]);
    const names = useMemo(() => {
        if (allianceNames?.length) return allianceNames;
        const existing = new Map(rows.map(row => [row.allianceId, row.alliance]));
        return allianceIds.map(id => existing.get(id) ?? `Alliance ${id}`);
    }, [allianceIds, allianceNames, rows]);
    const counts = useMemo(() => {
        const matches = rows.filter(row => matchesRosterActivity(row, activity));
        return Object.fromEntries(filters.map(option => [option.id, matches.filter(row => matchesRosterFilter(row, option.id)).length]));
    }, [activity, rows]);
    const changePreset = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
        const choice = event.target.value;
        setReviewMmr(choice === "MMRExceptions");
        setPreset(choice === "MMRExceptions" ? "MMR" : choice as RosterPreset);
    }, []);
    const changeMembership = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const value = event.currentTarget.dataset.membership;
        if (value === "all" || value === "members" || value === "applicants") setFilter(value);
    }, []);
    const changeActivity = useCallback((event: ChangeEvent<HTMLSelectElement>) => setActivity(event.target.value as RosterActivity), []);
    const discardChanges = useCallback(() => {
        if (!committed) return;
        setPreset(committed.preset);
        setReviewMmr(committed.review);
        setDrafts(previous => ({ ...previous, [committed.preset]: committed.measures }));
    }, [committed]);
    const membershipControls = !comparison && !committed?.finance && !committed?.review && (managed || !fixedPublicMembership(selector));
    const populationControls = (managed || membershipControls) ? <div className={`flex min-w-0 flex-wrap items-center gap-1.5 ${showSelected ? "" : "@max-[600px]/toolbar:w-full"}`}>
        {managed && <select aria-label="Roster measures" value={reviewRequested ? "MMRExceptions" : preset} onChange={changePreset}
            className={`h-7 rounded-md border border-input bg-background px-1.5 text-xs [@media(pointer:coarse)]:h-9 ${membershipControls ? "@max-[600px]/toolbar:max-w-[112px]" : ""}`}>
            <option value="General">General</option><optgroup label="Military"><option value="MMR">Military (MMR)</option><option value="MMRExceptions">MMR exceptions</option></optgroup>
            <optgroup label="Finance"><option value="FinancePerCity">Net deposits / city</option><option value="FinanceTotal">Net deposits total</option><option value="FinanceBoth">Net deposits (both)</option></optgroup>
        </select>}
        {membershipControls && !showSelected && <>
        <div className="flex min-w-0 items-center rounded-md border @max-[600px]/toolbar:flex-auto" aria-label="Membership">
            {filters.map(option => <Button key={option.id} size="sm" variant={filter === option.id ? "secondary" : "ghost"}
                className="whitespace-nowrap @max-[600px]/toolbar:flex-auto pointer-coarse:min-h-9" aria-pressed={filter === option.id} data-membership={option.id} onClick={changeMembership}>
                {option.name} <span className="text-muted-foreground tabular-nums">{counts[option.id]}</span>
            </Button>)}
        </div>
        </>}
    </div> : undefined;
    const activityControl = <select aria-label="Activity" value={activity} onChange={changeActivity}
            className="h-7 rounded-md border border-input bg-background px-1.5 text-xs [@media(pointer:coarse)]:h-9">
            <option value="all">Any activity</option>
            <option value="active">Active (&lt;24h, no VM)</option>
            <option value="inactive">Inactive (&gt;5d)</option>
        </select>;
    const sheetScope = safeSelection && selectedNationIds.every(id => session?.guild_alliances?.includes(rosterById.get(id)?.allianceId ?? 0));
    const selectionActions = managed && selected.size > 0 ? <>
        <SelectedNationAuditButton ids={selectedNationIds} disabled={!safeSelection} readiness={committed?.preset === "MMR" && !!sheetScope} />
        <SelectedNationReadButton ids={selectedNationIds} disabled={!safeSelection} />
        {selectedNationIds.length === 1 && <MultiCheckLink id={selectedNationIds[0]} disabled={!safeSelection} />}
        <SelectedNationActionsButton ids={selectedNationIds} names={selectedNationIds.map(id => rosterById.get(id)?.nation ?? `Nation #${id}`)} disabled={!safeSelection}
            contextActions={<div className="flex flex-wrap items-center gap-1.5 pointer-coarse:[&_button]:min-h-9 pointer-coarse:[&_a]:min-h-9">
                {selectedNationIds.length === 1 && <MemberAccessButton nation={checkedNations[0]} disabled={!safeSelection} />}
                {committed?.preset === "MMR" && sheetScope && <CommandLauncherButton size="sm" variant="outline"
                    commandPath={["sheets_milcom", "mmrsheet"]} initialValues={{ nations: selectedNationIds.map(id => `nation:${id}`).join(",") }}>MMR sheet</CommandLauncherButton>}
                <SelectedBulkTransferButton nations={checkedNations} disabled={!safeSelection} />
                <SelectedAnnouncementButton ids={selectedNationIds} disabled={!safeSelection} />
                <SelectedMemberAccessButton nations={checkedNations} disabled={!safeSelection} />
            </div>} />
    </> : null;

    return (
        <div className="flex w-full min-w-0 flex-col gap-1.5 px-1 py-2 sm:p-3">
            <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <ProfileComparisonReturnLink />
                <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                    <h1 className="min-w-0 break-words text-base font-semibold leading-tight sm:text-lg" title={population}>{committed?.finance ? "Member finances" : population}</h1>
                    {names.length > 0 && <div className="truncate text-xs text-muted-foreground" title={names.join(" · ")}>{names.join(" · ")}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-1">{managed && <MemberAccessButton />}<Button size="iconSm" variant="ghost" className="pointer-coarse:size-9" aria-label="Refresh" title="Refresh" onClick={refresh} disabled={query.isFetching}><RefreshCw className="size-4" aria-hidden /></Button></div>
            </header>
            {failed && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
                <span>{unavailableMeasures.length ? `${unavailableMeasures.join(", ")} unavailable.` : `Could not load ${committed ? "requested measures" : "nations"}.`}</span>
                <Button size="sm" variant="outline" onClick={refresh}>Retry</Button>
                {committed && <Button size="sm" variant="ghost" onClick={discardChanges}>Discard changes</Button>}
            </div>}
            {!result ? (!failed && <p role="status" className="p-3 text-sm text-muted-foreground">Loading nations…</p>) : (
                <section aria-label="Nation comparison">
                    {pending && !failed && <p role="status" className="text-xs text-muted-foreground">Updating columns…</p>}
                    {(result.omitted > 0 || result.errors.length > 0) && (
                        <div role="alert" className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                            {result.omitted > 0 ? `${result.omitted} nation row(s) unavailable.` : "Some measure values are unavailable."}
                            <Button size="sm" variant="ghost" onClick={refresh}>Retry</Button>
                        </div>
                    )}
                    {missingComparisonIds.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                        {missingComparisonIds.length} chosen nation(s) unavailable: {missingComparisonIds.map(id => `#${id}`).join(", ")}
                        <Button size="sm" variant="ghost" onClick={refresh}>Retry</Button>
                    </div>}
                    {staleCount > 0 && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-amber-600 dark:text-amber-300">
                        {staleCount} selected nation(s) unavailable.
                        <Button size="sm" variant="outline" onClick={removeMissing}>Remove missing</Button>
                    </div>}
                    <InMemoryDataTable columnsInfo={columns} data={cells} sort={sort}
                        getRowId={getRowId} rowSelection={rowSelection} showCustomize
                        columnCustomization={customization} showIndexColumn density="default" showFilters searchLabel={comparison ? "Search nations" : "Search roster"}
                        toolbarLeadingActions={populationControls} toolbarFilterActions={activityControl} additionalFilterCount={activity === "all" ? 0 : 1} matchingRowIds={matchingRowIds} selectionReview={{active: showSelected, toggle: toggleSelectedView, returnLabel: managed ? "Back to roster" : "Back to comparison"}}
                        selectionActions={selectionActions} />
                    {rows.length === 0 && result.omitted === 0 && result.errors.length === 0 && (
                        <p className="p-2 text-sm text-muted-foreground">No nations match this selection.</p>
                    )}
                </section>
            )}
        </div>
    );
}

export default function Nations() {
    const { nations } = useParams<{ nations: string }>();
    const { session, scopeVersion, isLoading, scopeUnavailable, refetchSession } = useSession();
    const explicit = useMemo(() => parseExplicitRoster(nations), [nations]);
    const ids = useMemo(() => rosterAllianceIds(session?.guild_alliances), [session?.guild_alliances]);
    const selector = session?.guild ? rosterSelector(ids) : null;
    if (isLoading) return <p role="status" className="p-5 text-sm text-muted-foreground">Loading…</p>;
    if (scopeUnavailable) return <div role="alert" className="p-5"><p>Could not verify your session.</p><Button variant="outline" onClick={refetchSession}>Retry</Button></div>;
    if (nations !== undefined) {
        if (!explicit) return <div className="p-5 space-y-2">
            <h1 className="text-xl font-semibold">Compare nations</h1>
            <p>Choose nations or an alliance to compare.</p>
            <Button asChild variant="outline"><Link to="/custom_table?type=DBNation">Browse nations</Link></Button>
        </div>;
        return <Roster key={`${scopeVersion}:explicit:${explicit.selector}`} selector={explicit.selector}
            allianceIds={explicit.allianceIds} nationIds={explicit.nationIds} population={explicit.population} managed={false} />;
    }
    if (!selector) return (
        <div className="mx-auto max-w-3xl p-5">
            <h1 className="text-xl font-semibold">Members &amp; applicants</h1>
            <p className="mt-3 text-sm text-muted-foreground">{session?.guild
                ? "No alliance is registered for this server."
                : "Choose an alliance server to see its roster."}</p>
            <div className="mt-4 flex flex-wrap gap-2">
                <Button asChild><Link to={session ? "/guild_select" : "/login"}>{session ? "Choose server" : "Sign in"}</Link></Button>
                <CommandLauncherButton commandPath={WHO} variant="outline">Find a nation</CommandLauncherButton>
                <MemberAccessButton />
                <Button asChild variant="outline"><Link to="/custom_table?type=DBNation">Browse nations</Link></Button>
            </div>
        </div>
    );
    return <Roster key={`${scopeVersion}:${session?.guild}:${selector}`} selector={selector} allianceIds={ids}
        allianceNames={session?.guild_alliances_names ?? []} population="Members & applicants" managed={true} />;
}
