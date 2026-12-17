import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiFormInputs } from "@/components/api/apiform";
import { useSession } from "@/components/api/SessionContext";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import SearchBar from "@/components/cmd/SearchBar";
import { useDialog } from "@/components/layout/DialogContext";
import LocalSidebarModeTabs, { type LocalSidebarMode } from "@/components/layout/LocalSidebarModeTabs";
import { usePageHeader, type PageHeaderConfig } from "@/components/layout/PageHeaderContext";
import { useDefaultPageSidebar, usePageSidebar } from "@/components/layout/PageSidebarContext";
import {
    type SidebarNavConfig,
    type SidebarNavItem,
    type SidebarNavStatus,
} from "@/components/layout/SidebarNav";
import useDocumentSectionNavigation from "@/components/layout/useDocumentSectionNavigation";
import usePageSearchListKeyboard from "@/components/layout/usePageSearchListKeyboard";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Loading from "@/components/ui/loading";
import { Select } from "@/components/ui/select";
import { RefreshCw } from "lucide-react";
import type { CommonEndpoint, QueryResult } from "@/lib/BulkQuery";
import type {
    AutoRoleIssue,
    AutoRoleMemberResult,
    WebAllianceAutoRole,
    WebAutoRoleRoles,
    WebCityAutoRole,
    WebRoleAliases,
    WebTaxAutoRole,
    WebTable,
} from "@/lib/apitypes";
import {
    ADD_ALLIANCE_ROLE,
    ADD_CITY_ROLE,
    ADD_TAX_ROLE,
    LIST_AUTOROLE_ROLES,
    LIST_ROLE_ALIASES,
    REMOVE_ALLIANCE_ROLE,
    REMOVE_CITY_ROLE,
    REMOVE_TAX_ROLE,
    TABLE,
} from "@/lib/endpoints";
import { placeholderColumns } from "@/lib/placeholders";
import { bulkQueryOptions, singleQueryOptions } from "@/lib/queries";
import { assertScopeGeneration, getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { cn } from "@/lib/utils";
import LoginPickerPage from "@/pages/login_picker";
import SettingsSubsetSection from "@/pages/settings/components/SettingsSubsetSection";
import {
    deriveSettingsSubsetModel,
    type SettingRow,
} from "@/pages/settings/settingsDomain";
import { useGuildSettingsData } from "@/pages/settings/useGuildSettingsData";
import { useGuildSettingDialogs } from "@/pages/settings/useGuildSettingDialogs";
import { CM, type AnyCommandPath } from "@/utils/Command";
import { usePermission } from "@/utils/PermUtil";

import {
    AUTO_ROLE_SETTING_KEYS,
    buildRoleAliasEntries,
    matchesRoleAliasSearch,
    getAliasKeyboardMapping,
    formatAllianceLabel,
    formatCityRoleRangeLabel,
    formatDiscordRoleName,
    formatTaxRoleRateLabel,
    mergeRoleNameMaps,
    summarizeManagedRoles,
    type RoleAliasEntry,
} from "./rolesDomain";
import { RoleAliasEditor, RoleAliasRow, type AliasDialogTarget } from "./RoleAliasEditor";
import { AutoroleActivity } from "./AutoroleActivity";
import { CopyableRoleChip } from "./RoleIdentityChip";
import { AssignableRolesPolicy } from "./AssignableRolesPolicy";
import { ASSIGNABLE_ROLE_SETTING } from "./assignableRolePolicy";
import { exactMemberId, useAutoroleWorkflow, type AutoroleScope } from "./autoroleWorkflow";

const ROLE_SET_ALIAS_COMMAND: ["role", "setalias"] = ["role", "setalias"];
const ROLE_AUTOASSIGN_COMMAND: ["role", "autoassign"] = ["role", "autoassign"];
const ALLIANCE_NAME_QUERY_COLUMNS = placeholderColumns("DBAlliance", ["getid", "getname"]);
const NATION_NAME_QUERY_COLUMNS = placeholderColumns("DBNation", ["getid", "getname"]);

type AliasFilterMode = "all" | "mapped" | "unmapped" | "invalid";
type ManagedRolePermissionMode = "ready" | "readonly" | "error";
type ManagedRoleLike = { role_id: number; duplicate_key: boolean };
type EndpointArgMap = { [key: string]: string | string[] | undefined };
type AutoRoleManagedRoles = WebAutoRoleRoles;
type AllianceRoleEntry = WebAllianceAutoRole;
type CityRoleEntry = WebCityAutoRole;
type TaxRoleEntry = WebTaxAutoRole;
type RolesSidebarSection = {
    id: string;
    label: string;
    meta?: ReactNode;
    items?: RolesSidebarItem[];
};
type RolesSidebarItem = {
    id: string;
    label: string;
    meta?: ReactNode;
    title?: string;
    status?: SidebarNavStatus;
};

const ROLE_SIDEBAR_SECTION_IDS = {
    aliases: "roles.aliases",
    selfRoles: "roles.self-assignable",
    autorole: "roles.autorole",
    managedRoles: "roles.managed",
    managedAlliance: "roles.managed.alliance",
    managedCity: "roles.managed.city",
    managedTax: "roles.managed.tax",
    settings: "roles.settings",
} as const;

function coerceRoleCommandPath(path: [string, string]): AnyCommandPath {
    return path as unknown as AnyCommandPath;
}

function getErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message) {
        return error.message;
    }

    if (typeof error === "string" && error.trim()) {
        return error;
    }

    return "Unknown error";
}

function addAllianceId(ids: Set<number>, allianceId: number | null | undefined) {
    if (typeof allianceId !== "number" || !Number.isFinite(allianceId) || allianceId <= 0) {
        return;
    }

    ids.add(allianceId);
}

function addNationId(ids: Set<number>, nationId: number | null | undefined) {
    if (typeof nationId !== "number" || !Number.isFinite(nationId) || nationId <= 0) {
        return;
    }

    ids.add(nationId);
}

function collectAllianceIdsFromIssues(ids: Set<number>, issues: readonly AutoRoleIssue[]) {
    issues.forEach((issue) => addAllianceId(ids, issue.alliance_id));
}

function collectAllianceIdsFromMemberResult(ids: Set<number>, result: AutoRoleMemberResult) {
    addAllianceId(ids, result.alliance_id);
    result.create_roles.forEach(id => addAllianceId(ids, id));
    collectAllianceIdsFromIssues(ids, result.issues);
    collectAllianceIdsFromIssues(ids, result.execution_issues);
}

function collectNationIdsFromMemberResult(ids: Set<number>, result: AutoRoleMemberResult) {
    addNationId(ids, result.nation_id);
}

function buildEntitySelection(ids: readonly number[], prefix = ""): string {
    return ids.map((id) => `${prefix}${id}`).join(",");
}

function parseEntityNames(table?: WebTable | null): Record<string, string> {
    const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];

    return rows.reduce<Record<string, string>>((map, row) => {
        if (!Array.isArray(row)) {
            return map;
        }

        const entityId = Number(row[0]);
        const entityName = typeof row[1] === "string" ? row[1].trim() : "";
        if (!Number.isFinite(entityId) || !entityName) {
            return map;
        }

        map[String(entityId)] = entityName;
        return map;
    }, {});
}

function useEndpointAction<T, A extends { [key: string]: string | string[] | undefined }>(params: {
    endpoint: CommonEndpoint<T, A, A>;
    failureTitle: string;
    onSuccessData?: (data: T) => void;
}) {
    const { endpoint, failureTitle, onSuccessData } = params;
    const queryClient = useQueryClient();
    const { showDialog } = useDialog();
    const scope = useScopeGeneration();

    const mutation = useMutation({
        mutationFn: ({ args, generation }: { args: A; generation: number }) => {
            assertScopeGeneration(generation);
            const sanitizedArgs = Object.fromEntries(
                Object.entries(args).filter(([, value]) => value !== undefined),
            ) as { [key: string]: string | string[] };

            return queryClient.fetchQuery(singleQueryOptions(endpoint.endpoint, sanitizedArgs, 0, 10));
        },
        onSuccess: (result: QueryResult<T>, variables) => {
            if (variables.generation !== getScopeGeneration() || isScopeTransitioning()) return;
            if (result.error) {
                showDialog(failureTitle, result.error);
                return;
            }

            if (!result.data) {
                showDialog(failureTitle, "No data returned.");
                return;
            }

            onSuccessData?.(result.data);
        },
        onError: (error, variables) => {
            if (variables.generation !== getScopeGeneration() || isScopeTransitioning()) return;
            showDialog(failureTitle, getErrorMessage(error));
        },
    });

    const run = useCallback((args: A) => {
        if (scope !== getScopeGeneration() || isScopeTransitioning()) return;
        mutation.mutate({ args, generation: scope });
    }, [mutation, scope]);

    return {
        run,
        isPending: mutation.isPending,
    };
}

function PageSection({
    title,
    actions,
    children,
    className,
}: {
    title: string;
    actions?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    return (
        <section className={cn("min-w-0", className)}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border/70 pb-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
                {actions ? <div className="flex min-w-0 flex-wrap items-center gap-1.5">{actions}</div> : null}
            </div>
            <div className="pt-1.5">{children}</div>
        </section>
    );
}

function SectionAnchor({
    sectionId,
    getSectionRef,
    children,
    className,
}: {
    sectionId: string;
    getSectionRef: (sectionId: string) => (node: HTMLElement | null) => void;
    children: ReactNode;
    className?: string;
}) {
    return (
        <div id={sectionId} ref={getSectionRef(sectionId)} className={cn("scroll-mt-28", className)}>
            {children}
        </div>
    );
}

function getRoleSettingSidebarStatus(row: SettingRow): SidebarNavStatus {
    if (!row.flags.isAllowed) {
        return "disabled";
    }

    if (row.flags.invalid) {
        return "error";
    }

    if (!row.editor.inputSupport.supported) {
        return "warning";
    }

    return row.value.hasValue ? "set" : "unset";
}

function getRoleSettingSectionId(settingKey: string): string {
    return `${ROLE_SIDEBAR_SECTION_IDS.settings}.${settingKey}`;
}

function buildRolesSidebarItems({
    sections,
    activeSectionId,
    onSelect,
}: {
    sections: readonly RolesSidebarSection[];
    activeSectionId: string | null;
    onSelect: (sectionId: string) => void;
}): SidebarNavItem[] {
    return sections.flatMap((section) => {
        const childIds = new Set(section.items?.map((item) => item.id) ?? []);
        const sectionInActivePath = activeSectionId != null && childIds.has(activeSectionId);

        const sectionItem: SidebarNavItem = {
            id: section.id,
            label: section.label,
            level: 0,
            tone: "section",
            status: "default",
            meta: section.meta,
            active: activeSectionId === section.id,
            inActivePath: sectionInActivePath,
            onSelect: () => onSelect(section.id),
        };

        const childItems = (section.items ?? []).map((item) => ({
            id: item.id,
            label: item.label,
            level: 1,
            tone: "item",
            title: item.title,
            status: item.status ?? "default",
            meta: item.meta,
            active: activeSectionId === item.id,
            onSelect: () => onSelect(item.id),
        } satisfies SidebarNavItem));

        return [sectionItem, ...childItems];
    });
}

function getRolesSidebarTriggerValue(items: readonly SidebarNavItem[]): string {
    const activeItem = items.find((item) => item.active) ?? items.find((item) => item.inActivePath);
    return activeItem?.label ?? "Browse roles";
}

function buildRolesSidebarConfig({
    items,
    headerContent,
    hasGuild,
}: {
    items: readonly SidebarNavItem[];
    headerContent: ReactNode;
    hasGuild: boolean;
}): SidebarNavConfig {
    return {
        ariaLabel: "Role management navigation",
        layout: "tree",
        headerContent,
        items,
        emptyMessage: hasGuild ? "No role sections available." : "Select a Discord server to manage roles.",
        mobileTriggerLabel: "Roles",
        mobileTriggerValue: getRolesSidebarTriggerValue(items),
        mobileButtonLabel: "Roles",
        mobileSheetTitle: "Roles",
        mobileSheetSubtitle: "Discord server roles",
    };
}

function InlineConfirmButton({
    label,
    confirmLabel,
    cancelLabel = "Cancel",
    onConfirm,
    disabled = false,
    pending = false,
    buttonVariant = "outline",
    confirmVariant = "destructive",
    size = "sm",
    className,
}: {
    label: string;
    confirmLabel: string;
    cancelLabel?: string;
    onConfirm: () => void;
    disabled?: boolean;
    pending?: boolean;
    buttonVariant?: "default" | "outline" | "destructive" | "secondary";
    confirmVariant?: "default" | "outline" | "destructive" | "secondary";
    size?: "sm" | "default" | "lg" | "icon";
    className?: string;
}) {
    const [confirming, setConfirming] = useState(false);

    const startConfirming = useCallback(() => {
        if (disabled || pending) {
            return;
        }

        setConfirming(true);
    }, [disabled, pending]);

    const cancelConfirming = useCallback(() => {
        setConfirming(false);
    }, []);

    const handleConfirm = useCallback(() => {
        if (disabled || pending) {
            return;
        }

        onConfirm();
        setConfirming(false);
    }, [disabled, onConfirm, pending]);

    if (!confirming) {
        return (
            <Button type="button" variant={buttonVariant} size={size} className={className} disabled={disabled || pending} onClick={startConfirming}>
                {pending ? <Loading size={3} variant="ripple" /> : label}
            </Button>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <Button type="button" variant={confirmVariant} size={size} className={className} disabled={disabled || pending} onClick={handleConfirm}>
                {pending ? <Loading size={3} variant="ripple" /> : confirmLabel}
            </Button>
            <Button type="button" variant="outline" size={size} disabled={pending} onClick={cancelConfirming}>
                {cancelLabel}
            </Button>
        </div>
    );
}

function ManagedRoleRemoveButton<T, A extends EndpointArgMap>({
    endpoint,
    removeArgs,
    failureTitle,
    disabled,
    duplicate,
    onSuccess,
}: {
    endpoint: CommonEndpoint<T, A, A>;
    removeArgs: A;
    failureTitle: string;
    disabled: boolean;
    duplicate: boolean;
    onSuccess: () => void;
}) {
    const action = useEndpointAction({
        endpoint,
        failureTitle,
        onSuccessData: () => {
            onSuccess();
        },
    });

    const handleConfirm = useCallback(() => {
        action.run(removeArgs);
    }, [action, removeArgs]);

    return (
        <InlineConfirmButton
            label={duplicate ? "Delete one…" : "Delete role…"}
            confirmLabel={duplicate ? "Confirm delete one" : "Confirm delete"}
            onConfirm={handleConfirm}
            disabled={disabled}
            pending={action.isPending}
            buttonVariant="outline"
            confirmVariant="destructive"
            size="sm"
        />
    );
}

function ManagedRoleRow<T, A extends EndpointArgMap>({
    label,
    roleIds,
    duplicateKey,
    roleNames,
    removeEndpoint,
    removeArgs,
    canManage,
    onManagedRolesChanged,
}: {
    label: string;
    roleIds: readonly number[];
    duplicateKey: boolean;
    roleNames?: Record<string, string> | null;
    removeEndpoint: CommonEndpoint<T, A, A>;
    removeArgs: A;
    canManage: boolean;
    onManagedRolesChanged: () => void;
}) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_auto] items-center gap-2 py-1 text-sm">
            <span className="min-w-0 break-words font-medium text-foreground">{label}</span>
            <div className="min-w-0 flex flex-wrap items-center gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1">{roleIds.map(roleId => <CopyableRoleChip key={roleId} roleId={roleId} roleNames={roleNames}/>)}</div>
                {duplicateKey ? <Badge variant="destructive">Duplicate</Badge> : null}
            </div>
            {canManage ? (
                <ManagedRoleRemoveButton
                    endpoint={removeEndpoint}
                    removeArgs={removeArgs}
                    failureTitle={`Could not delete role for ${label}`}
                    disabled={!canManage}
                    duplicate={duplicateKey}
                    onSuccess={onManagedRolesChanged}
                />
            ) : null}
        </div>
    );
}

function ManagedRoleBlock<T extends ManagedRoleLike, TResponse, TArgs extends EndpointArgMap>({
    title,
    addForm,
    emptyMessage,
    items,
    getLabel,
    getRemoveArgs,
    roleNames,
    removeEndpoint,
    canManage,
    onManagedRolesChanged,
}: {
    title: string;
    addForm: ReactNode;
    emptyMessage: string;
    items: readonly T[];
    getLabel: (entry: T) => string;
    getRemoveArgs: (entry: T) => TArgs;
    roleNames?: Record<string, string> | null;
    removeEndpoint: CommonEndpoint<TResponse, TArgs, TArgs>;
    canManage: boolean;
    onManagedRolesChanged: () => void;
}) {
    // Managed-role removal is by alliance/range/rate, not by Discord role ID.
    // A duplicate key deletes one manageable matching role, so render one action per key.
    const groups = new Map<string, { args: TArgs; entries: T[] }>();
    for (const entry of items) {
        const args = getRemoveArgs(entry);
        const key = JSON.stringify(args);
        const group = groups.get(key);
        if (group) group.entries.push(entry);
        else groups.set(key, { args, entries: [entry] });
    }
    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-foreground">{title}</h3></div>
            {items.length > 0 ? (
                <div className="divide-y divide-border/60">
                    {Array.from(groups.entries()).map(([key, group]) => (
                        <ManagedRoleRow
                            key={key + ':' + group.entries.map(entry => entry.role_id).join(',')}
                            label={getLabel(group.entries[0])}
                            roleIds={group.entries.map(entry => entry.role_id)}
                            duplicateKey={group.entries.length > 1 || group.entries.some(entry => entry.duplicate_key)}
                            roleNames={roleNames}
                            removeEndpoint={removeEndpoint}
                            removeArgs={group.args}
                            canManage={canManage}
                            onManagedRolesChanged={onManagedRolesChanged}
                        />
                    ))}
                </div>
            ) : (
                <div className="text-xs text-muted-foreground">{emptyMessage}</div>
            )}
            {addForm && <details className="text-sm">
                <summary className="w-fit cursor-pointer py-1 text-primary hover:underline">Add {title.slice(0, -1).toLowerCase()}</summary>
                <div className="pb-1 pt-2">{addForm}</div>
            </details>}
        </div>
    );
}

export default function RoleManagementPage() {
    const { session } = useSession();
    const aliasScopeGeneration = useScopeGeneration();
    const defaultSidebar = useDefaultPageSidebar();
    const { showDialog, hideDialog } = useDialog();
    const aliasSectionScopeRef = useRef<HTMLDivElement | null>(null);
    const aliasSearchRef = useRef<HTMLInputElement | null>(null);
    const aliasRowRefs = useRef<Record<string, HTMLElement | null>>({});
    const [aliasSearch, setAliasSearch] = useState("");
    const [aliasFilterMode, setAliasFilterMode] = useState<AliasFilterMode>("all");
    const [sidebarMode, setSidebarMode] = useState<LocalSidebarMode>("local");
    const [autoroleScope, setAutoroleScope] = useState<AutoroleScope>("member");
    const [memberSelection, setMemberSelection] = useState({ generation: aliasScopeGeneration, id: "" });
    const [repairContext, setRepairContext] = useState<{ generation: number; label: string }>();
    const selectedMember = memberSelection.generation === aliasScopeGeneration ? memberSelection.id : "";
    const [settingsWarning, setSettingsWarning] = useState<string | null>(null);
    const [activeAliasIndex, setActiveAliasIndex] = useState(0);
    const {
        hasGuild,
        listQuery: settingsListQuery,
        normalized: normalizedSettings,
        refetchAll: refetchAllSettings,
        refreshSingleSetting,
        viewTableTo,
    } = useGuildSettingsData();

    const aliasQuery = useQuery({
        ...bulkQueryOptions(LIST_ROLE_ALIASES.endpoint, {}),
        enabled: Boolean(session?.guild),
    });
    const managedRolesQuery = useQuery({
        ...bulkQueryOptions(LIST_AUTOROLE_ROLES.endpoint, {}),
        enabled: Boolean(session?.guild),
    });

    const aliasPermission = usePermission(coerceRoleCommandPath(ROLE_SET_ALIAS_COMMAND), { showDialogOnError: false, enabled: Boolean(session?.guild) });
    const bulkAutorolePermission = usePermission(coerceRoleCommandPath(ROLE_AUTOASSIGN_COMMAND), { showDialogOnError: false, enabled: Boolean(session?.guild) });

    const createSelfRolePermission = usePermission(["self", "create"], { showDialogOnError: false, enabled: Boolean(session?.guild) });
    const removeSelfRolePermission = usePermission(["role", "removeassignablerole"], { showDialogOnError: false, enabled: Boolean(session?.guild) });
    const canEditSelfRoles = Boolean(createSelfRolePermission.permission?.success || removeSelfRolePermission.permission?.success);
    const canManageAliases = Boolean(aliasPermission.permission?.success);
    // IAEndpoints.autorole and autoroleall share the IA/IA_STAFF alliance-aware permission.
    // The Discord autoassign command has that annotation; Discord autorole does not.
    const canRunSingleAutorole = Boolean(bulkAutorolePermission.permission?.success);
    const canRunBulkAutorole = canRunSingleAutorole;
    const autorole = useAutoroleWorkflow(canRunSingleAutorole, canRunBulkAutorole, () => {
        void aliasQuery.refetch();
        void managedRolesQuery.refetch();
    });
    const singleResult = autorole.single?.target === selectedMember ? autorole.single.preview ?? autorole.single.applied : undefined;
    const bulkResult = autorole.bulk?.preview ?? autorole.bulk?.applied;
    const managedRolePermissionMode: ManagedRolePermissionMode = bulkAutorolePermission.error
        ? "error"
        : canRunBulkAutorole
        ? "ready"
        : "readonly";

    const aliasEntries = useMemo(
        () => buildRoleAliasEntries(aliasQuery.data?.data as WebRoleAliases | null | undefined),
        [aliasQuery.data?.data],
    );
    const managedRoles = useMemo(
        () => managedRolesQuery.data?.data as AutoRoleManagedRoles | null | undefined,
        [managedRolesQuery.data?.data],
    );
    const knownRoleNames = useMemo(
        () => mergeRoleNameMaps(singleResult?.role_names, bulkResult?.role_names, aliasQuery.data?.data?.discord_role_names as Record<string, string> | undefined),
        [aliasQuery.data?.data?.discord_role_names, singleResult?.role_names, bulkResult?.role_names],
    );
    const autoRoleSettingsSubset = useMemo(
        () => deriveSettingsSubsetModel(normalizedSettings.rows, AUTO_ROLE_SETTING_KEYS),
        [normalizedSettings.rows],
    );

    const allianceIds = useMemo(() => {
        const ids = new Set<number>();

        aliasEntries.forEach((entry) => {
            entry.mappings.forEach((mapping) => addAllianceId(ids, mapping.allianceId));
        });
        (managedRoles?.alliance_roles ?? []).forEach((entry) => addAllianceId(ids, entry.alliance_id));

        if (singleResult) {
            singleResult.create_roles.forEach(id => addAllianceId(ids, id));
            collectAllianceIdsFromIssues(ids, singleResult.execution_issues);
            collectAllianceIdsFromMemberResult(ids, singleResult.result);
        }

        if (bulkResult) {
            bulkResult.create_roles.forEach(id => addAllianceId(ids, id));
            collectAllianceIdsFromIssues(ids, bulkResult.execution_issues);
            bulkResult.results.forEach(result => {
                result.create_roles.forEach(id => addAllianceId(ids, id));
                collectAllianceIdsFromIssues(ids, result.issues);
                collectAllianceIdsFromIssues(ids, result.execution_issues);
            });
        }

        return Array.from(ids).sort((left, right) => left - right);
    }, [aliasEntries, bulkResult, managedRoles?.alliance_roles, singleResult]);

    const nationIds = useMemo(() => {
        const ids = new Set<number>();

        if (singleResult) {
            collectNationIdsFromMemberResult(ids, singleResult.result);
        }

        return Array.from(ids).sort((left, right) => left - right);
    }, [singleResult]);

    const allianceSelection = useMemo(() => buildEntitySelection(allianceIds, "AA:"), [allianceIds]);
    const allianceNamesQuery = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, {
            type: "DBAlliance",
            selection_str: allianceSelection,
            columns: ALLIANCE_NAME_QUERY_COLUMNS,
        }),
        enabled: Boolean(session?.guild) && allianceIds.length > 0,
    });
    const allianceNames = useMemo(() => ({
        ...Object.fromEntries((session?.guild_alliances ?? []).map((id, index) => [String(id), session?.guild_alliances_names?.[index] ?? `AA:${id}`])),
        ...parseEntityNames(allianceNamesQuery.data?.data as WebTable | null | undefined),
    }), [allianceNamesQuery.data?.data, session?.guild_alliances, session?.guild_alliances_names]);
    const nationSelection = useMemo(() => buildEntitySelection(nationIds), [nationIds]);
    const nationNamesQuery = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, {
            type: "DBNation",
            selection_str: nationSelection,
            columns: NATION_NAME_QUERY_COLUMNS,
        }),
        enabled: Boolean(session?.guild) && nationIds.length > 0,
    });
    const nationNames = useMemo(
        () => parseEntityNames(nationNamesQuery.data?.data as WebTable | null | undefined),
        [nationNamesQuery.data?.data],
    );

    const permissionMessages = useMemo(() => {
        const messages: string[] = [];
        if (aliasPermission.error) {
            messages.push(`Role alias permission lookup failed: ${aliasPermission.error}`);
        }
        return messages;
    }, [aliasPermission.error]);

    const normalizedAliasSearch = aliasSearch.trim().toLowerCase();
    const filteredAliasEntries = useMemo(() => {
        return aliasEntries.filter((entry) => {
            if (aliasFilterMode === "mapped" && entry.mappingCount === 0) {
                return false;
            }

            if (aliasFilterMode === "unmapped" && entry.mappingCount !== 0) return false;
            if (aliasFilterMode === "invalid" && !entry.isInvalid) {
                return false;
            }

            return matchesRoleAliasSearch(entry, normalizedAliasSearch, allianceNames, knownRoleNames);
        });
    }, [aliasEntries, aliasFilterMode, allianceNames, knownRoleNames, normalizedAliasSearch]);

    const refreshAliases = useCallback(() => {
        void aliasQuery.refetch();
    }, [aliasQuery]);

    const handleAliasSearchChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
        setAliasSearch(event.target.value);
    }, []);
    const handleAliasSearchClear = useCallback(() => {
        setAliasSearch("");
    }, []);

    const handleAliasFilterChange = useCallback((value: string) => {
        if (value === "all" || value === "mapped" || value === "unmapped" || value === "invalid") {
            setAliasFilterMode(value);
        }
    }, []);

    const refreshManagedRoles = useCallback(() => {
        void managedRolesQuery.refetch();
    }, [managedRolesQuery]);

    const handleRefreshAutoRoleSetting = useCallback((settingKey: string) => {
        void refreshSingleSetting(settingKey).then((errorMessage) => {
            setSettingsWarning(errorMessage);
        });
    }, [refreshSingleSetting]);

    const { openEditDialog: openAutoRoleSettingEditDialog, openHelpDialog: openAutoRoleSettingHelpDialog } = useGuildSettingDialogs(handleRefreshAutoRoleSetting);

    const handleRefreshAutoRoleSettings = useCallback(() => {
        setSettingsWarning(null);
        refetchAllSettings();
    }, [refetchAllSettings]);

    const handleSidebarModeChange = useCallback((nextMode: LocalSidebarMode) => {
        setSidebarMode(nextMode);
    }, []);

    const handleManagedRolesResponse = useCallback((_result: { data: unknown }) => {
        refreshManagedRoles();
    }, [refreshManagedRoles]);

    const selectMember = (id: string) => {
        const selection = exactMemberId(id) || id;
        setMemberSelection({ generation: aliasScopeGeneration, id: selection });
        if (selection !== selectedMember) { autorole.clearMember(); setRepairContext(undefined); }
    };
    const previewMember = (member: string, label?: string) => {
        if (aliasScopeGeneration !== getScopeGeneration() || isScopeTransitioning() || !canRunSingleAutorole || autorole.pending) return;
        setMemberSelection({ generation: aliasScopeGeneration, id: member });
        setRepairContext(label ? { generation: aliasScopeGeneration, label } : undefined);
        setAutoroleScope("member");
        void autorole.run("member", member);
        requestAnimationFrame(() => document.getElementById(ROLE_SIDEBAR_SECTION_IDS.autorole)?.scrollIntoView({ block: "start" }));
    };
    const openAliasDialog = useCallback((target: AliasDialogTarget) => {
        const generation = aliasScopeGeneration;
        if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
        const membershipAlias = ["REGISTERED", "MEMBER", "APPLICANT"].includes(target.entry.roleName);
        showDialog(
            target.entry.roleName,
            <RoleAliasEditor
                key={`${target.entry.ordinal}:${target.mapping?.key ?? "new"}:${generation}`}
                target={target}
                allianceNames={allianceNames}
                generation={generation}
                initialMember={selectedMember}
                onPreviewMember={canRunSingleAutorole && membershipAlias && !autorole.pending ? (member, label) => {
                    if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
                    hideDialog();
                    // A replacement can invalidate a role-name search; retain the relevant alias instead of an empty list.
                    if (aliasSearch.trim() && !target.entry.roleName.toLowerCase().includes(aliasSearch.trim().toLowerCase())) setAliasSearch(target.entry.roleName);
                    previewMember(member, label);
                } : undefined}
            />,
        );
    }, [aliasScopeGeneration, allianceNames, canRunSingleAutorole, hideDialog, showDialog, selectedMember, aliasSearch, autorole.pending, previewMember]);

    const openAdvancedAliasCommand = useCallback(() => {
        if (!canManageAliases || aliasScopeGeneration !== getScopeGeneration() || isScopeTransitioning()) return;
        showDialog("Role alias command", (
            <CommandDialogForm
                commandPath={coerceRoleCommandPath(ROLE_SET_ALIAS_COMMAND)}
                initialValues={{}}
                description="Removing an alias without selecting an alliance removes every mapping for that alias."
                actionsLayout="sticky"
                onReadback={refreshAliases}
            />
        ));
    }, [aliasScopeGeneration, canManageAliases, refreshAliases, showDialog]);

    const openAliasPrimaryAction = useCallback((entry: RoleAliasEntry) => {
        if (!canManageAliases && !entry.mappingCount) return;
        openAliasDialog({ entry, mapping: getAliasKeyboardMapping(entry, normalizedAliasSearch, allianceNames, knownRoleNames, aliasFilterMode === "invalid") });
    }, [canManageAliases, openAliasDialog, normalizedAliasSearch, allianceNames, knownRoleNames, aliasFilterMode]);

    const aliasKeyboardResetKey = useMemo(() => `${aliasSearch}\u0001${aliasFilterMode}`, [aliasFilterMode, aliasSearch]);
    const setAliasRowRef = useCallback((rowKey: string, node: HTMLElement | null) => {
        aliasRowRefs.current[rowKey] = node;
    }, []);
    const aliasRowRefHandlers = useMemo(
        () => filteredAliasEntries.map((entry) => (node: HTMLElement | null) => setAliasRowRef(String(entry.ordinal), node)),
        [filteredAliasEntries, setAliasRowRef],
    );
    const scrollAliasIndexIntoView = useCallback((index: number) => {
        const entry = filteredAliasEntries[index];
        if (!entry) {
            return;
        }

        aliasRowRefs.current[String(entry.ordinal)]?.scrollIntoView({ block: "nearest" });
    }, [filteredAliasEntries]);
    const getAliasKeyboardItemId = useCallback((entry: RoleAliasEntry, _index: number) => `role-alias-option-${entry.ordinal}`, []);
    const aliasKeyboardActions = useMemo(() => [{
        trigger: "enter" as const,
        isEnabled: (entry: RoleAliasEntry) => Boolean(entry.mappingCount || (canManageAliases && entry.isKnownRole)),
        run: (entry: RoleAliasEntry) => openAliasPrimaryAction(entry),
    }], [canManageAliases, openAliasPrimaryAction]);
    const aliasKeyboard = usePageSearchListKeyboard({
        enabled: hasGuild && !aliasQuery.isLoading && !aliasQuery.error,
        scopeRef: aliasSectionScopeRef,
        searchRef: aliasSearchRef,
        searchValue: aliasSearch,
        onSearchValueChange: setAliasSearch,
        onSearchClear: handleAliasSearchClear,
        items: filteredAliasEntries,
        activeIndex: activeAliasIndex,
        onActiveIndexChange: setActiveAliasIndex,
        getItemId: getAliasKeyboardItemId,
        listboxLabel: "Role alias results",
        scrollToIndex: scrollAliasIndexIntoView,
        resetActiveIndexKey: aliasKeyboardResetKey,
        actions: aliasKeyboardActions,
    });

    const pageHeaderConfig = useMemo<PageHeaderConfig | null>(() => {
        if (!session?.guild) {
            return null;
        }

        return {
            title: <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">Role management</h1>,
        } satisfies PageHeaderConfig;
    }, [session?.guild]);

    const managedRoleReadOnlyMessage = bulkAutorolePermission.error ?? "Requires automatic role permission.";
    const managedRoleCanWrite = managedRolePermissionMode === "ready";
    const getAllianceRoleLabel = useCallback((entry: AllianceRoleEntry) => formatAllianceLabel(entry.alliance_id, allianceNames), [allianceNames]);
    const getAllianceRoleRemoveArgs = useCallback((entry: AllianceRoleEntry) => ({ alliance: String(entry.alliance_id) }), []);
    const getCityRoleLabel = useCallback((entry: CityRoleEntry) => formatCityRoleRangeLabel(entry.range_start, entry.range_end), []);
    const getCityRoleRemoveArgs = useCallback((entry: CityRoleEntry) => ({ range: formatCityRoleRangeLabel(entry.range_start, entry.range_end) }), []);
    const getTaxRoleLabel = useCallback((entry: TaxRoleEntry) => formatTaxRoleRateLabel(entry.money_rate, entry.rss_rate), []);
    const getTaxRoleRemoveArgs = useCallback((entry: TaxRoleEntry) => ({ rate: formatTaxRoleRateLabel(entry.money_rate, entry.rss_rate) }), []);
    const managedRoleSummary = useMemo(() => summarizeManagedRoles(managedRoles), [managedRoles]);
    const autoRoleSettingItems = useMemo(() => autoRoleSettingsSubset.flattenedItems.flatMap((item) => {
        if (item.kind !== "setting") {
            return [];
        }

        return [{
            id: getRoleSettingSectionId(item.row.settingKey),
            label: item.row.settingKey,
            title: `${item.row.settingKey} - ${item.row.metadata.helpShort}`,
            status: getRoleSettingSidebarStatus(item.row),
        } satisfies RolesSidebarItem];
    }), [autoRoleSettingsSubset.flattenedItems]);
    const sidebarSections = useMemo<RolesSidebarSection[]>(() => {
        const sections: RolesSidebarSection[] = [
            { id: ROLE_SIDEBAR_SECTION_IDS.autorole, label: "Automatic roles" },
            ...(canEditSelfRoles ? [{ id: ROLE_SIDEBAR_SECTION_IDS.selfRoles, label: "Self-assignable roles" }] : []),
            { id: ROLE_SIDEBAR_SECTION_IDS.aliases, label: "Role aliases", meta: filteredAliasEntries.length },
            {
                id: ROLE_SIDEBAR_SECTION_IDS.managedRoles,
                label: "Alliance, city, and tax roles",
                meta: managedRoleSummary.total,
                items: managedRolesQuery.isLoading || managedRolesQuery.error
                    ? []
                    : [
                        { id: ROLE_SIDEBAR_SECTION_IDS.managedAlliance, label: "Alliance roles", meta: managedRoleSummary.allianceRoles },
                        { id: ROLE_SIDEBAR_SECTION_IDS.managedCity, label: "City roles", meta: managedRoleSummary.cityRoles },
                        { id: ROLE_SIDEBAR_SECTION_IDS.managedTax, label: "Tax roles", meta: managedRoleSummary.taxRoles },
                    ],
            },
            {
                id: ROLE_SIDEBAR_SECTION_IDS.settings,
                label: "Automatic role settings",
                meta: autoRoleSettingsSubset.presentRows.length,
                items: autoRoleSettingItems,
            },
        ];

        return sections;
    }, [canEditSelfRoles, autoRoleSettingItems, autoRoleSettingsSubset.presentRows.length, filteredAliasEntries.length, managedRoleSummary, managedRolesQuery.error, managedRolesQuery.isLoading]);
    const sidebarSectionIds = useMemo(
        () => sidebarSections.flatMap((section) => [section.id, ...(section.items ?? []).map((item) => item.id)]),
        [sidebarSections],
    );
    const { activeSectionId, getSectionRef, scrollToSection } = useDocumentSectionNavigation(sidebarSectionIds, {
        activationOffset: 192,
    });
    const handleSelectSidebarSection = useCallback((sectionId: string) => {
        scrollToSection(sectionId);
    }, [scrollToSection]);
    const sidebarItems = useMemo(() => buildRolesSidebarItems({
        sections: sidebarSections,
        activeSectionId,
        onSelect: handleSelectSidebarSection,
    }), [activeSectionId, handleSelectSidebarSection, sidebarSections]);
    const renderAutoRoleSettingItem = useCallback(({ item, defaultNode }: { item: Parameters<NonNullable<React.ComponentProps<typeof SettingsSubsetSection>["renderItem"]>>[0]["item"]; index: number; defaultNode: ReactNode }) => {
        if (item.kind !== "setting") {
            return defaultNode;
        }

        return (
            <SectionAnchor
                key={item.key}
                sectionId={getRoleSettingSectionId(item.row.settingKey)}
                getSectionRef={getSectionRef}
            >
                {defaultNode}
            </SectionAnchor>
        );
    }, [getSectionRef]);
    const sidebarHeaderContent = useMemo(() => (
        <LocalSidebarModeTabs
            localLabel="Roles"
            mode={sidebarMode}
            isRefreshing={aliasQuery.isFetching || managedRolesQuery.isFetching || settingsListQuery.isFetching || allianceNamesQuery.isFetching || nationNamesQuery.isFetching}
            onModeChange={handleSidebarModeChange}
        />
    ), [aliasQuery.isFetching, allianceNamesQuery.isFetching, handleSidebarModeChange, managedRolesQuery.isFetching, nationNamesQuery.isFetching, settingsListQuery.isFetching, sidebarMode]);
    const rolesSidebarConfig = useMemo<SidebarNavConfig>(() => buildRolesSidebarConfig({
        items: sidebarItems,
        headerContent: sidebarHeaderContent,
        hasGuild,
    }), [hasGuild, sidebarHeaderContent, sidebarItems]);
    const mainSidebarConfig = useMemo<SidebarNavConfig | null>(() => {
        if (!defaultSidebar) {
            return null;
        }

        return {
            ...defaultSidebar,
            headerContent: sidebarHeaderContent,
        };
    }, [defaultSidebar, sidebarHeaderContent]);
    const activeSidebarConfig = sidebarMode === "local" ? rolesSidebarConfig : mainSidebarConfig;

    usePageSidebar(activeSidebarConfig);
    usePageHeader(pageHeaderConfig);

    if (!hasGuild) {
        return <LoginPickerPage />;
    }

    return (
        <div className="pb-6">
            <div className="w-full px-2.5 sm:px-3.5">
                <div className="space-y-5">
                    {permissionMessages.length > 0 ? (
                        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-950 dark:text-amber-200">
                            {permissionMessages.join(" | ")}
                        </div>
                    ) : null}

                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.autorole} getSectionRef={getSectionRef}>
                        <PageSection title="Automatic roles">
                            <AutoroleActivity workflow={autorole} scope={autoroleScope} setScope={setAutoroleScope}
                                member={selectedMember} setMember={selectMember}
                                context={repairContext?.generation === aliasScopeGeneration ? repairContext.label : undefined}
                                clearContext={() => setRepairContext(undefined)}
                                canMember={canRunSingleAutorole} canGuild={canRunBulkAutorole}
                                memberDenial={bulkAutorolePermission.error ?? (bulkAutorolePermission.isFetching ? "Checking permission…" : undefined)} guildDenial={bulkAutorolePermission.error ?? (bulkAutorolePermission.isFetching ? "Checking permission…" : undefined)}
                                names={{ roleNames: knownRoleNames, allianceNames, nationNames }}
                                onMember={id => previewMember(id)} />
                        </PageSection>
                    </SectionAnchor>

                    {canEditSelfRoles && <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.selfRoles} getSectionRef={getSectionRef}>
                        <AssignableRolesPolicy key={aliasScopeGeneration}
                            row={normalizedSettings.rows.find(row => row.settingKey === ASSIGNABLE_ROLE_SETTING)}
                            canAdd={Boolean(createSelfRolePermission.permission?.success)}
                            canRemove={Boolean(removeSelfRolePermission.permission?.success)}
                            roleNames={aliasQuery.data?.data?.discord_role_names as Record<string, string> | undefined}
                            loading={settingsListQuery.isLoading || aliasQuery.isLoading}
                            fetching={settingsListQuery.isFetching || aliasQuery.isFetching || createSelfRolePermission.isFetching || removeSelfRolePermission.isFetching}
                            failed={Boolean(settingsListQuery.error || aliasQuery.error)}
                            refresh={() => refreshSingleSetting(ASSIGNABLE_ROLE_SETTING)}
                            refreshDirectory={async () => {
                                const result = await aliasQuery.refetch();
                                return result.error ? undefined : result.data?.data?.discord_role_names as Record<string, string> | undefined;
                            }}
                        />
                    </SectionAnchor>}

                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.aliases} getSectionRef={getSectionRef}>
                        <div ref={aliasSectionScopeRef}>
                            <PageSection
                                title="Role aliases"
                                actions={(
                                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        <SearchBar
                                            ref={aliasSearchRef}
                                            value={aliasSearch}
                                            onChange={handleAliasSearchChange}
                                            onClear={handleAliasSearchClear}
                                            onKeyDown={aliasKeyboard.onSearchKeyDown}
                                            placeholder="Search aliases and roles"
                                            className="min-w-36 flex-1 sm:w-56 sm:flex-none"
                                            inputProps={aliasKeyboard.searchInputProps}
                                        />
                                        <Select aria-label="Filter role aliases" value={aliasFilterMode} onChange={event => handleAliasFilterChange(event.target.value)}>
                                            <option value="all">All aliases</option>
                                            <option value="mapped">Mapped</option>
                                            <option value="unmapped">Unmapped</option>
                                            <option value="invalid">Missing roles</option>
                                        </Select>
                                        <Button type="button" variant="ghost" size="iconSm" aria-label="Refresh aliases" title="Refresh aliases" onClick={refreshAliases} disabled={aliasQuery.isFetching}>
                                            <RefreshCw size={14}/>
                                        </Button>
                                        {canManageAliases && <Button type="button" variant="ghost" size="sm" onClick={openAdvancedAliasCommand}>Command</Button>}
                                    </div>
                                )}
                            >
                                {aliasQuery.isLoading ? (
                                    <div className="py-4"><Loading variant="ripple" /></div>
                                ) : aliasQuery.error ? (
                                    <div className="text-sm text-destructive">Failed to load role aliases: {aliasQuery.error.message}</div>
                                ) : filteredAliasEntries.length > 0 ? (
                                    <div {...aliasKeyboard.listProps} className="divide-y divide-border/60">
                                        <div aria-hidden="true" className="hidden grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-1 pb-1 text-xs font-medium text-muted-foreground sm:grid">
                                            <span>Locutus alias</span>
                                            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] gap-2"><span>Alliance scope</span><span>Discord role</span></div>
                                        </div>
                                        {filteredAliasEntries.map((entry, index) => (
                                            <div
                                                key={entry.ordinal}
                                                ref={aliasRowRefHandlers[index]}
                                                {...aliasKeyboard.getItemProps(entry, index)}
                                                className={aliasKeyboard.activeIndex === index ? "bg-primary/5 ring-1 ring-inset ring-primary/35" : undefined}
                                            >
                                                <RoleAliasRow
                                                    entry={entry}
                                                    allianceNames={allianceNames}
                                                    registeredAlliances={session?.guild_alliances ?? []}
                                                    canEdit={canManageAliases}
                                                    onOpenAliasDialog={openAliasDialog}
                                                />
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="text-sm text-muted-foreground">No alias rows match the current filters.</div>
                                )}
                            </PageSection>
                        </div>
                    </SectionAnchor>

                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.managedRoles} getSectionRef={getSectionRef}>
                        <PageSection title="Alliance, city, and tax roles">
                            {managedRolePermissionMode !== "ready" ? (
                                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-950 dark:text-amber-200">
                                    {managedRoleReadOnlyMessage}
                                </div>
                            ) : null}
                            {managedRolesQuery.isLoading ? (
                                <div className="py-4"><Loading variant="ripple" /></div>
                            ) : managedRolesQuery.error ? (
                                <div className="text-sm text-destructive">Failed to load managed roles: {managedRolesQuery.error.message}</div>
                            ) : (
                                <div className="space-y-3 divide-y divide-border/60">
                                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.managedAlliance} getSectionRef={getSectionRef}>
                                        <ManagedRoleBlock
                                            key={aliasScopeGeneration}
                                            title="Alliance roles"
                                            addForm={managedRoleCanWrite ? (
                                                <ApiFormInputs
                                                    endpoint={ADD_ALLIANCE_ROLE}
                                                    submissionMode="write"
                                                    label="Add alliance role"
                                                    handle_response={handleManagedRolesResponse}
                                                />
                                            ) : null}
                                            emptyMessage="No alliance roles."
                                            items={managedRoles?.alliance_roles ?? []}
                                            getLabel={getAllianceRoleLabel}
                                            getRemoveArgs={getAllianceRoleRemoveArgs}
                                            roleNames={knownRoleNames}
                                            removeEndpoint={REMOVE_ALLIANCE_ROLE}
                                            canManage={managedRoleCanWrite}
                                            onManagedRolesChanged={refreshManagedRoles}
                                        />
                                    </SectionAnchor>

                                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.managedCity} getSectionRef={getSectionRef}>
                                        <ManagedRoleBlock
                                            key={aliasScopeGeneration}
                                            title="City roles"
                                            addForm={managedRoleCanWrite ? (
                                                <ApiFormInputs
                                                    endpoint={ADD_CITY_ROLE}
                                                    submissionMode="write"
                                                    label="Add city role"
                                                    handle_response={handleManagedRolesResponse}
                                                />
                                            ) : null}
                                            emptyMessage="No city roles."
                                            items={managedRoles?.city_roles ?? []}
                                            getLabel={getCityRoleLabel}
                                            getRemoveArgs={getCityRoleRemoveArgs}
                                            roleNames={knownRoleNames}
                                            removeEndpoint={REMOVE_CITY_ROLE}
                                            canManage={managedRoleCanWrite}
                                            onManagedRolesChanged={refreshManagedRoles}
                                        />
                                    </SectionAnchor>

                                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.managedTax} getSectionRef={getSectionRef}>
                                        <ManagedRoleBlock
                                            key={aliasScopeGeneration}
                                            title="Tax roles"
                                            addForm={managedRoleCanWrite ? (
                                                <ApiFormInputs
                                                    endpoint={ADD_TAX_ROLE}
                                                    submissionMode="write"
                                                    label="Add tax role"
                                                    handle_response={handleManagedRolesResponse}
                                                />
                                            ) : null}
                                            emptyMessage="No tax roles."
                                            items={managedRoles?.tax_roles ?? []}
                                            getLabel={getTaxRoleLabel}
                                            getRemoveArgs={getTaxRoleRemoveArgs}
                                            roleNames={knownRoleNames}
                                            removeEndpoint={REMOVE_TAX_ROLE}
                                            canManage={managedRoleCanWrite}
                                            onManagedRolesChanged={refreshManagedRoles}
                                        />
                                    </SectionAnchor>
                                </div>
                            )}
                        </PageSection>
                    </SectionAnchor>

                    <SectionAnchor sectionId={ROLE_SIDEBAR_SECTION_IDS.settings} getSectionRef={getSectionRef}>
                        <SettingsSubsetSection
                            title="Automatic role settings"
                            className="min-w-0"
                            subset={autoRoleSettingsSubset}
                            emptyMessage="No automatic role settings available for this server."
                            renderAs="section"
                            showAvailabilitySummary={false}
                            warning={settingsWarning}
                            schemaErrorCount={normalizedSettings.schemaErrors.length}
                            rowParseErrorCount={normalizedSettings.rowParseErrors.length}
                            isLoading={settingsListQuery.isLoading}
                            error={settingsListQuery.error}
                            onRefreshAll={handleRefreshAutoRoleSettings}
                            onRefreshSetting={handleRefreshAutoRoleSetting}
                            onEdit={openAutoRoleSettingEditDialog}
                            onShowHelp={openAutoRoleSettingHelpDialog}
                            viewTableTo={viewTableTo}
                            renderItem={renderAutoRoleSettingItem}
                        />
                    </SectionAnchor>
                </div>
            </div>
        </div>
    );
}
