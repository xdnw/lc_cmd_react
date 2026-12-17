import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/components/api/SessionContext";
import ArgInput from "@/components/cmd/ArgInput";
import CommandActionButton from "@/components/cmd/CommandActionButton";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { AnchoredInspection } from "@/components/ui/anchored-inspection";
import { Check, ChevronRight, Copy, Info, Plus } from "lucide-react";
import { LIST_ROLE_ALIASES, REMOVE_ROLE_ALIAS } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { CM } from "@/utils/Command";
import { AutoroleMemberPicker } from "./AutoroleActivity";
import { exactMemberId } from "./autoroleWorkflow";
import { usePermission } from "@/utils/PermUtil";
import {
    buildRoleAliasEntries, formatAliasScopeLabel, formatAllianceLabel, formatDiscordRoleName,
    getRoleMention, getAvailableAliasScopes, canReplaceAliasMapping,
    type RoleAliasEntry, type RoleAliasMapping,
} from "./rolesDomain";

const roleArgument = CM.get(["role", "setalias"]).getArguments().find(arg => arg.name === "discordRole");

export type AliasDialogTarget = { entry: RoleAliasEntry; mapping?: RoleAliasMapping };

function scopeName(scope: number | null, allianceNames: Record<string, string>) {
    return scope == null ? "Global" : formatAllianceLabel(scope, allianceNames);
}

export function RoleAliasRow({ entry, allianceNames, registeredAlliances, canEdit, onOpenAliasDialog }: {
    entry: RoleAliasEntry;
    allianceNames: Record<string, string>;
    registeredAlliances: readonly number[];
    canEdit: boolean;
    onOpenAliasDialog: (target: AliasDialogTarget) => void;
}) {
    const editable = canEdit && entry.isKnownRole;
    const canAdd = editable && getAvailableAliasScopes(entry, registeredAlliances).length > 0;
    return (
        <div className={`grid gap-x-3 gap-y-0.5 px-1 py-0.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-start ${entry.mappingCount === 0 ? "grid-cols-[minmax(0,1fr)_auto] items-center" : ""}`}>
            <div className="flex min-w-0 items-center gap-1">
                <span className="min-w-0 break-words text-sm font-medium">{entry.roleName}</span>
                {entry.roleDescription && <AnchoredInspection subjectKey={entry.ordinal} label={entry.roleName + " help"}
                    trigger={<Button type="button" size="iconSm" variant="ghost" className="shrink-0 text-muted-foreground" aria-label={entry.roleName + " help"} title={entry.roleName + " help"}><Info size={13}/></Button>}>
                    <div className="max-w-xs"><strong>{entry.roleName}</strong><p className="mt-1 text-muted-foreground">{entry.roleDescription}</p></div>
                </AnchoredInspection>}
                {canAdd && entry.mappingCount > 0 && <Button type="button" size="sm" variant="ghost" className="ml-auto shrink-0 text-primary" onClick={() => onOpenAliasDialog({ entry })}><Plus size={13}/> Add scope</Button>}
            </div>
            <div className="min-w-0">
                {entry.mappings.map(mapping => (
                    <div key={mapping.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] items-center gap-2">
                        <span className="min-w-0 break-words text-xs text-muted-foreground">{formatAliasScopeLabel(mapping, allianceNames)}</span>
                        <button type="button"
                            className="group flex min-h-6 min-w-0 items-center gap-1.5 rounded px-1 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-9"
                            aria-label={`${editable ? "Edit" : "Inspect"} ${entry.roleName} · ${formatAliasScopeLabel(mapping, allianceNames)} · ${mapping.discordRoleName ?? mapping.roleId}`}
                            title={`${mapping.discordRoleName ?? "Missing Discord role"} · ${mapping.roleId}`}
                            onClick={() => onOpenAliasDialog({ entry, mapping })}>
                            <span className={`min-w-0 flex-1 break-words ${mapping.discordRoleName == null ? "text-destructive" : "text-primary"}`}>
                                {mapping.discordRoleName == null ? <><span className="font-medium">Missing role</span><span className="ml-1 text-xs break-all">#{mapping.roleId}</span></> :
                                    formatDiscordRoleName(mapping.roleId, { [mapping.roleId]: mapping.discordRoleName })}
                            </span>
                            <ChevronRight size={13} className="shrink-0 text-muted-foreground" />
                        </button>
                    </div>
                ))}
                {!entry.mappingCount && (
                    <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
                        <span aria-hidden="true" className="hidden text-xs text-muted-foreground sm:inline">—</span>
                        {canAdd ? <Button type="button" size="sm" variant="ghost" className="justify-self-start text-primary" onClick={() => onOpenAliasDialog({ entry })}>
                            <Plus size={13}/> Map role
                        </Button> : <span className="text-xs text-muted-foreground">Unmapped</span>}
                    </div>
                )}
            </div>
        </div>
    );
}

/** The ordinary operation never makes alias or an existing mapping's scope editable. */
export function RoleAliasEditor({ target, allianceNames, generation, onPreviewMember, initialMember = "" }: {
    target: AliasDialogTarget;
    allianceNames: Record<string, string>;
    generation: number;
    onPreviewMember?: (member: string, context: string) => void;
    initialMember?: string;
}) {
    const { entry, mapping } = target;
    const { session } = useSession();
    const { hideDialog } = useDialog();
    const currentGeneration = useScopeGeneration();
    const scopeValid = currentGeneration === generation && !isScopeTransitioning();
    const permission = usePermission(["role", "setalias"], { showDialogOnError: false, enabled: scopeValid });
    const query = useQuery({
        ...bulkQueryOptions(LIST_ROLE_ALIASES.endpoint, {}),
        enabled: scopeValid,
        refetchOnMount: "always",
    });
    const directory = query.data?.data;
    const liveEntry = useMemo(() => buildRoleAliasEntries(directory).find(row => row.ordinal === entry.ordinal), [directory, entry.ordinal]);
    const allianceIds = session?.guild_alliances ?? [];
    const allowedNew = getAvailableAliasScopes(entry, allianceIds);
    const [scope, setScope] = useState<string>(() => mapping ? String(mapping.allianceId ?? 0) : allowedNew.length === 1 ? String(allowedNew[0] ?? 0) : "");
    const selectedScope = scope === "" ? undefined : scope === "0" ? null : Number(scope);
    const [role, setRole] = useState("");
    const [remove, setRemove] = useState(false);
    const [pending, setPending] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const [copied, setCopied] = useState(false);
    const [choosingMember, setChoosingMember] = useState(false);
    const [previewMember, setPreviewMember] = useState(initialMember);
    const removalInFlight = useRef(false);
    const [removalResult, setRemovalResult] = useState<{ message: string; error: boolean }>();

    const currentMapping = selectedScope !== undefined ? liveEntry?.mappings.find(item => item.allianceId === selectedScope) : undefined;
    const reviewedMappingMatches = mapping ? currentMapping?.key === mapping.key : currentMapping == null;
    const canEdit = scopeValid && !!permission.permission?.success && entry.isKnownRole && !!directory && !query.error && !query.isFetching;
    const canReplace = selectedScope !== undefined && !!liveEntry && canReplaceAliasMapping(liveEntry, selectedScope, allianceIds);
    const newScopeAvailable = mapping != null || (selectedScope !== undefined && allowedNew.includes(selectedScope) && !!liveEntry && getAvailableAliasScopes(liveEntry, allianceIds).includes(selectedScope));
    // Option binding emits exact Discord snowflake strings, not case-insensitive names.
    const roleId = role.trim().replace(/^<@&(\d+)>$/, "$1");
    const roleExists = /^\d+$/.test(roleId) && Object.prototype.hasOwnProperty.call(directory?.discord_role_names ?? {}, roleId);
    const canSave = canEdit && !submitted && !pending && reviewedMappingMatches && canReplace && newScopeAvailable && roleExists && roleId !== mapping?.roleId;
    const canRemove = canEdit && !submitted && !pending && reviewedMappingMatches && mapping != null;
    const scopeLabel = selectedScope === undefined ? "" : scopeName(selectedScope, allianceNames);
    const args = {
        locutusRole: entry.roleName,
        ...(selectedScope != null ? { alliance: String(selectedScope) } : {}),
        discordRole: roleId,
    };
    const readback = () => {
        setSubmitted(true); // do not automatically repeat an output/error with possible effects
        void query.refetch();
    };
    const confirmRemoval = async () => {
        if (!canRemove || !mapping || removalInFlight.current || generation !== getScopeGeneration() || isScopeTransitioning()) return;
        removalInFlight.current = true;
        setPending(true);
        try {
            const result = await submitEndpoint(REMOVE_ROLE_ALIAS.endpoint, {
                locutusRole: entry.roleName,
                scope: String(mapping.allianceId ?? 0),
                expectedRoleId: mapping.roleId,
            }, generation);
            if (generation === getScopeGeneration() && !isScopeTransitioning()) {
                setRemovalResult(result.data?.success === true
                    ? { message: result.data.message ?? "Role alias mapping removed.", error: false }
                    : { message: "Removal not confirmed.", error: true });
            }
        } catch (error) {
            if (generation === getScopeGeneration() && !isScopeTransitioning()) {
                setRemovalResult({ message: error instanceof Error ? error.message : "Removal not confirmed.", error: true });
            }
        } finally {
            removalInFlight.current = false;
            if (generation === getScopeGeneration() && !isScopeTransitioning()) {
                setPending(false);
                readback(); // success, rejection and uncertain transport all require fresh mapping state
            }
        }
    };
    const previewAvailable = onPreviewMember && !pending && !remove && !query.isFetching && !query.error && currentMapping && currentMapping.discordRoleName &&
        (submitted ? currentMapping.roleId === roleId : reviewedMappingMatches);
    const actualLabel = !directory ? "Unavailable" : currentMapping ? formatDiscordRoleName(currentMapping.roleId, directory.discord_role_names) : "Unmapped";

    if (!scopeValid) return <p className="text-sm text-muted-foreground">Server changed. Reopen this mapping.</p>;

    return (
        <div className="grid gap-2 text-sm">
            {entry.roleDescription && <p className="text-muted-foreground">{entry.roleDescription}</p>}
            {mapping || !permission.permission?.success || allowedNew.length === 1 ? (
                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 items-baseline">
                    <span className="text-muted-foreground">Alliance scope</span><span>{scopeLabel || "Global"}</span>
                    {mapping && !submitted && <><span className="text-muted-foreground">Discord role</span>
                    <div className="flex min-w-0 items-center gap-2">
                        <span className="break-words font-medium">{actualLabel}</span>
                        {currentMapping && <Button type="button" size="iconSm" variant="ghost" aria-label={copied ? "Copied role mention" : "Copy role mention"} title="Copy role mention"
                            onClick={() => void navigator.clipboard?.writeText(getRoleMention(currentMapping.roleId)).then(() => setCopied(true)).catch(() => setCopied(false))}>
                            {copied ? <Check size={14}/> : <Copy size={14}/> }
                        </Button>}
                    </div></>}
                </div>
            ) : (
                <label className="grid gap-1">
                    <span className="font-medium">Alliance scope</span>
                    <Select aria-label="Scope" className="w-full" value={scope}
                        disabled={pending || submitted} onChange={event => setScope(event.target.value)}>
                        <option value="" disabled>Choose scope</option>
                        {allowedNew.map(id => <option key={id ?? 0} value={id ?? 0}>{scopeName(id, allianceNames)}</option>)}
                    </Select>
                </label>
            )}
            {query.error && <p role="alert" className="text-destructive">Could not read role aliases. <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Refresh</Button></p>}
            {!query.error && submitted && query.isFetching && <p role="status" className="text-muted-foreground">Refreshing mappings…</p>}
            {(submitted || permission.permission?.success) && entry.isKnownRole && (
                <>
                    {!submitted && (remove ? (
                        <div className="border-l-2 border-destructive/50 pl-2">
                            <p>Remove {actualLabel} from {entry.roleName} · {scopeLabel}?</p>
                        </div>
                    ) : (
                        <>
                            {canReplace && roleArgument && <div className="grid gap-1">
                                <span className="font-medium">{mapping ? "Replace with" : "Discord role"}</span>
                                {pending ? (
                                    <span className="min-w-0 break-words">{formatDiscordRoleName(roleId, directory?.discord_role_names)}</span>
                                ) : (
                                    <ArgInput argName="discordRole" breakdown={roleArgument.getTypeBreakdown()} initialValue={role}
                                        setOutputValue={(_, value) => { if (!pending && !submitted) setRole(value); }} />
                                )}
                            </div>}
                            {!canReplace && selectedScope !== undefined && <p className="text-muted-foreground">This alliance scope cannot be set in the current server.</p>}
                        </>
                    ))}
                    {!submitted && !pending && !query.isFetching && !reviewedMappingMatches &&
                        <p role="alert" className="text-destructive">The mapping changed. Reopen it before editing.</p>}
                    <div className={submitted ? "hidden" : "flex flex-wrap items-center justify-between gap-2"}>
                        {mapping && !remove ? <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={!canRemove} onClick={() => setRemove(true)}>Remove…</Button> : <span/>}
                        <div className="flex items-center gap-2">
                            {remove && <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setRemove(false)}>Cancel</Button>}
                            {remove ? (
                                <Button type="button" variant="destructive" size="sm" disabled={!canRemove} onClick={() => void confirmRemoval()}>
                                    {pending ? "Removing…" : "Confirm removal"}
                                </Button>
                            ) : (
                                <CommandActionButton command={["role", "setalias"]} args={args}
                                    label={mapping ? "Replace mapping" : "Map role"}
                                    disabled={!canSave}
                                    canSubmit={() => generation === getScopeGeneration() && !isScopeTransitioning() && canSave}
                                    inlineResultTarget={resultTarget} onPendingChange={setPending} onReadback={readback} showResultDialog={false}/>
                            )}
                        </div>
                    </div>
                </>
            )}
            <div ref={setResultTarget} className="empty:hidden"/>
            {removalResult && <p role={removalResult.error ? "alert" : "status"} className={removalResult.error ? "text-destructive" : undefined}>{removalResult.message}</p>}
            {submitted && !query.isFetching && !query.error && (
                <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                    <span className="text-sm">Current mapping: <strong>{actualLabel}</strong></span>
                    <Button size="sm" variant="outline" onClick={hideDialog}>Done</Button>
                </div>
            )}
            {previewAvailable && (choosingMember ? <div className="space-y-1.5 border-t border-border pt-2">
                <label className="text-sm font-medium">Check automatic roles for a member</label>
                <AutoroleMemberPicker member={previewMember} onChange={setPreviewMember}/>
                <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setChoosingMember(false)}>Cancel</Button>
                    <Button size="sm" disabled={!exactMemberId(previewMember)} onClick={() => onPreviewMember(exactMemberId(previewMember), entry.roleName + " · " + scopeLabel + " · " + actualLabel)}>Preview member</Button>
                </div>
            </div> : <Button size="sm" variant="ghost" className="justify-self-start text-primary" onClick={() => setChoosingMember(true)}>Preview a member’s automatic roles <ChevronRight size={13}/></Button>)}
        </div>
    );
}
