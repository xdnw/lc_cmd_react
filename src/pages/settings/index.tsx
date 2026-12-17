import { useMemo, useState, useCallback, useEffect, useRef, type ChangeEvent, type ComponentProps, type Dispatch, type KeyboardEventHandler, type ReactNode, type RefObject, type SetStateAction } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { useLocation } from "react-router-dom";
import SearchBar from "@/components/cmd/SearchBar";
import LocalSidebarModeTabs, { type LocalSidebarMode } from "@/components/layout/LocalSidebarModeTabs";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { usePageHeader, type PageHeaderConfig } from "@/components/layout/PageHeaderContext";
import { useDefaultPageSidebar, usePageSidebar } from "@/components/layout/PageSidebarContext";
import usePageSearchListKeyboard from "@/components/layout/usePageSearchListKeyboard";
import {
    type SidebarNavConfig,
    type SidebarNavItem,
} from "@/components/layout/SidebarNav";
import Loading from "@/components/ui/loading";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ClipboardCheck, Ellipsis, RefreshCw, Table2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
    WINDOW_DYNAMIC_VIRTUOSO_OVERSCAN,
    WINDOW_DYNAMIC_VIRTUOSO_VIEWPORT,
} from "@/components/ui/virtuosoTuning";
import SettingsFlattenedItem from "./components/SettingsFlattenedItem";
import {
    SETTINGS_ROW_ITEM_HEIGHT,
    deriveSettingsBrowserRows,
    type FlattenedSettingsItem,
    getSettingsVisibleContext,
    getSettingCategoryTitle,
    parseSettingsPageSearchParams,
    type SettingsBrowserCounts,
    type SettingsBrowserState,
} from "./settingsDomain";
import { useDefenseChannelChoices } from "./defenseChannelChoices";
import { useGuildSettingsData } from "./useGuildSettingsData";
import { useGuildSettingDialogs } from "./useGuildSettingDialogs";
import SettingsValidationDialog from "./components/SettingsValidationDialog";
import LoginPickerPage from "../login_picker";

type SearchBarInputProps = NonNullable<ComponentProps<typeof SearchBar>["inputProps"]>;

function SettingsHeaderControls({
    browserState,
    counts,
    viewTableTo,
    searchRef,
    searchInputProps,
    onSearchKeyDown,
    searchHint,
    onBrowserStateChange,
    onOpenValidationDialog,
    onRefresh,
    isRefreshing,
}: {
    browserState: SettingsBrowserState;
    counts: SettingsBrowserCounts;
    viewTableTo: string;
    searchRef: RefObject<HTMLInputElement | null>;
    searchInputProps: SearchBarInputProps;
    onSearchKeyDown: KeyboardEventHandler<HTMLInputElement>;
    searchHint: ReactNode;
    onBrowserStateChange: Dispatch<SetStateAction<SettingsBrowserState>>;
    onOpenValidationDialog: () => void;
    onRefresh: () => void;
    isRefreshing: boolean;
}) {
    const updateState = useCallback((updater: (currentState: SettingsBrowserState) => SettingsBrowserState) => {
        onBrowserStateChange((currentState) => updater(currentState));
    }, [onBrowserStateChange]);

    const handleSearchChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
        const nextQuery = event.target.value;
        updateState((currentState) => ({
            ...currentState,
            query: nextQuery,
            sort: nextQuery.trim() ? "relevance" : "category",
        }));
    }, [updateState]);

    const handleSearchClear = useCallback(() => {
        updateState((currentState) => ({
            ...currentState,
            query: "",
            sort: "category",
        }));
    }, [updateState]);

    const view = browserState.invalid === "only" ? "invalid" : browserState.unsupported === "only" ? "raw"
        : browserState.channelType === "only" ? "channels" : browserState.hasValue === "only" ? "configured"
        : browserState.hasValue === "exclude" ? "unset" : "all";
    const changeAvailability = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
        const availability = event.target.value as SettingsBrowserState["availability"];
        updateState(current => ({ ...current, availability }));
    }, [updateState]);
    const changeView = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
        const value = event.target.value;
        updateState(current => ({
            ...current,
            invalid: value === "invalid" ? "only" : "all",
            unsupported: value === "raw" ? "only" : "all",
            channelType: value === "channels" ? "only" : "all",
            hasValue: value === "configured" ? "only" : value === "unset" ? "exclude" : "all",
        }));
    }, [updateState]);
    return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h1 className="sr-only">Server Settings</h1>
            <div className="order-1 min-w-0 flex-1 basis-28">
                <SearchBar
                    ref={searchRef}
                    value={browserState.query}
                    onChange={handleSearchChange}
                    onClear={handleSearchClear}
                    onKeyDown={onSearchKeyDown}
                    placeholder="Search settings"
                    className="border-border/70 bg-background px-2 pr-8 text-sm"
                    hint={searchHint}
                    inputProps={searchInputProps}
                />
            </div>
            <div className="order-3 flex w-full min-w-0 items-center gap-1.5 sm:order-2 sm:w-auto sm:gap-2">
                <Select className="flex-1 sm:flex-none" aria-label="Filter settings" value={view} onChange={changeView}>
                    <option value="all">All settings</option>
                    <option value="configured">Set here</option>
                    <option value="unset">Not set here</option>
                    <option value="invalid">Needs repair</option>
                    <option value="channels">Channel settings</option>
                    <option value="raw">Text input settings</option>
                </Select>
                <Select className="flex-1 sm:flex-none" aria-label="Filter by edit status" value={browserState.availability} onChange={changeAvailability}>
                    <option value="all">Any edit status</option>
                    <option value="available">Can edit</option>
                    <option value="unavailable">Cannot edit</option>
                </Select>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-live="polite">
                    {counts.visibleRows === counts.totalRows ? `${counts.totalRows} settings` : `${counts.visibleRows} of ${counts.totalRows}`}
                </span>
            </div>
            <div className="order-2 flex shrink-0 items-center gap-1 sm:order-3">
                <Button variant="outline" size="sm" className="max-sm:min-h-9 pointer-coarse:min-h-9" onClick={onOpenValidationDialog} disabled={counts.hasValueRows === 0} aria-label="Check settings" title="Check settings">
                    <ClipboardCheck size={14} aria-hidden="true" />
                    <span>Check<span className="hidden sm:inline"> settings</span></span>
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="max-sm:min-h-9 max-sm:min-w-9 pointer-coarse:min-h-9 pointer-coarse:min-w-9" aria-label="More settings actions" title="More settings actions">
                            <Ellipsis size={16} aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={onRefresh} disabled={isRefreshing}>
                            <RefreshCw size={14} className="mr-2" aria-hidden="true" /> Refresh settings
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                            <ContextPreservingLink to={viewTableTo}>
                                <Table2 size={14} className="mr-2" aria-hidden="true" /> Open settings table
                            </ContextPreservingLink>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    );
}

function buildSettingsSidebarConfig({
    hasGuild,
    isLoading,
    hasError,
    headerContent,
    items,
}: {
    hasGuild: boolean;
    isLoading: boolean;
    hasError: boolean;
    headerContent: ReactNode;
    items: SidebarNavItem[];
}): SidebarNavConfig {
    return {
        ariaLabel: "Setting categories",
        layout: "tree",
        headerContent,
        items,
        emptyMessage: !hasGuild
            ? "Select a server to browse settings."
            : isLoading
                ? "Loading settings navigation..."
                : hasError
                    ? "Failed to load settings navigation."
                    : "No settings available.",
        mobileTriggerValue: "Categories",
        mobileButtonLabel: "Categories",
        mobileSheetTitle: "Categories",
        mobileSheetSubtitle: "Server Settings",
    };
}

export default function SettingsPage() {
    const location = useLocation();
    const defaultSidebar = useDefaultPageSidebar();
    const pageScopeRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const virtuosoRef = useRef<VirtuosoHandle | null>(null);
    const searchState = useMemo(() => parseSettingsPageSearchParams(new URLSearchParams(location.search)), [location.search]);
    const [browserState, setBrowserState] = useState<SettingsBrowserState>(() => searchState.browserState);
    const [sidebarMode, setSidebarMode] = useState<LocalSidebarMode>("local");
    const [perSettingWarning, setPerSettingWarning] = useState<string | null>(null);
    const [visibleIndex, setVisibleIndex] = useState(0);
    const [highlightedSettingKey, setHighlightedSettingKey] = useState<string | null>(null);
    const [pendingScrollIndex, setPendingScrollIndex] = useState<number | null>(null);
    const [pendingFocusSettingKey, setPendingFocusSettingKey] = useState<string | null>(searchState.focusSettingKey);
    const [validationDialogOpen, setValidationDialogOpen] = useState(false);
    const {
        hasGuild,
        listQuery,
        normalized,
        refetchAll,
        refreshSingleSetting,
        viewTableTo,
    } = useGuildSettingsData();
    const { channels: channelDirectory } = useDefenseChannelChoices(hasGuild && normalized.rows.some(row => row.flags.isChannelType && !row.value.unreadable && (row.value.hasValue || row.value.inherited)));
    const { openEditDialog, openHelpDialog, openClearDialog } = useGuildSettingDialogs(refreshSingleSetting, normalized.rows);
    const validationRows = useMemo(
        () => normalized.rows.filter((row) => row.value.hasValue),
        [normalized.rows],
    );
    const openValidationDialog = useCallback(() => {
        setValidationDialogOpen(true);
    }, []);
    const inspectCheckedSetting = useCallback((settingKey: string) => {
        setValidationDialogOpen(false);
        setBrowserState(parseSettingsPageSearchParams(new URLSearchParams({ focus: settingKey })).browserState);
        setPendingFocusSettingKey(settingKey);
    }, []);

    const browserResult = useMemo(
        () => deriveSettingsBrowserRows(normalized.rows, browserState),
        [browserState, normalized.rows],
    );
    const settingsKeyboardResetKey = useMemo(() => [
        browserState.query,
        browserState.availability,
        browserState.invalid,
        browserState.unsupported,
        browserState.hasValue,
        browserState.channelType,
        browserState.sort,
    ].join("\u0001"), [browserState.availability, browserState.channelType, browserState.hasValue, browserState.invalid, browserState.query, browserState.sort, browserState.unsupported]);

    useEffect(() => {
        if (!searchState.focusSettingKey) {
            return;
        }

        setBrowserState(searchState.browserState);
        setPendingFocusSettingKey(searchState.focusSettingKey);
    }, [searchState]);

    useEffect(() => {
        if (!highlightedSettingKey) {
            return;
        }

        const timeoutId = window.setTimeout(() => {
            setHighlightedSettingKey((current) => (current === highlightedSettingKey ? null : current));
        }, 1800);

        return () => {
            window.clearTimeout(timeoutId);
        };
    }, [highlightedSettingKey]);

    const activeIndex = useMemo(() => {
        if (browserResult.flattenedItems.length === 0) {
            return 0;
        }

        return Math.min(visibleIndex, browserResult.flattenedItems.length - 1);
    }, [browserResult.flattenedItems.length, visibleIndex]);

    const visibleContext = useMemo(
        () => getSettingsVisibleContext(browserResult.flattenedItems, activeIndex),
        [activeIndex, browserResult.flattenedItems],
    );

    const handleSettingsSearchValueChange = useCallback((nextQuery: string) => {
        setBrowserState((currentState) => ({
            ...currentState,
            query: nextQuery,
            sort: nextQuery.trim() ? "relevance" : "category",
        }));
    }, []);

    const handleSettingsSearchClear = useCallback(() => {
        setBrowserState((currentState) => ({
            ...currentState,
            query: "",
            sort: "category",
        }));
    }, []);

    const getSettingsKeyboardItemId = useCallback((item: FlattenedSettingsItem, _index: number) => `settings-option-${item.key}`, []);
    const settingsKeyboardActions = useMemo(() => [
        {
            trigger: "enter" as const,
            isEnabled: (item: FlattenedSettingsItem) => item.kind === "setting" && item.row.flags.isAllowed,
            run: (item: FlattenedSettingsItem) => {
                if (item.kind === "setting") {
                    openEditDialog(item.row);
                }
            },
        },
        {
            trigger: "delete-empty-search" as const,
            isEnabled: (item: FlattenedSettingsItem) => item.kind === "setting" && item.row.flags.isAllowed && item.row.value.hasValue && item.row.settingKey !== "MAIL_NEW_APPLICANTS",
            run: (item: FlattenedSettingsItem) => {
                if (item.kind === "setting") {
                    openClearDialog(item.row);
                }
            },
        },
    ], [openClearDialog, openEditDialog]);

    const settingsKeyboard = usePageSearchListKeyboard({
        enabled: hasGuild && !listQuery.isLoading && !listQuery.error,
        scopeRef: pageScopeRef,
        searchRef: searchInputRef,
        searchValue: browserState.query,
        onSearchValueChange: handleSettingsSearchValueChange,
        onSearchClear: handleSettingsSearchClear,
        items: browserResult.flattenedItems,
        activeIndex,
        onActiveIndexChange: setVisibleIndex,
        getItemId: getSettingsKeyboardItemId,
        listboxLabel: "Server settings results",
        scrollToIndex: setPendingScrollIndex,
        resetActiveIndexKey: settingsKeyboardResetKey,
        actions: settingsKeyboardActions,
    });

    const setVirtuosoInstance = useCallback((instance: VirtuosoHandle | null) => {
        virtuosoRef.current = instance;
    }, []);

    useEffect(() => {
        if (pendingScrollIndex == null) {
            return;
        }

        if (browserResult.flattenedItems.length === 0) {
            setPendingScrollIndex((current) => (current === pendingScrollIndex ? null : current));
            return;
        }

        const targetIndex = Math.min(pendingScrollIndex, browserResult.flattenedItems.length - 1);
        const frameId = window.requestAnimationFrame(() => {
            virtuosoRef.current?.scrollToIndex({
                index: targetIndex,
                align: "center",
                behavior: "auto",
            });
            setPendingScrollIndex((current) => (current === pendingScrollIndex ? null : current));
        });

        return () => {
            window.cancelAnimationFrame(frameId);
        };
    }, [browserResult.flattenedItems.length, pendingScrollIndex]);

    useEffect(() => {
        if (!pendingFocusSettingKey) {
            return;
        }

        if (
            browserState.query.trim() !== pendingFocusSettingKey
            || browserState.availability !== "all"
            || browserState.sort !== "relevance"
        ) {
            return;
        }

        const targetIndex = browserResult.flattenedItems.findIndex((item) => (
            item.kind === "setting" && item.row.settingKey === pendingFocusSettingKey
        ));

        if (targetIndex >= 0) {
            setVisibleIndex(targetIndex);
            setPendingScrollIndex(targetIndex);
            setHighlightedSettingKey(pendingFocusSettingKey);
            setPendingFocusSettingKey(null);
            setPerSettingWarning((current) => (
                current?.startsWith("Could not focus setting ") ? null : current
            ));
            return;
        }

        if (listQuery.isLoading || listQuery.isFetching) {
            return;
        }

        setPendingFocusSettingKey(null);
        setPerSettingWarning(`Could not focus setting "${pendingFocusSettingKey}" because it was not found in this server.`);
    }, [browserResult.flattenedItems, browserState.availability, browserState.query, browserState.sort, listQuery.isFetching, listQuery.isLoading, pendingFocusSettingKey]);

    const handleVisibleRangeChanged = useCallback(({ startIndex }: { startIndex: number; endIndex: number }) => {
        setVisibleIndex((current) => (current === startIndex ? current : startIndex));
    }, []);

    const handleSelectSidebarItem = useCallback((index: number) => {
        const targetItem = browserResult.flattenedItems[index];
        if (!targetItem) {
            return;
        }

        setVisibleIndex(index);
        setPendingScrollIndex(index);
        setHighlightedSettingKey(targetItem.kind === "setting" ? targetItem.row.settingKey : null);
    }, [browserResult.flattenedItems]);

    const handleSidebarModeChange = useCallback((nextMode: LocalSidebarMode) => {
        setSidebarMode(nextMode);
    }, []);

    const handleRefreshSetting = useCallback((settingKey: string) => {
        void refreshSingleSetting(settingKey).then((errorMessage) => {
            setPerSettingWarning(errorMessage);
        });
    }, [refreshSingleSetting]);

    // The rail remains a category navigator while an intent search is open.
    // Picking a category returns to the grouped view without dropping value/access filters.
    const groupedItems = useMemo(() => browserState.query.trim()
        ? deriveSettingsBrowserRows(normalized.rows, { ...browserState, query: "", sort: "category" }).flattenedItems
        : browserResult.flattenedItems, [browserResult.flattenedItems, browserState, normalized.rows]);
    const jumpToCategory = useCallback((index: number) => {
        if (browserState.query.trim()) {
            setBrowserState(current => ({ ...current, query: "", sort: "category" }));
            setVisibleIndex(index);
            setPendingScrollIndex(index);
        } else handleSelectSidebarItem(index);
    }, [browserState.query, handleSelectSidebarItem]);
    const sidebarItems = useMemo<SidebarNavItem[]>(() => groupedItems.flatMap((item, index): SidebarNavItem[] => item.kind === "category" ? [{
        id: item.key,
        label: getSettingCategoryTitle(item.category),
        level: 0,
        meta: item.settingCount,
        active: visibleContext.category === item.category,
        onSelect: () => jumpToCategory(index),
    }] : []), [groupedItems, jumpToCategory, visibleContext.category]);

    const sidebarHeaderContent = useMemo(() => (
        <LocalSidebarModeTabs
            localLabel="Categories"
            mode={sidebarMode}
            isRefreshing={listQuery.isFetching}
            onModeChange={handleSidebarModeChange}
        />
    ), [handleSidebarModeChange, listQuery.isFetching, sidebarMode]);

    const settingsSidebarConfig = useMemo<SidebarNavConfig>(() => buildSettingsSidebarConfig({
        hasGuild,
        isLoading: listQuery.isLoading,
        hasError: Boolean(listQuery.error),
        headerContent: sidebarHeaderContent,
        items: sidebarItems,
    }), [hasGuild, listQuery.error, listQuery.isLoading, sidebarHeaderContent, sidebarItems]);

    const mainSidebarConfig = useMemo<SidebarNavConfig | null>(() => {
        if (!defaultSidebar) {
            return null;
        }

        return {
            ...defaultSidebar,
            headerContent: sidebarHeaderContent,
        };
    }, [defaultSidebar, sidebarHeaderContent]);

    const activeSidebarConfig = sidebarMode === "local" ? settingsSidebarConfig : mainSidebarConfig;

    const onRefreshAll = useCallback(() => {
        setPerSettingWarning(null);
        refetchAll();
    }, [refetchAll]);

    const pageHeaderConfig = useMemo<PageHeaderConfig | null>(() => {
        if (!hasGuild || listQuery.isLoading || listQuery.error) {
            return null;
        }

        return {
            content: (
                <SettingsHeaderControls
                    browserState={browserState}
                    counts={browserResult.counts}
                    viewTableTo={viewTableTo}
                    searchRef={searchInputRef}
                    searchInputProps={settingsKeyboard.searchInputProps}
                    onSearchKeyDown={settingsKeyboard.onSearchKeyDown}
                    searchHint={null}
                    onBrowserStateChange={setBrowserState}
                    onOpenValidationDialog={openValidationDialog}
                    onRefresh={onRefreshAll}
                    isRefreshing={listQuery.isFetching}
                />
            ),
        } satisfies PageHeaderConfig;
    }, [
        browserResult.counts,
        browserState,
        listQuery.error,
        listQuery.isLoading,
        listQuery.isFetching,
        hasGuild,
        onRefreshAll,
        openValidationDialog,
        settingsKeyboard.onSearchKeyDown,
        settingsKeyboard.searchInputProps,
        viewTableTo,
    ]);

    usePageSidebar(activeSidebarConfig);
    usePageHeader(pageHeaderConfig);

    const getFlattenedItemKey = useCallback((_: number, item: FlattenedSettingsItem) => item.key, []);

    const renderFlattenedItem = useCallback((index: number, item: FlattenedSettingsItem) => {
        const previous = browserResult.flattenedItems[index - 1];
        const showGroupContext = Boolean(browserState.query.trim()) && item.kind === "setting"
            && (previous?.kind !== "setting" || previous.category !== item.category || previous.subgroup !== item.subgroup);
        return <SettingsFlattenedItem
            item={item}
            showCategorySeparator={index > 0}
            showGroupContext={showGroupContext}
            channelDirectory={channelDirectory}
            isHighlighted={item.kind === "setting" && highlightedSettingKey === item.row.settingKey}
            onEdit={openEditDialog}
            onShowHelp={openHelpDialog}
            onRefreshSetting={handleRefreshSetting}
        />;
    }, [browserResult.flattenedItems, browserState.query, channelDirectory, handleRefreshSetting, highlightedSettingKey, openEditDialog, openHelpDialog]);

    const renderKeyboardFlattenedItem = useCallback((index: number, item: FlattenedSettingsItem) => (
        <div
            {...settingsKeyboard.getItemProps(item, index)}
            className={index === settingsKeyboard.activeIndex ? "rounded-md ring-1 ring-primary/35 bg-primary/5" : undefined}
        >
            {renderFlattenedItem(index, item)}
        </div>
    ), [renderFlattenedItem, settingsKeyboard]);

    if (!hasGuild) {
        return <LoginPickerPage />;
    }

    if (listQuery.isLoading) {
        return (
            <div className="py-6">
                <Loading variant="ripple" />
            </div>
        );
    }

    if (listQuery.error) {
        return (
            <div className="text-sm text-destructive wrap-break-word">
                Failed to load settings: <MarkupRenderer content={listQuery.error.message} />
            </div>
        );
    }

    return (
        <div ref={pageScopeRef} className="pb-6">
            <div className="w-full px-3 sm:px-4">
                <div className="mx-auto max-w-6xl space-y-2">
                    {(normalized.schemaErrors.length > 0 || normalized.rowParseErrors.length > 0) && (
                        <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
                            {normalized.schemaErrors.map((error) => (
                                <div key={`schema-${error}`} className="wrap-break-word">
                                    <span className="font-medium">Schema:</span>{" "}
                                    <MarkupRenderer content={error} />
                                </div>
                            ))}
                            {normalized.rowParseErrors.slice(0, 12).map((error) => (
                                <div key={`parse-${error}`} className="wrap-break-word">
                                    <span className="font-medium">Parse:</span>{" "}
                                    <MarkupRenderer content={error} />
                                </div>
                            ))}
                            {normalized.rowParseErrors.length > 12 && <div>…and {normalized.rowParseErrors.length - 12} more parse errors.</div>}
                        </div>
                    )}

                    {perSettingWarning && (
                        <div className="rounded border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs space-y-2">
                            <div className="wrap-break-word">
                                <MarkupRenderer content={perSettingWarning} />
                            </div>
                            <Button size="sm" variant="outline" onClick={onRefreshAll}>
                                Refresh all
                            </Button>
                        </div>
                    )}

                    {browserResult.flattenedItems.length > 0 ? (
                        <div {...settingsKeyboard.listProps}>
                            <Virtuoso
                                ref={setVirtuosoInstance}
                                useWindowScroll
                                data={browserResult.flattenedItems}
                                overscan={WINDOW_DYNAMIC_VIRTUOSO_OVERSCAN}
                                increaseViewportBy={WINDOW_DYNAMIC_VIRTUOSO_VIEWPORT}
                                defaultItemHeight={SETTINGS_ROW_ITEM_HEIGHT}
                                computeItemKey={getFlattenedItemKey}
                                rangeChanged={handleVisibleRangeChanged}
                                itemContent={renderKeyboardFlattenedItem}
                            />
                        </div>
                    ) : (
                        <div className="text-sm text-muted-foreground">
                            {browserResult.counts.totalRows === 0
                                ? "No settings available for this server."
                                : "No settings match the current search and filters."}
                        </div>
                    )}
                </div>
            </div>

            <SettingsValidationDialog
                open={validationDialogOpen}
                onOpenChange={setValidationDialogOpen}
                rows={validationRows}
                onInspectSetting={inspectCheckedSetting}
            />
        </div>
    );
}
