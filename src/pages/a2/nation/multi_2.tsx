import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, RefreshCw, Search } from "lucide-react";
import { MULTI_V2 } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { AdvMultiReport } from "@/lib/apitypes";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import Timestamp from "@/components/ui/timestamp";
import QueryComponent from "@/components/cmd/QueryComponent";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { duration_ms } from "@/components/ui/renderers";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { TableCellModel } from "@/pages/custom_table/grid/types";
import type { JSONValue } from "@/lib/internaltypes";
import { matchesMultiSubject, multiCheckPath, multiNumber, multiPercentage, multiReportSummary, multiRow, multiTimestamp, normalizeMultiSubject } from "./multiCheckModel";

const endpoint = MULTI_V2.endpoint;
const SORT = { idx: 5, dir: "desc" } as const;
const rowId = (row: JSONValue[]) => Number(row[0]);
const label = (value: unknown, fallback: string) => typeof value === "string" && value.trim() ? value : fallback;
const empty: TableCellModel = { view: { kind: "empty" }, sortValue: null, exportText: "" };

function numeric(index: number, title: string, width: number, unit?: "fraction" | "percent" | "duration" | "days"): ConfigColumns {
    return { index, title, width, type: "number", align: "end", cell: raw => {
        const value = multiNumber(raw);
        if (value === null) return empty;
        const text = unit === "fraction" ? multiPercentage(value) : unit === "percent" ? multiPercentage(value, 1) :
            unit === "duration" ? duration_ms(value) : unit === "days" ? value.toLocaleString() + "d" : value.toLocaleString();
        const exact = unit === "fraction" ? String(value) + " (fraction of 1)" :
            unit === "percent" ? value + "%" : unit === "duration" ? value + " ms" : unit === "days" ? value + " days" : String(value);
        return { view: {kind: "number", value, text}, sortValue: value, filterText: text, inspectText: exact, exportText: unit === "fraction" ? String(value * 100) + "%" : exact, copyText: exact };
    } };
}
function signal(index: number, title: string, width = 86): ConfigColumns {
    // A true signal is not a success or adverse finding.
    return { index, title, width, type: "boolean", align: "center", cell: value => typeof value !== "boolean" ? empty : {
        view: { kind: "text", text: value ? "Yes" : "No", tone: value ? "default" : "muted" },
        sortValue: value, filterText: value ? "Yes" : "No", exportText: String(value),
    } };
}
const columns: ConfigColumns[] = [
    { index: 1, title: "Nation", type: "string", width: 170, pinIdentity: true,
        cell: (value, {row}) => {
            const name = label(value, "Nation #" + row[0]);
            return { view: {kind: "custom", rendererKey: "multi-nation", props: {id: row[0], name}},
                sortValue: name, filterText: name + " " + row[0], exportText: name };
        },
        customCellRenderers: { "multi-nation": ({id, name}) => <GridEntityIdentity kind="nation" id={Number(id)} name={String(name)}
            inspect={<Link to={multiCheckPath(Number(id))} state={{multiBack: true}} title={String(name)} className="block truncate font-medium text-primary hover:underline [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:leading-8">{String(name)}</Link>} /> } },
    numeric(4, "Shared IPs", 84), numeric(5, "IP overlap", 94, "fraction"),
    numeric(6, "Nation overlap", 108, "fraction"),
    { index: 7, title: "UID equality", width: 102, type: "boolean", align: "center", cell: value => typeof value !== "boolean" ? empty : {
        view: {kind:"text", text: value ? "Equal" : "Different", tone: value ? "default" : "muted"}, sortValue:value, exportText:String(value),
        inspectText: value ? "Stored latest UIDs compare equal (including if both are missing)." : "Stored latest UIDs compare different.", copyText:String(value),
    } },
    { index: 3, title: "Alliance", type: "string", width: 132,
        cell: (value, {row}) => {
            const id = Number(row[2]);
            const name = id === 0 ? "Unaffiliated" : label(value, id > 0 ? "Alliance #" + id : "Unknown");
            return {view: {kind: "custom", rendererKey: "multi-alliance", props: {id, name}}, sortValue: name, filterText: name + " " + id, exportText: name};
        },
        customCellRenderers: {"multi-alliance": ({id, name}) => <GridEntityIdentity kind="alliance" id={Number(id)} name={String(name)} />}},
    numeric(8, "Login gap", 105, "duration"), numeric(9, "Activity similarity", 120, "fraction"),
    numeric(10, "Online", 85, "fraction"), signal(11, "Prior ban"),
    numeric(12, "Cities", 65), numeric(13, "Age", 82, "days"),
    { index: 14, title: "Discord", type: "string", width: 145, cell: value => value ? {
        view: {kind:"text", text: String(value)}, sortValue: String(value), exportText: String(value),
    } : empty },
    signal(15, "Discord linked", 104), signal(16, "IRL verified", 92), numeric(17, "Customization", 105, "percent"),
];

function Lookup({ subject, onChoose }: { subject: string; onChoose: (value: string) => void }) {
    const [draft, setDraft] = useState("");
    const [find, setFind] = useState(false);
    const [invalid, setInvalid] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const submit = (event: FormEvent) => {
        event.preventDefault();
        const next = normalizeMultiSubject(draft);
        if (next) { setInvalid(false); setFind(false); setExpanded(false); onChoose(next); setDraft(""); }
        else setInvalid(true);
    };
    const select = useCallback((_name: string, value: string) => {setDraft(value); setInvalid(false);}, []);
    return <div className="min-w-0 flex-1">
        {subject && <Button type="button" size="sm" variant="outline" aria-expanded={expanded} onClick={() => setExpanded(current => !current)}
            className="sm:hidden [@media(pointer:coarse)]:min-h-9"><Search className="size-3.5" />{expanded ? "Close nation lookup" : "Check another nation"}</Button>}
        <div className={`min-w-0 flex-wrap items-start gap-1.5 ${subject && !expanded ? "hidden sm:flex" : "flex"} ${subject && expanded ? "mt-1 sm:mt-0" : ""}`}>
        <form onSubmit={submit} className="flex w-full min-w-0 gap-1.5 sm:max-w-md">
            <Input aria-label="Nation ID, name or P&W link" placeholder={subject ? "Check another nation…" : "Nation ID, name or P&W link"} value={draft}
                onChange={event => {setDraft(event.target.value); setInvalid(false);}} aria-invalid={invalid} className="min-w-0 [@media(pointer:coarse)]:min-h-10" />
            <Button type="submit" size="sm" disabled={!draft.trim()} className="[@media(pointer:coarse)]:min-h-10"><Search className="size-3.5" /> Check</Button>
        </form>
        <Button variant="ghost" size="sm" aria-expanded={find} onClick={() => setFind(current => !current)} className="[@media(pointer:coarse)]:min-h-10">
            {find ? "Close nation search" : "Find by name"}
        </Button>
        {invalid && <p role="alert" className="basis-full text-xs text-destructive">Enter one nation ID, name or P&amp;W nation link.</p>}
        {find && <div className="basis-full max-w-md" role="group" aria-label="Find nation by name">
            <QueryComponent element="DBNation" multi={false} argName="nation" initialValue="" setOutputValue={select} />
        </div>}
        </div>
    </div>;
}

function SignalGuide() {
    return <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer rounded-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">About these signals</summary>
        <dl className="mt-2 grid gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr]">
            <dt className="font-medium">IP / nation overlap</dt><dd>Reciprocal overlap of both network lists, weighted by shared IP count or nation count. A dash means a reciprocal result is unavailable; 0% means a calculated zero.</dd>
            <dt className="font-medium">UID equality</dt><dd>Equality of stored latest unique IDs; the server can also report equality if both IDs are unavailable.</dd>
            <dt className="font-medium">Activity similarity / online</dt><dd>Similarity of weekly turn activity profiles and average activity per turn, respectively.</dd>
            <dt className="font-medium">Login gap</dt><dd>Absolute difference between last known activity timestamps.</dd>
            <dt className="font-medium">Prior ban</dt><dd>A recorded prior ban, not necessarily a current ban.</dd>
            <dt className="font-medium">Customization</dt><dd>Snapshot-based flag, portrait, location and currency measure (0–100%). Zero may also mean no snapshot data.</dd>
            <dt className="font-medium">Refresh</dt><dd>Locutus attempts to fetch network data again if older than a day or absent. The network date is server-reported; it is not a separate confirmation of refresh success.</dd>
        </dl>
        <p className="mt-1">Shared networks and activity patterns do not establish account ownership or a rule violation.</p>
    </details>;
}

function SubjectReport({ report, refresh, isFetching, error, signedIn }: {
    report: AdvMultiReport; refresh: () => void; isFetching: boolean; error: string | null; signedIn: boolean;
}) {
    const cells = useMemo(() => report.rows.map(multiRow), [report.rows]);
    const {total, unchecked} = multiReportSummary(report);
    const fetched = multiTimestamp(report.dateFetched), active = multiTimestamp(report.lastActive);
    const name = label(report.nation, "Nation #" + report.nationId);
    const alliance = report.allianceId === 0 ? "Unaffiliated" : label(report.alliance, report.allianceId > 0 ? "Alliance #" + report.allianceId : "Unknown");
    const percentage = (value: number, scale = 100) => multiNumber(value) === null ? "—" : multiPercentage(value, scale);
    return <section aria-label="Multi check result" className="min-w-0 space-y-2">
        <header className="rounded-md border bg-card px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-lg font-semibold">
                        <GridEntityIdentity kind="nation" id={report.nationId} name={name}
                            inspect={<h1><Link className="text-primary hover:underline" to={`/nation/${report.nationId}`} state={{nationBack: true}} title="Nation overview">{name}</Link></h1>} />
                        <span className="text-xs font-normal text-muted-foreground">#{report.nationId}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <GridEntityIdentity kind="alliance" id={report.allianceId} name={alliance} />
                        <span className="text-muted-foreground">{report.cities} cities · {report.age}d old</span>
                        {report.banned && <span>Prior ban</span>}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">Network date {fetched ? <Timestamp millis={fetched} compact /> : "—"}</span>
                    <Button size="sm" variant="outline" onClick={refresh} disabled={isFetching} className="[@media(pointer:coarse)]:min-h-9">
                        <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> {isFetching ? "Refreshing…" : "Refresh"}
                    </Button>
                </div>
            </div>
            <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 border-t pt-2 text-xs sm:text-sm">
                <div><dt className="text-muted-foreground">Last active</dt><dd>{active ? <Timestamp millis={active} compact /> : "—"}</dd></div>
                <div><dt className="text-muted-foreground">Online</dt><dd className="tabular-nums">{percentage(report.percentOnline)}</dd></div>
                <div><dt className="text-muted-foreground">Discord</dt><dd className="max-w-48 break-words">{report.discord || "—"}</dd></div>
                <div><dt className="text-muted-foreground">Discord linked</dt><dd>{report.discord_linked ? "Yes" : "No"}</dd></div>
                <div><dt className="text-muted-foreground">IRL verified</dt><dd>{report.irl_verified ? "Yes" : "No"}</dd></div>
                <div><dt className="text-muted-foreground">Customization</dt><dd className="tabular-nums">{percentage(report.customization, 1)}</dd></div>
            </dl>
        </header>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold">Shared networks <span className="ml-1 text-sm font-normal tabular-nums text-muted-foreground">{total}</span></h2>
            {unchecked > 0 && <span className="text-xs text-muted-foreground">{unchecked} without reciprocal overlap data</span>}
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {signedIn && <CommandLauncherButton commandPath={["report", "search"]} initialValues={{nationIdReported:String(report.nationId)}} variant="ghost" size="sm">Search reports</CommandLauncherButton>}
                <Button variant="ghost" size="sm" asChild><Link to={`/multi/${report.nationId}`} state={{multiBack:true}}>Network &amp; trades</Link></Button>
            </div>
        </div>
        {total ? <InMemoryDataTable columnsInfo={columns} data={cells} getRowId={rowId} sort={SORT} density="default" showFilters searchLabel="Search related nations" showIndexColumn={false} /> :
            <p className="rounded-md border p-3 text-sm text-muted-foreground">{fetched ? "No shared network rows in the fetched report." : "No network data fetched."}</p>}
        <SignalGuide />
    </section>;
}

function Report({ subject, initialRefresh, signedIn }: {subject: string; initialRefresh: boolean; signedIn: boolean}) {
    const queryClient = useQueryClient();
    const args = useMemo(() => ({nation: subject, forceUpdate: initialRefresh ? "true" : "false"}), [subject, initialRefresh]);
    const options = bulkQueryOptions(endpoint, args);
    const result = useQuery({...options, refetchOnWindowFocus: false, refetchOnReconnect: false});
    const pending = useRef(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const refresh = async () => {
        if (pending.current || result.isFetching) return;
        pending.current = true;
        setRefreshing(true);
        setError(null);
        try {
            const next = await queryClient.fetchQuery({...bulkQueryOptions(endpoint, {nation: subject, forceUpdate: "true"}, false, 0), retry: false});
            if (!next.data || !matchesMultiSubject(next.data, subject)) throw new Error("The returned nation does not match the requested nation.");
            queryClient.setQueryData(options.queryKey, next);
            queryClient.setQueryData([endpoint.name, {nation: subject, forceUpdate: "false"}], next);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : "Could not refresh network data.");
        } finally { pending.current = false; setRefreshing(false); }
    };
    if (result.isPending) return <p role="status" className="p-3 text-sm text-muted-foreground">Loading multi check for {subject}…</p>;
    if (!result.data?.data || !matchesMultiSubject(result.data.data, subject)) return <div role="alert" className="space-y-2 text-sm">
        <p>{result.error?.message ?? "No matching nation report returned."}</p>
        <Button variant="outline" size="sm" onClick={() => void result.refetch()} disabled={result.isFetching}>Try again</Button>
    </div>;
    return <SubjectReport report={result.data.data} signedIn={signedIn} refresh={refresh} isFetching={refreshing || result.isFetching}
        error={error ?? result.error?.message ?? null} />;
}

export default function MultiV2() {
    const {nation: nationParam} = useParams<{nation: string}>();
    const navigate = useNavigate();
    const location = useLocation();
    const {session, scopeVersion, scopePending, scopeUnavailable, refetchSession} = useSession();
    const subject = normalizeMultiSubject(nationParam ?? "");
    const choose = useCallback((next: string) => {
        if (next !== subject) navigate(multiCheckPath(next), {state: {multiBack: true}});
    }, [navigate, subject]);
    if (scopePending) return <p role="status" className="p-3 text-sm">Loading…</p>;
    if (scopeUnavailable) return <p role="alert" className="p-3 text-sm">Could not verify your session. <Button variant="outline" size="sm" onClick={refetchSession}>Retry</Button></p>;
    return <div className="min-w-0 space-y-2 p-2 sm:p-3">
        <div className="flex flex-wrap items-center gap-2">
            {location.state?.multiBack === true && location.key !== "default" && <Button size="sm" variant="ghost" onClick={() => navigate(-1)}><ArrowLeft className="size-4" /> Back</Button>}
            {!subject && <h1 className="text-lg font-semibold">Multi checker</h1>}
            <Lookup key={subject} subject={subject} onChoose={choose} />
            <Button size="sm" variant="ghost" asChild className="[@media(pointer:coarse)]:min-h-9"><Link to="/multi-patterns">Network patterns</Link></Button>
        </div>
        {nationParam && !subject && <p role="alert" className="text-sm text-destructive">Invalid nation.</p>}
        {subject ? <Report key={`${scopeVersion}:${subject}`} subject={subject} signedIn={!!session} initialRefresh={new URLSearchParams(location.search).get("update") === "true"} /> :
            <p className="text-sm text-muted-foreground">Choose one nation to review its shared networks.</p>}
    </div>;
}
