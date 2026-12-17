import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ColumnComposer } from "./ColumnEditor";
import type { TableColumnCustomization, TableColumnCustomizationItem } from "./TableToolbar";

function equalItems(left: readonly TableColumnCustomizationItem[], right: readonly TableColumnCustomizationItem[]) {
  return left.length === right.length && left.every((item, i) => {
    const other = right[i];
    return item.id === other.id && item.source === other.source && item.title === other.title
      && (item.rawTitle ?? null) === (other.rawTitle ?? null) && item.value === other.value
      && item.valueEditable === other.valueEditable && item.titleEditable === other.titleEditable
      && item.removable === other.removable;
  });
}

// Keep the committed table untouched until this draft is saved. The shared
// composer owns all individual edits; the caller owns projection/view/sort.
function CustomizeColumns({ customization, onOpenChange }: {
  customization: TableColumnCustomization;
  onOpenChange: (open: boolean) => void;
}) {
  const [items, setItems] = useState(() => [...customization.items]);
  const [pending, setPending] = useState(false);
  const [originalItems] = useState(customization.items);
  const scope = useRef<HTMLDivElement>(null);
  const available = useMemo(() => [...new Map([...(customization.availableItems ?? []), ...originalItems].map(item => [item.id, item])).values()], [customization.availableItems, originalItems]);
  const changed = !equalItems(items, originalItems);
  // A different committed configuration must not be overwritten by this draft.
  const stale = !equalItems(originalItems, customization.items);
  const cancel = useCallback(() => onOpenChange(false), [onOpenChange]);
  const save = useCallback(() => {
    const liveAdd = scope.current?.querySelector<HTMLInputElement>("[data-add-column]");
    if (liveAdd?.value.trim()) { liveAdd.focus(); return; }
    customization.onApply(items);
    onOpenChange(false);
  }, [customization, items, onOpenChange]);
  return <DialogContent aria-describedby={undefined} className="flex flex-col gap-2 overflow-hidden p-3 max-h-[85dvh] sm:max-h-[85dvh] sm:max-w-2xl">
    <DialogHeader className="shrink-0 pr-12">
      <DialogTitle className="text-left text-sm">Customize columns</DialogTitle>
    </DialogHeader>
    <div ref={scope} className="min-h-0 flex-1 overflow-y-auto">
      <ColumnComposer type={customization.composer?.placeholderType}
        typedInputType={customization.composer?.typedInputType}
        items={items} availableItems={available}
        onItemsChange={setItems} onPendingChange={setPending} />
    </div>
    {stale && <p role="alert" className="text-xs text-destructive">Columns changed. Close and reopen to edit the current view.</p>}
    <DialogFooter className="shrink-0 flex-row justify-end gap-1 border-t border-border pt-2 sm:space-x-0">
      <Button type="button" variant="outline" size="sm" className="[@media(pointer:coarse)]:h-10" onClick={cancel}>Cancel</Button>
      <Button type="button" size="sm" className="[@media(pointer:coarse)]:h-10" disabled={!changed || pending || stale || customization.disabled}
        onClick={save}>Save</Button>
    </DialogFooter>
  </DialogContent>;
}

export function TableColumnCustomizationDialog({ customization, open, onOpenChange }: {
  customization: TableColumnCustomization;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    {open && <CustomizeColumns customization={customization} onOpenChange={onOpenChange} />}
  </Dialog>;
}
