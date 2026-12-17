import { useCallback, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { ResourceBreakdownMatrix, ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { COMMANDS } from "@/lib/commands";
import { CM, type Argument } from "@/utils/Command";
import CommandComponent from "./CommandComponent";
import CommandActionButton from "./CommandActionButton";
import CommandLauncherButton from "./CommandLauncherButton";
import { RenderResponse, useCommandExecution, type CommandActionResult, type CommandMessage } from "./useCommandExecution";
import GrantTemplateManagement, { useGrantManagementPermission } from "./GrantTemplateManagement";
import GrantFundingRequest from "./GrantFundingRequest";
import "./buildContinuation.css";
import { fixedGrantGoalMatches, fixedGrantLabel, grantScopeLabel, growthGrantValue, type GrowthFundingGoal } from "./growthFundingModel";
import { grantDefaultValue, grantHasCost, grantReviewBlock, grantReviewDescription, grantTemplateAccess, returnedGrantInfo, returnedGrantTemplates, returnedStockpile, type GrantInfo, type GrantTemplateRow, type OwnStockpile } from "./personalEconomyResults";

const GOALS: Record<string, string> = {
    CITY: "Next city", PROJECT: "Project", BUILD: "City build", INFRA: "Infrastructure",
    LAND: "Land", RAWS: "Raw resources", WARCHEST: "Warchest", RESEARCH: "Research",
};
const resourceKeys = COMMANDS.options.ResourceType.options;
const resources = resourceKeys.map((key, index) => ({ key, index, label: key[0] + key.slice(1).toLowerCase() }));
const grantSend = CM.get(["grant_template", "send"]);
const advancedFields = new Set(["expire", "decay", "ignore", "escrowMode"]);
const advancedArgument = (arg: Argument) => advancedFields.has(arg.name);
const noInitialValues = {};
const completedOutput = (result?: CommandActionResult) => result?.status === "output" || result?.status === "success";

function OriginalOutput({ children, label = "Command output" }: { children: ReactNode; label?: string }) {
    return <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer py-1">{label}</summary>
        <div className="mt-1 text-sm text-foreground">{children}</div>
    </details>;
}

function GrantAmount({ info, label = "Grant cost", headerActions }: { info: GrantInfo; label?: string; headerActions?: ReactNode }) {
    return <div className="border-y border-border/60 py-1">
        <ResourceBreakdownPanel compact layout="strip" title={label} showEntryCount={false} headerActions={headerActions}
            entries={Object.entries(info.cost).map(([key, value]) => ({
                key, value, label: key === "money" ? label : key[0].toUpperCase() + key.slice(1),
            }))} />
    </div>;
}

function grantTargetLabel(row: GrantTemplateRow, value: string, fixedGoal?: string): string {
    const label = fixedGrantLabel(row, fixedGoal) ?? (row.type === "CITY" && value
        ? `${value} additional ${value === "1" ? "city" : "cities"}`
        : GOALS[row.type] + (value && row.type !== "BUILD" ? ` · ${value}` : ""));
    return [label, grantScopeLabel(row, fixedGoal)].filter(Boolean).join(" · ");
}

function GrantReviewBody({ row, message, nationName, value, advanced }: {
    row: GrantTemplateRow; message: CommandMessage; nationName: string; value: string; advanced: Record<string, string>;
}) {
    const info = returnedGrantInfo([message], row.name, row.type, true);
    const original = grantReviewDescription(message, row.name);
    if (!info || !original) return undefined;
    return <div className="space-y-1.5 rounded border border-border bg-muted/25 p-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-semibold text-sm">{row.name}</span>
            <span className="text-sm">To <strong>{nationName}</strong></span>
        </div>
        <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
            <span>{grantTargetLabel(row, value, info.fixedGoal)}</span>
            {info.taxAccount && <span>Tax account: <strong>{info.taxAccount === "receiver" ? "Recipient's bracket" : info.taxAccount}</strong></span>}
        </div>
        <GrantAmount info={info} label="Grant amount" />
        {!!Object.keys(advanced).length && <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {Object.entries(advanced).map(([key, value]) => <span key={key}>{key === "escrowMode" ? "Escrow" : key[0].toUpperCase() + key.slice(1)}: {value}</span>)}
        </div>}
        {info.errors && <div className="text-sm text-destructive"><strong>Requirements not met</strong><MarkupRenderer content={info.errors} /></div>}
        {info.warnings && <div className="text-sm text-amber-700 dark:text-amber-300"><strong>Warnings</strong><MarkupRenderer content={info.warnings} /></div>}
        {info.instructions && <div className="max-h-40 overflow-auto text-xs"><MarkupRenderer content={info.instructions.replace(/^>>>\\s*/, "")} /></div>}
        <OriginalOutput label="Full grant terms"><MarkupRenderer content={original} /></OriginalOutput>
    </div>;
}

function goalField(type: string) {
    switch (type) {
        case "CITY": return "Cities to fund";
        case "INFRA": return "Target infrastructure per city";
        case "LAND": return "Target land per city";
        case "RAWS": return "Days of resources";
        case "BUILD": return "City build JSON";
        case "WARCHEST": return "Resources per city";
        default: return undefined;
    }
}

function GrantDetails({ row, actor, nationName, own, onBusy, onGrantReadback, request, initialValue, goal }: {
    row: GrantTemplateRow; actor: string; nationName: string; own: boolean; onBusy: (busy: boolean) => void;
    onGrantReadback?: () => void; request: ReturnType<typeof useCommandExecution>; initialValue?: string; goal?: GrowthFundingGoal;
}) {
    const { showDialog } = useDialog();
    const [reviewTarget, setReviewTarget] = useState<HTMLDivElement | null>(null);
    const [needsRefresh, setNeedsRefresh] = useState(false);
    const [reviewPending, setReviewPending] = useState(false);
    const [reviewPresented, setReviewPresented] = useState(false);
    const [value, setValue] = useState(() => initialValue ?? grantDefaultValue(row));
    const [advanced, setAdvanced] = useState<Record<string, string>>({});
    const [showOptions, setShowOptions] = useState(false);
    const [revision, setRevision] = useState(0);
    const field = goalField(row.type);
    const explicitRequired = row.type === "INFRA" || row.type === "LAND" || row.type === "RAWS";
    const missingTarget = explicitRequired && !value.trim();
    // An omitted build value is parsed only by send on the current backend.
    // Use its non-force confirmation as the cost/requirements review instead.
    const defaultBuild = row.type === "BUILD" && !value.trim();
    const info = completedOutput(request.latestResult) ? returnedGrantInfo(request.messages, row.name, row.type) : undefined;
    const goalMatches = !goal || !info || fixedGrantGoalMatches(row, goal, info.fixedGoal);
    const hasCost = grantHasCost(info) && goalMatches;
    const gated = row.type === "WARCHEST";
    const warchestColumns = info?.requestedPerCity ? [
        { key: "cost", label: "Grant cost", values: resourceKeys.map(key => info.cost[key.toLowerCase()] ?? 0) },
        { key: "request", label: "Per city", values: resourceKeys.map(key => info.requestedPerCity?.[key.toLowerCase()] ?? 0) },
    ] : undefined;

    function loadInfo() {
        if (reviewPending || request.isPending || missingTarget) return;
        setNeedsRefresh(false);
        setReviewPresented(false);
        setRevision(n => n + 1);
        if (defaultBuild) { request.clear(); return; }
        request.runRequest({ command: "grant_template info", values: { template: row.name, receiver: actor, ...(value.trim() ? { value: value.trim() } : {}) } });
    }
    function changeValue(next: string) {
        setValue(next);
        setReviewPresented(false);
        request.clear();
        setRevision(n => n + 1);
    }
    const changeAdvanced = useCallback((key: string, next: string) => {
        if (!advancedFields.has(key)) return;
        setAdvanced(current => {
            if ((current[key] ?? "") === next) return current;
            const updated = { ...current };
            if (next) updated[key] = next; else delete updated[key];
            return updated;
        });
        setReviewPresented(false);
    }, []);
    // The target and receiver are not editable command arguments here. Server
    // terms choose the funding account; there is no payer argument on send.
    const sendArgs = { ...advanced, template: row.name, receiver: actor, ...(value.trim() ? { customValue: value.trim() } : {}) };
    const raw = <RenderResponse key={request.runId} jsonArr={request.messages} result={request.latestResult}
        generation={request.generation} pending={request.isPending} showDialog={showDialog} />;
    const locked = request.isPending || reviewPending;
    const inlineRefresh = !!goal && hasCost && !warchestColumns && !needsRefresh;
    const scope = info ? grantScopeLabel(row, info.fixedGoal) : undefined;
    const changedScope = goal && info && scope !== grantScopeLabel(row);
    const refresh = !defaultBuild && (inlineRefresh ?
        <Button size="icon" variant="ghost" className="size-6 pointer-coarse:size-9 shrink-0" aria-label="Refresh details" title="Refresh details"
            disabled={locked} onClick={loadInfo}><RefreshCw className="size-3.5" /></Button> :
        <Button size="sm" variant={request.latestResult ? "ghost" : "outline"} disabled={locked || missingTarget}
            onClick={loadInfo}>{request.isPending ? "Loading details…" : request.latestResult ? "Refresh details" : "Check cost & requirements"}</Button>);
    return <section className="space-y-1.5 px-2 py-2 border-b bg-muted/20" aria-label={`Grant details for ${row.name}`}>
        <div className="flex flex-wrap items-center justify-between gap-1 empty:hidden">
            {!goal && <span className="text-xs text-muted-foreground">Recipient: <span className="font-medium text-foreground">{nationName}</span></span>}
            {info?.taxAccount && <span className="text-xs">Tax account: <strong>{info.taxAccount === "receiver" ? "Recipient's bracket" : info.taxAccount}</strong></span>}
            {changedScope && <span className="text-xs text-muted-foreground">{scope ?? "From current levels"}</span>}
            {!inlineRefresh && refresh}
        </div>
        {field && !goal && <label className="flex flex-wrap items-center gap-2 text-xs">
            <span>{field}</span>
            {row.type === "BUILD" ? <textarea className="min-w-0 flex-1 basis-full rounded border bg-background p-1.5 text-xs font-mono" rows={2}
                value={value} placeholder="Configured build (leave blank)" disabled={locked} onChange={e => changeValue(e.currentTarget.value)} /> :
                <Input className={row.type === "WARCHEST" ? "min-w-0 flex-1 basis-48 font-mono" : "w-28"}
                    inputMode={row.type === "WARCHEST" ? "text" : "decimal"} aria-label={field}
                    placeholder={row.type === "CITY" ? "1 (default)" : row.type === "WARCHEST" ? "Configured allowance" : undefined}
                    value={value} disabled={locked} onChange={e => changeValue(e.currentTarget.value)} />}
        </label>}
        {info ? <>
            {!goalMatches ? <p role="alert" className="text-sm text-destructive">Template goal changed. Find grants again.</p> : hasCost ? warchestColumns ? <div className="w-full min-w-0 [contain:inline-size]">
                <ResourceBreakdownMatrix resources={resources.filter(resource =>
                    warchestColumns.some(column => column.values[resource.index] !== 0))}
                    resourceKeys={resourceKeys} columns={warchestColumns} label="Warchest grant amounts" />
            </div> : <GrantAmount info={info} headerActions={inlineRefresh ? refresh : undefined} /> : <p className="text-sm text-muted-foreground">{row.type === "WARCHEST" ? "No Warchest allowance remaining." : "No funds to send for this target."}</p>}
            {info.errors && <div className="text-sm text-destructive">
                <h4 className="font-medium text-xs">Requirements not met</h4><MarkupRenderer content={info.errors} />
            </div>}
            {own && hasCost && info.errors && !gated && !needsRefresh && <GrantFundingRequest nationId={Number(actor.replace(/^nation:/, ""))}
                goal={`${grantTargetLabel(row, value, info.fixedGoal)} · ${row.name}`}
                amount={info.cost} disabled={locked} label={goal ? "Request grant amount" : "Request funds"} />}
            {!reviewPresented && info.warnings && <div className="text-sm text-amber-700 dark:text-amber-300">
                <h4 className="font-medium text-xs">Warnings</h4><MarkupRenderer content={info.warnings} />
            </div>}
            {row.type !== "WARCHEST" && own && !reviewPresented && info.instructions && <div className="text-xs"><MarkupRenderer content={info.instructions.replace(/^>>>\\s*/, "")} /></div>}
            <OriginalOutput label="Template terms">{raw}</OriginalOutput>
        </> : (request.isPending || request.latestResult) && raw}
        {gated && completedOutput(request.latestResult) && <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-muted-foreground">Warchest template sending unavailable.</span>
            {own && <CommandLauncherButton commandPath={["transfer", "warchest"]} initialValues={{ nations: actor }}
                variant="outline" size="sm">Warchest transfer</CommandLauncherButton>}
        </div>}
        {!gated && (defaultBuild || (hasCost && !info?.errors)) && <>
            <div className="flex flex-wrap items-center gap-1">
                <CommandActionButton key={`${request.runId}:${revision}:${JSON.stringify(advanced)}`} command={["grant_template", "send"]}
                    args={sendArgs} label="Review grant"
                    disabled={!reviewTarget || needsRefresh || locked}
                    showResultDialog={false} inlineResultTarget={reviewTarget}
                    reviewBlock={(result, values) => {
                        const reviewed = returnedGrantInfo(result.messages, row.name, row.type, true);
                        return goal && result.status === "action" && !fixedGrantGoalMatches(row, goal, reviewed?.fixedGoal)
                            ? "Template goal changed. Find grants again." : grantReviewBlock(row, result, values);
                    }}
                    renderDecisionBody={message => returnedGrantInfo([message], row.name, row.type, true) ?
                        <GrantReviewBody row={row} message={message} nationName={nationName} value={value} advanced={advanced} /> : undefined}
                    onPendingChange={pending => { setReviewPending(pending); onBusy(pending); }}
                    onComplete={result => { if (result?.status === "action") setReviewPresented(true); }}
                    onReadback={() => { setNeedsRefresh(true); onGrantReadback?.(); }} />
                <Button size="sm" variant="ghost" disabled={locked || needsRefresh} onClick={() => setShowOptions(v => !v)}>
                    {showOptions ? "Hide grant options" : "Grant options"}
                </Button>
                {defaultBuild && needsRefresh && <Button size="sm" variant="ghost" disabled={locked} onClick={loadInfo}>Refresh details</Button>}
            </div>
            {(showOptions || Object.keys(advanced).length > 0) && <fieldset hidden={!showOptions} disabled={locked || needsRefresh} className="min-w-0">
                <CommandComponent command={grantSend} filterArguments={arg => advancedArgument(arg) && (row.type !== "WARCHEST" || arg.name !== "escrowMode")} initialValues={noInitialValues}
                    setOutput={changeAdvanced} visibleOptionalArguments={row.type === "WARCHEST" ? ["expire", "decay", "ignore"] : ["expire", "decay", "ignore", "escrowMode"]} showTitle={false} compactExecution />
            </fieldset>}
        </>}
        <div ref={setReviewTarget} className="empty:hidden" />
        {needsRefresh && <p className="text-xs text-muted-foreground">Refresh details before another grant.</p>}
    </section>;
}

export function GrantList({ result, actor, nationName, children, onPendingChange, onGrantReadback, own = true, allowChangeInputs = false, goal }: {
    result: CommandActionResult; actor: string; nationName: string; children: ReactNode;
    onPendingChange?: (pending: boolean) => void; onGrantReadback?: () => void; own?: boolean; allowChangeInputs?: boolean; goal?: GrowthFundingGoal;
}) {
    const rows = useMemo(() => returnedGrantTemplates(result.messages), [result.messages]);
    const [selected, setSelected] = useState<string>();
    const [busy, setBusy] = useState(false);
    const [filter, setFilter] = useState("");
    const [showInputs, setShowInputs] = useState(false);
    const handleBusy = (pending: boolean) => { setBusy(pending); onPendingChange?.(pending); };
    const request = useCommandExecution({ command: "grant_template info", values: {},
        onStart: () => handleBusy(true), onComplete: () => handleBusy(false) });
    const choose = (row: GrantTemplateRow) => {
        if (busy || request.isPending) return;
        if (row.name === selected) { setSelected(undefined); request.clear(); return; }
        setSelected(row.name);
        setShowInputs(false);
        const value = goal ? growthGrantValue(row, goal) : grantDefaultValue(row);
        if (value === undefined) { request.clear(); return; }
        if (row.type === "BUILD" || ((row.type === "INFRA" || row.type === "LAND" || row.type === "RAWS") && !value)) { request.clear(); return; }
        request.runRequest({ command: "grant_template info", values: { template: row.name, receiver: actor, ...(value ? { value } : {}) } });
    };
    if (!rows) return <>{children}</>;
    const sorted = [...rows].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    const available = sorted.filter(row => grantTemplateAccess(row, own) && (!goal || growthGrantValue(row, goal) !== undefined));
    const other = goal ? [] : sorted.filter(row => !grantTemplateAccess(row, own));
    const query = filter.trim().toLowerCase();
    const visible = available.filter(row => row.name === selected || !query ||
        (row.name + " " + GOALS[row.type] + " " + row.terms).toLowerCase().includes(query));
    return <div className="space-y-1.5" data-command-continuation-active={allowChangeInputs && !showInputs ? "" : undefined}>
        <div className="flex items-center justify-between gap-2 flex-wrap empty:hidden">
            {!goal && <h3 className="text-sm font-semibold">Grant templates</h3>}
            {allowChangeInputs && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setShowInputs(value => !value)}>
                {showInputs ? "Hide inputs" : "Change inputs"}
            </Button>}
            {available.length > 8 && <Input value={filter} onChange={e => setFilter(e.currentTarget.value)}
                className="w-40" aria-label="Find template" placeholder="Find template" />}
        </div>
        {!available.length && <p className="py-1 text-sm text-muted-foreground">{goal ? "No matching grant templates." : "No templates in your grant roles for this recipient."}</p>}
        {available.length > 0 && !visible.length && <p className="text-sm text-muted-foreground">No matching templates.</p>}
        {(goal ? ["Matching"] : ["Grant Self", "Grant Others"]).map(access => {
            const group = goal ? visible : visible.filter(row => row.access === access);
            if (!group.length) return null;
            return <section key={access} className="min-w-0">
                {!goal && <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px] border-b border-border/70 px-2 py-1 text-xs text-muted-foreground">
                    <span>{access}</span><span>Goal</span><span />
                </div>}
                {group.map(row => <div key={row.name}>
                    <button type="button" disabled={busy} aria-expanded={selected === row.name}
                        onClick={() => choose(row)}
                        className={`grid w-full ${goal ? "grid-cols-[minmax(0,1fr)_auto_16px]" : "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px]"} items-center gap-1 border-b border-border/50 px-2 py-1.5 text-left text-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${selected === row.name ? "bg-muted/40" : ""}`}>
                        <span className="font-medium break-all">{row.name}</span>
                        {goal ? <span className="text-xs text-muted-foreground">{grantScopeLabel(row)}</span> :
                            <span className="min-w-0">
                                <span>{fixedGrantLabel(row) ?? GOALS[row.type]}</span>
                                {fixedGrantLabel(row) ? <span className="block text-xs text-muted-foreground">{grantScopeLabel(row)}</span> :
                                    row.terms && <span className="block truncate text-xs text-muted-foreground" title={row.terms}>{row.terms}</span>}
                            </span>}
                        <ChevronRight aria-hidden="true" className={`size-4 text-muted-foreground ${selected === row.name ? "rotate-90" : ""}`} />
                    </button>
                    {selected === row.name && <GrantDetails key={row.name} row={row} actor={actor} nationName={nationName} own={own} onBusy={handleBusy} request={request} onGrantReadback={onGrantReadback} initialValue={goal ? growthGrantValue(row, goal) : undefined} goal={goal} />}
                </div>)}
            </section>;
        })}
        {other.length > 0 && <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1">Other templates ({other.length})</summary>
            {other.map(row => <div key={row.name} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1 border-b border-border/40 px-2 py-1">
                <span className="break-all">{row.name}</span><span>{GOALS[row.type]} · {row.access}</span>
            </div>)}
        </details>}
        <OriginalOutput>{children}</OriginalOutput>
    </div>;
}

function StockpileResult({ data: initialData, actor, nationName, children, onPendingChange }: {
    data: OwnStockpile; actor: string; nationName: string; children: ReactNode;
    onPendingChange?: (pending: boolean) => void;
}) {
    const { showDialog } = useDialog();
    const [grantsOpen, setGrantsOpen] = useState(false);
    const [showInputs, setShowInputs] = useState(false);
    const [busy, setBusy] = useState(false);
    const [stale, setStale] = useState(false);
    const [data, setData] = useState(initialData);
    const handleBusy = (pending: boolean) => { setBusy(pending); onPendingChange?.(pending); };
    const grants = useCommandExecution({ command: "grant_template list", values: { listDisabled: "true" },
        onStart: () => handleBusy(true), onComplete: () => handleBusy(false) });
    const stockpileRefresh = useCommandExecution({ command: "nation stockpile", values: { nationOrAlliance: actor },
        onStart: () => handleBusy(true), onComplete: result => {
            const fresh = completedOutput(result) ? returnedStockpile(result.messages) : undefined;
            if (fresh) { setData(fresh); setStale(false); }
            handleBusy(false);
        } });
    const vector = (values: Record<string, number>) => resourceKeys.map(key => values[key.toLowerCase()] ?? 0);
    const columns = [
        { key: "stockpile", label: "Stockpile", values: vector(data.stockpile), total: true },
        ...(data.missing ? [{ key: "missing", label: "Missing warchest", values: vector(data.missing) }] : []),
        ...(data.excess ? [{ key: "excess", label: "Excess warchest", values: vector(data.excess) }] : []),
    ];
    const displayedResources = resources.filter(resource => resource.key !== "CREDITS" ||
        columns.some(column => column.values[resource.index] !== 0));
    const rawGrants = <RenderResponse key={grants.runId} jsonArr={grants.messages} result={grants.latestResult}
        generation={grants.generation} pending={grants.isPending} showDialog={showDialog} />;
    const refreshedStockpile = completedOutput(stockpileRefresh.latestResult) ? returnedStockpile(stockpileRefresh.messages) : undefined;
    const originalStockpile = refreshedStockpile ? <RenderResponse jsonArr={stockpileRefresh.messages} result={stockpileRefresh.latestResult}
        generation={stockpileRefresh.generation} showDialog={showDialog} /> : children;
    return grantsOpen ? <div className="space-y-1.5" data-command-continuation-active="">
        <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" disabled={grants.isPending || busy} onClick={() => setGrantsOpen(false)}>
                <ArrowLeft className="size-3.5" /> Stockpile
            </Button>
            <span className="text-xs text-muted-foreground">{nationName}</span>
        </div>
        {completedOutput(grants.latestResult) && grants.latestResult ?
            <GrantList result={grants.latestResult} actor={actor} nationName={nationName} onPendingChange={handleBusy}
                onGrantReadback={() => setStale(true)}>{rawGrants}</GrantList> : rawGrants}
        {!grants.isPending && !completedOutput(grants.latestResult) && <Button size="sm" variant="outline" onClick={grants.run}>Reload templates</Button>}
    </div> : <div className="space-y-1.5" data-command-continuation-active={!showInputs ? "" : undefined}>
        <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="text-sm font-semibold">{stale ? "Previous stockpile" : data.title}</h3>
            <div className="flex items-center gap-1">
                <span className="text-xs tabular-nums text-muted-foreground">{data.worth}</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setShowInputs(value => !value)}>
                    {showInputs ? "Hide inputs" : "Change inputs"}
                </Button>
            </div>
        </div>
        <div className="w-full min-w-0 [contain:inline-size]">
            <ResourceBreakdownMatrix resources={displayedResources} resourceKeys={resourceKeys} columns={columns} label="Stockpile and warchest" />
        </div>
        <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { setGrantsOpen(true); if (!grants.latestResult) grants.run(); }}>Find grants</Button>
            <Button size="sm" variant={stale ? "outline" : "ghost"} disabled={busy} onClick={stockpileRefresh.run}>
                {stockpileRefresh.isPending ? "Refreshing…" : "Refresh stockpile"}
            </Button>
            {!stale && data.missing && <GrantFundingRequest nationId={Number(actor.replace(/^nation:/, ""))} goal="Warchest shortfall" amount={data.missing} disabled={busy} />}
            {!!Object.keys(data.missing ?? {}).length && <CommandLauncherButton commandPath={["transfer", "warchest"]}
                initialValues={{ nations: actor }} size="sm" variant="ghost">Warchest transfer</CommandLauncherButton>}
        </div>
        {stockpileRefresh.latestResult && !refreshedStockpile &&
            <RenderResponse key={stockpileRefresh.runId} jsonArr={stockpileRefresh.messages} result={stockpileRefresh.latestResult}
                generation={stockpileRefresh.generation} showDialog={showDialog} />}
        {(refreshedStockpile || initialData).originalMatches ? <OriginalOutput>{originalStockpile}</OriginalOutput> : originalStockpile}
    </div>;
}

function GrantListResult({ result, actor, nationName, children, onPendingChange, listArguments }: {
    result: CommandActionResult; actor: string; nationName: string; children: ReactNode;
    onPendingChange?: (pending: boolean) => void; listArguments?: Record<string, string | string[]>;
}) {
    const canManage = useGrantManagementPermission();
    const [manage, setManage] = useState(false);
    const [grantBusy, setGrantBusy] = useState(false);
    const handleBusy = (pending: boolean) => { setGrantBusy(pending); onPendingChange?.(pending); };
    const { showDialog } = useDialog();
    const refresh = useCommandExecution({ command: "grant_template list", values: listArguments ?? noInitialValues });
    if (manage && canManage) return <GrantTemplateManagement onBack={() => { setManage(false); refresh.run(); }} />;
    const updated = refresh.latestResult;
    const raw = <RenderResponse key={refresh.runId} jsonArr={refresh.messages} result={updated} generation={refresh.generation} pending={refresh.isPending} showDialog={showDialog} />;
    return <div className="space-y-1">
        {canManage && <div className="flex justify-end"><Button variant="outline" size="sm" disabled={grantBusy || refresh.isPending} onClick={() => setManage(true)}>Manage templates</Button></div>}
        {refresh.isPending ? raw : <GrantList result={updated ?? result} actor={actor} nationName={nationName} onPendingChange={handleBusy} allowChangeInputs>{updated ? raw : children}</GrantList>}
    </div>;
}

export default function PersonalEconomyContinuation({ command, subject, result, children, onPendingChange, listArguments }: {
    command: string; subject?: string; result: CommandActionResult; children: ReactNode;
    onPendingChange?: (pending: boolean) => void; listArguments?: Record<string, string | string[]>;
}) {
    const { session, scopePending, scopeUnavailable } = useSession();
    if (scopePending || scopeUnavailable || !session?.guild || !session.nation || session.nation_valid === false) return <>{children}</>;
    const actor = `nation:${session.nation}`;
    const nationName = session.nation_name || actor;
    if (command === "grant_template list") return <GrantListResult result={result} actor={actor} nationName={nationName} onPendingChange={onPendingChange} listArguments={listArguments}>{children}</GrantListResult>;
    if (subject !== actor && subject !== `https://politicsandwar.com/nation/id=${session.nation}`) return <>{children}</>;
    const data = returnedStockpile(result.messages);
    return data ? <StockpileResult data={data} actor={actor} nationName={nationName} onPendingChange={onPendingChange}>{children}</StockpileResult> : <>{children}</>;
}
