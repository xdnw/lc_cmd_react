import { Suspense, lazy, type ReactNode, type ChangeEvent, type MouseEvent, useCallback, useMemo, useRef, useState } from "react";

import { ArrowLeft, ChevronRight, Columns3, Filter, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { TABLE_SEARCH_FILTER } from "./grid/state";
import { Button } from "@/components/ui/button";

import type { DataTableStateSnapshot, TableRowSelection } from "./DataTable";
import { ExportTable } from "./TableWithExports";
import type { PlaceholderType } from "./table_util";

const LazyColumnPicker = lazy(() => import("./ColumnEditor").then(module => ({default: module.ColumnPicker})));

const LazyTableColumnCustomizationDialog = lazy(() => import("./TableColumnCustomizationDialog").then((module) => ({ default: module.TableColumnCustomizationDialog })));

export type TableSourceSelectionCopy = {
  value: string;
  label?: string;
};

export type TableColumnCustomizationItem = {
  id: string;
  source: "placeholder" | "client" | "column";
  title: string;
  rawTitle?: string | null;
  value?: string;
  valueEditable?: boolean;
  titleEditable?: boolean;
  removable?: boolean;
};

export type TableColumnCustomizationComposer = {
  placeholderType: PlaceholderType;
  typedInputType?: string;
};

export type TableColumnCustomization = {
  items: readonly TableColumnCustomizationItem[];
  availableItems?: readonly TableColumnCustomizationItem[];
  composer?: TableColumnCustomizationComposer;
  onApply: (items: TableColumnCustomizationItem[]) => void;
  disabled?: boolean;
};

export function TableToolbar({
  exportState,
  showCopy = true,
  sourceSelection,
  rowSelection,
  columnCustomization,
  leadingActions,
  filters,
  filterColumns,
  onFiltersChange,
  selectionReview,
  selectionActions,
  filterActions,
  domainSearch,
  additionalFilterCount = 0,
  searchLabel = "Search table",
  matchingSelectionInHeader = false,
  columnFiltersInHeaders = false,
}: {
  exportState?: DataTableStateSnapshot;
  showCopy?: boolean;
  sourceSelection?: TableSourceSelectionCopy;
  rowSelection?: TableRowSelection;
  columnCustomization?: TableColumnCustomization;
  leadingActions?: ReactNode;
  filters?: Record<string, string>;
  filterColumns?: readonly { key: string; title: string }[];
  onFiltersChange?: (filters: Record<string, string>) => void;
  selectionReview?: { active: boolean; toggle: () => void; returnLabel?: string };
  selectionActions?: ReactNode;
  filterActions?: ReactNode;
  /** Domain-owned full-record search, with the same toolbar interaction. */
  domainSearch?: { value: string; onChange: (value: string) => void };
  additionalFilterCount?: number;
  searchLabel?: string;
  matchingSelectionInHeader?: boolean;
  columnFiltersInHeaders?: boolean;
}) {
  const [pickerMessage, setPickerMessage] = useState("");
  const [filterKey, setFilterKey] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterCount = Object.entries(filters ?? {}).filter(([key, value]) => key !== TABLE_SEARCH_FILTER && value.trim()).length + additionalFilterCount;
  const activeFilterKey = filterColumns?.some(column => column.key === filterKey) ? filterKey : "";
  const matching = useMemo(() => selectionReview && exportState ? exportState.filteredRowIds : [], [selectionReview, exportState]);
  const checked = rowSelection?.selectedIds;
  const allMatching = matching.length > 0 && (checked?.size ?? 0) >= matching.length && matching.every(id => checked?.has(id));
  const matchingSet = selectionReview && checked?.size && exportState ? new Set(matching) : null;
  const hidden = matchingSet && checked ? [...checked].filter(id => !matchingSet.has(id)).length : 0;
  const changeFilter = useCallback((key: string, value: string) => {
    const next = { ...filters };
    if (value) next[key] = value;
    else delete next[key];
    onFiltersChange?.(next);
  }, [filters, onFiltersChange]);
  const changeSearch = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    if (domainSearch) domainSearch.onChange(event.target.value);
    else changeFilter(TABLE_SEARCH_FILTER, event.target.value);
  }, [changeFilter, domainSearch]);
  const hasSearch = Boolean(domainSearch || (filters && onFiltersChange));
  const hasFilters = Boolean(filterActions || ((!columnFiltersInHeaders || filterCount > 0) && filters && onFiltersChange));
  const toggleFilter = useCallback(() => setFilterOpen(open => !open), []);
  const changeFilterColumn = useCallback((event: ChangeEvent<HTMLSelectElement>) => setFilterKey(event.target.value), []);
  const changeColumnFilter = useCallback((event: ChangeEvent<HTMLInputElement>) => changeFilter(activeFilterKey, event.target.value), [changeFilter, activeFilterKey]);
  const removeFilter = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const key = event.currentTarget.dataset.filterKey;
    if (key) changeFilter(key, "");
  }, [changeFilter]);
  const pickColumn = useCallback((expression: string, title: string) => {
    if (!columnCustomization) return;
    if (!expression || columnCustomization.items.some(item => item.value === expression)) { setPickerMessage("Column already shown"); return; }
    setPickerMessage("");
    columnCustomization.onApply([...columnCustomization.items, { id: `placeholder:${expression}`, source: "placeholder", value: expression, title, valueEditable: true, titleEditable: true, removable: true }]);
  }, [columnCustomization]);
  const toggleMatching = useCallback(() => {
    if (!rowSelection) return;
    const next = new Set(rowSelection.selectedIds);
    matching.forEach(id => allMatching ? next.delete(id) : next.add(id));
    rowSelection.onSelectedIdsChange(next);
  }, [rowSelection, matching, allMatching]);
  const clearSelection = useCallback(() => {
    rowSelection?.onSelectedIdsChange(new Set());
    if (selectionReview?.active) selectionReview.toggle();
  }, [rowSelection, selectionReview]);
  const canCustomize = !!columnCustomization && (!!columnCustomization.composer ||
    (columnCustomization.items.length > 1 && columnCustomization.items.some(item => item.removable !== false)) ||
    columnCustomization.availableItems?.some(item => !columnCustomization.items.some(visible => visible.id === item.id)));
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const customizationTrigger = useRef<HTMLButtonElement>(null);

  const hasToolbarActions = useMemo(() => {
    return Boolean(leadingActions)
      || showCopy
      || sourceSelection
      || rowSelection?.copySelection
      || columnCustomization || filters || domainSearch || filterActions || selectionReview;
  }, [columnCustomization, leadingActions, rowSelection?.copySelection, showCopy, sourceSelection, filters, domainSearch, filterActions, selectionReview]);

  const openCustomization = useCallback(() => {
    setCustomizationOpen(true);
  }, []);
  const changeCustomizationOpen = useCallback((next: boolean) => {
    setCustomizationOpen(next);
    if (!next) requestAnimationFrame(() => customizationTrigger.current?.focus());
  }, []);

  if (!hasToolbarActions) {
    return null;
  }

  return (
    <>
      <div className="@container/toolbar mb-1 min-w-0 space-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          {leadingActions}
          <div className={`flex min-w-0 flex-wrap items-center gap-1 ${hasSearch && !selectionReview?.active ? "@max-[600px]/toolbar:w-full @max-[600px]/toolbar:flex-nowrap" : ""}`}>
            {hasSearch && !selectionReview?.active && <Input type="search" aria-label={searchLabel} placeholder="Search…" className="w-40 min-w-0 @max-[600px]/toolbar:flex-1" value={domainSearch?.value ?? filters?.[TABLE_SEARCH_FILTER] ?? ""} onChange={changeSearch} />}
            {hasFilters && !selectionReview?.active && <>
              <Button type="button" size="iconSm" variant={filterCount || filterOpen ? "secondary" : "outline"} className="shrink-0 @min-[600px]/toolbar:hidden pointer-coarse:size-9"
                aria-label={filterCount ? `Filters (${filterCount})` : "Filters"} title="Filters" aria-expanded={filterOpen} onClick={toggleFilter}>
                <Filter size={15} aria-hidden />{filterCount > 0 && <span className="text-[10px]">{filterCount}</span>}
              </Button>
            </>}
            {columnCustomization?.composer && <Suspense fallback={<Button size="sm" variant="outline" disabled>+ Column</Button>}><LazyColumnPicker type={columnCustomization.composer.placeholderType} disabled={columnCustomization.disabled} onPick={pickColumn} /></Suspense>}
            {canCustomize && columnCustomization && <Button type="button" variant="outline" size="sm"
              className="shrink-0 @max-[480px]/toolbar:px-2 pointer-coarse:min-h-9" ref={customizationTrigger} onClick={openCustomization} disabled={columnCustomization.disabled}
              aria-label="Columns" title="Columns">
              <Columns3 className="size-4 @min-[480px]/toolbar:hidden" aria-hidden />
              <span className="@max-[480px]/toolbar:hidden">Columns</span>
            </Button>}
            {showCopy && <ExportTable exportState={exportState} sourceSelection={sourceSelection} rowSelection={rowSelection} />}
          </div>
          {pickerMessage && <span role="status" className="text-xs text-muted-foreground">{pickerMessage}</span>}
          {hasFilters && !selectionReview?.active && <div className={`min-w-0 flex-wrap items-center gap-1 @max-[600px]/toolbar:w-full ${filterOpen ? "flex" : "hidden @min-[600px]/toolbar:flex"}`}>
            {filterActions}
            {filters && onFiltersChange && <>{!columnFiltersInHeaders && <><select aria-label="Filter column" className="h-7 max-w-full rounded-md border border-input bg-background px-1.5 text-xs pointer-coarse:h-9" value={activeFilterKey} onChange={changeFilterColumn}>
              <option value="">Filter column</option>
              {filterColumns?.map(column => <option key={column.key} value={column.key}>{column.title}{filters[column.key] ? " •" : ""}</option>)}
            </select>
            {activeFilterKey && <Input aria-label="Column filter" placeholder="Contains or > value" className="min-w-24 w-36 @max-[600px]/toolbar:flex-1" title="Filter by text or a numeric comparison (e.g. >500)" value={filters[activeFilterKey] ?? ""} onChange={changeColumnFilter} />}</>}
            {Object.entries(filters).filter(([key, value]) => key !== TABLE_SEARCH_FILTER && (columnFiltersInHeaders || key !== activeFilterKey) && value).map(([key, value]) =>
              <Button key={key} size="sm" variant="secondary" data-filter-key={key} onClick={removeFilter} title="Remove filter">{filterColumns?.find(column => column.key === key)?.title}: {value} ×</Button>)}</>}
          </div>}
          {selectionReview && rowSelection && !selectionReview.active && !matchingSelectionInHeader && <Button size="sm" variant="ghost" disabled={!matching.length} onClick={toggleMatching}>{allMatching ? "Deselect" : "Select"} {exportState ? matching.length + " " : ""}matching</Button>}
        </div>
        {selectionReview && rowSelection && (checked?.size || selectionReview.active) ? <div className="flex w-fit max-w-full min-w-0 flex-wrap items-center gap-x-1 gap-y-1 rounded bg-muted/50 px-1 py-0.5">
          <Button size="sm" variant={selectionReview.active ? "secondary" : "ghost"} onClick={selectionReview.toggle}
            aria-label={selectionReview.active ? (selectionReview.returnLabel ?? "Back to roster") : "Review selection"}
            title={selectionReview.active ? (selectionReview.returnLabel ?? "Back to roster") : "Review selection"} className="min-w-0 pointer-coarse:min-h-9">
            {selectionReview.active && <ArrowLeft size={14} aria-hidden />}
            <span role="status" className="tabular-nums @max-[480px]/toolbar:leading-tight @max-[480px]/toolbar:text-left">{checked?.size ?? 0} selected{hidden > 0 && <><span className="@max-[480px]/toolbar:sr-only"> · </span><span className="@max-[480px]/toolbar:block @max-[480px]/toolbar:text-muted-foreground">{hidden} hidden</span></>}</span>
            {!selectionReview.active && <ChevronRight size={13} aria-hidden />}
          </Button>
          <div className="flex min-w-0 flex-wrap items-center gap-1 [&_button]:pointer-coarse:min-h-9">{selectionActions}</div>
          <Button size="iconSm" variant="ghost" className="shrink-0 pointer-coarse:size-9" aria-label="Clear" title="Clear selection" onClick={clearSelection}><X size={16} aria-hidden /></Button>
        </div> : null}
      </div>
      {columnCustomization && customizationOpen ? (
        <Suspense fallback={null}>
          <LazyTableColumnCustomizationDialog
            customization={columnCustomization}
            open={customizationOpen}
            onOpenChange={changeCustomizationOpen}
          />
        </Suspense>
      ) : null}
    </>
  );
}
