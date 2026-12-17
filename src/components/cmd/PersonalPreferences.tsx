import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useDialog } from "@/components/layout/DialogContext";
import { LIST_ROLE_ALIASES, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { CM } from "@/utils/Command";
import { usePermission } from "@/utils/PermUtil";
import ListComponent from "./ListComponent";
import { exactMemberId } from "@/pages/server/roles/autoroleWorkflow";
import ArgInput from "./ArgInput";
import CommandLauncherButton from "./CommandLauncherButton";
import { accessRoleOptions, decodeMemberRoleStates, memberAccessQuery, roleSnowflake } from "./memberAccessModel";
import { alertActionLabel, alertActions, alertMuteStatus, alertPreferences, listedSelfRoleNames, mappedOptOutRole, observedOptOut, optOutRoleFilter, selfRoleChoices, type AlertPreference } from "./personalPreferenceModel";
import { personalPreferenceReview } from "./personalPreferenceReview";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";

type Review = {
    label: string;
    command: string;
    values: Record<string, string>;
    confirm: string;
    message: string;
    alert?: AlertPreference;
    roleId?: string;
    observed?: boolean;
};
const roleArg = CM.get(["self", "add"]).getArguments().find(arg => arg.name === "addRole")!;
const aliasArgs = { roles_filter: optOutRoleFilter };

export function PersonalPreferencesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { session, scopePending, scopeUnavailable, scopeVersion } = useSession();
    const user = exactMemberId(session?.user);
    const [busy, setBusy] = useState(false);
    useEffect(() => { setBusy(false); }, [scopeVersion, scopePending]);
    if (!user || session?.user_valid === false || scopePending || scopeUnavailable || !open) return null;
    return <Dialog open onOpenChange={next => { if (next || !busy) onOpenChange(next); }}>
        <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,34rem)] max-h-[90dvh] overflow-y-auto gap-2 p-3 [&_button]:pointer-coarse:min-h-9">
            <DialogTitle className="pr-8 text-base">Personal preferences</DialogTitle>
            <Preferences key={scopeVersion} user={user} userName={session?.user_name ?? user} guild={session?.guild}
                guildName={session?.guild_name ?? session?.guild} close={() => onOpenChange(false)} onBusy={setBusy} />
        </DialogContent>
    </Dialog>;
}

function Preferences({ user, userName, guild, guildName, close, onBusy }: {
    user: string; userName: string; guild?: string; guildName?: string; close: () => void; onBusy: (busy: boolean) => void;
}) {
    const generation = useScopeGeneration();
    const { session, refetchSessionFresh } = useSession();
    const privacyOptOut = typeof session?.privacy_opt_out === "boolean" ? session.privacy_opt_out : undefined;
    const [privacyChecking, setPrivacyChecking] = useState(true);
    const refreshPrivacy = useCallback(async () => {
        setPrivacyChecking(true);
        try { await refetchSessionFresh(); }
        finally { setPrivacyChecking(false); }
    }, [refetchSessionFresh]);
    useEffect(() => { void refreshPrivacy(); }, [refreshPrivacy]);
    const { showDialog } = useDialog();
    const [draftRole, setDraftRole] = useState("");
    const [browseAll, setBrowseAll] = useState(false);
    const listStarted = useRef(false);
    const [review, setReview] = useState<Review>();
    const [submitted, setSubmitted] = useState<string>();
    const [localError, setLocalError] = useState("");
    const [checking, setChecking] = useState(false);
    const preflight = useRef(false);
    const issued = useRef<Review | undefined>(undefined);
    const [unconfirmedToggles, setUnconfirmedToggles] = useState<Set<string>>(() => new Set());
    const reviewRef = useRef<HTMLElement>(null);
    const resultRef = useRef<HTMLElement>(null);
    const selectedRole = roleSnowflake(draftRole);
    const ownRole = selectedRole && selectedRole !== guild ? selectedRole : "";
    const aliases = useQuery({ ...bulkQueryOptions(LIST_ROLE_ALIASES.endpoint, aliasArgs, false), enabled: !!guild, refetchOnMount: "always", retry: false });
    const directory = aliases.isError ? undefined : aliases.data?.data;
    const [roleListResult, setRoleListResult] = useState<CommandActionResult>();
    const roleLookup = useCommandExecution({ command: "self list", values: {}, onComplete: setRoleListResult });
    useEffect(() => {
        if (guild && !listStarted.current) {
            listStarted.current = true;
            roleLookup.run();
        }
    }, [guild, roleLookup.run]);
    const listedNames = useMemo(() => listedSelfRoleNames(roleListResult), [roleListResult]);
    const roleDirectory = directory?.discord_role_names;
    const choices = useMemo(() => selfRoleChoices(listedNames ?? [], roleDirectory ?? {}, guild ?? ""), [listedNames, roleDirectory, guild]);
    const allOptions = useMemo(() => accessRoleOptions(roleDirectory ?? {}, guild ?? ""), [roleDirectory, guild]);
    const roleLabel = allOptions.find(option => option.value === ownRole)?.label ?? ownRole;
    const quickRoles = choices.options.length <= 4 && choices.options.every(option => option.label.length <= 32);
    const allRoleMode = browseAll || (!!ownRole && !choices.options.some(option => option.value === ownRole));
    const selectRole = useCallback((_: string, value: string) => { setDraftRole(value); setLocalError(""); }, []);
    const mapped = alertPreferences.map(row => mappedOptOutRole(directory, row));
    const roleIds = [...new Set([...mapped.filter((id): id is string => !!id), ...(ownRole ? [ownRole] : [])])];
    const roleKey = roleIds.join(",");
    const memberArgs = useMemo(() => memberAccessQuery(user, roleKey ? roleKey.split(",") : []), [user, roleKey]);
    const member = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, memberArgs, false), enabled: !!guild && !aliases.isPending,
        select: response => decodeMemberRoleStates(response.data, user, roleIds),
        refetchOnMount: "always", retry: false,
    });
    const selfAdd = usePermission(["self", "add"], { enabled: !!guild && !!ownRole });
    const selfRemove = usePermission(["self", "remove"], { enabled: !!guild && !!ownRole });
    const loading = !!guild && (aliases.isFetching || member.isFetching || aliases.isPending);
    const states = !loading && !member.isError ? member.data : undefined;
    const refresh = () => { if (guild) { void aliases.refetch(); void member.refetch(); roleLookup.run(); } };
    const execution = useCommandExecution({ command: "", values: {}, onComplete: result => {
        onBusy(false);
        const prior = issued.current;
        if (prior?.alert && !prior.alert.explicit && (result.status === "unknown" || result.interruption)) {
            setUnconfirmedToggles(current => new Set([...current, prior.command]));
        }
        if (prior?.command === "role optout") void refreshPrivacy();
        else refresh();
    } });
    const busy = checking || execution.isPending || privacyChecking;
    const valid = generation === getScopeGeneration() && !isScopeTransitioning();
    const locked = !valid || busy || !!review;
    useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
    useEffect(() => { if (review) reviewRef.current?.focus(); }, [review]);
    useEffect(() => { if (submitted) resultRef.current?.focus(); }, [submitted]);
    function begin(next: Review) {
        if (locked) return;
        execution.clear(); setSubmitted(undefined); setLocalError(""); setReview(next);
    }
    function beginAlert(row: AlertPreference, roleId: string | undefined, observed: boolean | undefined, desired: boolean | undefined) {
        const values: Record<string, string> = row.explicit && desired !== undefined ? { optOut: String(desired) } : {};
        const special = personalPreferenceReview(row.command, values);
        begin({ label: row.label, command: row.command, values, alert: row, roleId, observed,
            confirm: special?.confirm ?? alertActionLabel(desired),
            message: special?.message ?? (desired === true
                ? "Mute these alerts in this Discord server."
                : "Remove your mute. You may still need the server’s alert role to receive alerts.") });
    }
    function beginPrivacy(optOut: boolean) {
        const values = { optOut: String(optOut) };
        const info = personalPreferenceReview("role optout", values)!;
        begin({ label: "War room relays & interview logging", command: "role optout", values, confirm: info.confirm, message: info.message });
    }
    function beginRole(add: boolean) {
        if (!ownRole || !states || states.get(ownRole) !== !add || !(add ? selfAdd.permission?.success : selfRemove.permission?.success)) return;
        const name = roleLabel;
        begin({ label: "My Discord role", command: add ? "self add" : "self remove", values: { member: user, addRole: ownRole },
            confirm: add ? "Add role" : "Remove role", message: `${add ? "Add" : "Remove"} ${name} ${add ? "to" : "from"} your Discord account in ${guildName}.`,
            roleId: ownRole, observed: !add });
    }
    async function confirm() {
        if (!review || !valid || busy || preflight.current) return;
        const selected = review;
        preflight.current = true; setChecking(true); onBusy(true);
        try {
            // Explicit desired-state alert commands are safe against a stale
            // membership read. Recheck state for the remaining toggle and self-role changes.
            if (!selected.alert?.explicit && selected.roleId && selected.observed !== undefined) {
                if (selected.alert) {
                    const fresh = await submitEndpoint(LIST_ROLE_ALIASES.endpoint, aliasArgs, generation);
                    if (mappedOptOutRole(fresh.data, selected.alert) !== selected.roleId) throw new Error("The server's alert role changed. Review again.");
                }
                const ids = [selected.roleId];
                const fresh = await submitEndpoint(TABLE.endpoint, memberAccessQuery(user, ids), generation);
                if (decodeMemberRoleStates(fresh.data, user, ids).get(selected.roleId) !== selected.observed)
                    throw new Error("Your role changed. Review the current state again.");
            }
            if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
            issued.current = selected;
            setSubmitted(selected.label); setReview(undefined);
            execution.runRequest({ command: selected.command, values: selected.values });
        } catch (error) {
            setReview(undefined); setLocalError(error instanceof Error ? error.message : "Could not check current roles."); refresh(); onBusy(false);
        } finally {
            preflight.current = false; setChecking(false);
        }
    }
    const roleState = states?.get(ownRole);
    return <div className="space-y-3 min-w-0">
        <section aria-label="Alert preferences">
            <div className="flex items-center justify-between gap-2 mb-1">
                <div className="min-w-0"><h3 className="text-sm font-semibold">Discord alerts</h3><p className="text-xs text-muted-foreground truncate">{guildName ?? "Select a Discord server to change alert roles"}</p></div>
                {guild && <Button size="sm" variant="ghost" disabled={locked || loading} onClick={refresh}><RefreshCw size={13} className={loading ? "animate-spin" : ""}/>Refresh</Button>}
            </div>
            {guild && <div className="divide-y border-y">
                {alertPreferences.map((row, i) => {
                    const observed = observedOptOut(states, mapped[i]);
                    const unconfirmed = !row.explicit && unconfirmedToggles.has(row.command) && observed === undefined;
                    return <div key={row.key} role="group" aria-label={row.label} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1.5">
                        <div className="min-w-0"><div className="text-sm font-medium">{row.label}</div>
                            <div className={observed === true ? "text-xs font-medium text-foreground" : "text-xs text-muted-foreground"}>{loading ? "Checking…" : unconfirmed ? "Check Discord before trying again" : alertMuteStatus(observed)}</div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                            {alertActions(row, observed).map(desired => <Button key={String(desired)} variant="outline" size="sm"
                                disabled={locked || loading || unconfirmed} onClick={() => beginAlert(row, mapped[i], observed, desired)}>
                                {alertActionLabel(desired)}
                            </Button>)}
                        </div>
                    </div>;
                })}
            </div>}
            {guild && <div className="mt-1 flex flex-wrap gap-1">
                <CommandLauncherButton commandPath={["alerts", "beige", "beigealertmode"]} variant="ghost" size="sm" disabled={locked} onClick={close}>Automatic beige mode</CommandLauncherButton>
                <CommandLauncherButton commandPath={["alerts", "beige", "test_auto"]} variant="ghost" size="sm" disabled={locked} onClick={close}>Test beige alerts</CommandLauncherButton>
            </div>}
        </section>
        {guild && <section className="border-t pt-2" aria-label="My Discord roles">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">My Discord roles</h3>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" disabled={locked} onClick={() => {
                        if (allRoleMode && !choices.options.some(option => option.value === ownRole)) setDraftRole("");
                        setBrowseAll(!allRoleMode);
                    }}>{allRoleMode ? "Self-roles" : "Browse all roles"}</Button>
                    <Button variant="ghost" size="iconSm" aria-label="Refresh self-roles" title="Refresh self-roles"
                        disabled={locked || roleLookup.isPending || aliases.isFetching} onClick={refresh}>
                        <RefreshCw size={13} className={roleLookup.isPending ? "animate-spin" : ""}/>
                    </Button>
                </div>
            </div>
            {!allRoleMode && !roleListResult &&
                <p className="text-xs text-muted-foreground py-1" role="status">Finding self-roles…</p>}
            {!allRoleMode && !roleLookup.isPending && roleListResult && listedNames === undefined &&
                <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words" role="status">{roleListResult.message ?? "Could not read self-roles."}</p>}
            {!allRoleMode && !roleLookup.isPending && listedNames?.length === 0 &&
                <p className="text-xs text-muted-foreground py-1" role="status">No self-roles listed.</p>}
            {(allRoleMode || choices.options.length > 0 || !!ownRole) && <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <div className="min-w-36 flex-1" role="group" aria-label="Discord role">
                    {locked ? <span className="text-sm break-all">{roleLabel || "Choose a role"}</span> :
                        !allRoleMode && quickRoles ? <div className="flex flex-wrap gap-1">
                            {choices.options.map(option => <Button key={option.value} variant="filter" size="sm" className="border border-border/60 text-foreground" aria-pressed={ownRole === option.value}
                                disabled={roleLookup.isPending || aliases.isFetching} onClick={() => selectRole("addRole", option.value)}>{option.label}</Button>)}
                        </div> : allRoleMode && !roleDirectory
                            ? <ArgInput argName="addRole" breakdown={roleArg.getTypeBreakdown()} initialValue={draftRole}
                                setOutputValue={selectRole} displayMode="focus-pane"/>
                            : <ListComponent argName="addRole" options={allRoleMode ? allOptions : choices.options} isMulti={false}
                                initialValue={draftRole} setOutputValue={selectRole}/>}
                </div>
                {ownRole && roleState !== undefined && <Button variant="outline" size="sm"
                    disabled={locked || loading || (!allRoleMode && roleLookup.isPending) || !(roleState ? selfRemove.permission?.success : selfAdd.permission?.success) || (roleState ? selfRemove.isFetching : selfAdd.isFetching)}
                    onClick={() => beginRole(!roleState)}>{roleState ? "Remove" : "Add"}</Button>}
            </div>}
            {ownRole && <p className="text-xs text-muted-foreground mt-1">{loading ? "Checking role…" : roleState === undefined ? "Role membership unavailable" : roleState ? "You have this role" : "You don’t have this role"}
                {roleState === true && !selfRemove.isFetching && !selfRemove.permission?.success ? ` · ${selfRemove.error ?? "Removal permission unavailable"}` : roleState === false && !selfAdd.isFetching && !selfAdd.permission?.success ? ` · ${selfAdd.error ?? "Assignment permission unavailable"}` : ""}</p>}
            {!roleLookup.isPending && choices.unresolved.length > 0 &&
                <p className="text-xs text-muted-foreground break-words max-h-24 overflow-y-auto mt-1">
                    Cannot identify by name: {choices.unresolved.join(", ")}. Choose by ID if known.
                </p>}
        </section>}
        <section className="border-t pt-2" aria-label="Privacy">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Privacy · {userName}</h3>
                <Button size="sm" variant="ghost" disabled={locked} onClick={() => void refreshPrivacy()}><RefreshCw size={13} className={privacyChecking ? "animate-spin" : ""}/>Refresh</Button>
            </div>
            <p className="text-xs text-muted-foreground">War room relays and interview logging · all servers</p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5">
                <span role="status" className="text-sm font-medium">{privacyChecking || (execution.isPending && issued.current?.command === "role optout") ? "Checking…" : privacyOptOut === true ? "Logging blocked" : privacyOptOut === false ? "Logging allowed" : "Status unknown"}</span>
                <div className="flex flex-wrap gap-1">
                    {privacyOptOut !== true && <Button size="sm" variant="outline" disabled={locked} onClick={() => beginPrivacy(true)}>Opt out & delete records</Button>}
                    {privacyOptOut !== false && <Button size="sm" variant="outline" disabled={locked} onClick={() => beginPrivacy(false)}>Resume logging</Button>}
                </div>
            </div>
        </section>
        {review && <section className="rounded-md border border-border bg-muted/30 p-2 space-y-1.5" aria-label="Review preference change" ref={reviewRef} tabIndex={-1}>
            <h3 className="text-sm font-semibold">{review.label}</h3>
            <p className="text-sm">{review.message}</p>
            <div className="flex flex-wrap justify-end gap-1">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReview(undefined)}>Cancel</Button>
                <Button size="sm" variant={review.command === "role optout" && review.values.optOut === "true" ? "destructive" : "default"} disabled={busy} onClick={() => void confirm()}>{review.confirm}</Button>
            </div>
        </section>}
        {localError && <p role="alert" className="text-sm text-destructive">{localError}</p>}
        {(execution.isPending || execution.latestResult) && <section className="space-y-1 border-t pt-2" aria-label="Preference result" ref={resultRef} tabIndex={-1}>
            <h3 className="text-sm font-semibold">{submitted}</h3>
            <RenderResponse key={execution.runId} jsonArr={execution.messages} result={execution.latestResult} pending={execution.isPending}
                generation={execution.generation} commandsDisabled showDialog={showDialog}/>
            {submitted === "My Discord role" && <p className="text-xs text-muted-foreground">Role changes may be queued. Refresh to check membership.</p>}
        </section>}
    </div>;
}
