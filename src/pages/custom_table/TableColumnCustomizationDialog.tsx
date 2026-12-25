import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ColumnComposer, EditColumn, replaceColumnItem } from "./ColumnEditor";
import { getExpressionBreakdown, getPlaceholderStringFunctionBreakdown, normalizePlaceholderColumnExpression, formatColName } from "./table_util";
import type { TableColumnCustomization, TableColumnCustomizationItem } from "./TableToolbar";

export function TableColumnEditDialog({ customization, columnId, onClose }: {
  customization: TableColumnCustomization; columnId: string | null; onClose: () => void;
}) {
  const id = useId();
  const item = customization.items.find(item => item.id === columnId);
  const composer = customization.composer;
  const breakdown = useMemo(() => composer
    ? composer.typedInputType ? getExpressionBreakdown(composer.typedInputType) : getPlaceholderStringFunctionBreakdown(composer.placeholderType)
    : null, [composer?.placeholderType, composer?.typedInputType]);
  const apply = (expression: string, alias: string) => {
    if (!item || customization.disabled) return "This column is no longer editable.";
    const result = replaceColumnItem(customization.items, item.id, expression, alias, composer?.placeholderType);
    if (typeof result === "string") return result;
    if (result !== customization.items) customization.onApply(result);
    onClose();
  };
  return <Dialog open={!!item && !!composer && item.valueEditable === true} onOpenChange={open => { if (!open) onClose(); }}>
    {item && composer && <DialogContent aria-describedby={undefined} className="max-w-lg p-3">
      <DialogHeader><DialogTitle className="text-sm">Edit column: {item.title}</DialogTitle></DialogHeader>
      <EditColumn key={item.id} type={composer.placeholderType} id={id} item={item} breakdown={breakdown}
        index={0} count={1} onSave={apply} onCancel={onClose} onMove={() => {}} onDirtyChange={() => {}} notice="" showOrder={false} />
    </DialogContent>}
  </Dialog>;
}

function BatchColumns({ customization, onClose }: { customization: TableColumnCustomization; onClose: () => void }) {
  const [items, setItems] = useState(() => [...customization.items]);
  const [pending, setPending] = useState(false);
  const [original] = useState(() => JSON.stringify(customization.items));
  const [error, setError] = useState("");
  const composer = customization.composer!;
  const available = useMemo(() => [...new Map([...(customization.availableItems ?? []), ...customization.items].map(item => [item.id, item])).values()], [customization.availableItems, customization.items]);
  const stale = original !== JSON.stringify(customization.items);
  const save = () => {
    const seen = new Set<string>();
    const result: TableColumnCustomizationItem[] = [];
    for (const item of items) {
      if (item.source !== "placeholder") { result.push(item); continue; }
      const value = normalizePlaceholderColumnExpression(item.value ?? "");
      if (!value || /[;\r\n\t]/.test(value)) { setError("Enter a valid expression for each column."); return; }
      if (seen.has(value)) { setError("Remove duplicate column expressions."); return; }
      if (/[;\r\n\t]/.test(item.rawTitle ?? "")) { setError("Headings cannot contain semicolons or line breaks."); return; }
      seen.add(value);
      result.push({...item, value, title: value !== item.value ? formatColName(value) : item.title});
    }
    if (!result.length || stale || customization.disabled || pending) return;
    customization.onApply(result);
    onClose();
  };
  return <>
    <fieldset disabled={customization.disabled || stale} className="min-w-0">
      <ColumnComposer type={composer.placeholderType} typedInputType={composer.typedInputType}
        items={items} availableItems={available} onItemsChange={next => {setItems(next);setError("");}}
        onPendingChange={setPending} allowReorder={false} batchEdit />
    </fieldset>
    {stale && <p role="alert" className="text-xs text-destructive">Columns changed. Reopen to edit the current view.</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <div className="flex justify-end gap-1 border-t pt-2">
      <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
      <Button size="sm" disabled={pending || stale || customization.disabled || !items.length || JSON.stringify(items) === original} onClick={save}>Apply</Button>
    </div>
  </>;
}
export function TableColumnCustomizationDialog({ customization, open, onOpenChange }: {
  customization: TableColumnCustomization;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const available = useMemo(() => [...new Map([...(customization.availableItems ?? []), ...customization.items].map(item => [item.id, item])).values()],
    [customization.items, customization.availableItems]);
  const shown = new Set(customization.items.map(item => item.id));
  const toggle = (id: string) => {
    if (customization.disabled) return;
    const item = available.find(item => item.id === id);
    if (!item) return;
    if (shown.has(id)) {
      if (item.removable === false || customization.items.length <= 1) return;
      customization.onApply(customization.items.filter(item => item.id !== id));
    } else customization.onApply([...customization.items, item]);
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    {open && <DialogContent aria-describedby={undefined} className="max-h-[85dvh] max-w-lg overflow-y-auto p-3">
      <DialogHeader><DialogTitle className="text-left text-sm">Columns</DialogTitle></DialogHeader>
      {customization.composer ? <BatchColumns customization={customization} onClose={() => onOpenChange(false)} /> : <div className="grid gap-0.5 sm:grid-cols-2">
        {available.map(item => <label key={item.id} className="flex min-h-7 items-center gap-2 text-sm pointer-coarse:min-h-9">
          <input type="checkbox" checked={shown.has(item.id)} disabled={customization.disabled || (shown.has(item.id) && (item.removable === false || customization.items.length <= 1))}
            onChange={() => toggle(item.id)} />
          <span className="min-w-0 truncate">{item.title}</span>
        </label>)}
      </div>}
      {!customization.composer && <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Close</Button></div>}
    </DialogContent>}
  </Dialog>;
}
