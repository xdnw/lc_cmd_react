import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { COMMANDS } from "../../lib/commands";
import { CM, toPlaceholderName, BaseCommand, getTypeBreakdown } from "../../utils/Command";
import { BlockCopyButton } from "../../components/ui/block-copy-button";
import { TooltipProvider } from "../../components/ui/tooltip";
import { useDialog } from "../../components/layout/DialogContext";
import { getLayoutColumnConfig, LayoutConfigSchema, resolveLayoutColumnTemplate } from "../../lib/layouts";
import { DEFAULT_TABS } from "../../lib/layouts/defaultTabs";
import CommandComponent from "../../components/cmd/CommandComponent";
import { getQueryString, getSelectionFromUrl } from "./table_util";
import { Link } from "react-router-dom";
import { rosterHref } from "@/pages/a2/nations/rosterModel";
import { resourcePriceHref } from "@/pages/view_table/resourcePriceModel";
import { useDeepState } from "@/utils/StateUtil";
import { CalendarDays, ChevronDown, ChevronUp } from "lucide-react";
import { comparisonPeriodExactLabel, comparisonPeriodLabel, getComparisonPeriod, refineComparisonDefinition, type ComparisonDefinition } from "./comparisonPeriod";
import { useSession } from "@/components/api/SessionContext";
import { useQuery } from "@tanstack/react-query";
import { bulkQueryOptions } from "@/lib/queries";
import { TABLE } from "@/lib/endpoints";
import { useDebounce } from "use-debounce";
import { OrderIdx } from './DataTable';
import ArgInput from '@/components/cmd/ArgInput';
import QueryComponent, { CompositeQueryComponent } from '@/components/cmd/QueryComponent';
import { normalizeArgInitialValue } from '@/components/cmd/argInitialValueNormalization';
import ColumnEditor from './ColumnEditor';
import type { ShowDialogFn } from '@/lib/dialog';
import type { ColumnRendererInput } from './legacyRendererNormalization';
import { bindColumnRenderers, retainColumnRenderers } from './columnRendererBindings';

export interface PlaceholderTabsHandle {
    getType: () => keyof typeof COMMANDS.placeholders;
    getSelection: () => { [key: string]: string };
    getColumns: () => Map<string, string | null>;
    getSort: () => OrderIdx | OrderIdx[] | undefined;
    getColumnRenderers: () => Record<string, ColumnRendererInput> | undefined;
}

export interface PlaceholderTabsState {
    type: keyof typeof COMMANDS.placeholders;
    selection: { [key: string]: string };
    columns: Map<string, string | null>;
    sort: OrderIdx | OrderIdx[] | undefined;
    columnRenderers: Record<string, ColumnRendererInput> | undefined;
}

// Resolve only a directly addressed identity, not the population represented
// by a symbolic filter. Session labels avoid a redundant lookup for own scope.
function directPopulationTokens(type: keyof typeof COMMANDS.placeholders, value: string): string[] | null {
    if (type !== "DBNation" && type !== "DBAlliance") return null;
    const tokens = value.split(",").map(token => token.trim());
    const valid = type === "DBAlliance" ? /^(?:AA:)?\d+$/i : /^(?:AA:|nation:)?\d+$/i;
    return tokens.every(token => valid.test(token)) ? tokens : null;
}

export function PopulationName({ type, selection }: Pick<PlaceholderTabsState, "type" | "selection">) {
    const { session } = useSession();
    const raw = selection[""]?.trim() ?? "";
    const preset = Object.entries(DEFAULT_TABS[type]?.selections ?? {}).find(([, value]) => value === raw)?.[0];
    const direct = directPopulationTokens(type, raw);
    const first = direct?.[0] ?? "";
    const alliance = !!first && (type === "DBAlliance" || /^AA:/i.test(first));
    const nation = !!first && !alliance;
    const id = alliance || nation ? Number(first.split(":").pop()) : undefined;
    const known = alliance ? (session?.guild_alliances_names?.[session.guild_alliances?.indexOf(id!) ?? -1] ||
        (session && session.alliance === id ? session.alliance_name : undefined)) :
        nation && session && session.nation === id ? session.nation_name : undefined;
    const [lookupId] = useDebounce(id, 300);
    const query = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, {
            type: alliance ? "DBAlliance" : "DBNation",
            selection_str: alliance ? `AA:${lookupId}` : String(lookupId),
            columns: alliance ? ["{getid}", "{getname}"] : ["{getid}", "{getnation}"],
        }),
        enabled: !known && id !== undefined && id === lookupId,
    });
    const match = id === lookupId ? query.data?.data?.cells?.slice(1).find(row => Number(row[0]) === id) : undefined;
    const resolved = typeof match?.[1] === "string" ? match[1] : undefined;
    const named = known ?? resolved;
    const label = preset === "All" ? `All ${type === "DBCity" ? "cities" : toPlaceholderName(type).toLowerCase() + "s"}` :
        preset ?? (named && alliance && type === "DBNation" ? `${named} nations` : named) ?? (id !== undefined ? `${alliance ? "Alliance" : "Nation"} ${id}` : raw || "Choose population");
    const otherSelections = direct ? direct.length - 1 : 0;
    const modifiers = Object.entries(selection).filter(([key, value]) => key && value !== "").length;
    return <span className="min-w-0 truncate" title={raw}>{label}{otherSelections > 0 ? ` +${otherSelections} selection${otherSelections === 1 ? "" : "s"}` : ""}{modifiers > 0 ? ` · ${modifiers} modifier${modifiers === 1 ? "" : "s"}` : ""}</span>;
}

export const PlaceholderTabs = forwardRef<PlaceholderTabsHandle, {
    defType: keyof typeof COMMANDS.placeholders,
    defSelection: { [key: string]: string },
    defColumns: Map<string, string | null>,
    defSort: OrderIdx | OrderIdx[] | undefined,
    defColumnRenderers?: Record<string, ColumnRendererInput>,
    onDraftChange?: (draft: PlaceholderTabsState) => void,
    syncUrl?: boolean,
    section?: "population" | "columns",
    onPendingChange?: (pending: boolean) => void,
}>(function PlaceholderTabs({ defType, defSelection, defColumns, defSort, defColumnRenderers, onDraftChange, syncUrl = true, section, onPendingChange }, ref) {
    const { showDialog, hideDialog } = useDialog();
    const [type, setType] = useDeepState(defType);
    const [selection, setSelection] = useDeepState(defSelection);
    const [columns, setColumns] = useState(defColumns);
    const [sort, setSort] = useDeepState(defSort);
    const [columnRenderers, setColumnRenderers] = useState(() => bindColumnRenderers(defColumnRenderers, defColumns));

    // Expose internal state through the ref
    useImperativeHandle(ref, () => ({
        getType: () => type,
        getSelection: () => selection,
        getColumns: () => columns,
        getSort: () => sort,
        getColumnRenderers: () => columnRenderers,
    }), [type, selection, columns, sort, columnRenderers]);

    // Memoized values
    const phTypes = useMemo(() => CM.getPlaceholderTypes(false), []);

    // Update query parameters based on current state
    const setQueryParam = useCallback(() => {
        if (!syncUrl) return;
        const params = getQueryString({
            type: type,
            selAndModifiers: selection,
            columns: columns,
            sort: sort,
            columnRenderers,
        });
        const currentHash = window.location.hash;
        const [basePath] = currentHash.split('?');
        const newHash = `${basePath}?${params}`;
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${newHash}`);
    }, [type, selection, columns, sort, columnRenderers, syncUrl]);

    // Effect to update query params when state changes
    useEffect(() => {
        setQueryParam();
    }, [setQueryParam]);

    useEffect(() => {
        onDraftChange?.({ type, selection, columns, sort, columnRenderers });
    }, [type, selection, columns, sort, columnRenderers, onDraftChange]);

    const changeType = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
        const value = event.target.value as keyof typeof COMMANDS.placeholders;
        if (value === type) return;
        setType(value);
        setSelection(getSelectionFromUrl(new URLSearchParams(), value));
        const colOption = Object.values(DEFAULT_TABS[value]?.columns ?? {})[0];
        const nextColumns = new Map<string, string | null>((colOption?.value ?? ["{id}"]).map(col =>
            Array.isArray(col) ? [col[0], col[1]] : [col, null]
        ));
        setColumns(nextColumns);
        setSort(colOption?.sort);
        setColumnRenderers(bindColumnRenderers(colOption?.columnRenderers, nextColumns));
    }, [type, setType, setSelection, setColumns, setSort, setColumnRenderers]);

    const typeControl = (
        <select aria-label="Table subject" value={type} onChange={changeType}
            className="max-w-[45%] min-w-0 rounded-md border border-border bg-background px-2 h-8 text-xs font-medium [@media(pointer:coarse)]:h-10">
            {phTypes.map(value => <option key={value} value={value}>{toPlaceholderName(value)}</option>)}
        </select>
    );

    const columnsSection = useMemo(() => {
        return <ColumnsSection
            type={type}
            columns={columns}
            setColumns={setColumns}
            sort={sort}
            setSort={setSort}
            columnRenderers={columnRenderers}
            setColumnRenderers={setColumnRenderers}
            showDialog={showDialog}
            hideDialog={hideDialog}
            focused={section !== undefined}
            onPendingChange={onPendingChange}
        />;
    }, [type, columns, setColumns, sort, setSort, columnRenderers, setColumnRenderers, showDialog, hideDialog, section, onPendingChange]);

    return (
        <section aria-label="Query draft" className="min-w-0 space-y-1.5">
            <div hidden={section === "columns"}><SelectionSection
                key={type}
                type={type}
                selection={selection}
                setSelection={setSelection}
                typeControl={typeControl}
                focused={section !== undefined}
            /></div>
            <div hidden={section === "population"}>{columnsSection}</div>
        </section>
    );
});

export function ColumnsSection({
    type,
    columns,
    setColumns,
    sort,
    setSort,
    columnRenderers,
    setColumnRenderers,
    showDialog,
    hideDialog,
    focused,
    onPendingChange,
}: {
    type: keyof typeof COMMANDS.placeholders,
    columns: Map<string, string | null>,
    setColumns: (columns: Map<string, string | null>) => void,
    sort: OrderIdx | OrderIdx[] | undefined,
    setSort: (sort: OrderIdx | OrderIdx[] | undefined) => void,
    columnRenderers: Record<string, ColumnRendererInput> | undefined,
    setColumnRenderers: (columnRenderers: Record<string, ColumnRendererInput> | undefined) => void,
    showDialog: ShowDialogFn,
    hideDialog: () => void,
    focused?: boolean,
    onPendingChange?: (pending: boolean) => void,
}) {
    const [editorRevision, setEditorRevision] = useState(0);
    const [pendingColumnEdit, setPendingColumnEdit] = useState(false);
    const changePending = useCallback((pending: boolean) => {
        setPendingColumnEdit(pending);
        onPendingChange?.(pending);
    }, [onPendingChange]);

    // Data refs that need to persist but don't affect rendering directly
    const [colTemplates, setColTemplates] = useDeepState(Object.keys(DEFAULT_TABS[type]?.columns ?? {}));

    useEffect(() => {
        setColTemplates(Object.keys(DEFAULT_TABS[type]?.columns ?? {}));
    }, [type, setColTemplates]);

    const updateColumns = useCallback((next: Map<string, string | null>, nextSort: OrderIdx | OrderIdx[] | undefined, invalidateRenderers: boolean) => {
        setColumns(next);
        setSort(nextSort);
        if (invalidateRenderers && columnRenderers) {
            setColumnRenderers(retainColumnRenderers(columnRenderers, columns, next));
        }
    }, [columns, columnRenderers, setColumns, setSort, setColumnRenderers]);

    // Handle template selection
    const applyColumnTemplate = useCallback((templateName: string, values?: Record<string, string>) => {
        const colInfo = resolveLayoutColumnTemplate(type, templateName, values) ?? DEFAULT_TABS[type]?.columns[templateName];
        if (!colInfo) {
            showDialog("Template not found", `Could not find column template "${templateName}" for ${type}.`);
            return;
        }
        const newColumns = new Map((colInfo?.value || ["{id}"]).map(col => {
            if (Array.isArray(col)) {
                return [col[0], col[1]];
            } else {
                return [col, null];
            }
        }));
        const newSort = colInfo?.sort || { idx: 0, dir: 'asc' };

        setColumns(newColumns);
        setSort(newSort);
        setColumnRenderers(bindColumnRenderers(colInfo.columnRenderers, newColumns));
        setEditorRevision(revision => revision + 1);
    }, [type, setColumns, setSort, setColumnRenderers, showDialog]);

    const applyConfiguredColumnTemplate = useCallback((templateName: string, values: Record<string, string>) => {
        try {
            applyColumnTemplate(templateName, values);
            hideDialog();
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            showDialog("Layout configuration error", message);
        }
    }, [applyColumnTemplate, hideDialog, showDialog]);

    const selectColumnTemplate = useCallback((templateName: string) => {
        const config = getLayoutColumnConfig(type, templateName);
        if (!config) {
            applyColumnTemplate(templateName);
            return;
        }

        showDialog(
            `Configure ${templateName}`,
            <LayoutConfigDialogContent
                templateName={templateName}
                config={config}
                onApplyTemplate={applyConfiguredColumnTemplate}
            />
        );
    }, [type, applyColumnTemplate, showDialog, applyConfiguredColumnTemplate]);

    const selectPreset = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
        const template = e.currentTarget.value;
        if (template) selectColumnTemplate(template);
    }, [selectColumnTemplate]);

    const applyPeriod = useCallback((next: ComparisonDefinition) => {
        setColumns(next.columns);
        setColumnRenderers(next.columnRenderers);
        setEditorRevision(revision => revision + 1);
    }, [setColumns, setColumnRenderers]);

    const presets = colTemplates.length > 0 && <select aria-label="Column presets" value="" onChange={selectPreset}
        className="min-w-0 max-w-[45%] rounded-md border border-border bg-background px-2 h-8 text-xs [@media(pointer:coarse)]:h-10">
        <option value="" disabled>Presets…</option>
        {colTemplates.map(template => <option key={template} value={template}>{template}</option>)}
    </select>;

    return (
        <ColumnEditor
            key={`${type}:${editorRevision}`}
            type={type}
            columns={columns}
            sort={sort}
            onColumnsChange={updateColumns}
            onSortChange={setSort}
            compact={!focused}
            expertCollapsed={focused}
            onPendingChange={changePending}
            extraControls={<><ComparisonPeriodButton definition={{ type, columns, columnRenderers }} onApply={applyPeriod} disabled={pendingColumnEdit} />{presets}</>}
        />
    );
}

const NATION_OR_ALLIANCE_OPTIONS = ["DBNation", "DBAlliance"];

export function SelectionSection({
    type,
    selection,
    setSelection,
    typeControl,
    focused = false,
}: {
    type: keyof typeof COMMANDS.placeholders,
    selection: { [key: string]: string },
    setSelection: (selection: { [key: string]: string }) => void,
    typeControl: React.ReactNode,
    focused?: boolean,
}) {
    const [open, setOpen] = useState(false);
    const modifierCommand = useMemo(() => CM.placeholders(type).getCreate(), [type]);
    const [modifiersOpen, setModifiersOpen] = useState(() =>
        modifierCommand?.getArguments().some(arg => !arg.arg.optional && !arg.arg.def) ?? false
    );
    const toggleModifiers = useCallback(() => setModifiersOpen(value => !value), []);
    const selectionValue = selection[""] ?? "";
    const templates = DEFAULT_TABS[type]?.selections ?? {};
    const templateName = Object.entries(templates).find(([, value]) => value === selectionValue)?.[0];
    const modifiers = Object.entries(selection).filter(([key, value]) => key && value !== "");
    const breakdown = useMemo(() => getTypeBreakdown(CM, `Set<${type}>`), [type]);
    const panelId = React.useId();
    const [literal, setLiteral] = useState(false);
    const [chooseNamed, setChooseNamed] = useState(false);
    const toggleNamed = useCallback(() => { setChooseNamed(value => !value); setLiteral(false); }, []);
    const toggleLiteral = useCallback(() => { setLiteral(value => !value); setChooseNamed(false); }, []);
    const namedValue = directPopulationTokens(type, selectionValue)?.map(token => /^\d+$/.test(token) ?
        `${type === "DBAlliance" ? "AA" : "nation"}:${token}` : token).join(",") ?? "";
    const canChooseNamed = type === "DBNation" || type === "DBAlliance";
    const modifierId = React.useId();

    const handleSelectionChange = useCallback((_: string, newValue: string) => {
        setSelection({ ...selection, "": newValue });
    }, [selection, setSelection]);
    const toggleOpen = useCallback(() => setOpen(value => !value), []);
    const selectTemplate = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
        const value = DEFAULT_TABS[type]?.selections[event.target.value];
        if (value !== undefined) setSelection({ ...selection, "": value });
    }, [type, selection, setSelection]);
    const getSelectionText = useCallback(() => selectionValue, [selectionValue]);
    const comparisonHref = type === "DBNation" && modifiers.length === 0 ? rosterHref(selectionValue) : null;

    return (
        <div className="min-w-0">
            <div className="flex items-center gap-1.5">
                {!focused && <span className="text-xs font-semibold text-muted-foreground shrink-0">Draft</span>}
                {typeControl}
                {focused ? <span className="min-w-0 flex-1 text-sm font-medium"><PopulationName type={type} selection={selection} /></span> : <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={panelId}
                    title={selectionValue}
                    className="min-w-0 flex-1 sm:flex-none sm:max-w-[min(65%,36rem)] justify-start h-8 text-xs [@media(pointer:coarse)]:h-10"
                    onClick={toggleOpen}>
                    <span className="shrink-0 text-muted-foreground">Selection:</span>
                    <span className="min-w-0 truncate font-medium">{templateName ?? (selectionValue || "Choose…")}</span>
                    {modifiers.length > 0 && <span className="shrink-0 text-muted-foreground">+{modifiers.length}</span>}
                    {open ? <ChevronUp className="ml-auto shrink-0 size-4" /> : <ChevronDown className="ml-auto shrink-0 size-4" />}
                </Button>}
                {type === "ResourceType" && modifiers.length === 0 && selectionValue && <Button asChild variant="ghost" size="sm"><Link to={resourcePriceHref(selectionValue)}>Trade prices</Link></Button>}
            </div>
            <div id={panelId} hidden={!focused && !open} className={focused ? "mt-2 space-y-2" : "mt-1.5 rounded-md border border-border bg-card p-2 space-y-2"}>
                {focused && canChooseNamed && <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" aria-expanded={chooseNamed} onClick={toggleNamed}>{type === "DBNation" ? "Choose nations / alliances" : "Choose alliances"}</Button>
                    <Button type="button" variant="ghost" size="sm" aria-expanded={literal} onClick={toggleLiteral}>Filter expression {literal ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</Button>
                </div>}
                {focused && canChooseNamed && chooseNamed && (type === "DBNation" ?
                    <CompositeQueryComponent composites={NATION_OR_ALLIANCE_OPTIONS} multi argName="population" initialValue={namedValue} setOutputValue={handleSelectionChange} /> :
                    <QueryComponent element="DBAlliance" multi argName="population" initialValue={namedValue} setOutputValue={handleSelectionChange} />)}
                <div hidden={focused && canChooseNamed && !literal} className="flex items-center gap-1">
                    <div className="min-w-0 flex-1">
                        <ArgInput argName="selection" breakdown={breakdown} min={undefined} max={undefined}
                            initialValue={selectionValue} setOutputValue={handleSelectionChange} displayMode="focus-pane" />
                    </div>
                    <TooltipProvider>
                        <BlockCopyButton getText={getSelectionText} aria-label="Copy selection expression"
                            className="rounded [&_svg]:size-3" size="sm" />
                    </TooltipProvider>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {Object.keys(templates).length > 0 && <select aria-label="Selection presets" value={templateName ?? ""} onChange={selectTemplate}
                        className="max-w-full rounded-md border border-border bg-background px-2 h-8 text-xs [@media(pointer:coarse)]:h-10">
                        <option value="" disabled>Selection presets…</option>
                        {Object.keys(templates).map(name => <option key={name} value={name}>{name}</option>)}
                    </select>}
                    {comparisonHref && <Button asChild variant="ghost" size="sm"><Link to={comparisonHref}>Open selection in roster</Link></Button>}
                    <a className="ml-auto text-xs text-primary underline" href={`https://github.com/xdnw/locutus/wiki/${toPlaceholderName(type)}_placeholders`}
                        target="_blank" rel="noreferrer">Filter reference</a>
                </div>
                {modifierCommand && <>
                    <Button type="button" variant="ghost" size="sm" aria-expanded={modifiersOpen} aria-controls={modifierId}
                        className="justify-start text-xs" onClick={toggleModifiers}
                        title={modifiers.map(([name, value]) => `${name}: ${value}`).join("\n")}>
                        Modifiers {modifiers.length > 0 && <span className="text-muted-foreground">{modifiers.length}</span>}
                        {modifiersOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </Button>
                    <div id={modifierId} hidden={!modifiersOpen}>
                        <ModifierComponent modifier={modifierCommand} selection={selection} setSelection={setSelection} />
                    </div>
                </>}

            </div>
        </div>
    );
}

export function ModifierComponent({
    modifier,
    selection,
    setSelection
}: {
    modifier: BaseCommand,
    selection: { [key: string]: string },
    setSelection: (selection: { [key: string]: string }) => void,
}) {
    const setOuput = useCallback((key: string, value: string) => {
        if (!value) {
            if (selection[key] === undefined) return;
            const copy = { ...selection };
            delete copy[key];
            setSelection(copy);
        } else {
            if (selection[key] === value) return;
            setSelection(({
                ...selection,
                [key]: value
            }));
        }
    }, [selection, setSelection]);

    const alwaysTrue = useCallback(() => true, []);

    return (
        <CommandComponent
            overrideName={"Modifier"}
            command={modifier}
            filterArguments={alwaysTrue}
            initialValues={selection}
            setOutput={setOuput}
            displayMode="focus-pane"
        />
    );
}

function LayoutConfigDialogContent({
    templateName,
    config,
    onApplyTemplate,
    initialPeriod,
    applyLabel = "Apply",
}: {
    templateName: string;
    config: LayoutConfigSchema;
    initialPeriod?: Record<string, string>;
    applyLabel?: string;
    onApplyTemplate: (templateName: string, values: Record<string, string>) => void;
}) {
    const initialValues = useMemo(
        () => Object.fromEntries(Object.entries(config.variables).map(([key, value]) => [key, initialPeriod?.[key] ?? value.defaultValue])),
        [config.variables, initialPeriod]
    );

    const breakdownByVariable = useMemo(
        () => Object.fromEntries(
            Object.entries(config.variableInputs).map(([key, input]) => [key, getTypeBreakdown(CM, input.argType)])
        ),
        [config.variableInputs]
    );

    const normalizedInitialValues = useMemo(() => {
        return Object.entries(initialValues).reduce<Record<string, string>>((accumulator, [key, value]) => {
            const breakdown = breakdownByVariable[key];
            accumulator[key] = breakdown ? normalizeArgInitialValue(breakdown, value) : value;
            return accumulator;
        }, {});
    }, [breakdownByVariable, initialValues]);

    const [values, setValues] = useState<Record<string, string>>(normalizedInitialValues);

    useEffect(() => {
        setValues(normalizedInitialValues);
    }, [normalizedInitialValues]);

    const setOutputValue = useCallback((key: string, value: string) => {
        setValues((prev) => ({
            ...prev,
            [key]: value,
        }));
    }, []);

    const apply = useCallback(() => {
        onApplyTemplate(templateName, values);
    }, [onApplyTemplate, templateName, values]);

    return (
        <div className="space-y-3">
            <div className="space-y-2 max-h-[50vh] overflow-auto pr-1">
                {Object.entries(config.variables).map(([variable, variableDef]) => {
                    const input = config.variableInputs[variable];
                    const breakdown = breakdownByVariable[variable];
                    return (
                        <div key={variable} className="rounded border border-border p-2 space-y-1">
                            <div className="text-xs font-semibold">{variableDef.label ?? variable}</div>
                            <div className="text-xs text-muted-foreground">
                                {variableDef.desc ?? input?.desc ?? input?.argType}
                            </div>
                            {breakdown && (
                                <ArgInput
                                    argName={variable}
                                    breakdown={breakdown}
                                    min={input?.min}
                                    max={input?.max}
                                    initialValue={values[variable] ?? normalizedInitialValues[variable] ?? variableDef.defaultValue}
                                    setOutputValue={setOutputValue}
                                    displayMode="focus-pane"
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="flex gap-2 justify-end">
                <Button size="sm" onClick={apply}>{applyLabel}</Button>
            </div>
        </div>
    );
}
// One compact period affordance for applied results and their existing composer.
// The caller chooses draft refinement or explicit generation from the applied result.
export function ComparisonPeriodButton<T extends ComparisonDefinition>({ definition, onApply, disabled = false, applyLabel }: {
    definition: T;
    onApply: (next: T) => void;
    disabled?: boolean;
    applyLabel?: string;
}) {
    const { showDialog, hideDialog } = useDialog();
    const period = useMemo(() => getComparisonPeriod(definition), [definition.type, definition.columns]);
    const edit = useCallback(() => {
        if (!period) return;
        const config = getLayoutColumnConfig(definition.type, period.preset);
        if (!config) return;
        showDialog(period.name, <LayoutConfigDialogContent templateName={period.preset} config={config} initialPeriod={period.values} applyLabel={applyLabel}
            onApplyTemplate={(_, values) => {
                const next = refineComparisonDefinition(definition, period, values);
                if (!next) {
                    showDialog("Could not change period", "The new dates overlap an existing column. Edit that column first.");
                    return;
                }
                onApply(next);
                hideDialog();
            }} />);
    }, [definition, period, showDialog, hideDialog, onApply, applyLabel]);
    if (!period) return null;
    return <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={edit}
        title={period.name + " · " + comparisonPeriodExactLabel(period)} aria-label={"Edit " + period.name + " period"}
        className="min-w-0 max-w-full h-auto min-h-7 flex-wrap justify-start gap-y-0 px-1.5 whitespace-normal text-left pointer-coarse:min-h-9">
        <CalendarDays className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-semibold">{period.name}</span><span className="text-muted-foreground tabular-nums">{comparisonPeriodLabel(period)}</span>
    </Button>;
}
