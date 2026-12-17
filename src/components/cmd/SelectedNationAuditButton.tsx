import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { formatCommandString } from "@/utils/CommandParser";
import { AUDIT_REPORT } from "@/lib/endpoints";
import { submitEndpoint } from "@/lib/queries";
import { useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import { useDialog } from "@/components/layout/DialogContext";
import CommandLauncherButton from "./CommandLauncherButton";
import ListComponent from "./ListComponent";
import { RenderResponse, useCommandExecution } from "./useCommandExecution";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, TableRowSelection } from "@/pages/custom_table/DataTable";
import { auditCheckIds, auditLabel, auditSeverity, auditSeverityClass, auditStatus,
    affectedNations, isDirectFinding, auditComparisonCell, auditRemedyGroups, parseAuditReport, auditDeliveryArgs, friendlyAuditOutput,
    cityBuildAudits, stockpileAudits, depositAudits,
    type AuditReport, type AuditNation, type AuditFinding, type AuditDeliveryOptions } from "./auditPresentation";

const checkOptions = auditCheckIds.map(value => ({ label: auditLabel(value), value }));
const noDelivery = { mail: false, interview: false, mentions: false };

function CheckPicker({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    return <fieldset className="min-w-0"><legend className="mb-1 text-xs font-medium">{label}</legend>
        <ListComponent argName={label} options={checkOptions} initialValue={value} isMulti setOutputValue={(_name, value) => onChange(value)} />
    </fieldset>;
}

function Remedy({ check, nation }: { check: string; nation: AuditNation }) {
    const actor = `nation:${nation.id}`;
    if (cityBuildAudits.has(check)) return <CommandLauncherButton commandPath={["build", "get"]} initialValues={{ nation: actor }} variant="outline" size="sm">View builds</CommandLauncherButton>;
    if (stockpileAudits.has(check)) return <CommandLauncherButton commandPath={["nation", "stockpile"]} initialValues={{ nationOrAlliance: actor }} variant="outline" size="sm">View stockpile</CommandLauncherButton>;
    if (depositAudits.has(check)) return <CommandLauncherButton commandPath={["deposits", "check"]} initialValues={{ nationOrAllianceOrGuild: actor }} variant="outline" size="sm">View balance</CommandLauncherButton>;
    if (check === "BUY_SPIES") return <CommandLauncherButton commandPath={["audit", "hasnotboughtspies"]} initialValues={{ nations: actor }} variant="outline" size="sm">Check spy purchases</CommandLauncherButton>;
    return null;
}
function FindingDetail({ finding, nation, blockedChecks }: { finding: AuditFinding; nation: AuditNation; blockedChecks: readonly string[] }) {
    const check = finding.blockedBy ?? finding.check;
    return <div className="space-y-1 py-1.5"><div className="flex flex-wrap items-center justify-between gap-1">
        <span className={`text-sm font-medium ${auditSeverityClass(auditSeverity(check))}`}>{auditLabel(check)}{finding.blockedBy && <span className="text-muted-foreground"> · Prerequisite</span>}
        </span><Remedy check={check} nation={nation} />
        </div>
        {blockedChecks.length > 0 && <p className="text-xs text-muted-foreground">Blocks {blockedChecks.map(auditLabel).join(", ")}</p>}
        <div className="whitespace-pre-wrap break-words text-xs"><MarkupRenderer content={finding.blockedBy ? finding.detail.replace(/^Blocked by [A-Z_]+: /, "") : finding.detail} /></div>
    </div>;
}
function DeliveryReview({ report, check, selected, allowed, onCancel, onBusy }: {
    report: AuditReport; check: string; selected: ReadonlySet<number>; allowed: boolean;
    onCancel: () => void; onBusy: (busy: boolean) => void;
}) {
    const headingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);
    const [options, setOptions] = useState<AuditDeliveryOptions>(noDelivery);
    const [submitted, setSubmitted] = useState(false);
    const { showDialog } = useDialog();
    const recipients = affectedNations(report, check).filter(nation => selected.has(nation.id));
    const args = auditDeliveryArgs(report, check, selected, options);
    const execution = useCommandExecution({ command: "audit run", values: args ?? {},
        onStart: () => { setSubmitted(true); onBusy(true); }, onComplete: () => onBusy(false) });
    const displayMessages = useMemo(() => execution.messages.map(frame => typeof frame.content === "string" ? { ...frame, content: friendlyAuditOutput(frame.content) } : frame), [execution.messages]);
    const change = (key: keyof AuditDeliveryOptions, value: boolean) => setOptions(previous => ({ ...previous, [key]: value }));
    return <section className="space-y-2 border-t pt-2" aria-label="Review reminders">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 ref={headingRef} tabIndex={-1} className="font-semibold text-sm">{auditLabel(check)} · {recipients.length} {recipients.length === 1 ? "recipient" : "recipients"}</h3>
            <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={execution.isPending}>{submitted ? "Back to findings" : "Cancel"}</Button>
        </div>
        <div className="max-h-24 overflow-auto text-sm" aria-label="Reviewed recipients">
            {recipients.map(nation => <span key={nation.id} className="inline-block mr-3 mb-1">{nation.name}</span>)}
        </div>
        <p className="text-xs text-muted-foreground">Reruns this check and its prerequisites.{options.mail && " Mail is sent only for remaining findings."}</p>
        <fieldset disabled={submitted || !allowed} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={options.mail} onChange={e => change("mail", e.target.checked)} />In-game mail</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={options.interview} onChange={e => change("interview", e.target.checked)} />Post in interview channels ({recipients.filter(nation => nation.interview).length}/{recipients.length} with a channel)</label>
            <label className="flex items-center gap-1.5" title="Includes mentions in the returned report, not a Discord notification."><input type="checkbox" checked={options.mentions} onChange={e => change("mentions", e.target.checked)} />Include Discord mentions</label>
        </fieldset>
        {options.interview && <p className="text-xs text-muted-foreground">Posts to existing interview channels, even if the check no longer finds an issue.</p>}
        {options.mentions && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>Web results include mentions, not notifications.</span>
            {!submitted && allowed && args && <BlockCopyButton size="sm" className="h-7 gap-1" aria-label="Copy Discord ping command"
                getText={() => formatCommandString("audit run", { nationList: args.nationList, audits: args.audits, pingUser: "True" })}>Copy Discord ping command</BlockCopyButton>}
        </div>}
        {!submitted && <Button type="button" size="sm" disabled={!args || !allowed || execution.isPending}
            onClick={() => { if (args && allowed && !submitted) execution.run(); }}>{options.mentions && !options.mail && !options.interview ? "Show mentions" : "Send reminders"}</Button>}
        {submitted && <div className="space-y-1">
            <div className="flex items-center justify-between"><h4 className="text-sm font-medium">Reminder result</h4>
                {execution.latestResult && <BlockCopyButton aria-label="Copy raw delivery result" getText={() => JSON.stringify(execution.messages, null, 2)} />}
            </div>
            <RenderResponse key={execution.runId} jsonArr={displayMessages} result={execution.latestResult}
                pending={execution.isPending} generation={execution.generation} showDialog={showDialog} commandsDisabled />
        </div>}
    </section>;
}
const allChecksView = "__all";
const skippedMarkers: Record<string, string> = {
    "Outside the guild alliance": "Outside AA", "Not a member": "Nonmember",
    "Vacation mode": "VM", "No audit result": "No result",
};
const rowId = (row: unknown[]) => Number(row[0]);

function AuditResultTable({ report, available, onBusy, onViewWidth }: { report: AuditReport; available: boolean; onBusy: (busy: boolean) => void; onViewWidth: (checks: number) => void }) {
    const { permission, isFetching, error: permissionError } = usePermission(["audit", "run"], { enabled: available });
    const permitted = available && permission?.success === true && !isFetching;
    const [view, setView] = useState(() => report.checks.length === 1 &&
        affectedNations(report, report.checks[0]).length === report.nations.length ? report.checks[0] : "");
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [review, setReview] = useState(false);
    const notifyRef = useRef<HTMLButtonElement>(null);
    const check = report.checks.includes(view) ? view : "";
    const { byId, findingsById, groups, evidence } = useMemo(() => {
        const byId = new Map(report.nations.map(nation => [nation.id, nation]));
        const findingsById = new Map<number, Map<string, AuditFinding>>();
        const groups = new Map<string, AuditNation[]>();
        const evidence = new Set<string>();
        for (const nation of report.nations) {
            findingsById.set(nation.id, new Map(nation.findings.map(finding => [finding.check, finding])));
            for (const finding of nation.findings) {
                evidence.add(finding.check);
                if (nation.status !== "Findings reported" || !isDirectFinding(finding)) continue;
                const group = groups.get(finding.check);
                if (group) group.push(nation); else groups.set(finding.check, [nation]);
            }
        }
        return { byId, findingsById, groups, evidence };
    }, [report]);
    // Keep empty and unavailable columns accessible, but don't require scanning
    // dozens of them to reach the actual findings in a broad audit.
    const evidenceChecks = useMemo(() => [...report.checks.filter(id => groups.has(id)), ...report.checks.filter(id => evidence.has(id) && !groups.has(id))], [report.checks, evidence, groups]);
    const concise = report.checks.length > 6 && evidenceChecks.length > 0 && evidenceChecks.length < report.checks.length;
    const visibleChecks = useMemo(() => check ? [check] : concise ? (view === allChecksView ? [...evidenceChecks, ...report.checks.filter(id => !evidence.has(id))] : evidenceChecks) : report.checks, [check, concise, view, evidenceChecks, evidence, report.checks]);
    const nations = check ? (groups.get(check) ?? []) : report.nations;
    const rows = useMemo(() => nations.map(nation => [nation.id, nation.name, nation.status,
        ...report.checks.map(id => findingsById.get(nation.id)?.get(id)?.detail ?? null)]), [nations, report.checks, findingsById]);
    const single = visibleChecks.length === 1 && report.checks.length === 1;
    const columns = useMemo<ConfigColumns[]>(() => [{
        title: "Nation", index: 1, columnId: "nation", width: check || single ? 138 : 165, pinIdentity: true, sortable: true,
        cell: (_value, { row }) => {
            const nation = byId.get(Number(row[0]))!;
            const skipped = !check && !single ? skippedMarkers[nation.status] : undefined;
            return { view: { kind: "text", text: skipped ? `${nation.name} · ${skipped}` : nation.name, tone: skipped ? "muted" : "default" }, sortValue: nation.name,
                inspectText: nation.status !== "Findings reported" ? nation.name + "\n" + auditStatus(nation.status) : undefined,
                filterText: `${nation.name} ${auditStatus(nation.status)}`, exportText: nation.name };
        },
    }, ...visibleChecks.map((id): ConfigColumns => ({
        title: auditLabel(id) + (check ? "" : ` (${groups.get(id)?.length ?? 0})`),
        index: 3 + report.checks.indexOf(id), columnId: `audit:${id}`,
        width: check ? 290 : Math.max(145, Math.min(215, auditLabel(id).length * 7 + 46)), sortable: true,
        cell: (_value, { row }) => {
            const nation = byId.get(Number(row[0]))!;
            return auditComparisonCell(nation, findingsById.get(nation.id)?.get(id), single);
        },
    })), ...(!check && !single ? [{
        title: "Status", index: 2, columnId: "status", width: 145, sortable: true,
        cell: (_value, { row }) => {
            const nation = byId.get(Number(row[0]))!;
            const text = auditStatus(nation.status);
            return nation.status === "Findings reported" ? { view: { kind: "empty" as const }, sortValue: text, filterText: text, exportText: text } :
                { view: { kind: "text" as const, text, tone: "muted" as const }, sortValue: text };
        },
    } satisfies ConfigColumns] : [])], [byId, check, findingsById, groups, report.checks, single, visibleChecks]);
    const allowedIds = useMemo(() => new Set(nations.map(nation => nation.id)), [nations]);
    const rowSelection: TableRowSelection | undefined = check ? {
        selectedIds: selected, showRowNumber: false,
        onSelectedIdsChange: ids => { if (!review) setSelected(new Set([...ids].map(Number).filter(id => allowedIds.has(id)))); },
        getLabel: id => `Select ${byId.get(Number(id))?.name ?? String(id)}`,
    } : undefined;
    const chooseView = (value: string) => { setView(value); setSelected(new Set()); onViewWidth(report.checks.includes(value) ? 1 : report.checks.length); };
    const findingCount = report.nations.filter(nation => nation.findings.some(isDirectFinding)).length;
    const blockedCount = report.nations.filter(nation => nation.findings.length && !nation.findings.some(isDirectFinding)).length;
    const controls = <>
        <Select aria-label="Audit results view" value={view} onChange={event => chooseView(event.target.value)} disabled={review} className="max-w-full w-auto">
            <option value="">{concise ? `Checks with findings (${evidenceChecks.length})` : single ? "All members" : "Compare checks"}</option>
            {concise && <option value={allChecksView}>All {report.checks.length} checks</option>}
            <optgroup label="Affected members">
                {report.checks.map(id => <option key={id} value={id}>{auditLabel(id)} ({groups.get(id)?.length ?? 0})</option>)}
            </optgroup>
        </Select>
        {!check ? <><span className="text-xs text-muted-foreground tabular-nums">{findingCount}/{report.nations.length} affected{blockedCount > 0 ? ` · ${blockedCount} blocked only` : ""}</span>
            <span className="text-xs text-muted-foreground" title="Check counts are direct findings. A blank does not establish a pass.">— No finding / not evaluated</span></> :
            <span className="text-xs tabular-nums">{selected.size} of {nations.length} affected selected</span>}
        {check && !review && nations.length > 0 && <>
            {nations.length > 1 && <Button size="sm" variant="ghost" type="button" onClick={() => setSelected(selected.size === nations.length ? new Set() : new Set(allowedIds))}>
                {selected.size === nations.length ? "Clear selection" : `Select all ${nations.length}`}
            </Button>}
            <Button ref={notifyRef} size="sm" type="button" disabled={!permitted || !selected.size} onClick={() => setReview(true)}>Notify selected</Button>
            {selected.size > 0 && nations.length > 1 && check === "BUY_SPIES" && <CommandLauncherButton commandPath={["audit", "hasnotboughtspies"]}
                initialValues={{ nations: [...selected].map(id => `nation:${id}`).join(",") }} variant="outline" size="sm">Check spy purchases</CommandLauncherButton>}
            {selected.size === 1 && nations.length > 1 && check !== "BUY_SPIES" && <Remedy check={check} nation={byId.get([...selected][0])!} />}
            {available && !isFetching && (permission?.success === false || permissionError) && <span className="text-xs text-muted-foreground">Notifications unavailable for your role.</span>}
        </>}
    </>;
    return <section className="min-w-0 space-y-1.5 border-t pt-2" aria-label="Audit findings">
        {review && <DeliveryReview report={report} check={check} selected={selected} allowed={permitted}
            onCancel={() => { setReview(false); requestAnimationFrame(() => notifyRef.current?.focus({ preventScroll: true })); }} onBusy={onBusy} />}
        <div className={review ? "hidden" : "space-y-1.5"}>
        {rows.length ? <>
            <InMemoryDataTable key={view} columnsInfo={columns} data={rows} getRowId={rowId}
                toolbarLeadingActions={controls} showFilters={nations.length > 12} searchLabel="Search audit results"
                showIndexColumn={!!rowSelection} showCustomize={false} density="compact" rowDetailsMode="client" rowSelection={rowSelection}
                renderRowDetails={({ rawRow }) => {
                    const nation = byId.get(Number(rawRow[0]))!;
                    const findings = check ? nation.findings.filter(finding => finding.check === check) : nation.findings;
                    return <div className="max-w-[min(calc(100vw_-_4rem),42rem)] divide-y text-sm">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1">
                            <a className="underline underline-offset-2" href={`https://politicsandwar.com/nation/id=${nation.id}`} target="_blank" rel="noreferrer">Open nation in P&amp;W</a>
                            {nation.interview && <a className="underline underline-offset-2" href={nation.interview} target="_blank" rel="noreferrer">Open existing interview</a>}
                            {nation.discord && <span className="text-muted-foreground">{nation.discord}</span>}
                        </div>
                        {auditRemedyGroups(findings).map(({finding, blockedChecks}) => <FindingDetail key={finding.blockedBy ?? finding.check} nation={nation} finding={finding} blockedChecks={blockedChecks} />)}
                        {!findings.length && <div className="py-1 text-xs text-muted-foreground">{auditStatus(nation.status)}</div>}
                    </div>;
                }} />
        </> : <><div className="flex flex-wrap items-center gap-2">{controls}</div><p className="text-sm text-muted-foreground">No directly affected members for this check.</p></>}
        </div>
    </section>;
}
const runFlags = [
    ["warningOrHigher", "Warnings and dangers only"],
    ["skipApiAudits", "Skip API checks"],
    ["skipDiscordAudits", "Skip Discord checks"],
    ["forceUpdate", "Refresh nation data"],
] as const;
function AuditSelection({ ids, readiness, onBusy, onReport }: { ids: readonly number[]; readiness?: boolean; onBusy: (busy: boolean) => void; onReport: (checks: number) => void }) {
    const generation = useScopeGeneration();
    const [checks, setChecks] = useState(readiness ? "INCORRECT_MMR" : "");
    const [editing, setEditing] = useState(true);
    const [excluded, setExcluded] = useState("");
    const [flags, setFlags] = useState<Record<string, boolean>>({});
    const [last, setLast] = useState<{ report: AuditReport; revision: number; argsKey: string }>();
    const [deliveryBusy, setDeliveryBusy] = useState(false);
    const issue = useRef(false);
    const [error, setError] = useState<string>();
    const args = { nations: ids.map(id => `nation:${id}`).join(","), verbose: "True",
        ...(checks ? { includeAudits: checks } : {}), ...(excluded ? { excludeAudits: excluded } : {}),
        ...Object.fromEntries(Object.entries(flags).filter(([, value]) => value).map(([key]) => [key, "True"])) };
    const argsKey = JSON.stringify(args);
    const mutation = useMutation({
        mutationFn: async (issued: typeof args) => {
            const response = await submitEndpoint(AUDIT_REPORT.endpoint, issued, generation);
            const report = response.data && parseAuditReport(response.data, ids);
            if (!report) throw new Error("The audit did not return a complete result for this selection.");
            return { report, argsKey: JSON.stringify(issued) };
        },
        retry: false, networkMode: "always", gcTime: 0,
        onSuccess: result => { setLast(previous => ({ ...result, revision: (previous?.revision ?? 0) + 1 })); setError(undefined); setEditing(false); onReport(result.report.checks.length); },
        onError: e => setError(e.message),
        onSettled: () => { issue.current = false; onBusy(false); },
    });
    const busy = mutation.isPending || deliveryBusy;
    const run = () => {
        if (busy || issue.current) return;
        issue.current = true; onBusy(true); setError(undefined); mutation.mutate(args);
    };
    return <div className="min-w-0 space-y-2">
        <fieldset disabled={busy} className="space-y-2">
            {!editing && last ? <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>Edit checks ({checks ? checks.split(",").length : "all"})</Button>
                <Button type="button" size="sm" variant="secondary" onClick={run} disabled={busy}>Rerun audit</Button>
                {mutation.isPending && <span className="text-xs text-muted-foreground">Running…</span>}
            </div> : <>
            <CheckPicker label="Checks" value={checks} onChange={setChecks} />
            {!checks && <span className="text-xs text-muted-foreground">All checks</span>}
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" onClick={run} disabled={busy}>{mutation.isPending ? "Running…" : last ? "Rerun audit" : "Run audit"}</Button>
                <details className="min-w-0 flex-1 [&[open]]:basis-full">
                    <summary className="cursor-pointer text-xs font-medium">Audit options</summary>
                    <div className="space-y-2 pt-2">
                        <CheckPicker label="Exclude checks" value={excluded} onChange={setExcluded} />
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            {runFlags.map(([key, label]) => <label key={key} className="flex items-center gap-1.5">
                                <input type="checkbox" checked={!!flags[key]} onChange={e => setFlags(previous => ({ ...previous, [key]: e.target.checked }))} />{label}
                            </label>)}
                        </div>
                    </div>
                </details>
                {last && <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Hide options</Button>}
            </div>
            </>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {last && <>
            {(last.argsKey !== argsKey || mutation.isPending || error) && <p className="text-xs text-muted-foreground">Previous audit result</p>}
            <AuditResultTable key={last.revision} report={last.report} available={!mutation.isPending && !error} onViewWidth={onReport}
                onBusy={value => { setDeliveryBusy(value); onBusy(value); }} />
        </>}
    </div>;
}

export function SelectedNationAuditButton({ ids, disabled, readiness }: { ids: readonly number[]; disabled?: boolean; readiness?: boolean }) {
    const generation = useScopeGeneration();
    const [snapshot, setSnapshot] = useState<{ ids: readonly number[]; generation: number } | null>(null);
    const [busy, setBusy] = useState(false);
    const [width, setWidth] = useState(610);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const open = snapshot?.ids === ids && snapshot.generation === generation && !disabled;
    return <Dialog open={open} onOpenChange={next => {
        if (busy && !next) return;
        setBusy(false);
        if (next) setWidth(610);
        setSnapshot(next && !disabled && ids.length ? { ids, generation } : null);
    }}>
        <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled || !ids.length} aria-label={readiness ? "MMR audit" : "Audit selected"}>{readiness ? "MMR audit" : <>Audit<span className="@max-[480px]/toolbar:hidden"> selected</span></>}</Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} onOpenAutoFocus={event => { event.preventDefault(); titleRef.current?.focus(); }}
            style={{ "--audit-width": `${width}px` } as CSSProperties}
            className="w-[calc(100vw-1rem)] max-w-none sm:w-[min(var(--audit-width),calc(100vw-2rem))] sm:max-w-none max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogTitle ref={titleRef} tabIndex={-1} className="pr-9 text-base">Audit {ids.length} selected {ids.length === 1 ? "nation" : "nations"}</DialogTitle>
            <AuditSelection key={generation} ids={ids} readiness={readiness} onBusy={setBusy} onReport={count => setWidth(Math.min(1240, Math.max(610, 350 + 180 * count)))} />
        </DialogContent>}
    </Dialog>;
}
