import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, RefreshCw } from "lucide-react";
import ArgInput from "@/components/cmd/ArgInput";
import SearchBar from "@/components/cmd/SearchBar";
import { RenderResponse, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { GUILD_SETTING_COLUMNS, GUILD_SETTING_TABLE_TYPE, normalizeGuildSettingRows, type SettingRow } from "@/pages/settings/settingsDomain";
import { CM } from "@/utils/Command";
import { CopyableRoleChip } from "./RoleIdentityChip";
import { formatDiscordRoleName } from "./rolesDomain";
import { ASSIGNABLE_ROLE_SETTING, exactRoleId, policyDirectoryIssue, policyFromSetting, policyIdentity, readTargetIds, ruleChangeIssue } from "./assignableRolePolicy";

const args = CM.get(["self", "create"]).getArguments();
const requiredArg = args.find(arg => arg.name === "requireRole");
const targetsArg = args.find(arg => arg.name === "assignableRoles");

type Draft = { kind: "add" | "remove"; required: string; targets: string; base: string; lockedRequired: boolean; reviewed: boolean };
type Props = {
    row?: SettingRow;
    roleNames?: Record<string, string>;
    canAdd: boolean;
    canRemove: boolean;
    loading: boolean;
    fetching: boolean;
    failed: boolean;
    refresh: () => Promise<string | null>;
    refreshDirectory: () => Promise<Record<string, string> | undefined>;
};

export function AssignableRolesPolicy({ row, roleNames, canAdd, canRemove, loading, fetching, failed, refresh, refreshDirectory }: Props) {
    const generation = useScopeGeneration();
    const queryClient = useQueryClient();
    const { showDialog } = useDialog();
    const [search, setSearch] = useState("");
    const [draft, setDraft] = useState<Draft>();
    const [checking, setChecking] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState<string>();
    const latch = useRef(false);
    const editor = useRef<HTMLDivElement>(null);
    const policy = useMemo(() => policyFromSetting(row), [row]);
    const rules = policy.rules ?? [];
    const names = roleNames ?? {};
    const duplicateNames = useMemo(() => {
        const seen = new Set<string>();
        const duplicates = new Set<string>();
        for (const name of Object.values(roleNames ?? {})) { if (seen.has(name)) duplicates.add(name); seen.add(name); }
        return duplicates;
    }, [roleNames]);
    const identity = policyIdentity(rules);
    const issue = failed ? "Could not refresh self-role rules or server roles." : policy.issue ?? policyDirectoryIssue(rules, roleNames);
    const scopeValid = () => generation === getScopeGeneration() && !isScopeTransitioning();
    const execution = useCommandExecution({
        command: "", values: {},
        onComplete: () => {
            // Read back even a rejected/interrupted command; no optimistic rule changes.
            void refresh().then(message => {
                if (scopeValid()) setError(message ?? undefined);
            }).catch(() => {
                if (scopeValid()) setError("Could not refresh rules. Refresh before another edit.");
            }).finally(() => {
                latch.current = false;
                if (scopeValid()) setChecking(false);
            });
        },
    });
    const busy = checking || execution.isPending;
    const blocked = loading || fetching || Boolean(issue) || busy;
    const required = draft ? exactRoleId(draft.required) ?? "" : "";
    const targets = draft ? readTargetIds(draft.targets) : undefined;
    const stale = Boolean(draft && draft.base !== identity && !submitted);
    const draftIssue = draft && required && targets?.length
        ? ruleChangeIssue(draft.kind, rules, required, targets, names) : undefined;
    const currentTargets = rules.find(rule => rule.required === required)?.targets ?? [];
    const missingReadback = submitted && !busy && !error && policy.rules && !policy.issue &&
        execution.latestResult?.status !== "error" && execution.latestResult &&
        targets?.some(id => draft?.kind === "add" ? !currentTargets.includes(id) : currentTargets.includes(id));
    const canSubmit = draft && !blocked && !submitted && !stale && !draftIssue && required && targets?.length &&
        (draft.kind === "add" ? canAdd : canRemove);
    const matches = (role: string) => (formatDiscordRoleName(role, names) + " " + role).toLowerCase().includes(search.trim().toLowerCase());
    const visible = [...rules].sort((a, b) => formatDiscordRoleName(a.required, names).localeCompare(formatDiscordRoleName(b.required, names)))
        .filter(rule => !search.trim() || matches(rule.required) || rule.targets.some(matches));

    const open = (kind: Draft["kind"], required = "", target = "") => {
        if (blocked || latch.current) return;
        execution.clear();
        setError(undefined);
        setSubmitted(false);
        setDraft({ kind, required, targets: target, base: identity, lockedRequired: Boolean(required), reviewed: kind === "remove" });
        requestAnimationFrame(() => editor.current?.scrollIntoView({ block: "nearest" }));
    };
    const close = () => {
        if (busy || latch.current) return;
        setDraft(undefined);
        setSubmitted(false);
        setError(undefined);
        execution.clear();
    };
    const confirm = async () => {
        if (!canSubmit || !draft?.reviewed || !targets || latch.current || !scopeValid()) return;
        latch.current = true;
        setChecking(true);
        setError(undefined);
        // Verify the exact reviewed relation against the current one-row setting
        // and complete role directory, not a name or stale display value.
        try {
            const [updated, directory] = await Promise.all([
                queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, {
                    type: GUILD_SETTING_TABLE_TYPE, selection_str: ASSIGNABLE_ROLE_SETTING, columns: GUILD_SETTING_COLUMNS,
                }, undefined, 0)),
                refreshDirectory(),
            ]);
            if (!scopeValid()) return;
            const next = policyFromSetting(normalizeGuildSettingRows(updated.data!).rows.find(row => row.settingKey === ASSIGNABLE_ROLE_SETTING));
            if (!next.rules || next.issue || policyIdentity(next.rules) !== draft.base || policyDirectoryIssue(next.rules, directory) ||
                !directory || ruleChangeIssue(draft.kind, next.rules, required, targets, directory)) {
                setError("Rules or server roles changed. Refresh and review again.");
                await refresh();
                latch.current = false;
                setChecking(false);
                return;
            }
            setSubmitted(true);
            execution.runRequest({
                command: draft.kind === "add" ? "self create" : "role removeassignablerole",
                values: { requireRole: required, assignableRoles: targets.join(",") },
            });
        } catch {
            if (scopeValid()) {
                setError("Could not verify current rules. Refresh before retrying.");
                latch.current = false;
                setChecking(false);
            }
        }
    };
    const refreshAll = async () => {
        if (busy || latch.current) return;
        latch.current = true;
        setChecking(true);
        setError(undefined);
        try {
            const [message, directory] = await Promise.all([refresh(), refreshDirectory()]);
            if (scopeValid()) setError(message ?? (!directory ? "Could not refresh server roles." : undefined));
        } catch {
            if (scopeValid()) setError("Could not refresh rules.");
        } finally {
            latch.current = false;
            if (scopeValid()) setChecking(false);
        }
    };

    return <section className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border/70 pb-1.5">
            <h2 className="text-base font-semibold tracking-tight">Self-assignable roles</h2>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {rules.length > 4 && <SearchBar value={search} onChange={event => setSearch(event.target.value)} onClear={() => setSearch("")} placeholder="Search roles" className="w-40"/>}
                <Button type="button" size="iconSm" variant="ghost" aria-label="Refresh self-role rules" title="Refresh self-role rules" disabled={busy || fetching} onClick={() => void refreshAll()}><RefreshCw size={14}/></Button>
                {canAdd && <Button type="button" size="sm" variant="outline" disabled={blocked} onClick={() => open("add")}><Plus size={14}/> Add rule</Button>}
            </div>
        </div>
        <div ref={editor} className="scroll-mt-28">
            {draft && <div className="my-2 space-y-2 rounded-md border border-border bg-muted/20 p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-medium">{draft.kind === "add" ? "Add self-role rule" : "Remove self-role rule"}</h3>
                    {(!submitted || busy) && <Button size="sm" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>}
                </div>
                <div className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    <div className="min-w-0 space-y-1">
                        <span className="block text-xs text-muted-foreground">Required role</span>
                        {draft.lockedRequired || draft.reviewed || submitted ? <CopyableRoleChip roleId={required} roleNames={names} duplicateName={duplicateNames.has(names[required])}/> :
                            requiredArg && <ArgInput argName="requireRole" breakdown={requiredArg.getTypeBreakdown()} initialValue={draft.required}
                                setOutputValue={(_, required) => setDraft(value => value ? { ...value, required } : value)} displayMode="focus-pane"/>}
                    </div>
                    <div className="min-w-0 space-y-1">
                        <span className="block text-xs text-muted-foreground">Assignable roles</span>
                        {draft.reviewed || submitted ? <div className="flex flex-wrap gap-1">{targets?.map(id => <CopyableRoleChip key={id} roleId={id} roleNames={names} duplicateName={duplicateNames.has(names[id])}/>)}</div> :
                            targetsArg && <ArgInput argName="assignableRoles" breakdown={targetsArg.getTypeBreakdown()} initialValue={draft.targets}
                                setOutputValue={(_, targets) => setDraft(value => value ? { ...value, targets } : value)} displayMode="focus-pane"/>}
                    </div>
                </div>
                {!submitted && (stale || draftIssue) && <p role="alert" className="text-xs text-destructive">{stale ? "Rules changed. Cancel and review again." : draftIssue}</p>}
                {!submitted && draft.reviewed && <p className="text-xs text-muted-foreground">{draft.kind === "add" ? "Members with the required role may assign these roles to themselves or other members." : "Remove this permission; existing member roles are unchanged."}</p>}
                {!submitted && <div className="flex justify-end gap-1.5">
                    {draft.reviewed && draft.kind === "add" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft({ ...draft, reviewed: false })}>Edit</Button>}
                    <Button size="sm" variant={draft.kind === "remove" ? "destructive" : "default"} disabled={!canSubmit}
                        onClick={() => draft.reviewed ? void confirm() : setDraft({ ...draft, reviewed: true })}>
                        {checking ? "Checking…" : draft.reviewed ? draft.kind === "add" ? "Confirm add" : "Confirm removal" : "Review rule"}
                    </Button>
                </div>}
                {(execution.messages.length > 0 || execution.latestResult) && <RenderResponse jsonArr={execution.messages} result={execution.latestResult} pending={execution.isPending}
                    generation={generation} showDialog={showDialog}/>}
                {missingReadback && <p role="status" className="text-sm text-muted-foreground">Current rules do not reflect this change.</p>}
                {submitted && !busy && <div className="flex justify-end"><Button size="sm" variant="outline" onClick={close}>Done</Button></div>}
            </div>}
        </div>
        {error && <p role="alert" className="py-1 text-sm text-destructive">{error}</p>}
        {loading ? <p className="py-2 text-sm text-muted-foreground">Loading rules…</p> : <>
            {issue && <p className="py-1 text-sm text-muted-foreground">{issue}{(policy.inherited || issue.includes("ASSIGNABLE_ROLES")) && <Link className="ml-2 text-primary hover:underline" to={"/settings?focus=" + (policy.inherited ? "DELEGATE_SERVER" : ASSIGNABLE_ROLE_SETTING)}>Open setting</Link>}</p>}
            {!!rules.length && <div className="divide-y divide-border/60">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 px-1 py-1 text-xs font-medium text-muted-foreground"><span>Required role</span><span>Assignable roles</span></div>
                {visible.map(rule => <div key={rule.required} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-start gap-2 px-1 py-1">
                    <div><CopyableRoleChip roleId={rule.required} roleNames={names} duplicateName={duplicateNames.has(names[rule.required])}/></div>
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                        {rule.targets.map(id => <CopyableRoleChip key={id} roleId={id} roleNames={names} duplicateName={duplicateNames.has(names[id])}
                            remove={canRemove ? { label: `${formatDiscordRoleName(id, names)} rule for ${formatDiscordRoleName(rule.required, names)}`,
                                disabledReason: blocked ? "Rule changes unavailable" : ruleChangeIssue("remove", rules, rule.required, [id], names),
                                onSelect: () => open("remove", rule.required, id) } : undefined}/>)}
                        {!rule.targets.length && <span className="text-xs text-muted-foreground">None</span>}
                        {canAdd && <Button size="iconSm" variant="ghost" aria-label={`Add assignable roles for ${formatDiscordRoleName(rule.required, names)}`} title="Add assignable roles" disabled={blocked} onClick={() => open("add", rule.required)}><Plus size={14}/></Button>}
                    </div>
                </div>)}
            </div>}
            {!rules.length && !issue && <p className="py-2 text-sm text-muted-foreground">No self-role rules configured.</p>}
            {rules.length > 0 && !visible.length && <p className="py-2 text-sm text-muted-foreground">No matching roles.</p>}
        </>}
    </section>;
}
