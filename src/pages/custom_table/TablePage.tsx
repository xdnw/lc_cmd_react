import { useCallback, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Columns3, Pencil, ChevronDown, LoaderCircle, RefreshCw } from "lucide-react";
import { DEFAULT_TABS } from "../../lib/layouts/defaultTabs";
import { getQueryString, getTableColumnRenderersFromParams, getTableQueryParams } from "./tableCore";
import { bindColumnRenderers } from "./columnRendererBindings";
import SavedTableViews from "./SavedTableViews";
import { comparisonPeriodLabel, getComparisonPeriod, recoverComparisonRenderers } from "./comparisonPeriod";
import { getSortFromUrl, getColumnsFromUrl, getSelectionFromUrl, getTypeFromUrl, toColumnMap } from "./table_util";
import { ComparisonPeriodButton, PlaceholderTabs, PopulationName, type PlaceholderTabsHandle, type PlaceholderTabsState } from "@/pages/custom_table/PlaceholderTabs";
import { AbstractTableWithButtons, type BuilderQueryChrome, type TableProps } from "@/pages/custom_table/AbstractTable";

// Both literal query strings (Edit Table) and whole-query encoded share URLs
// are supported. Do not decode individual argument values twice.
function readDraft(search: string): PlaceholderTabsState {
    const params = getTableQueryParams(search);
    const type = getTypeFromUrl(params) ?? "DBNation";
    const preset = Object.values(DEFAULT_TABS[type]?.columns ?? {})[0];
    const explicitColumns = getColumnsFromUrl(params);
    const columns = explicitColumns ?? toColumnMap(preset?.value ?? ["{id}"]);
    return {
        type,
        selection: getSelectionFromUrl(params, type),
        columns,
        sort: getSortFromUrl(params) ?? preset?.sort,
        columnRenderers: explicitColumns ? recoverComparisonRenderers(type, columns, getTableColumnRenderersFromParams(params, columns)) : bindColumnRenderers(preset?.columnRenderers, columns),
    };
}

export default function CustomTable() {
    const location = useLocation();
    const initialDraft = useMemo(() => readDraft(location.search), [location.search]);
    const tabsRef = useRef<PlaceholderTabsHandle>(null);
    const populationTrigger = useRef<HTMLButtonElement>(null);
    const focusResult = useCallback(() => requestAnimationFrame(() => populationTrigger.current?.focus({ preventScroll: true })), []);
    const [editor, setEditor] = useState({ draft: initialDraft, revision: 0 });
    const [draft, setDraft] = useState(initialDraft);
    const [section, setSection] = useState<"population" | "columns" | null>("population");
    const [parked, setParked] = useState<"population" | "columns" | null>(null);
    const [columnPending, setColumnPending] = useState(false);

    const editApplied = useCallback((applied: PlaceholderTabsState) => {
        setDraft(applied);
        setEditor(current => ({ draft: applied, revision: current.revision + 1 }));
        setColumnPending(false);
        setParked(null);
    }, []);
    const generated = useCallback((applied: PlaceholderTabsState) => {
        // The validated request is now authoritative; no second query or route
        // transition. Close the composer, not the retained result.
        editApplied(applied);
        setSection(null);
        focusResult();
    }, [editApplied, focusResult]);

    const loadSaved = useCallback((definition: PlaceholderTabsState, target: "population" | "columns" = "population") => {
        editApplied(definition);
        setSection(target);
    }, [editApplied]);

    const getTableProps = useCallback((): TableProps => {
        const editor = tabsRef.current;
        return editor ? {
            type: editor.getType(),
            selection: editor.getSelection(),
            columns: editor.getColumns(),
            sort: editor.getSort(),
            columnRenderers: editor.getColumnRenderers(),
        } : initialDraft;
    }, [initialDraft]);

    const builderChrome = useMemo(() => ({
        View: BuilderPanel,
        props: {section, setSection, parked, setParked, columnPending, setColumnPending, editor, draft, setDraft, tabsRef, populationTrigger, focusResult, loadSaved}
    }), [section, parked, columnPending, editor, draft, focusResult, loadSaved]);

    return (
        <section aria-label="Generated table" className="min-w-0">
            <AbstractTableWithButtons getTableProps={getTableProps} load={false} draft={draft}
                onEditApplied={editApplied} onGenerated={generated} builderChrome={builderChrome} />
        </section>
    );
}

type BuilderSection = "population" | "columns" | null;
type BuilderPanelProps = {
    section: BuilderSection;
    setSection: (section: BuilderSection) => void;
    parked: BuilderSection;
    setParked: (section: BuilderSection) => void;
    columnPending: boolean;
    setColumnPending: (pending: boolean) => void;
    editor: { draft: PlaceholderTabsState; revision: number };
    draft: PlaceholderTabsState;
    setDraft: (draft: PlaceholderTabsState) => void;
    tabsRef: React.RefObject<PlaceholderTabsHandle | null>;
    populationTrigger: React.RefObject<HTMLButtonElement | null>;
    focusResult: () => void;
    loadSaved: (definition: PlaceholderTabsState, target?: "population" | "columns") => void;
};

function draftQuery(draft: PlaceholderTabsState): string {
    return getQueryString({ type: draft.type, selAndModifiers: draft.selection, columns: draft.columns, sort: draft.sort, columnRenderers: draft.columnRenderers });
}

function BuilderPanel({applied, pending, changed, generate, generateDefinition, restoreApplied, refreshApplied,
    section, setSection, parked, setParked, columnPending, setColumnPending, editor, draft, setDraft, tabsRef, populationTrigger, focusResult, loadSaved}: BuilderQueryChrome & BuilderPanelProps) {
        const editorTrigger = useRef<HTMLButtonElement>(null);
        const activeSection = applied ? section : section ?? "population";
        const current = applied ?? draft;
        const appliedPeriod = useMemo(() => applied ? getComparisonPeriod(applied) : undefined, [applied]);
        const dirty = changed || columnPending || (!applied && draftQuery(draft) !== draftQuery(editor.draft));
        const open = useCallback((next: "population" | "columns") => {
            if (!activeSection && !parked) restoreApplied();
            setSection(next);
            if (!activeSection) requestAnimationFrame(() => editorTrigger.current?.focus({ preventScroll: true }));
        }, [activeSection, parked, restoreApplied, setSection]);
        const openSaved = useCallback((definition: PlaceholderTabsState) => {
            loadSaved(definition);
            requestAnimationFrame(() => editorTrigger.current?.focus({ preventScroll: true }));
        }, [loadSaved]);
        const stagePeriod = useCallback((definition: PlaceholderTabsState) => {
            loadSaved(definition, "columns");
            setSection(null);
            setParked("columns");
            generateDefinition(definition);
        }, [loadSaved, setSection, setParked, generateDefinition]);
        const openPopulation = useCallback(() => open("population"), [open]);
        const openColumns = useCallback(() => open("columns"), [open]);
        const resume = useCallback(() => { if (parked) open(parked); }, [open, parked]);
        const close = useCallback(() => {
            setParked(changed || columnPending ? activeSection : null);
            setSection(null);
            focusResult();
        }, [activeSection, changed, columnPending, focusResult, setParked, setSection]);
        const discard = useCallback(() => {
            restoreApplied();
            setSection(null);
            focusResult();
        }, [restoreApplied, focusResult, setSection]);
        return <>
            {applied && !activeSection && <div className="flex min-w-0 flex-wrap items-center gap-1.5 py-0.5">
                <ComparisonPeriodButton definition={applied} disabled={pending || !!parked} onApply={stagePeriod} applyLabel="Generate Table" />
                <Button ref={populationTrigger} variant="ghost" size="sm" className="min-w-0 max-w-full justify-start font-semibold text-sm px-1.5" disabled={pending}
                    aria-label="Edit population" aria-expanded={false} onClick={openPopulation}>
                    <PopulationName type={current.type} selection={current.selection} />
                    <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
                </Button>
                <Button variant="outline" size="sm" disabled={pending}
                    aria-expanded={false} onClick={openColumns}>
                    <Columns3 className="size-3.5" /> Columns <span className="tabular-nums text-muted-foreground">{current.columns.size}</span>
                </Button>
                <Button variant="ghost" size="sm" disabled={pending} aria-label="Refresh table" title="Refresh table" onClick={refreshApplied}><RefreshCw className={pending ? "size-3.5 animate-spin" : "size-3.5"} /></Button>
                <SavedTableViews compact applied={applied} dirty={dirty} disabled={pending} onLoad={openSaved} />
                {!activeSection && parked && !pending && <Button variant="secondary" size="sm" onClick={resume}>Resume draft <ChevronDown size={13} /></Button>}
            </div>}
            <section aria-label="Table composer" hidden={!activeSection} className="min-w-0 rounded-md border border-border bg-card px-2 py-1.5">
                <fieldset disabled={pending} className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-1 border-b border-border pb-1">
                        <Button ref={activeSection === "population" ? editorTrigger : undefined} variant={activeSection === "population" ? "secondary" : "ghost"} size="sm" onClick={openPopulation} aria-pressed={activeSection === "population"}>Population</Button>
                        <Button ref={activeSection === "columns" ? editorTrigger : undefined} variant={activeSection === "columns" ? "secondary" : "ghost"} size="sm" onClick={openColumns} aria-pressed={activeSection === "columns"}>Columns <span className="text-muted-foreground tabular-nums">{draft.columns.size}</span></Button>
                        {activeSection && <SavedTableViews applied={applied} dirty={dirty} disabled={pending} onLoad={openSaved} />}
                        {applied && <Button variant="ghost" size="sm" className="ml-auto" onClick={close}>View results</Button>}
                    </div>
                    <PlaceholderTabs
                        key={editor.revision}
                        ref={tabsRef}
                        defType={editor.draft.type}
                        defSelection={editor.draft.selection}
                        defColumns={editor.draft.columns}
                        defSort={editor.draft.sort}
                        defColumnRenderers={editor.draft.columnRenderers}
                        onDraftChange={setDraft}
                        section={activeSection ?? "population"}
                        onPendingChange={setColumnPending}
                    />
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-1.5">
                        {applied && (changed || columnPending) && <Button variant="ghost" size="sm" onClick={discard}>Discard draft</Button>}
                        {columnPending && activeSection === "population" && <Button variant="ghost" size="sm" onClick={openColumns}>Finish column edit</Button>}
                        <Button className="ml-auto" size="sm" onClick={generate} disabled={pending || columnPending}>
                            {pending && <LoaderCircle className="size-3.5 animate-spin" />}
                            {pending ? "Generating…" : "Generate Table"}
                        </Button>
                    </div>
                </fieldset>
            </section>
            {applied && activeSection && (changed || columnPending) && <div className="text-xs text-muted-foreground">Showing {appliedPeriod && <>{appliedPeriod.name} · {comparisonPeriodLabel(appliedPeriod)} · </>}<PopulationName type={applied.type} selection={applied.selection} /></div>}
        </>;
}
