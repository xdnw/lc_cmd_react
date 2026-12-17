import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, RefreshCw, Shield } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TABLE, LIST_ROLE_ALIASES } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import { CM } from "@/utils/Command";
import ArgInput from "./ArgInput";
import ListComponent from "./ListComponent";
import { CopyableRoleChip } from "@/pages/server/roles/RoleIdentityChip";
import { useCommandExecution } from "./useCommandExecution";
import { MemberRoleReceipt, memberRoleResult, roleResultTone } from "./MemberRoleReceipt";
import { AutoroleMemberPicker } from "@/pages/server/roles/AutoroleActivity";
import { exactMemberId, hasPlan, useAutoroleWorkflow } from "@/pages/server/roles/autoroleWorkflow";
import { ReviewResult } from "@/pages/server/roles/AutoroleResult";
import { formatDiscordRoleName } from "@/pages/server/roles/rolesDomain";
import { accessRoleIdentities, accessRoleOptions, decodeAccessMember, decodeAccessNation, memberAccessQuery, memberMatchesNation, manualMaskValues, nationAccessQuery, roleSnowflake, type AccessNation } from "./memberAccessModel";

const maskRole = CM.get(["role", "mask"]).getArguments().find(arg => arg.name === "role");
const discordUserLink = (id: string) => `https://discord.com/users/${id}`;

export function MemberAccessButton({ nation, disabled }: { nation?: { id: number; name: string }; disabled?: boolean }) {
    const { session, scopePending, scopeUnavailable, scopeVersion } = useSession();
    const [opened, setOpened] = useState<string>();
    const [busy, setBusy] = useState(false);
    const scope = `${scopeVersion}:${session?.guild}:${nation?.id ?? "user"}`;
    if (!session?.guild || scopePending || scopeUnavailable) return null;
    const open = opened === scope && !disabled;
    return <Dialog open={open} onOpenChange={next => { if (next || !busy) setOpened(next ? scope : undefined); }}>
        <DialogTrigger asChild><Button size="sm" variant="outline" disabled={disabled}>
            <Shield aria-hidden="true" size={14}/>{nation ? "Discord access" : "Find Discord user"}
        </Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,42rem)] gap-2 p-3 [&_button]:pointer-coarse:min-h-9">
            <DialogTitle className="pr-8">{nation ? <><a href={`https://politicsandwar.com/nation/id=${nation.id}`} target="_blank" rel="noreferrer" className="hover:underline">{nation.name}</a> · Discord access</> : "Discord access"}</DialogTitle>
            <MemberAccessPanel key={scope} nation={nation} guild={session.guild} guildName={session.guild_name ?? session.guild} onBusy={setBusy}/>
        </DialogContent>}
    </Dialog>;
}

export function MemberAccessPanel({ nation, guild, guildName, onBusy }: { nation?: { id: number; name: string }; guild: string; guildName: string; onBusy?: (busy: boolean) => void }) {
    const maskPermission = usePermission(["role", "mask"]);
    const autoPermission = usePermission(["role", "autoassign"]);
    const canMask = !!maskPermission.permission?.success;
    const canAuto = !!autoPermission.permission?.success;
    const allowed = canMask || canAuto;
    const [draft, setDraft] = useState("");
    const [selected, setSelected] = useState("");
    const [detailBusy, setDetailBusy] = useState(false);
    const id = exactMemberId(draft);
    const nationQuery = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, nationAccessQuery(nation?.id ?? 0), false),
        enabled: allowed && !!nation,
        select: response => decodeAccessNation(response.data, nation!.id),
        refetchOnMount: "always",
    });
    const mapping = nationQuery.data;
    const member = selected || (nation && !nationQuery.isError ? mapping?.userId ?? "" : "");
    // Keep the inspected identity (and command result) visible through readback.
    // A changed registration requires choosing the new linked user explicitly.
    useEffect(() => {
        if (nation && !selected && !nationQuery.isError && mapping?.userId) setSelected(mapping.userId);
    }, [nation, selected, mapping?.userId, nationQuery.isError]);
    useEffect(() => { onBusy?.(detailBusy); return () => onBusy?.(false); }, [detailBusy, onBusy]);
    const [copied, setCopied] = useState(false);
    const refreshNation = () => { if (nation) void nationQuery.refetch(); };
    return <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{guildName}</span>
            {nation && allowed && !member && <Button size="iconSm" variant="ghost" title="Refresh registration" aria-label="Refresh registration" onClick={refreshNation} disabled={detailBusy || nationQuery.isFetching}><RefreshCw size={13}/></Button>}
        </div>
        {!allowed ? <p role="status" className="text-sm text-muted-foreground">{maskPermission.isFetching || autoPermission.isFetching ? "Checking access…" : "Requires role management or internal affairs permission."}</p> : <>
            {!nation && <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-40 flex-1">{detailBusy ? <span className="text-sm text-muted-foreground">Member operation in progress…</span> : <AutoroleMemberPicker member={draft} onChange={setDraft}/>}</div>
                <Button size="sm" onClick={() => setSelected(id)} disabled={detailBusy || !id || id === selected}>Inspect member</Button>
            </div>}
            {nation && nationQuery.isError && <p role="alert" className="text-sm text-destructive">{nationQuery.error?.message ?? "Registration could not be checked."}</p>}
            {nation && nationQuery.isPending && <p role="status" className="text-sm">Checking registration…</p>}
            {mapping && !nationQuery.isError && !mapping.userId && <div className="space-y-2 border-t pt-2">
                <p className="text-sm font-medium text-amber-700 dark:text-amber-300">Nation isn't registered with Locutus</p>
                <p className="text-sm">Ask the player to register their own nation in Discord.</p>
                <div className="flex flex-wrap items-center gap-2">
                    <code className="text-xs">/register nation:{mapping.id}</code>
                    <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(`/register nation:${mapping.id}`); setCopied(true); } catch { setCopied(false); } }}><Copy size={13}/>{copied ? "Copied" : "Copy instructions"}</Button>
                </div>
            </div>}
            {nation && mapping?.userId && mapping.userId !== member && !nationQuery.isError && <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>Registration now points to another Discord user.</span>
                <Button size="sm" variant="outline" disabled={detailBusy} onClick={() => setSelected(mapping.userId!)}>Inspect linked user</Button>
            </div>}
            {member && <MemberAccessDetail key={member} id={member} nation={mapping} guild={guild}
                canMask={canMask} canAuto={canAuto} onBusy={setDetailBusy} nationChecking={!!nation && nationQuery.isFetching} nationRefreshing={!!nation && (nationQuery.isFetching || nationQuery.isError || !mapping)} onRefreshNation={refreshNation}/>}
        </>}
    </div>;
}

function MemberAccessDetail({ id, nation, guild, canMask, canAuto, nationChecking, nationRefreshing, onRefreshNation, onBusy }: {
    id: string; nation?: AccessNation; guild: string; canMask: boolean; canAuto: boolean;
    nationChecking: boolean; nationRefreshing: boolean; onRefreshNation: () => void; onBusy: (busy: boolean) => void;
}) {
    const generation = useScopeGeneration();
    const [role, setRole] = useState("");
    const roleId = roleSnowflake(role);
    const selectedRole = roleId && roleId !== guild ? roleId : undefined;
    const [add, setAdd] = useState(true);
    const [review, setReview] = useState<{ id: string; nationId: number | null; role: string; add: boolean; mask: boolean }>();
    const [preflight, setPreflight] = useState(false);
    const inFlight = useRef(false);
    const [localError, setLocalError] = useState("");
    const [submitted, setSubmitted] = useState(false);
    const [copy, setCopy] = useState(false);
    const [copiedId, setCopiedId] = useState(false);
    const tableArgs = useMemo(() => memberAccessQuery(id, selectedRole), [id, selectedRole]);
    const memberQuery = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, memberAccessQuery(id), false),
        enabled: !selectedRole,
        select: response => decodeAccessMember(response.data, id),
        refetchOnMount: "always",
    });
    const roleQuery = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, tableArgs, false),
        enabled: !!selectedRole,
        select: response => decodeAccessMember(response.data, id, selectedRole),
        refetchOnMount: "always",
    });
    const directory = useQuery({ ...bulkQueryOptions(LIST_ROLE_ALIASES.endpoint, {}), enabled: canMask || canAuto, refetchOnMount: "always" });
    const roleNames = !directory.isError ? directory.data?.data?.discord_role_names ?? {} : {};
    const roleOptions = useMemo(() => accessRoleOptions(roleNames, guild), [roleNames, guild]);
    // The role projection already includes the member identity and name list.
    // Keep the base identity visible while a new role is checked, but never use
    // it as evidence of the selected role's membership.
    const activeQuery = selectedRole ? roleQuery : memberQuery;
    const member = (selectedRole ? roleQuery.data : undefined) ?? memberQuery.data;
    const matches = !!member && memberMatchesNation(member, nation) && (!!selectedRole || !memberQuery.isError);
    const inServer = !!member?.effectiveName;
    const linked = !!member?.nationId;
    const useMask = canMask;
    const selfAdd = usePermission(["self", "add"], { enabled: inServer && !useMask });
    const selfRemove = usePermission(["self", "remove"], { enabled: inServer && !useMask });
    const refreshMember = () => { void activeQuery.refetch(); void directory.refetch(); onRefreshNation(); };
    const auto = useAutoroleWorkflow(canAuto && inServer && !!matches && !activeQuery.isError, false, refreshMember);
    const autoReview = auto.single?.target === id ? auto.single : undefined;
    const execution = useCommandExecution({ command: "role mask", values: {}, onComplete: () => { inFlight.current = false; refreshMember(); } });
    const busy = preflight || execution.isPending || !!auto.pending;
    useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
    const valid = generation === getScopeGeneration() && !isScopeTransitioning();
    const canEdit = inServer && matches && !activeQuery.isError && (useMask || !!(add ? selfAdd.permission?.success : selfRemove.permission?.success));
    const selectedOption = roleOptions.find(option => option.value === selectedRole);
    const roleName = selectedRole ? selectedOption?.label ?? formatDiscordRoleName(selectedRole, roleNames) : "";
    const current = !roleQuery.isError && roleQuery.data?.nationId === member?.nationId && roleQuery.data?.effectiveName ? roleQuery.data.hasRole : undefined;
    const checking = activeQuery.isFetching;
    const canReview = valid && !busy && !submitted && !nationRefreshing && !checking && canEdit && !!selectedRole && (!review || review.mask === useMask) &&
        typeof current === "boolean" && current !== add;
    const clearDraft = () => { setReview(undefined); setSubmitted(false); setLocalError(""); execution.clear(); };
    const changeRole = (_: string, value: string) => { setRole(value); clearDraft(); };
    const changeOperation = (value: boolean) => { setAdd(value); clearDraft(); };
    async function apply() {
        if (!canReview || !member || !selectedRole || !review || review.id !== id || review.nationId !== member.nationId ||
            review.role !== selectedRole || review.add !== add || review.mask !== useMask || inFlight.current) return;
        inFlight.current = true;
        setPreflight(true);
        setLocalError("");
        try {
            // Direct fresh reads: a reviewed user/role pair must still be the same one.
            const fresh = decodeAccessMember((await submitEndpoint(TABLE.endpoint, tableArgs, generation)).data, id, selectedRole);
            const freshNationId = nation?.id ?? fresh.nationId;
            const freshNation = freshNationId ? decodeAccessNation((await submitEndpoint(TABLE.endpoint, nationAccessQuery(freshNationId), generation)).data, freshNationId) : undefined;
            if (!fresh.effectiveName || fresh.nationId !== review.nationId || !memberMatchesNation(fresh, freshNation) ||
                fresh.hasRole !== current || generation !== getScopeGeneration() || isScopeTransitioning()) {
                setReview(undefined); setLocalError("Membership or role changed. Review the current state again."); refreshMember(); return;
            }
            const mask = review.mask ? manualMaskValues(fresh, selectedRole, add) : undefined;
            if (review.mask && !mask) throw new Error("Cannot bind this Discord member.");
            setReview(undefined);
            setSubmitted(true);
            auto.clearMember();
            execution.runRequest(mask ? { command: "role mask", values: mask } :
                { command: add ? "self add" : "self remove", values: { member: id, addRole: selectedRole } });
        } catch (error) {
            setReview(undefined);
            setLocalError(error instanceof Error ? error.message : "Could not recheck the member.");
        } finally {
            setPreflight(false);
            // If the command did not start, allow another deliberate review.
            // The command hook itself also fences duplicate submissions.
            inFlight.current = false;
        }
    }
    if (!member) return <div className="border-t pt-2 text-sm">
        {activeQuery.isError ? <div role="alert" className="flex items-center gap-2"><span>{activeQuery.error?.message ?? "Member lookup unavailable."}</span><Button size="sm" variant="outline" onClick={refreshMember}>Retry</Button>
            {selectedRole && <Button size="sm" variant="ghost" onClick={() => { setRole(""); clearDraft(); }}>Clear role</Button>}</div> : <p role="status">Looking up Discord member…</p>}
    </div>;
    const resultStatus = execution.isPending ? "Submitting…" : checking || nationChecking ? "Checking…" : memberRoleResult(execution.latestResult, matches && inServer && !nationRefreshing ? current : undefined, add, member.name, true, undefined, !useMask);
    const registration = linked ? <a href={`https://politicsandwar.com/nation/id=${member.nationId}`} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{member.nationName}<ExternalLink size={12} className="ml-1 inline"/></a> :
        <span className="font-medium text-amber-700 dark:text-amber-300">Not registered</span>;
    return <section className="min-w-0 space-y-2 border-t pt-2" aria-label="Member access">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <a href={discordUserLink(id)} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">{member.effectiveName ?? member.name}<ExternalLink size={12} className="ml-1 inline"/></a>
                {member.name !== member.effectiveName && <span className="text-xs text-muted-foreground">@{member.name}</span>}
                {(!nation || !linked || !matches) && <><span className="text-muted-foreground text-xs">·</span>{registration}</>}
            </div>
            <div className="flex shrink-0 items-center">
                <Button size="iconSm" variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(id); setCopiedId(true); } catch { setCopiedId(false); } }} aria-label="Copy Discord user ID" title={copiedId ? "Copied" : `Copy Discord user ID · ${id}`}>{copiedId ? <Check size={13}/> : <Copy size={13}/>}</Button>
                {inServer && !linked && <Button size="sm" variant="ghost" aria-label="Copy registration message" title="Copy registration message" onClick={async () => { try { await navigator.clipboard.writeText(`<@${id}> Please run /register with your own nation.`); setCopy(true); } catch { setCopy(false); } }}>{copy ? "Copied" : "Copy /register"}</Button>}
                <Button size="iconSm" variant="ghost" title="Refresh member" aria-label="Refresh member" onClick={refreshMember} disabled={busy || checking}><RefreshCw size={13}/></Button>
            </div>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 text-sm">
            <dt className="text-xs text-muted-foreground">Roles</dt><dd className="flex flex-wrap items-center gap-1">{!inServer ? <span className="text-amber-700 dark:text-amber-300">Not in this server</span> : member.roles.length ? accessRoleIdentities(member.roles, roleNames, guild).map(({name, id}) => id ? <CopyableRoleChip key={name} roleId={id} roleNames={roleNames} className="px-1.5 py-0.5"/> : <span key={name} className="rounded border border-border/60 bg-muted/20 px-1.5 py-0.5 text-xs">@{name}</span>) : <span className="text-muted-foreground">None</span>}</dd>
        </dl>
        {!matches && <p role="alert" className="text-sm text-destructive">{memberQuery.isError ? "Member data could not be refreshed. Refresh before changing access." : "The Discord user is no longer linked to the selected nation. Refresh registration before changing access."}</p>}
        
        {(submitted || (inServer && matches && (useMask || selfAdd.permission?.success || selfRemove.permission?.success))) && <div className="space-y-1.5 border-t pt-2">
            <h3 className="text-sm font-semibold">{useMask ? "Change Discord role" : "Change assignable role"}</h3>
            {!submitted && !review && <div className="flex flex-wrap items-center gap-1.5">
                <select aria-label="Role operation" className="h-7 rounded-md border bg-background px-1.5 text-sm pointer-coarse:h-9" disabled={busy} value={add ? "add" : "remove"} onChange={e => changeOperation(e.target.value === "add")}><option value="add">Add</option><option value="remove">Remove</option></select>
                <div role="group" aria-label="Discord role" className="min-w-36 flex-1">{!busy ? roleOptions.length ? <ListComponent argName="role" options={roleOptions} isMulti={false} initialValue={role} setOutputValue={changeRole}/> : maskRole ? <ArgInput argName="role" breakdown={maskRole.getTypeBreakdown()} initialValue={role} setOutputValue={changeRole} displayMode="focus-pane"/> : null : <span className="text-sm break-all">{roleName}</span>}</div>
                {selectedRole && (checking || typeof current === "boolean") && <span className="text-xs text-muted-foreground" role="status" title={roleName}>{checking ? "Checking…" : current ? "Present" : "Absent"}</span>}
                {!review && <Button size="sm" disabled={!canReview} onClick={() => setReview({ id, nationId: member.nationId, role: selectedRole!, add, mask: useMask })}>Review</Button>}
            </div>}
            {selectedRole && roleQuery.isError && <p role="alert" className="text-xs text-destructive">Role membership unavailable. <Button size="sm" variant="ghost" onClick={() => void roleQuery.refetch()}>Retry</Button></p>}
            {!useMask && <p className="text-xs text-muted-foreground">Server assignable-role rules apply.</p>}
            {review && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{review.add ? "Add" : "Remove"} <strong>{roleName}</strong> {review.add ? "to" : "from"} {member.effectiveName}</span>
                <div className="flex gap-1"><Button size="sm" variant="ghost" disabled={busy} onClick={() => setReview(undefined)}>Cancel</Button><Button size="sm" disabled={!canReview} onClick={() => void apply()}>{review.add ? "Confirm add" : "Confirm remove"}</Button></div>
            </div>}
            {localError && <p role="alert" className="text-sm text-destructive">{localError}</p>}
            {submitted && <div className="space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium" title={selectedRole}>{resultStatus !== "Added" && resultStatus !== "Removed" && <>{add ? "Add" : "Remove"} </>}{roleName}</span>
                    <span role="status" className={roleResultTone(resultStatus)}>{resultStatus}</span>
                </div>
                <MemberRoleReceipt execution={execution}/>
                {!execution.isPending && <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" disabled={checking || nationChecking} onClick={refreshMember}>Check role again</Button>
                    <Button size="sm" variant="ghost" onClick={clearDraft} disabled={checking || nationChecking}>New change</Button></div>}
            </div>}
        </div>}
        {inServer && matches && canAuto && <div className="space-y-2 border-t pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Automatic roles</h3>
                <Button size="sm" variant="outline" disabled={busy || !!review || nationRefreshing || checking || activeQuery.isError} onClick={() => void auto.run("member", id)}>{autoReview ? "Check again" : "Preview changes"}</Button>
            </div>
            {autoReview?.error && <p role="alert" className="text-sm text-destructive">{autoReview.uncertain ? "Application not confirmed. Check again before retrying. " : ""}{autoReview.error}</p>}
            {(autoReview?.applied || autoReview?.preview) && <ReviewResult result={(autoReview.preview ?? autoReview.applied)!} applied={!autoReview.preview} inspectedMember={{ id, registered: linked }} names={{ roleNames, nationNames: member.nationId && member.nationName ? { [String(member.nationId)]: member.nationName } : {}, allianceNames: {} }} inspection={{}} onInspect={() => {}}/>}
            {autoReview?.preview && linked && hasPlan(autoReview.preview) && <Button size="sm" disabled={busy || !!review || nationRefreshing || checking || activeQuery.isError || (submitted && current !== add)} onClick={() => void auto.run("member", id, true)}>Apply current rules</Button>}
        </div>}
    </section>;
}

export { SelectedMemberAccessButton } from "./SelectedMemberAccess";
