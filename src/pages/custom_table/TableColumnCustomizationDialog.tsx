import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import PlaceholderExpressionInput from "@/components/cmd/PlaceholderExpressionInput";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { formatColName, normalizePlaceholderColumnExpression } from "./tableCore";
import { getExpressionBreakdown, getPlaceholderStringFunctionType } from "./table_util";
import type { TableColumnCustomization, TableColumnCustomizationItem } from "./TableToolbar";

function createDraftColumnId(): string {
  return `draft:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

function areCustomizationItemsEqual(
  left: readonly TableColumnCustomizationItem[],
  right: readonly TableColumnCustomizationItem[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((item, index) => {
    const other = right[index];
    return item.id === other.id
      && item.source === other.source
      && item.title === other.title
      && (item.rawTitle ?? null) === (other.rawTitle ?? null)
      && (item.value ?? "") === (other.value ?? "")
      && (item.valueEditable ?? false) === (other.valueEditable ?? false)
      && (item.titleEditable ?? false) === (other.titleEditable ?? false)
      && (item.removable ?? true) === (other.removable ?? true);
  });
}

function moveDraftItems(
  items: readonly TableColumnCustomizationItem[],
  sourceId: string,
  targetId: string,
): TableColumnCustomizationItem[] {
  const nextItems = [...items];
  const sourceIndex = nextItems.findIndex((item) => item.id === sourceId);
  const targetIndex = nextItems.findIndex((item) => item.id === targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
    return nextItems;
  }

  const [movedItem] = nextItems.splice(sourceIndex, 1);
  nextItems.splice(targetIndex, 0, movedItem);
  return nextItems;
}

function getDisplayedTitle(item: TableColumnCustomizationItem): string {
  const title = item.rawTitle ?? item.title;
  return title.trim() || item.title;
}

function getDisplayedValue(item: TableColumnCustomizationItem): string {
  return item.value?.trim() || item.title;
}

function TableColumnCustomizationRow({
  item,
  index,
  itemCount,
  draggedItemId,
  onDragStart,
  onDragEnd,
  onDropItem,
  onRemove,
  onStartEdit,
  onTitleChange,
}: {
  item: TableColumnCustomizationItem;
  index: number;
  itemCount: number;
  draggedItemId: string | null;
  onDragStart: (itemId: string) => void;
  onDragEnd: () => void;
  onDropItem: (sourceId: string, targetId: string) => void;
  onRemove: (itemId: string) => void;
  onStartEdit: (itemId: string) => void;
  onTitleChange: (itemId: string, nextTitle: string) => void;
}) {
  const handleDragStart = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.effectAllowed = "move";
    onDragStart(item.id);
  }, [item.id, onDragStart]);

  const handleDragEnd = useCallback(() => {
    onDragEnd();
  }, [onDragEnd]);

  const handleDragOver = useCallback((event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const handleDrop = useCallback((event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    if (draggedItemId) {
      onDropItem(draggedItemId, item.id);
    }
    onDragEnd();
  }, [draggedItemId, item.id, onDropItem, onDragEnd]);

  const canRemove = item.removable !== false;
  const canEditValue = item.valueEditable === true;
  const canEditTitle = item.titleEditable !== false;
  const showGrabHandle = itemCount > 1;
  const displayedTitle = getDisplayedTitle(item);
  const displayedValue = getDisplayedValue(item);

  return (
    <li
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={cn(
        "flex items-center gap-1 rounded-md border border-border/70 bg-background px-1.5 py-1",
        draggedItemId === item.id ? "opacity-60" : undefined,
      )}
    >
      <div
        draggable={showGrabHandle}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border/60 text-[11px] text-muted-foreground",
          showGrabHandle ? "cursor-grab active:cursor-grabbing" : "opacity-40",
        )}
        aria-label={`Move column ${index + 1}`}
      >
        ::
      </div>
      {canEditValue ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 min-w-0 flex-[1.5] justify-start overflow-hidden px-2 font-mono text-[11px]"
          onClick={() => onStartEdit(item.id)}
        >
          <span className="truncate">{displayedValue}</span>
        </Button>
      ) : (
        <div className="min-w-0 flex-[1.5] truncate rounded border border-border/60 bg-muted/20 px-2 py-1 font-mono text-[11px] leading-5 text-foreground">
          {displayedValue}
        </div>
      )}
      {canEditTitle ? (
        <Input
          value={displayedTitle}
          onChange={(event) => onTitleChange(item.id, event.target.value)}
          className="h-7 min-w-0 flex-1 text-xs"
          placeholder={item.title}
        />
      ) : (
        <div className="min-w-0 flex-1 truncate px-1 text-xs text-foreground">{displayedTitle}</div>
      )}
      {canRemove ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => onRemove(item.id)}
        >
          Remove
        </Button>
      ) : null}
    </li>
  );
}

function EditingIndicator({
  editingValue,
  onClear,
}: {
  editingValue: string | null;
  onClear: () => void;
}) {
  if (!editingValue) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 font-medium text-foreground">Editing</span>
      <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{editingValue}</span>
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}

function HiddenColumnCatalog({
  items,
  onAdd,
}: {
  items: readonly TableColumnCustomizationItem[];
  onAdd: (itemId: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section className="space-y-1.5 border-t border-border/70 pt-2">
      <div className="text-[11px] font-medium text-muted-foreground">Add columns</div>
      <div className="flex flex-wrap gap-1">
        {items.map((item) => (
          <Button
            key={item.id}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => onAdd(item.id)}
          >
            {getDisplayedTitle(item)}
          </Button>
        ))}
      </div>
    </section>
  );
}

export function TableColumnCustomizationDialog({
  customization,
  open,
  onOpenChange,
}: {
  customization: TableColumnCustomization;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [draftItems, setDraftItems] = useState<TableColumnCustomizationItem[]>(() => [...customization.items]);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [composerValue, setComposerValue] = useState("");
  const [composerTitle, setComposerTitle] = useState("");
  const [composerError, setComposerError] = useState<string | null>(null);
  const [typedInputKey, setTypedInputKey] = useState(0);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    if (wasOpenRef.current) {
      return;
    }

    wasOpenRef.current = true;
    setDraftItems([...customization.items]);
    setDraggedItemId(null);
    setEditingItemId(null);
    setComposerValue("");
    setComposerTitle("");
    setComposerError(null);
    setTypedInputKey((current) => current + 1);
  }, [customization.items, open]);

  const composerConfig = customization.composer;
  const composerType = useMemo(() => {
    if (!composerConfig) {
      return null;
    }

    return composerConfig.typedInputType ?? getPlaceholderStringFunctionType(composerConfig.placeholderType);
  }, [composerConfig]);
  const composerBreakdown = useMemo(() => {
    if (!composerType) {
      return null;
    }

    return getExpressionBreakdown(composerType);
  }, [composerType]);
  const editingItem = useMemo(
    () => editingItemId ? draftItems.find((item) => item.id === editingItemId) ?? null : null,
    [draftItems, editingItemId],
  );
  const availableItems = useMemo(
    () => customization.availableItems ?? customization.items,
    [customization.availableItems, customization.items],
  );
  const hiddenAvailableItems = useMemo(() => {
    const visibleIds = new Set(draftItems.map((item) => item.id));
    return availableItems
      .filter((item) => !visibleIds.has(item.id))
      .slice()
      .sort((left, right) => getDisplayedTitle(left).localeCompare(getDisplayedTitle(right)));
  }, [availableItems, draftItems]);

  const handleCommitComposer = useCallback(() => {
    if (!composerConfig) {
      return;
    }

    const normalizedValue = normalizePlaceholderColumnExpression(composerValue);
    if (!normalizedValue) {
      setComposerError("Enter a placeholder first.");
      return;
    }

    const duplicate = draftItems.some((item) => {
      if (item.id === editingItemId) {
        return false;
      }
      return item.source === "placeholder" && (item.value ?? "") === normalizedValue;
    });
    if (duplicate) {
      setComposerError("That placeholder is already in the list.");
      return;
    }

    if (editingItemId) {
      setDraftItems((current) => current.map((item) => {
        if (item.id !== editingItemId) {
          return item;
        }

        return {
          ...item,
          title: formatColName(normalizedValue),
          value: normalizedValue,
          rawTitle: composerTitle,
        };
      }));
    } else {
      setDraftItems((current) => [
        ...current,
        {
          id: createDraftColumnId(),
          source: "placeholder",
          title: formatColName(normalizedValue),
          rawTitle: composerTitle,
          value: normalizedValue,
          valueEditable: true,
          titleEditable: true,
          removable: true,
        },
      ]);
    }

    setEditingItemId(null);
    setComposerValue("");
    setComposerTitle("");
    setComposerError(null);
    setTypedInputKey((current) => current + 1);
  }, [composerConfig, composerTitle, composerValue, draftItems, editingItemId]);

  const canApply = useMemo(() => !areCustomizationItemsEqual(draftItems, customization.items), [customization.items, draftItems]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-275 gap-2 p-2.5 sm:max-h-[82vh]">
        <DialogHeader className="space-y-0.5 pr-12">
          <DialogTitle className="text-left text-sm">Customize columns</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 space-y-2 overflow-y-auto">
          <ul className="space-y-1">
            {draftItems.map((item, index) => (
              <TableColumnCustomizationRow
                key={item.id}
                item={item}
                index={index}
                itemCount={draftItems.length}
                draggedItemId={draggedItemId}
                onDragStart={setDraggedItemId}
                onDragEnd={() => setDraggedItemId(null)}
                onDropItem={(sourceId, targetId) => setDraftItems((current) => moveDraftItems(current, sourceId, targetId))}
                onRemove={(itemId) => {
                  setDraftItems((current) => current.filter((item) => item.id !== itemId));
                  setComposerError(null);
                  if (editingItemId === itemId) {
                    setEditingItemId(null);
                    setComposerValue("");
                    setComposerTitle("");
                    setTypedInputKey((current) => current + 1);
                  }
                }}
                onStartEdit={(itemId) => {
                  const item = draftItems.find((entry) => entry.id === itemId);
                  if (!item) {
                    return;
                  }

                  setEditingItemId(item.id);
                  setComposerValue(item.value ?? "");
                  setComposerTitle(item.rawTitle ?? item.title);
                  setComposerError(null);
                  setTypedInputKey((current) => current + 1);
                }}
                onTitleChange={(itemId, nextTitle) => {
                  setDraftItems((current) => current.map((item) => item.id === itemId ? {
                    ...item,
                    rawTitle: nextTitle,
                  } : item));
                }}
              />
            ))}
          </ul>

          <HiddenColumnCatalog
            items={hiddenAvailableItems}
            onAdd={(itemId) => {
              const item = availableItems.find((entry) => entry.id === itemId);
              if (!item) {
                return;
              }

              setDraftItems((current) => {
                if (current.some((entry) => entry.id === item.id)) {
                  return current;
                }

                return [...current, { ...item, rawTitle: item.rawTitle ?? item.title }];
              });
              setComposerError(null);
            }}
          />

          {composerConfig && composerBreakdown ? (
            <section className="space-y-1.5 border-t border-border/70 pt-2">
              <EditingIndicator
                editingValue={editingItem?.value ?? null}
                onClear={() => {
                  setEditingItemId(null);
                  setComposerValue("");
                  setComposerTitle("");
                  setComposerError(null);
                  setTypedInputKey((current) => current + 1);
                }}
              />
              <div className="grid gap-1 sm:grid-cols-[minmax(0,1.7fr)_minmax(0,0.9fr)_auto] sm:items-start">
                <PlaceholderExpressionInput
                  key={typedInputKey}
                  argName="column"
                  initialValue={composerValue}
                  breakdown={composerBreakdown}
                  pickerInline
                  pickerButtonLabel="Browse"
                  pickerDescription={false}
                  statusSlotMode="auto"
                  setOutputValue={(_name, value) => {
                    setComposerValue(value);
                    setComposerError(null);
                  }}
                />
                <Input
                  value={composerTitle}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => setComposerTitle(event.target.value)}
                  className="h-7 text-xs"
                  placeholder="Heading"
                />
                <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={handleCommitComposer}>
                  {editingItemId ? "Save" : "Add"}
                </Button>
              </div>
              {composerError ? <div className="text-[11px] text-destructive">{composerError}</div> : null}
            </section>
          ) : null}
        </div>

        <DialogFooter className="gap-1 sm:space-x-0">
          <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              customization.onApply(draftItems);
              onOpenChange(false);
            }}
            disabled={!canApply}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}