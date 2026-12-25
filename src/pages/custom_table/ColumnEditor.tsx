import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ClipboardEvent, InputHTMLAttributes, MouseEvent, ChangeEvent, DragEvent, ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import PlaceholderExpressionInput from "@/components/cmd/PlaceholderExpressionInput";
import PlaceholderCommandPickerDialog from "@/components/cmd/PlaceholderCommandPickerDialog";
import { toPlaceholderName } from "@/utils/Command";
import type { OrderIdx } from "./DataTable";
import { formatColName, getExpressionBreakdown, getPlaceholderStringFunctionBreakdown, normalizePlaceholderColumnExpression, remapSortByColumnIds, type PlaceholderType } from "./table_util";

import type { TableColumnCustomizationItem as ColumnItem } from "./TableToolbar";

type Sort = OrderIdx | OrderIdx[] | undefined;
type Columns = Map<string, string | null>;

interface ColumnEditorProps {
    type: PlaceholderType;
    columns: Columns;
    sort: Sort;
    onColumnsChange: (columns: Columns, sort: Sort, invalidateRenderers: boolean) => void;
    onSortChange: (sort: Sort) => void;
    compact?: boolean;
    extraControls?: ReactNode;
    onPendingChange?: (pending: boolean) => void;
}

function sortItems(sort: Sort): OrderIdx[] {
    return !sort ? [] : Array.isArray(sort) ? sort : [sort];
}

function compactSort(items: OrderIdx[]): Sort {
    return items.length > 1 ? items : items[0];
}

// Each sort is independent. Clicking another column adds a secondary sort;
// changing direction keeps its priority, and a third click removes only it.
function cycleSort(sort: Sort, index: number): Sort {
    const items = sortItems(sort);
    const current = items.find(item => item.idx === index);
    if (!current) return compactSort([...items, { idx: index, dir: "asc" }]);
    return compactSort(current.dir === "asc"
        ? items.map(item => item.idx === index ? { ...item, dir: "desc" } : item)
        : items.filter(item => item.idx !== index));
}

// The builder's wire format is an expression-keyed ordered map. The editor itself
// works on slots, so replacing a measure needn't replace its ID or native metadata.
export default function ColumnEditor({ type, columns, sort, onColumnsChange, onSortChange, compact, extraControls, onPendingChange }: ColumnEditorProps) {
    const items = useMemo<ColumnItem[]>(() => Array.from(columns, ([value, rawTitle]) => ({
        id: value, source: "placeholder", value, title: formatColName(value), rawTitle,
        valueEditable: true, titleEditable: true, removable: true,
    })), [columns]);
    const change = useCallback((next: ColumnItem[], nextSort: Sort, invalidate: boolean) =>
        onColumnsChange(new Map(next.map(item => [item.value!, item.rawTitle || null])), nextSort, invalidate),
    [onColumnsChange]);
    return <ColumnComposer type={type} items={items} sort={sort} onSortChange={onSortChange}
        onItemsChange={change} compact={compact} extraControls={extraControls} onPendingChange={onPendingChange} />;
}

interface ColumnComposerProps {
    type?: PlaceholderType;
    typedInputType?: string;
    items: readonly ColumnItem[];
    availableItems?: readonly ColumnItem[];
    sort?: Sort;
    onSortChange?: (sort: Sort) => void;
    onItemsChange: (items: ColumnItem[], sort: Sort, invalidateRenderers: boolean) => void;
    compact?: boolean;
    extraControls?: ReactNode;
    onPendingChange?: (pending: boolean) => void;
    allowReorder?: boolean;
    batchEdit?: boolean;
}

const headingOf = (item: ColumnItem) => item.rawTitle?.trim() || item.title;
const sameProperty = (item: ColumnItem, expression: string) => item.source === "placeholder" && item.value === expression;
const editableValue = (item: ColumnItem) => item.source === "placeholder" && item.valueEditable === true;

export function replaceColumnItem(items: readonly ColumnItem[], id: string, expression: string, alias: string, type?: PlaceholderType): ColumnItem[] | string {
    const current = items.find(item => item.id === id);
    if (!current) return "The column is no longer available.";
    const canReplace = !!type && editableValue(current);
    const value = canReplace ? normalizePlaceholderColumnExpression(expression) : current.value;
    if (canReplace && !value) return "Enter a column expression.";
    if (canReplace && /[;\r\n\t]/.test(value!)) return "Enter a single expression, without a column alias.";
    if (current.titleEditable !== false && /[;\r\n\t]/.test(alias)) return "An alias cannot contain semicolons or line breaks.";
    if (canReplace && value !== current.value && items.some(item => item.id !== id && sameProperty(item, value!))) return "That expression is already a column.";
    const nextAlias = current.titleEditable === false ? current.rawTitle : alias || null;
    if (value === current.value && (current.rawTitle ?? null) === (nextAlias ?? null)) return items as ColumnItem[];
    return items.map(item => item.id === id ? {...item, value, rawTitle: nextAlias,
        title: value !== current.value ? formatColName(value!) : item.title} : item);
}
export function ColumnComposer({ type, typedInputType, items, availableItems, sort, onItemsChange, onSortChange, compact = false, extraControls, onPendingChange, allowReorder = true, batchEdit = false }: ColumnComposerProps) {
    const [expanded, setExpanded] = useState(!compact);
    const detailsId = useId();
    const expressionId = useId();
    const [editing, setEditing] = useState<string | null>(null);
    const [editDirty, setEditDirty] = useState(false);
    const [editNotice, setEditNotice] = useState("");
    const [addValue, setAddValue] = useState("");
    const [addMessage, setAddMessage] = useState("");
    const [pickerMessage, setPickerMessage] = useState("");
    const dragSource = useRef<string | null>(null);
    const [dragTarget, setDragTarget] = useState<string | null>(null);
    const scope = useRef<HTMLDivElement>(null);
    const returnFocus = useRef<{ id: string; value?: string } | null>(null);
    const nextDraftId = useRef(0);
    const [catalogSearch, setCatalogSearch] = useState("");
    const editorId = useId();
    const addId = useId();
    const breakdown = useMemo(() => type ? (typedInputType ? getExpressionBreakdown(typedInputType) : getPlaceholderStringFunctionBreakdown(type)) : null, [type, typedInputType]);
    const entries = items;
    const hiddenItems = useMemo(() => (availableItems ?? []).filter(item => !entries.some(current =>
        item.source === "placeholder" && item.value ? sameProperty(current, item.value) : current.id === item.id))
        .sort((a, b) => headingOf(a).localeCompare(headingOf(b))), [availableItems, entries]);
    const catalogMatches = hiddenItems.filter(item => (headingOf(item) + " " + (item.value ?? "")).toLowerCase().includes(catalogSearch.toLowerCase()));
    const editingItem = entries.find(item => item.id === editing);
    useEffect(() => { onPendingChange?.((!batchEdit && editing !== null) || !!addValue.trim()); }, [onPendingChange, editing, addValue, batchEdit]);
    const sorts = sortItems(sort);
    const headingCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const item of entries) {
            const heading = headingOf(item);
            counts.set(heading, (counts.get(heading) ?? 0) + 1);
        }
        return counts;
    }, [entries]);
    const editingIndex = editing === null ? -1 : entries.findIndex(item => item.id === editing);

    const closeEditor = useCallback((key: string, value?: string) => {
        returnFocus.current = { id: key, value };
        setEditing(null);
        setEditDirty(false);
        setEditNotice("");
    }, []);

    const selectEditor = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const key = event.currentTarget.dataset.editColumn;
        if (!key) return;
        const editForm = scope.current?.querySelector<HTMLFormElement>("form[data-edit-form]");
        const live = editForm ? new FormData(editForm) : undefined;
        const liveDirty = editing !== null && live &&
            ((type && editingItem && editableValue(editingItem) && live.get("expression") !== editingItem.value) ||
                (editingItem?.titleEditable !== false && live.get("alias") !== (editingItem?.rawTitle ?? "")));
        if (!batchEdit && (editDirty || liveDirty)) {
            setEditNotice("Save or cancel the current edit before opening another column.");
            return;
        }
        setEditNotice("");
        setEditing(current => current === key ? null : key);
    }, [editDirty, editing, editingItem, type, batchEdit]);

    useLayoutEffect(() => {
        if (returnFocus.current === null) return;
        const { id: key, value } = returnFocus.current;
        returnFocus.current = null;
        const buttons = scope.current?.querySelectorAll<HTMLButtonElement>("[data-edit-column]");
        const target = Array.from(buttons ?? []).find(button => button.dataset.editColumn === key)
            ?? (value ? Array.from(buttons ?? []).find(button => button.dataset.expression === value) : undefined);
        (target ?? scope.current?.querySelector<HTMLElement>("[data-add-column], [data-restore-column]"))?.focus();
    });

    const copyText = useCallback(() => entries.filter(item => item.source === "placeholder" && item.value).map(item =>
        item.rawTitle ? `${item.value};${item.rawTitle}` : item.value).join("\n"), [entries]);

    const createItem = useCallback((expression: string, rawTitle: string | undefined): ColumnItem => {
        const known = availableItems?.find(item => sameProperty(item, expression));
        const id = known && !entries.some(item => item.id === known.id) ? known.id : `draft:${editorId}:${++nextDraftId.current}`;
        return known ? { ...known, id, rawTitle: rawTitle === undefined ? known.rawTitle : rawTitle || null } : {
            id, source: "placeholder", value: expression, title: formatColName(expression), rawTitle: rawTitle || null,
            valueEditable: true, titleEditable: true, removable: true,
        };
    }, [availableItems, entries, editorId]);

    const restoreColumn = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const item = hiddenItems.find(item => item.id === event.currentTarget.dataset.restoreColumn);
        if (!item) return;
        const restored = entries.some(current => current.id === item.id)
            ? { ...item, id: `draft:${editorId}:${++nextDraftId.current}` } : item;
        onItemsChange([...entries, restored], sort, true);
    }, [entries, hiddenItems, editorId, onItemsChange, sort]);
    const changeCatalogSearch = useCallback((event: ChangeEvent<HTMLInputElement>) => setCatalogSearch(event.target.value), []);

    const setAddOutput = useCallback((_: string, value: string) => {
        setAddValue(value);
        setAddMessage("");
    }, []);

    const pasteColumns = useCallback((event: ClipboardEvent<HTMLInputElement>) => {
        const text = event.clipboardData.getData("text");
        if (!/[\r\n\t]/.test(text)) return;
        event.preventDefault();
        const input = event.currentTarget;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        const pasted = text.replace(/\r\n|\r|\n/g, "\t");
        setAddOutput("", input.value.slice(0, start) + pasted + input.value.slice(end));
        requestAnimationFrame(() => input.setSelectionRange(start + pasted.length, start + pasted.length));
    }, [setAddOutput]);

    const insertColumns = useCallback((liveValue: string, fromInput: boolean) => {
        const next = [...entries];
        const skipped: string[] = [];
        const duplicates: string[] = [];
        const pending: string[] = [];
        let added = 0;
        let renamed = 0;
        for (const raw of liveValue.split(/[\t\r\n]+/)) {
            // The URL format already reserves semicolon for the column alias.
            const [expression, alias, ...extra] = raw.split(";");
            if (!raw.trim()) continue;
            const key = normalizePlaceholderColumnExpression(expression);
            if (!key || extra.length) {
                skipped.push(raw);
                continue;
            }
            const existingIndex = next.findIndex(item => sameProperty(item, key));
            const existing = next[existingIndex];
            if (existing) {
                // Explicit ;alias retains the bulk-heading edit affordance.
                if (alias !== undefined && existing.titleEditable !== false && (existing.rawTitle ?? null) !== (alias || null)) {
                    const form = scope.current?.querySelector<HTMLFormElement>("form[data-edit-form]");
                    const live = form ? new FormData(form) : undefined;
                    if (existing.id === editing && (editDirty || (live && (
                        (editableValue(existing) && live.get("expression") !== key) ||
                        live.get("alias") !== (existing.rawTitle ?? ""))))) {
                        pending.push(raw);
                        continue;
                    }
                    next[existingIndex] = { ...existing, rawTitle: alias || null };
                    renamed++;
                } else duplicates.push(key);
                continue;
            }
            next.push(createItem(key, alias));
            added++;
        }
        if (added || renamed) {
            onItemsChange(next, sort, true);
            if (fromInput) setAddValue([...skipped, ...pending].join("\t"));
            if (editingItem && next.find(item => item.id === editingItem.id) !== editingItem) closeEditor(editingItem.id);
        }
        const message = [
            duplicates.length ? `Already added: ${duplicates.join(", ")}.` : "",
            skipped.length ? `Invalid expression: ${skipped.join(", ")}.` : "",
            pending.length ? "Save or cancel the current edit before changing its heading." : "",
            !added && !renamed && !skipped.length && !duplicates.length && !pending.length ? "Enter a column expression." : "",
        ].filter(Boolean).join(" ");
        if (fromInput) { setAddMessage(message); setPickerMessage(""); }
        else setPickerMessage(message);
    }, [entries, editing, editingItem, editDirty, onItemsChange, sort, closeEditor, createItem]);

    const addColumns = useCallback((event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        // Read the live field: the shared input reports through a transition.
        insertColumns(String(new FormData(event.currentTarget).get("columns") ?? ""), true);
    }, [insertColumns]);
    const addPickedColumn = useCallback((value: string) => insertColumns(value, false), [insertColumns]);

    const moveColumn = useCallback((index: number, target: number) => {
        if (index < 0 || target < 0 || target >= entries.length || index === target) return;
        const reordered = [...entries];
        const [entry] = reordered.splice(index, 1);
        reordered.splice(target, 0, entry);
        onItemsChange(reordered, remapSortByColumnIds(sort, entries.map(item => item.id), reordered.map(item => item.id)), false);
    }, [entries, onItemsChange, sort]);
    const moveEditedColumn = useCallback((target: number) => moveColumn(editingIndex, target), [moveColumn, editingIndex]);

    const startDrag = useCallback((event: DragEvent<HTMLDivElement>) => {
        const key = event.currentTarget.dataset.column;
        if (!key) return;
        dragSource.current = key;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", key);
    }, []);
    const overDrag = useCallback((event: DragEvent<HTMLDivElement>) => {
        if (!dragSource.current) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDragTarget(event.currentTarget.dataset.column ?? null);
    }, []);
    const finishDrag = useCallback(() => {
        dragSource.current = null;
        setDragTarget(null);
    }, []);
    const dropColumn = useCallback((event: DragEvent<HTMLDivElement>) => {
        if (!dragSource.current) return;
        event.preventDefault();
        moveColumn(entries.findIndex(item => item.id === dragSource.current),
            entries.findIndex(item => item.id === event.currentTarget.dataset.column));
        finishDrag();
    }, [entries, moveColumn, finishDrag]);

    const removeColumn = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const key = event.currentTarget.dataset.removeColumn;
        const index = entries.findIndex(item => item.id === key);
        if (index < 0 || entries[index].removable === false) return;
        setPickerMessage("");
        const next = entries.filter((_, i) => i !== index);
        onItemsChange(next, remapSortByColumnIds(sort, entries.map(item => item.id), next.map(item => item.id)), true);
        const focus = entries[index + 1]?.id ?? entries[index - 1]?.id ?? "";
        if (key === editing) closeEditor(focus);
        else returnFocus.current = { id: focus };
    }, [editing, entries, onItemsChange, sort, closeEditor]);

    const saveColumn = useCallback((expression: string, alias: string) => {
        if (editingIndex < 0) return "The column is no longer available.";
        const current = entries[editingIndex];
        const result = replaceColumnItem(entries, current.id, expression, alias, type);
        if (typeof result === "string") return result;
        if (result !== entries) onItemsChange(result, sort, true);
        closeEditor(current.id, result.find(item => item.id === current.id)?.value);
    }, [editingIndex, entries, type, onItemsChange, sort, closeEditor]);

    const stageBatchEdit = useCallback((expression: string, alias: string) => {
        if (!editingItem) return;
        const value = editableValue(editingItem) ? expression : editingItem.value;
        const rawTitle = editingItem.titleEditable === false ? editingItem.rawTitle : alias || null;
        const next = entries.map(item => item.id === editingItem.id ? { ...item, value, rawTitle,
            title: value && value !== item.value ? formatColName(value) : item.title } : item);
        onItemsChange(next, sort, true);
    }, [editingItem, entries, sort, onItemsChange]);
    const cancelEdit = useCallback(() => { if (editing) closeEditor(editing); }, [editing, closeEditor]);
    const clearSort = useCallback(() => onSortChange?.(undefined), [onSortChange]);
    const clearColumns = useCallback(() => {
        setPickerMessage("");
        closeEditor("");
        const next = entries.filter(item => item.removable === false);
        onItemsChange(next, remapSortByColumnIds(sort, entries.map(item => item.id), next.map(item => item.id)), true);
    }, [closeEditor, entries, onItemsChange, sort]);
    const sortColumn = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const index = Number(event.currentTarget.dataset.sortIndex);
        if (Number.isInteger(index) && index >= 0 && index < entries.length) onSortChange?.(cycleSort(sort, index));
    }, [entries.length, onSortChange, sort]);

    const toggleDetails = useCallback(() => {
        // Keep an unsubmitted literal expression visible instead of hiding it.
        if (expanded && addValue.trim()) {
            scope.current?.querySelector<HTMLInputElement>("[data-add-column]")?.focus();
            return;
        }
        setExpanded(value => !value);
    }, [expanded, addValue]);

    const buttonClass = "h-7 px-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring hover:bg-accent/70 [@media(pointer:coarse)]:h-9";
    return (
        <div ref={scope} className={`min-w-0 ${expanded ? "space-y-1.5" : "flex flex-wrap items-center gap-1.5"}`}>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 max-w-full">
                {type && <ColumnPicker type={type} onPick={addPickedColumn} />}
                {compact && <Button type="button" variant="outline" size="sm" onClick={toggleDetails}
                    aria-expanded={expanded} aria-controls={detailsId}
                    className="h-8 [@media(pointer:coarse)]:h-10">
                    Columns <span className="tabular-nums text-muted-foreground">{entries.length}</span>
                    {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </Button>}
                {extraControls}
                <div hidden={!expanded} className={expanded ? "ml-auto flex flex-wrap items-center gap-1" : "hidden"}>
                    {onSortChange && sorts.length > 0 && <Button type="button" variant="ghost" size="sm" className="[@media(pointer:coarse)]:h-10" onClick={clearSort}>Clear sorting</Button>}
                    {onSortChange && <TooltipProvider>
                        <BlockCopyButton type="button" getText={copyText} aria-label="Copy columns" size="sm" disabled={!entries.length} className="rounded [&_svg]:size-3.5 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:min-w-10" />
                    </TooltipProvider>}
                    {onSortChange && <Button type="button" variant="ghost" size="sm" disabled={!entries.length} className="[@media(pointer:coarse)]:h-10" onClick={clearColumns}>Clear columns</Button>}
                </div>
            </div>
            {pickerMessage && <p role="status" className="w-full text-xs text-muted-foreground break-words">{pickerMessage}</p>}
            {entries.length ? (
                <div className={expanded && !editingItem ? "flex flex-wrap gap-1" : "flex min-w-0 basis-full gap-1 overflow-x-auto pb-0.5 lg:basis-0 lg:flex-1"} aria-label="Column order">
                    {entries.map((item, index) => {
                        const { id: expression } = item;
                        const priority = sorts.findIndex(item => item.idx === index);
                        const direction = sorts[priority]?.dir;
                        const heading = headingOf(item);
                        const distinguish = item.value && (headingCounts.get(heading) ?? 0) > 1;
                        const label = distinguish ? `${heading} · ${formatColName(item.value!)}` : heading;
                        const selected = editing === expression;
                        return (
                            <div key={expression} data-column={expression} draggable={expanded && allowReorder} onDragStart={startDrag} onDragOver={overDrag} onDragEnd={finishDrag} onDrop={dropColumn}
                                    className={`flex max-w-full min-w-0 items-stretch rounded-md border ${expanded && !editingItem ? "" : "shrink-0"} ${dragTarget === expression ? "ring-2 ring-primary" : ""} ${selected ? "border-primary bg-accent/40" : "border-border bg-background"}`}>
                                    <button type="button" data-edit-column={expression} data-expression={item.value} aria-label={`Edit column ${label}`} aria-expanded={selected} aria-controls={selected ? editorId : undefined}
                                        title={`${heading}${item.value ? ` — ${item.value}` : ""}${expanded ? " · Edit or drag to reorder" : " · Edit"}`}
                                        className={`${buttonClass} flex min-w-0 items-center gap-1 text-left text-xs ${expanded ? "cursor-grab active:cursor-grabbing [@media(pointer:coarse)]:cursor-pointer" : "h-7 cursor-pointer"}`}
                                        onClick={selectEditor} disabled={batchEdit && !editableValue(item) && item.titleEditable === false}>
                                        <span className="min-w-0 truncate font-medium">{label}</span>
                                        {expanded ? <span aria-hidden="true" className="shrink-0 text-muted-foreground">{(!type || !editableValue(item)) && item.titleEditable === false ? "↔" : "✎"}</span> : direction && <span aria-hidden="true" className="shrink-0 text-muted-foreground tabular-nums">{direction === "asc" ? "↑" : "↓"}{priority + 1}</span>}
                                    </button>
                                    {expanded && <>{onSortChange && <button type="button"
                                        className={`${buttonClass} shrink-0 border-l border-border text-sm tabular-nums [@media(pointer:coarse)]:min-w-10 ${direction ? "bg-accent font-semibold text-foreground" : "text-muted-foreground"}`}
                                        aria-label={`Sort ${label}: ${direction ? `${direction === "asc" ? "ascending" : "descending"}, priority ${priority + 1}` : "not sorted"}; ${!direction ? "add ascending" : direction === "asc" ? "change to descending" : "remove sort"}`}
                                        title={direction ? `Sort ${priority + 1}: ${direction === "asc" ? "ascending; click to reverse" : "descending; click to remove"}` : "Add ascending sort"}
                                        data-sort-index={index} onClick={sortColumn}>
                                        {direction ? `${direction === "asc" ? "↑" : "↓"} ${priority + 1}` : "⇅"}
                                    </button>}
                                    {item.removable !== false && <button type="button" data-remove-column={expression} onClick={removeColumn}
                                        aria-label={`Remove column ${label}`} title={`Remove ${label}`}
                                        className={`${buttonClass} shrink-0 text-base text-muted-foreground hover:text-destructive [@media(pointer:coarse)]:min-w-10`}>×</button>}</>}
                                </div>
                        );
                    })}
                </div>
            ) : <p className="text-xs text-muted-foreground">No columns.</p>}
            {editingIndex >= 0 && <div className="w-full min-w-0"><EditColumn key={editing} type={type} id={editorId}
                item={entries[editingIndex]} breakdown={breakdown}
                index={editingIndex} count={entries.length} onSave={saveColumn} onCancel={cancelEdit}
                onDirtyChange={batchEdit ? () => {} : setEditDirty} notice={editNotice} onMove={moveEditedColumn} showOrder={allowReorder || batchEdit} onDraftChange={batchEdit ? stageBatchEdit : undefined} /></div>}
            <div id={detailsId} hidden={!expanded}>
            {hiddenItems.length > 0 && <div className="space-y-1.5 border-t border-border pt-2">
                <div className="text-xs font-medium">Available columns</div>
                {(hiddenItems.length > 8 || catalogSearch) && <Input aria-label="Search available columns" placeholder="Find a column…" value={catalogSearch} onChange={changeCatalogSearch} />}
                <div className="flex flex-wrap gap-1">{catalogMatches.map(item => <Button type="button" key={item.id} size="sm" variant="outline" data-restore-column={item.id} onClick={restoreColumn} className="[@media(pointer:coarse)]:h-9">+ {headingOf(item)}</Button>)}</div>
                {!catalogMatches.length && <p className="text-xs text-muted-foreground">No matching columns.</p>}
            </div>}
            {type && breakdown && <form id={expressionId} onSubmit={addColumns} className="space-y-1">
                <div className="flex items-start gap-1.5">
                    <div className="min-w-0 flex-1">
                        <PlaceholderExpressionInput argName="column" initialValue={addValue} breakdown={breakdown}
                            setOutputValue={setAddOutput} simpleInsertDelimiter={"\t"} statusSlotMode="auto"
                            inputProps={{ id: addId, name: "columns", "aria-label": "Add column expression", "data-add-column": true, onPaste: pasteColumns, placeholder: "Paste or type expressions (optional ;alias)", className: "[@media(pointer:coarse)]:h-10" } as InputHTMLAttributes<HTMLInputElement>} />
                    </div>
                    <Button type="submit" variant="outline" size="md" className="[@media(pointer:coarse)]:h-10">Add</Button>
                </div>
                <div className="flex justify-end text-xs"><a href={`https://github.com/xdnw/locutus/wiki/${toPlaceholderName(type)}_placeholders`} className="text-primary underline" target="_blank" rel="noreferrer">Placeholder reference</a></div>
                {addMessage && <p role="status" className="text-xs text-muted-foreground break-words">{addMessage}</p>}
            </form>}
            </div>
        </div>
    );
}

// The same picker handles addition and replacement, while literal expressions
// remain editable in the shared expression field.
export function ColumnPicker({ type, onPick, replace = false, disabled = false, label }: {
    type: PlaceholderType;
    onPick: (value: string, title: string) => void;
    replace?: boolean;
    disabled?: boolean;
    label?: string;
}) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const show = useCallback(() => setOpen(true), []);
    const changeOpen = useCallback((next: boolean) => {
        setOpen(next);
        if (!next) requestAnimationFrame(() => trigger.current?.focus());
    }, []);
    const insert = useCallback((value: string) => {
        const expression = normalizePlaceholderColumnExpression(value);
        if (expression) onPick(expression, formatColName(expression));
    }, [onPick]);
    return <>
        <Button ref={trigger} type="button" variant="outline" size="sm"
            className="min-w-0 max-w-full [@media(pointer:coarse)]:h-9" disabled={disabled} onClick={show} aria-label={replace ? "Choose measure" : undefined}>{replace ? <><span className="truncate">{label ?? "Choose measure"}</span><Pencil className="size-3 shrink-0" /></> : "+ Column"}</Button>
        {open && <PlaceholderCommandPickerDialog open={open} onOpenChange={changeOpen} placeholderType={type}
            valueType="String" compact onInsert={insert} />}
    </>;
}

export function EditColumn({ type, id, item, breakdown, index, count, onSave, onCancel, onMove, onDirtyChange, notice, showOrder = true, onDraftChange }: {
    type?: PlaceholderType;
    id: string;
    item: ColumnItem;
    breakdown: ReturnType<typeof getPlaceholderStringFunctionBreakdown> | null;
    index: number;
    count: number;
    onSave: (expression: string, alias: string) => string | undefined;
    onCancel: () => void;
    onMove: (target: number) => void;
    onDirtyChange: (dirty: boolean) => void;
    notice: string;
    showOrder?: boolean;
    onDraftChange?: (expression: string, alias: string) => void;
}) {
    const expression = item.value ?? "";
    const alias = item.rawTitle ?? null;
    const canReplace = !!type && !!breakdown && editableValue(item);
    const canRename = item.titleEditable !== false;
    const [value, setValue] = useState(expression);
    const [heading, setHeading] = useState(alias ?? "");
    const [error, setError] = useState("");
    const formRef = useRef<HTMLFormElement>(null);
    const earlierRef = useRef<HTMLButtonElement>(null);
    const laterRef = useRef<HTMLButtonElement>(null);
    const moveFocus = useRef<"earlier" | "later" | null>(null);
    useLayoutEffect(() => { formRef.current?.focus(); }, []);
    const updateExpression = useCallback((_: string, next: string) => {
        setValue(next);
        setError("");
        onDirtyChange(next !== expression || heading !== (alias ?? ""));
        onDraftChange?.(next, heading);
    }, [alias, expression, heading, onDirtyChange, onDraftChange]);
    const save = useCallback((event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (!onDraftChange) setError(onSave(String(fields.get("expression") ?? ""), String(fields.get("alias") ?? "")) ?? "");
    }, [onSave, onDraftChange]);
    const moveEarlier = useCallback(() => { moveFocus.current = "earlier"; onMove(index - 1); }, [onMove, index]);
    const moveLater = useCallback(() => { moveFocus.current = "later"; onMove(index + 1); }, [onMove, index]);
    useLayoutEffect(() => {
        if (!moveFocus.current) return;
        const preferred = moveFocus.current === "earlier" ? earlierRef.current : laterRef.current;
        const other = moveFocus.current === "earlier" ? laterRef.current : earlierRef.current;
        (preferred?.disabled ? other : preferred)?.focus();
        moveFocus.current = null;
    }, [index]);
    const pickExpression = useCallback((next: string) => updateExpression("", next), [updateExpression]);
    const updateHeading = useCallback((event: ChangeEvent<HTMLInputElement>) => {
        setHeading(event.target.value);
        setError("");
        onDirtyChange(value !== expression || event.target.value !== (alias ?? ""));
        onDraftChange?.(value, event.target.value);
    }, [expression, alias, onDirtyChange, value, onDraftChange]);
    return (
        <form ref={formRef} tabIndex={-1} data-edit-form id={id} aria-label="Edit column" className="rounded-md border border-primary/60 bg-background p-2 space-y-1.5"
            onSubmit={save}>
            {showOrder && <div className={onDraftChange ? "hidden items-center gap-1 [@media(pointer:coarse)]:flex" : "flex items-center gap-1"}>
                <span className="text-xs font-semibold text-muted-foreground">Column {index + 1} of {count}</span>
                <div className="ml-auto flex items-center gap-1">
                    <Button ref={earlierRef} type="button" size="sm" variant="ghost" className="size-7 p-0 [@media(pointer:coarse)]:size-9" aria-label="← Earlier" title="Move earlier" disabled={index === 0} onClick={moveEarlier}><ArrowLeft className="size-4" /></Button>
                    <Button ref={laterRef} type="button" size="sm" variant="ghost" className="size-7 p-0 [@media(pointer:coarse)]:size-9" aria-label="Later →" title="Move later" disabled={index === count - 1} onClick={moveLater}><ArrowRight className="size-4" /></Button>
                </div>
            </div>}
            <div className={`grid gap-2 ${canReplace && canRename ? "grid-cols-2" : "grid-cols-1"}`}>
                {canReplace && <div className="min-w-0 space-y-1">
                    <div className="text-xs font-medium">Measure</div>
                    <ColumnPicker type={type} replace label={formatColName(value)} onPick={pickExpression} />
                </div>}
                {canRename && <div className="min-w-0 space-y-1">
                    <label htmlFor={id + "-alias"} className="text-xs font-medium">Heading</label>
                    <Input id={id + "-alias"} name="alias" aria-label="Column heading (alias)" value={heading} placeholder={canReplace ? formatColName(value) : item.title} className="h-7 text-xs [@media(pointer:coarse)]:h-9" onChange={updateHeading} />
                </div>}
            </div>
            {canReplace && <>
                <div className="min-w-0">
                    <label htmlFor={id + "-expression"} className="sr-only">Expression</label>
                    <PlaceholderExpressionInput argName="expression" initialValue={value} breakdown={breakdown}
                        setOutputValue={updateExpression} statusSlotMode="auto"
                        inputProps={{ id: id + "-expression", name: "expression", className: "[@media(pointer:coarse)]:h-9" }} />
                </div>
            </>}
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
            {!onDraftChange && <div className="flex flex-wrap items-center justify-end gap-1">
                <div className="flex gap-1">
                    <Button type="button" variant="outline" size="sm" className="[@media(pointer:coarse)]:h-10" onClick={onCancel}>{canReplace || canRename ? "Cancel" : "Done"}</Button>
                    {(canReplace || canRename) && <Button type="submit" size="sm" aria-label="Save column" className="[@media(pointer:coarse)]:h-9">Done</Button>}
                </div>
            </div>}
        </form>
    );
}
