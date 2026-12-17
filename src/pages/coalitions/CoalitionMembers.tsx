import { useCallback, useMemo, useState } from "react";
import { ChevronDown, Copy, Ellipsis, Plus } from "lucide-react";

import ConfirmCommandActionButton from "@/components/cmd/ConfirmCommandActionButton";
import { SearchMatchText } from "@/components/cmd/searchListPrimitives";
import { AnchoredInspection, AnchoredInspectionClose } from "@/components/ui/anchored-inspection";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { cn } from "@/lib/utils";

import { COALITION_COMMANDS, coalitionMemberIdentityKey, getExactCoalitionMemberToken, getCoalitionMemberQueryMatch, type CoalitionMemberGroups, type CoalitionMemberRecord, type CoalitionRecord, type CoalitionViewRecord } from "./coalitionsDomain";

export type CoalitionPermissions = {
    add: boolean;
    remove: boolean;
    rename: boolean;
    delete: boolean;
};

function MemberIdentity({ member, query, groups, coalition, onInspectGroup, onAddMember }: {
    member: CoalitionMemberRecord;
    query: string;
    groups: readonly CoalitionRecord[];
    coalition: CoalitionRecord;
    onInspectGroup: (key: string) => void;
    onAddMember?: (member: CoalitionMemberRecord) => void;
}) {
    const token = getExactCoalitionMemberToken(member);
    const addToCoalition = useCallback(() => onAddMember?.(member), [member, onAddMember]);
    const copyToken = useCallback(() => token || member.displayToken, [token, member.displayToken]);
    const otherGroups = groups.filter(group => group.key !== coalition.key);
    const match = getCoalitionMemberQueryMatch(member, query);
    const identity = (
        <AnchoredInspection
            subjectKey={`${coalition.key}:${member.key}`}
            label={`${member.kindLabel} ${member.name}`}
            trigger={
                <button type="button" className="flex min-w-0 items-center gap-1 rounded-sm text-left font-medium hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-8">
                    <span className="min-w-0 truncate"><SearchMatchText text={member.name} query={query} /></span>
                    <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
            }
        >
            <div className="min-w-48 max-w-72 space-y-2">
                <div>
                    <div className="font-semibold break-words">{member.name}</div>
                    <div className="text-xs text-muted-foreground">{member.kindLabel}{member.deleted ? " · Deleted" : ""}</div>
                </div>
                {token || member.displayToken ? (
                    <div className="flex items-center justify-between gap-2">
                        <code className="min-w-0 break-all text-xs">{token || member.displayToken}</code>
                        <BlockCopyButton getText={copyToken} aria-label={`Copy ${member.name} token`} className="shrink-0" />
                    </div>
                ) : null}
                {otherGroups.length > 0 ? (
                    <div className="border-t pt-1">
                        <div className="mb-1 text-xs font-medium text-muted-foreground">Also in</div>
                        <div className="flex flex-wrap gap-1">
                            {otherGroups.map(group => (
                                <AnchoredInspectionClose asChild key={group.key}>
                                    <Button variant="outline" size="sm" onClick={() => onInspectGroup(group.key)}>{group.name}</Button>
                                </AnchoredInspectionClose>
                            ))}
                        </div>
                    </div>
                ) : null}
                {onAddMember && token && !member.deleted ? (
                    <AnchoredInspectionClose asChild>
                        <Button size="sm" variant="outline" onClick={addToCoalition}><Plus className="size-3.5" /> Add to coalition…</Button>
                    </AnchoredInspectionClose>
                ) : null}
            </div>
        </AnchoredInspection>
    );
    return (
        <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <div className="min-w-0">
                {member.kind === "alliance" && !member.deleted && member.isSafeId && member.id > 0
                    ? <GridEntityIdentity kind="alliance" id={member.id} name={member.name} inspect={identity} />
                    : identity}
            </div>
            {member.deleted ? <span className="text-xs text-destructive">Deleted</span> : null}
            {match.id && member.idText ? (
                <span className="text-xs font-mono text-muted-foreground"><SearchMatchText text={member.idText} query={query} /></span>
            ) : null}
        </div>
    );
}

function MemberRow({ member, coalition, query, canRemove, groups, showRelated, onInspectGroup, onReadback, onAddMember, focused }: {
    member: CoalitionMemberRecord;
    coalition: CoalitionViewRecord;
    query: string;
    canRemove: boolean;
    focused?: boolean;
    groups: CoalitionMemberGroups;
    showRelated: boolean;
    onAddMember?: (member: CoalitionMemberRecord) => void;
    onInspectGroup: (key: string) => void;
    onReadback: () => void;
}) {
    const token = getExactCoalitionMemberToken(member);
    const memberGroups = groups.get(coalitionMemberIdentityKey(member)) ?? [];
    const otherGroups = memberGroups.filter(group => group.key !== coalition.key);
    return (
        <div role="group" aria-label={member.name} className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-1", showRelated && "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)_minmax(4rem,auto)]", focused && "border-l-2 border-primary bg-primary/10")}>
            <MemberIdentity member={member} coalition={coalition} query={query} groups={memberGroups} onInspectGroup={onInspectGroup} onAddMember={onAddMember} />
            {showRelated ? <div className="hidden min-w-0 flex-wrap gap-x-2 gap-y-0.5 lg:flex">
                {otherGroups.slice(0, 2).map(group => (
                    <button type="button" key={group.key} onClick={() => onInspectGroup(group.key)} title={`Also in ${group.name} — open coalition`} className="max-w-full truncate rounded text-xs text-muted-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">{group.name}</button>
                ))}
                {otherGroups.length > 2 ? <span className="text-xs text-muted-foreground">+{otherGroups.length - 2}</span> : null}
            </div> : null}
            {canRemove && token ? (
                <ConfirmCommandActionButton
                    command={COALITION_COMMANDS.remove}
                    args={{ coalitionName: coalition.name, alliances: token }}
                    label="Remove"
                    confirmLabel="Remove?"
                    showResultDialog
                    onReadback={onReadback}
                    resetOnComplete="non-error"
                    buttonVariant="ghost"
                    buttonSize="sm"
                    buttonClassName="text-muted-foreground hover:text-destructive [@media(pointer:coarse)]:h-8"
                    classes="!m-0 !h-6 !w-auto !px-2"
                />
            ) : <span />}
        </div>
    );
}

export default function CoalitionMembers({ coalition, query, permissions, groups, onInspectGroup, onReadback, onAdd, onRemove, onRename, onCopy, onAddMember, focusedMemberToken }: {
    coalition: CoalitionViewRecord;
    query: string;
    permissions: CoalitionPermissions;
    groups: CoalitionMemberGroups;
    onInspectGroup: (key: string) => void;
    onReadback: () => void;
    onAdd: () => void;
    onRemove: () => void;
    onRename: () => void;
    onCopy: () => void;
    onAddMember: (member: CoalitionMemberRecord) => void;
    focusedMemberToken?: string;
}) {
    const [deleteReview, setDeleteReview] = useState(false);
    const startDelete = useCallback(() => setDeleteReview(true), []);
    const focusedKey = focusedMemberToken?.toLowerCase();
    const sections = useMemo(() => [
        { name: "Alliances", members: coalition.visibleAllianceMembers },
        { name: "Discord servers", members: coalition.visibleGuildMembers },
    ].filter(section => section.members.length > 0).map(section => ({
        ...section,
        showRelated: section.members.some(member => (groups.get(coalitionMemberIdentityKey(member))?.length ?? 0) > 1),
        members: section.members.slice().sort((a, b) => Number(coalitionMemberIdentityKey(b) === focusedKey) - Number(coalitionMemberIdentityKey(a) === focusedKey) || Number(a.deleted) - Number(b.deleted) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    })), [coalition.visibleAllianceMembers, coalition.visibleGuildMembers, groups, focusedKey]);

    return (
        <section aria-label={`Members of ${coalition.name}`} className="min-w-0 overflow-hidden rounded-md border bg-background">
            <div className="border-b px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="min-w-0 break-words text-base font-semibold">{coalition.name}</h2>
                    <div className="flex shrink-0 items-center gap-1">
                        <Button size="sm" onClick={onAdd} disabled={!permissions.add} className="[@media(pointer:coarse)]:h-8">
                            <Plus className="size-3.5" /> Add members
                        </Button>
                        <Button variant="ghost" size="iconSm" onClick={onCopy} title="Copy members" aria-label="Copy members" disabled={!coalition.visibleMembers.length} className="[@media(pointer:coarse)]:size-8">
                            <Copy className="size-4" />
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="iconSm" aria-label="Coalition actions" title="Coalition actions" className="[@media(pointer:coarse)]:size-8">
                                    <Ellipsis className="size-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={onRemove} disabled={!permissions.remove || !coalition.listed}>Remove members…</DropdownMenuItem>
                                <DropdownMenuItem onSelect={onRename} disabled={!permissions.rename || !coalition.listed}>Rename coalition…</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={startDelete} disabled={!permissions.delete || !coalition.listed} className="text-destructive">Delete coalition…</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
                {deleteReview && permissions.delete && coalition.listed ? (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/30 bg-destructive/5 px-2 py-1">
                        <span className="text-xs">Delete {coalition.name} and its membership?</span>
                        <ConfirmCommandActionButton command={COALITION_COMMANDS.delete}
                            args={{ coalitionName: coalition.name }}
                            isConfirming={deleteReview} onConfirmingChange={setDeleteReview}
                            confirmLabel="Delete coalition" onReadback={onReadback} showResultDialog resetOnComplete="non-error"
                            buttonVariant="destructive" classes="!m-0 !h-6 !w-auto !px-2" />
                    </div>
                ) : null}
                {coalition.description ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{coalition.description}</p> : null}
                {coalition.visibleTotalMembers !== coalition.totalMembers ? (
                    <p className="mt-1 text-xs text-muted-foreground">{coalition.visibleTotalMembers} of {coalition.totalMembers} members match</p>
                ) : null}
            </div>
            {sections.length ? sections.map(section => (
                <div key={section.name}>
                    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-y bg-muted/35 px-2.5 py-1 first:border-t-0", section.showRelated && "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)_4rem]")}>
                        <h3 className="text-xs font-medium text-muted-foreground">{section.name} <span className="ml-1 tabular-nums">{section.members.length}</span></h3>
                        {section.showRelated ? <span className="hidden text-xs font-medium text-muted-foreground lg:block">Also in</span> : null}
                    </div>
                    <div className="divide-y divide-border/60">
                        {section.members.map(member => <MemberRow key={member.key} member={member} coalition={coalition} query={query} focused={coalitionMemberIdentityKey(member) === focusedKey} canRemove={permissions.remove} groups={groups} showRelated={section.showRelated} onInspectGroup={onInspectGroup} onReadback={onReadback} onAddMember={permissions.add ? onAddMember : undefined} />)}
                    </div>
                </div>
            )) : (
                <div className="px-3 py-5 text-sm text-muted-foreground">
                    {!coalition.listed ? "Membership not returned" : coalition.totalMembers ? "No matching members" : "No members"}
                </div>
            )}
        </section>
    );
}
