import { useCallback, useEffect, useMemo, useRef, useState, Fragment, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Copy, Ellipsis, Plus, RefreshCw } from "lucide-react";

import { useSession } from "@/components/api/SessionContext";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import SearchBar from "@/components/cmd/SearchBar";
import { SearchMatchText } from "@/components/cmd/searchListPrimitives";
import { useDialog } from "@/components/layout/DialogContext";
import { usePageHeader, type PageHeaderConfig } from "@/components/layout/PageHeaderContext";
import usePageSearchListKeyboard from "@/components/layout/usePageSearchListKeyboard";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl, type CompactSegmentedOption } from "@/components/ui/compact-segmented-control";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Loading from "@/components/ui/loading";
import type { WebCoalitions } from "@/lib/apitypes.d.ts";
import { LIST_COALITIONS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useScopeGeneration } from "@/lib/sessionScope";
import CoalitionPolicyContext, { CoalitionScope } from "./CoalitionPolicyContext";
import { usePermission } from "@/utils/PermUtil";

import LoginPickerPage from "../login_picker";
import CoalitionCopyDialog, { type CoalitionCopyScope } from "./CoalitionCopyDialog";
import CoalitionMembers from "./CoalitionMembers";
import {
    COALITION_COMMANDS, COALITION_LIST_QUERY_ARGS, coerceCoalitionCommandPath,
    alliancePolicyToken, type CoalitionSubject, filterCoalitions, getExactCoalitionMemberToken, indexCoalitionMemberGroups, normalizeCoalitions, type CoalitionCommandPath, type CoalitionMemberRecord, type CoalitionViewRecord,
} from "./coalitionsDomain";

type MemberVisibility = "active" | "all" | "deleted";

const MEMBER_VISIBILITY_OPTIONS: readonly CompactSegmentedOption<MemberVisibility>[] = [
    { value: "all", label: "All", title: "Show all members" },
    { value: "active", label: "Current", title: "Hide deleted members" },
    { value: "deleted", label: "Deleted", title: "Show deleted members only" },
];

function useCoalitionCommandDialog(onReadback: () => void) {
    const { showDialog } = useDialog();
    const { scopeVersion } = useSession();
    const generation = useScopeGeneration();
    return useCallback((title: string, command: CoalitionCommandPath, initialValues: Record<string, string> = {}) => {
        const runLabel = {
            list: "List", create: "Create coalition", add: "Add members", remove: "Remove members",
            delete: "Delete coalition", rename: "Rename coalition", generate: "Generate coalition", sheet: "Export sheet",
        }[command[1]];
        showDialog(title, <CoalitionScope scopeVersion={scopeVersion} generation={generation}><CommandDialogForm commandPath={coerceCoalitionCommandPath(command)} runLabel={runLabel}
            initialValues={initialValues} showCommandTitle={false} actionsLayout="sticky" onReadback={onReadback} /></CoalitionScope>,
        { openInNewTab: true, focusNewTab: true, replaceActive: false });
    }, [onReadback, showDialog, scopeVersion, generation]);
}

function CoalitionListRow({ coalition, query, checked, active, keyboardActive, onCheck, onInspect }: {
    coalition: CoalitionViewRecord;
    query: string;
    checked: boolean;
    active: boolean;
    keyboardActive: boolean;
    onCheck: (key: string) => void;
    onInspect: (key: string) => void;
}) {
    const onClick = useCallback(() => onInspect(coalition.key), [coalition.key, onInspect]);
    const onToggle = useCallback(() => onCheck(coalition.key), [coalition.key, onCheck]);
    const queryMatchesMember = Boolean(query.trim()) && !coalition.name.toLowerCase().includes(query.trim().toLowerCase());
    return (
        <div className={cn("flex min-w-0 items-stretch gap-1 border-l-2",
            active ? "border-l-primary bg-primary/10" : "border-l-transparent hover:bg-muted/45",
            keyboardActive && !active && "ring-1 ring-inset ring-primary/40"
        )}>
            <label className="flex shrink-0 items-center px-1.5 [@media(pointer:coarse)]:px-2">
                <input type="checkbox" className="size-3.5 accent-primary [@media(pointer:coarse)]:size-4"
                    checked={checked} onChange={onToggle} aria-label={`Select ${coalition.name}`} />
            </label>
            <button type="button" onClick={onClick} aria-current={active ? "true" : undefined}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-sm py-1.5 pr-2 text-left focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-9">
                <div className="min-w-0 flex-1">
                    <div className={cn("truncate text-sm", active ? "font-semibold text-primary" : "font-medium")} title={coalition.name}>
                        <SearchMatchText text={coalition.name} query={query} />
                    </div>
                    {queryMatchesMember && coalition.visibleMembers.length ? (
                        <div className="truncate text-xs text-muted-foreground" title={coalition.visibleMembers.map(member => member.name).join(", ")}>
                            {coalition.visibleMembers.slice(0, 2).map((member, index) => (
                                <span key={member.key}>{index ? ", " : ""}<SearchMatchText text={member.name} query={query} /></span>
                            ))}
                            {coalition.visibleMembers.length > 2 ? ` +${coalition.visibleMembers.length - 2}` : ""}
                        </div>
                    ) : null}
                </div>
                {coalition.listed ? (
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={`${coalition.visibleTotalMembers} visible members`}>{coalition.visibleTotalMembers}</span>
                ) : null}
            </button>
        </div>
    );
}

function WorkspaceHeader({ config }: { config: PageHeaderConfig }) {
    usePageHeader(config);
    return null;
}

function CoalitionsWorkspace({ subject, onPolicyReadback }: { subject?: CoalitionSubject; onPolicyReadback?: () => void }) {
    const queryClient = useQueryClient();
    const pageScopeRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const [query, setQuery] = useState("");
    const [showBuiltIns, setShowBuiltIns] = useState(false);
    const [visibility, setVisibility] = useState<MemberVisibility>("all");
    const [inspectedKey, setInspectedKey] = useState<string | null>(null);
    const [checkedKeys, setCheckedKeys] = useState<Set<string>>(() => new Set());
    const [keyboardIndex, setKeyboardIndex] = useState(0);
    const [copyScope, setCopyScope] = useState<CoalitionCopyScope | null>(null);

    const listQuery = useQuery({ ...bulkQueryOptions(LIST_COALITIONS.endpoint, COALITION_LIST_QUERY_ARGS),
        ...(subject ? { refetchOnMount: "always" as const } : {}) });
    const createPermission = usePermission(COALITION_COMMANDS.create, { showDialogOnError: false, enabled: !subject });
    const generatePermission = usePermission(COALITION_COMMANDS.generate, { showDialogOnError: false, enabled: !subject });
    const sheetPermission = usePermission(COALITION_COMMANDS.sheet, { showDialogOnError: false, enabled: !subject });
    const addPermission = usePermission(COALITION_COMMANDS.add, { showDialogOnError: false });
    const removePermission = usePermission(COALITION_COMMANDS.remove, { showDialogOnError: false });
    const deletePermission = usePermission(COALITION_COMMANDS.delete, { showDialogOnError: false, enabled: !subject || Boolean(inspectedKey) });
    const renamePermission = usePermission(coerceCoalitionCommandPath(COALITION_COMMANDS.rename), { showDialogOnError: false, enabled: !subject || Boolean(inspectedKey) });

    const canCreate = Boolean(createPermission.permission?.success);
    const canGenerate = Boolean(generatePermission.permission?.success);
    const canExport = Boolean(sheetPermission.permission?.success);
    const permissions = {
        add: Boolean(addPermission.permission?.success),
        remove: Boolean(removePermission.permission?.success),
        delete: Boolean(deletePermission.permission?.success),
        rename: Boolean(renamePermission.permission?.success),
    };

    const normalized = useMemo(() => normalizeCoalitions(listQuery.data?.data as WebCoalitions | undefined), [listQuery.data]);
    const membershipIndex = useMemo(() => indexCoalitionMemberGroups(normalized), [normalized]);
    const matching = useMemo(() => filterCoalitions(normalized, { query, memberVisibility: visibility }), [normalized, query, visibility]);
    const listedCount = matching.filter(group => group.listed).length;
    const builtInCount = matching.length - listedCount;
    const builtInsOpen = Boolean(subject) || showBuiltIns || Boolean(query.trim()) || !listedCount || matching.some(group => group.key === inspectedKey && !group.listed);
    const coalitions = useMemo(() => builtInsOpen ? matching : matching.filter(group => group.listed), [builtInsOpen, matching]);
    const checkedCoalitions = useMemo(() => filterCoalitions(normalized.filter(group => checkedKeys.has(group.key)), { query: "", memberVisibility: visibility }), [normalized, checkedKeys, visibility]);
    const current = coalitions.find(group => group.key === inspectedKey) ?? coalitions.find(group => group.listed) ?? coalitions[0];
    const currentKey = current?.key;
    const currentName = current?.name;
    const checkedShown = coalitions.length > 0 && coalitions.every(group => checkedKeys.has(group.key));

    useEffect(() => {
        if (!listQuery.data) return;
        const valid = new Set(normalized.map(group => group.key));
        setCheckedKeys(previous => {
            const next = new Set(Array.from(previous).filter(key => valid.has(key)));
            return next.size === previous.size ? previous : next;
        });
    }, [listQuery.data, normalized]);

    const toggleCheck = useCallback((key: string) => {
        setCheckedKeys(previous => {
            const next = new Set(previous);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }, []);

    const toggleShown = useCallback(() => {
        setCheckedKeys(previous => {
            const next = new Set(previous);
            const select = coalitions.some(group => !next.has(group.key));
            for (const group of coalitions) {
                if (select) next.add(group.key);
                else next.delete(group.key);
            }
            return next;
        });
    }, [coalitions]);

    const toggleBuiltIns = useCallback(() => {
        if (builtInsOpen && inspectedKey && matching.some(group => group.key === inspectedKey && !group.listed)) setInspectedKey(null);
        setShowBuiltIns(!builtInsOpen);
    }, [builtInsOpen, inspectedKey, matching]);
    const clearChecked = useCallback(() => setCheckedKeys(new Set()), []);
    const onSearch = useCallback((event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value), []);
    const clearSearch = useCallback(() => setQuery(""), []);
    const inspectRelated = useCallback((key: string) => {
        setInspectedKey(key);
        setQuery("");
        setVisibility("all");
        // A relationship inspection remains a deliberate selection, not a checked set change.
    }, []);
    const refresh = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [LIST_COALITIONS.endpoint.name] });
    }, [queryClient]);
    const mutationReadback = useCallback(() => { refresh(); onPolicyReadback?.(); }, [refresh, onPolicyReadback]);
    const openCommand = useCoalitionCommandDialog(mutationReadback);
    const create = useCallback(() => openCommand("Create coalition", COALITION_COMMANDS.create), [openCommand]);
    const generate = useCallback(() => openCommand("Generate coalition", COALITION_COMMANDS.generate), [openCommand]);
    const exportSheet = useCallback(() => openCommand("Coalition sheet", COALITION_COMMANDS.sheet), [openCommand]);
    const add = useCallback(() => {
        if (currentName) openCommand(`Add members to ${currentName}`, COALITION_COMMANDS.add, { coalitionName: currentName });
    }, [currentName, openCommand]);
    const addMember = useCallback((member: CoalitionMemberRecord) => {
        const token = getExactCoalitionMemberToken(member);
        if (token && !member.deleted) openCommand(`Add ${member.name} to coalition`, COALITION_COMMANDS.add, { alliances: token });
    }, [openCommand]);
    const remove = useCallback(() => {
        if (currentName) openCommand(`Remove members from ${currentName}`, COALITION_COMMANDS.remove, { coalitionName: currentName });
    }, [currentName, openCommand]);
    const rename = useCallback(() => {
        if (currentName) openCommand(`Rename ${currentName}`, COALITION_COMMANDS.rename, { coalition: currentName });
    }, [currentName, openCommand]);
    const copyCurrent = useCallback(() => setCopyScope("current"), []);
    const copyChecked = useCallback(() => setCopyScope("checked"), []);
    const copyShown = useCallback(() => setCopyScope("shown"), []);
    const closeCopy = useCallback((open: boolean) => { if (!open) setCopyScope(null); }, []);
    const getItemId = useCallback((group: CoalitionViewRecord) => `coalition-option-${encodeURIComponent(group.key)}`, []);
    const scrollToIndex = useCallback((index: number) => {
        const group = coalitions[index];
        if (group) document.getElementById(getItemId(group))?.scrollIntoView({ block: "nearest" });
    }, [coalitions, getItemId]);
    const keyboardActions = useMemo(() => [
        { trigger: "enter" as const, run: (group: CoalitionViewRecord) => setInspectedKey(group.key) },
        { trigger: "shift-enter" as const, run: (group: CoalitionViewRecord) => toggleCheck(group.key) },
    ], [toggleCheck]);
    const keyboard = usePageSearchListKeyboard({
        enabled: !listQuery.isLoading && !listQuery.error,
        scopeRef: pageScopeRef, searchRef: searchInputRef, searchValue: query,
        onSearchValueChange: setQuery, onSearchClear: clearSearch, items: coalitions,
        activeIndex: keyboardIndex, onActiveIndexChange: setKeyboardIndex,
        getItemId, listboxLabel: "Coalitions results", scrollToIndex,
        resetActiveIndexKey: `${query}\u0001${visibility}`, actions: keyboardActions,
    });
    useEffect(() => {
        if (!currentKey || !inspectedKey || currentKey !== inspectedKey) return;
        const element = document.getElementById(`coalition-option-${encodeURIComponent(currentKey)}`);
        const list = listRef.current;
        if (!element || !list) return;
        const bounds = element.getBoundingClientRect();
        const container = list.getBoundingClientRect();
        if (bounds.top < container.top) list.scrollTop += bounds.top - container.top;
        else if (bounds.bottom > container.bottom) list.scrollTop += bounds.bottom - container.bottom;
    }, [currentKey, inspectedKey]);

    const header = useMemo<PageHeaderConfig>(() => ({
        title: <h1 className="text-xl font-semibold tracking-tight">Coalitions</h1>,
        actions: (
            <div className="flex items-center gap-1">
                <Button size="sm" onClick={create} disabled={!canCreate} className="[@media(pointer:coarse)]:h-8"><Plus className="size-3.5" /> Create coalition</Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="iconSm" aria-label="Coalition tools" title="Coalition tools" className="[@media(pointer:coarse)]:size-8">
                            <Ellipsis className="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={generate} disabled={!canGenerate}>Generate coalition…</DropdownMenuItem>
                        <DropdownMenuItem onSelect={exportSheet} disabled={!canExport}>Export sheet…</DropdownMenuItem>
                        <DropdownMenuItem onSelect={copyShown} disabled={!coalitions.length}>Copy shown groups…</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={refresh} disabled={listQuery.isFetching}>
                            <RefreshCw className="mr-1 size-3.5" /> Refresh
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        ),
    }), [canCreate, canExport, canGenerate, coalitions.length, copyShown, create, exportSheet, generate, listQuery.isFetching, refresh]);
    const pageHeader = subject ? null : <WorkspaceHeader config={header} />;
    if (listQuery.isLoading) return <>{pageHeader}<div className="py-6"><Loading variant="ripple" /></div></>;
    if (listQuery.error || listQuery.data?.error || !Array.isArray(listQuery.data?.data?.coalitions)) {
        return <>{pageHeader}<div className="p-3 text-sm text-destructive">Failed to load coalitions: {listQuery.error?.message ?? listQuery.data?.error ?? "No coalition list returned"} <Button size="sm" variant="outline" onClick={refresh}>Retry</Button></div></>;
    }
    const memberPanel = current ? (
        <CoalitionMembers key={current.key} coalition={current} query={query} permissions={permissions} groups={membershipIndex} focusedMemberToken={subject ? alliancePolicyToken(subject.id) : undefined}
            onInspectGroup={inspectRelated} onReadback={mutationReadback} onAddMember={addMember} onAdd={add} onRemove={remove} onRename={rename} onCopy={copyCurrent} />
    ) : null;
    const copyDialog = copyScope ? (
        <CoalitionCopyDialog open coalition={current ?? null} allCoalitions={coalitions} selectedCoalitions={checkedCoalitions}
            memberVisibility={visibility} initialScope={copyScope} onOpenChange={closeCopy} />
    ) : null;

    if (subject) {
        const token = alliancePolicyToken(subject.id);
        const memberships = token ? membershipIndex.get(token.toLowerCase()) ?? [] : [];
        return <div className="min-w-0">
            {inspectedKey && currentKey === inspectedKey ? <>
                <Button variant="ghost" size="sm" className="mb-1" onClick={() => setInspectedKey(null)}>← {subject.name} memberships</Button>
                {memberPanel}
            </> : <CoalitionPolicyContext subject={subject} memberships={memberships}
                canAdd={permissions.add} canRemove={permissions.remove} onInspect={inspectRelated} onReadback={mutationReadback} onRefresh={refresh}
                busy={listQuery.isFetching} />}
            {copyDialog}
        </div>;
    }

    const builtInsToggle = builtInCount > 0 && listedCount > 0 && !query.trim() ? (
            <Button variant="ghost" size="sm" className="w-full justify-start rounded-none border-t text-muted-foreground [@media(pointer:coarse)]:h-9" aria-expanded={builtInsOpen} onClick={toggleBuiltIns}>
                {builtInsOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                Other built-in groups
            </Button>
    ) : null;

    return (
        <div ref={pageScopeRef} className="px-2.5 pb-5 sm:px-3">
            {pageHeader}
            <div className="grid max-w-5xl items-start gap-3 md:grid-cols-[minmax(13rem,18rem)_minmax(0,1fr)]">
                <aside className="min-w-0 overflow-hidden rounded-md border bg-background">
                    <div className="space-y-1.5 border-b p-2">
                        <SearchBar ref={searchInputRef} value={query} onChange={onSearch} onClear={clearSearch} onKeyDown={keyboard.onSearchKeyDown}
                            placeholder="Find a group or member" inputProps={keyboard.searchInputProps} />
                        <div className="flex flex-wrap items-center justify-between gap-1">
                            <CompactSegmentedControl ariaLabel="Member visibility" value={visibility} options={MEMBER_VISIBILITY_OPTIONS} onChange={setVisibility} optionClassName="[@media(pointer:coarse)]:h-7" />
                            <label className="flex items-center gap-1 text-xs text-muted-foreground" title="Select shown coalitions">
                                <input type="checkbox" className="size-3.5 accent-primary" checked={checkedShown} onChange={toggleShown} disabled={!coalitions.length} aria-label="Select shown coalitions" />
                                Select shown
                            </label>
                        </div>
                        {checkedCoalitions.length > 0 ? (
                            <div className="flex items-center justify-between gap-1 border-t pt-1.5">
                                <Button size="sm" variant="outline" onClick={copyChecked}><Copy className="size-3.5" /> Copy checked ({checkedCoalitions.length})</Button>
                                <Button size="sm" variant="ghost" onClick={clearChecked}>Clear</Button>
                            </div>
                        ) : null}
                    </div>
                    <div ref={listRef} className="max-h-[32vh] min-h-12 overflow-y-auto md:max-h-[66vh]">
                        <div {...keyboard.listProps}>
                            {coalitions.map((group, index) => (
                                <Fragment key={group.key}>
                                    {!group.listed && (index === 0 || coalitions[index - 1]?.listed) ? (
                                        builtInsToggle ?? <div className="border-y bg-muted/35 px-2 py-1 text-xs font-medium text-muted-foreground">Other built-in groups</div>
                                    ) : null}
                                    <div {...keyboard.getItemProps(group, index)}>
                                        <CoalitionListRow coalition={group} query={query} active={group.key === currentKey} checked={checkedKeys.has(group.key)}
                                        keyboardActive={keyboard.activeIndex === index} onCheck={toggleCheck} onInspect={setInspectedKey} />
                                    </div>
                                </Fragment>
                            ))}
                        </div>
                        {!builtInsOpen ? builtInsToggle : null}
                        {!coalitions.length ? <div className="px-3 py-4 text-sm text-muted-foreground">No matching coalitions</div> : null}
                    </div>
                </aside>
                {memberPanel ?? <div className="rounded-md border px-3 py-5 text-sm text-muted-foreground">Select a coalition to see its members.</div>}
            </div>
            {copyDialog}
        </div>
    );
}

export default function CoalitionsPage() {
    const { session, scopeVersion } = useSession();
    if (!session?.guild) return <LoginPickerPage />;
    return <CoalitionsWorkspace key={scopeVersion} />;
}

/** Same editor/readback as the Server workspace, with the invoking alliance retained. */
export function ContextualCoalitions({ subject, scopeVersion, generation, onPolicyReadback }: {
    subject: CoalitionSubject; scopeVersion: number; generation: number; onPolicyReadback?: () => void;
}) {
    return <CoalitionScope scopeVersion={scopeVersion} generation={generation}>
        <CoalitionsWorkspace subject={subject} onPolicyReadback={onPolicyReadback} />
    </CoalitionScope>;
}
