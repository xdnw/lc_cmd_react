import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useQuery } from "@tanstack/react-query";
import { bulkQueryOptions } from "@/lib/queries";
import { INPUT_OPTIONS } from "@/lib/endpoints";
import type { WebOptions, WebError } from "@/lib/apitypes";
import { resolveQueryOptionsPayload } from "./queryOptionUtils";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { useDialog } from "@/components/layout/DialogContext";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { JSONValue } from "@/lib/internaltypes";
import { useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import { getCommandAndBehavior, type AnyCommandPath } from "@/utils/Command";
import CommandDialogForm from "./CommandDialogForm";
import ConfirmCommandActionButton from "./ConfirmCommandActionButton";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";
import type { GrantTemplateRow } from "./personalEconomyResults";
import { grantGoalLabels, grantTypes, managementList, templateCreatePath, templateDefinition, templateDetail, templateEditDraft, templateGoal, templateIdentity, templateStatus, templatePolicy } from "./grantTemplateManagementModel";

import "./grantTemplateManagement.css";

const allArgs = { listDisabled: "true" };
const enabledArgs = { listDisabled: "false" };
const noArgs = {};
const enablePath: ["grant_template", "enable"] = ["grant_template", "enable"];
const deletePath: ["grant_template", "delete"] = ["grant_template", "delete"];
const emptyRows: GrantTemplateRow[] = [];
const rowId = (row: JSONValue[]) => String(row[0]);
const accessLabel = (row: GrantTemplateRow) => row.access === "Disabled" ? "Role assigned" : row.access === "No Access" ? "None" : row.access;
const noForce = (values: Record<string, string | string[]>) => {
    if (values.force && values.force !== "false") return "Review the template before applying.";
};
const checkReview = (path: AnyCommandPath, result: CommandActionResult, values: Record<string, string | string[]>) => {
    if (result.status !== "action") return;
    const confirm = result.messages.flatMap(frame => Array.isArray(frame.buttons) ? frame.buttons : []).filter(button => typeof button.cmd === "string" && button.cmd.trim());
    if (confirm.length === 1) {
        try {
            const parsed = getCommandAndBehavior(confirm[0].cmd);
            if (parsed.command.toLowerCase() === path.join(" ").toLowerCase() &&
                String(parsed.args.force).toLowerCase() === "true" &&
                Object.entries(values).every(([key, value]) => key === "force" || parsed.args[key] === value) &&
                Object.keys(parsed.args).every(key => key === "force" || key in values)) return;
        } catch { /* malformed review */ }
    }
    return "The returned confirmation does not match this template draft.";
};

export function useGrantManagementPermission() {
    const permission = usePermission(["grant_template", "enable"], { showDialogOnError: false });
    return Boolean(permission.permission?.success);
}

export default function GrantTemplateManagement({ onBack }: { onBack: () => void }) {
    const generation = useScopeGeneration();
    return <ManagementContent key={generation} onBack={onBack} />;
}

function ManagementContent({ onBack }: { onBack: () => void }) {
    const { showDialog } = useDialog();
    const [allRows, setAllRows] = useState<GrantTemplateRow[]>();
    const [enabledRows, setEnabledRows] = useState<GrantTemplateRow[]>();
    const [selected, setSelected] = useState<string>();
    const [readTarget, setReadTarget] = useState<{name: string; listRunId: number}>();
    const [changing, setChanging] = useState(false);
    const [createType, setCreateType] = useState("");
    const [typeFilter, setTypeFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [editing, setEditing] = useState<{path: AnyCommandPath; values: Record<string, string>; name?: string; deleting?: boolean}>();
    const [editorBusy, setEditorBusy] = useState(false);
    const [actionResult, setActionResult] = useState<CommandActionResult>();
    const onAll = useCallback((result: CommandActionResult) => setAllRows(managementList(result)), []);
    const onEnabled = useCallback((result: CommandActionResult) => setEnabledRows(managementList(result)), []);
    const all = useCommandExecution({ command: "grant_template list", values: allArgs, onResult: onAll });
    const enabled = useCommandExecution({ command: "grant_template list", values: enabledArgs, onResult: onEnabled });
    const info = useCommandExecution({ command: "grant_template info", values: noArgs });
    const definition = useCommandExecution({ command: "grant_template info", values: noArgs });
    const loading = all.isPending || enabled.isPending;
    const active = allRows?.find(row => row.name === selected);
    const reading = Boolean(active && (readTarget?.name !== active.name || readTarget.listRunId !== all.runId)) || info.isPending || definition.isPending;
    const roleOptions = useQuery({
        ...bulkQueryOptions<WebOptions | WebError>(INPUT_OPTIONS.endpoint, {type: "Role"}, false),
        enabled: Boolean(active),
    });
    const rolesById = useMemo(() => new Map(resolveQueryOptionsPayload("Role", roleOptions.data?.data).options
        .map(option => [option.value.replace(/^<@&(\d+)>$/, "$1"), option.label])), [roleOptions.data]);
    const refresh = useCallback(() => {
        all.run(); enabled.run();
    }, [all.run, enabled.run]);
    useEffect(() => { refresh(); }, [refresh]);
    // Read only the inspected template, never every row. A list readback after
    // management invalidates both its detail and its definition.
    useEffect(() => {
        if (loading || !all.latestResult || info.isPending || definition.isPending) return;
        if (!active) {
            if (readTarget) { setReadTarget(undefined); info.clear(); definition.clear(); }
            return;
        }
        // Only the most recently chosen template needs a read. Browsing while
        // a previous read finishes queues that choice, not a request per click.
        if (readTarget?.name === active.name && readTarget.listRunId === all.runId) return;
        setReadTarget({name: active.name, listRunId: all.runId});
        info.runRequest({ command: "grant_template info", values: { template: active.name } });
        definition.runRequest({ command: "grant_template info", values: { template: active.name, show_command: "true" } });
    }, [active?.name, loading, all.runId, all.latestResult, info.isPending, definition.isPending, readTarget]); // Stable commands; the selected name/list readback are the inputs.

    const enabledKeys = useMemo(() => enabledRows && new Set(enabledRows.map(templateIdentity)), [enabledRows]);
    const rows = useMemo<JSONValue[][]>(() => [...(allRows ?? emptyRows)].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name)).map(row => {
        const { goal, restrictions } = templateGoal(row);
        const status = templateStatus(row, enabledKeys);
        const access = accessLabel(row);
        return [row.name, status, goal, access, restrictions, row.type];
    }), [allRows, enabledKeys]);
    const matchingIds = useMemo(() => typeFilter || statusFilter ? rows.filter(r =>
        (!typeFilter || r[5] === typeFilter) && (!statusFilter || r[1] === statusFilter)).map(rowId) : undefined,
    [rows, typeFilter, statusFilter]);
    const largeList = (matchingIds?.length ?? rows.length) > 16;
    const selectionLocked = loading || changing || !allRows;
    const locked = selectionLocked || reading;
    const columns = useMemo<ConfigColumns[]>(() => [{
        index: 0, key: "template", title: "Template", type: "string", pinIdentity: true, width: 132,
        cell: value => ({ view: { kind: "action", actionId: "inspect-template", text: String(value), title: "Inspect " + value },
            sortValue: String(value), filterText: String(value), exportText: String(value) }),
        onCellAction: (_action, id) => { if (!selectionLocked) { setActionResult(undefined); setSelected(previous => previous === id ? undefined : String(id)); } },
    }, {
        index: 1, key: "status", title: "Status", type: "string", width: 78,
        cell: value => ({ view: {kind: "badge", text: String(value), tone: value === "Enabled" ? "success" : value === "Disabled" ? "warning" : "default"}, sortValue: String(value), filterText: String(value), exportText: String(value) }),
    }, {
        index: 2, key: "goal", title: "Grant / target", type: "string", width: 208,
    }, {
        index: 3, key: "access", title: "Your access", type: "string", width: 100,
    }, {
        index: 4, key: "restrictions", title: "Configured terms", type: "string", width: 285,
    }], [selectionLocked]);
    const rowClassName = useCallback((row: JSONValue[]) => row[0] === selected ? "bg-primary/10" : undefined, [selected]);
    const detail = active && !reading && !loading ? templateDetail(info.messages, active) : undefined;
    const literal = active && !reading && !loading ? templateDefinition(definition.messages) : undefined;
    const draft = literal && active && detail ? templateEditDraft(literal, active, detail) : undefined;
    const policy = detail && active ? templatePolicy(detail, active, draft?.values) : undefined;
    const status = active ? templateStatus(active, enabledKeys) : undefined;

    const editor = (path: AnyCommandPath, values: Record<string, string>, name?: string) => setEditing({path, values, name});
    const askDelete = (row: GrantTemplateRow) => setEditing({path: deletePath, values: {template: row.name}, name: row.name, deleting: true});
    const backToTemplates = () => { if (!editorBusy) setEditing(undefined); };
    const renderResponse = (request: typeof info) => <RenderResponse key={request.runId} jsonArr={request.messages}
        result={request.latestResult} generation={request.generation} pending={request.isPending} showDialog={showDialog} />;

    return <section className="space-y-2 w-full min-w-0 max-w-full [contain:inline-size]" aria-label="Manage grant templates" data-command-continuation-active="" data-grant-management-workspace="" data-grant-management-editing={editing ? "" : undefined} data-grant-management-selected={active ? "" : undefined}>
        {editing && <div className="mx-auto max-w-3xl space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={backToTemplates} disabled={editorBusy}><ArrowLeft className="size-4" /> Templates</Button>
                <h3 className="text-sm font-semibold">{editing.deleting ? "Delete " + editing.name : editing.name ? "Edit " + editing.name : "Create " + (grantGoalLabels[String(editing.path[2]).toUpperCase()] ?? "grant").toLowerCase() + " template"}</h3>
            </div>
            <CommandDialogForm key={editing.path.join(" ") + (editing.name ?? "")} commandPath={editing.path} initialValues={editing.values}
                description={editing.deleting ? undefined : editing.name ? "Saving replaces this template and disables it until enabled again." : "New templates are disabled until enabled."}
                filterArguments={arg => !editing.deleting && arg.name.toLowerCase() !== "force"}
                showCommandTitle={false}
                draftError={current => noForce(current) || (editing.deleting ? current.template !== editing.name ? "Select the original template." : undefined :
                    editing.name && String(current.name).toUpperCase() !== editing.name ? "Keep the existing template name." : undefined)}
                runLabel={editing.deleting ? "Review deletion" : editing.name ? "Review changes" : "Create template"}
                reviewBlock={(result, current) => checkReview(editing.path, result, current)}
                onReadback={refresh} onPendingChange={setEditorBusy} onRequestBack={backToTemplates} />
        </div>}
        <div hidden={!!editing} className="space-y-2">
        <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" onClick={onBack} disabled={changing}><ArrowLeft className="size-4" /> Grants</Button>
            <h3 className="text-sm font-semibold">Manage templates</h3>
            <Button className="ml-auto" variant="ghost" size="iconSm" aria-label="Reload templates" onClick={refresh} disabled={loading || changing || reading}><RefreshCw className="size-4" /></Button>
            <select aria-label="New template type" className="grant-management-create h-7 max-w-full rounded border bg-background px-1 text-xs" value={createType}
                onChange={event => { const type = event.currentTarget.value; setCreateType(""); if (type) editor(templateCreatePath(type), {}); }} disabled={loading || changing}>
                <option value="">+ Create template</option>
                {grantTypes.map(type => <option key={type} value={type}>{grantGoalLabels[type]}</option>)}
            </select>
        </div>
        {loading && <p role="status" className="text-xs text-muted-foreground">Loading templates…</p>}
        {!loading && !allRows && renderResponse(all)}
        {!loading && allRows && !enabledRows && <p className="text-xs text-muted-foreground">Some statuses unavailable. Reload templates to retry.</p>}
        <div className={active ? "grant-management-layout has-selection" : "grant-management-layout"}>
        <div className="grant-management-list min-w-0 space-y-2">
            {allRows && <>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <select aria-label="Filter grant type" className="h-7 max-w-full rounded border bg-background px-1.5" value={typeFilter} onChange={e => setTypeFilter(e.currentTarget.value)}>
                        <option value="">All grant types</option>
                        {grantTypes.map(type => <option value={type} key={type}>{grantGoalLabels[type]}</option>)}
                    </select>
                    <select aria-label="Filter template status" className="h-7 rounded border bg-background px-1.5" value={statusFilter} onChange={e => setStatusFilter(e.currentTarget.value)}>
                        <option value="">All statuses</option>
                        <option value="Enabled">Enabled</option><option value="Disabled">Disabled</option><option value="Unknown">Unknown</option>
                    </select>
                    <span className="ml-auto text-muted-foreground tabular-nums">{matchingIds ? matchingIds.length + " / " : ""}{allRows.length} templates</span>
                </div>
                <div className="min-w-0 [contain:inline-size]" style={largeList ? {height: "min(56vh, 560px)"} : undefined}>
                    <InMemoryDataTable columnsInfo={columns} data={rows} getRowId={rowId} rowClassName={rowClassName}
                        showIndexColumn={false} density="compact" showFilters searchLabel="Find templates" preserveRowsDuringModelUpdates
                        matchingRowIds={matchingIds} fillAvailableHeight={largeList} />
                </div>
            </>}
            {allRows?.length === 0 && !loading && <p className="text-sm text-muted-foreground">No grant templates configured.</p>}
        </div>
        {active && <section className="grant-management-detail min-w-0 space-y-3" aria-label={"Manage " + active.name}>
            <div className="space-y-2">
                <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                        <h4 className="break-all text-base font-semibold leading-tight">{active.name}</h4>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            <span className="text-muted-foreground">{grantGoalLabels[active.type] ?? active.type}</span>
                            <span className={status === "Enabled" ? "text-emerald-500 font-medium" : status === "Disabled" ? "text-amber-500 font-medium" : "text-muted-foreground"}>{status}</span>
                            <span className="text-muted-foreground">· {accessLabel(active)}</span>
                        </div>
                    </div>
                    <Button variant="ghost" size="sm" disabled={changing} onClick={() => setSelected(undefined)} aria-label="Close template details"><X className="size-4" /><span className="grant-management-return">Templates</span></Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    <Button size="sm" disabled={locked || !draft} onClick={() => draft && editor(draft.path, draft.values, active.name)}>Edit</Button>
                    {status && status !== "Unknown" && <ConfirmCommandActionButton key={active.name + status}
                        command={status === "Disabled" ? enablePath : ["grant_template", "disable"]}
                        args={{ template: active.name }} disabled={locked}
                        label={status === "Disabled" ? "Enable" : "Disable"}
                        confirmLabel={status === "Disabled" ? "Enable " + active.name : "Disable " + active.name}
                        onStart={() => setChanging(true)} onComplete={() => setChanging(false)}
                        onReadback={refresh} showResultDialog={false} presentResult={setActionResult} />}
                    <Button size="sm" variant="ghost" className="ml-auto text-destructive" disabled={locked} onClick={() => askDelete(active)}>Delete</Button>
                </div>
            </div>
            {actionResult && <RenderResponse result={actionResult} jsonArr={actionResult.messages} generation={all.generation} showDialog={showDialog} />}
            {reading || loading ? <p role="status" className="text-xs text-muted-foreground">Loading template…</p> : <>
                {policy ? <>
                    {policy.groups.map(group => <div key={group.label} className="border-t pt-2">
                        <h5 className="mb-1.5 text-xs font-semibold text-muted-foreground">{group.label}</h5>
                        <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1.5 text-xs">
                            {group.fields.map(field => <div key={field.label} className="contents">
                                <dt className="text-muted-foreground">{field.label}</dt>
                                <dd className="min-w-0 break-words font-medium">{field.value.startsWith("<@&") ? <span title={field.value}>{rolesById.get(field.value.slice(3, -1)) ?? field.value}</span> : field.value}</dd>
                            </div>)}
                        </dl>
                    </div>)}
                    {policy.example && <details className="border-t pt-2 text-xs"><summary className="cursor-pointer font-medium">My grant example</summary><MarkupRenderer content={policy.example} /></details>}
                    <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Original template information</summary><MarkupRenderer content={detail!} /></details>
                </> : renderResponse(info)}
                {literal ? <details className="border-t pt-2 text-xs" open={!draft || undefined}><summary className="cursor-pointer font-medium">Edit command</summary>
                    {!draft && <p className="mt-1 text-muted-foreground">This definition cannot be safely loaded into the editor. Review it manually.</p>}
                    <div className="relative mt-1">
                        <pre className="whitespace-pre-wrap break-all rounded bg-muted/40 p-2 pr-9 select-all">{literal}</pre>
                        <div className="absolute right-2 top-2"><TooltipProvider><BlockCopyButton aria-label="Copy edit command" getText={() => literal} /></TooltipProvider></div>
                    </div>
                </details> : renderResponse(definition)}
            </>}
        </section>}
        </div>
        </div>
    </section>;
}
