import { Suspense, lazy, type ReactNode, useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";

import type { DataTableStateSnapshot, TableRowSelection } from "./DataTable";
import { ExportTable } from "./TableWithExports";
import type { PlaceholderType } from "./table_util";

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
};

export function TableToolbar({
  exportState,
  showCopy = true,
  sourceSelection,
  rowSelection,
  columnCustomization,
  leadingActions,
}: {
  exportState?: DataTableStateSnapshot;
  showCopy?: boolean;
  sourceSelection?: TableSourceSelectionCopy;
  rowSelection?: TableRowSelection;
  columnCustomization?: TableColumnCustomization;
  leadingActions?: ReactNode;
}) {
  const [customizationOpen, setCustomizationOpen] = useState(false);

  const hasToolbarActions = useMemo(() => {
    return Boolean(leadingActions)
      || showCopy
      || sourceSelection
      || rowSelection?.copySelection
      || columnCustomization;
  }, [columnCustomization, leadingActions, rowSelection?.copySelection, showCopy, sourceSelection]);

  const openCustomization = useCallback(() => {
    setCustomizationOpen(true);
  }, []);

  if (!hasToolbarActions) {
    return null;
  }

  return (
    <>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        {leadingActions}
        {showCopy ? (
          <ExportTable
            exportState={exportState}
            sourceSelection={sourceSelection}
            rowSelection={rowSelection}
          />
        ) : null}
        {columnCustomization ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="me-1"
            onClick={openCustomization}
          >
            Customize
          </Button>
        ) : null}
      </div>
      {columnCustomization && customizationOpen ? (
        <Suspense fallback={null}>
          <LazyTableColumnCustomizationDialog
            customization={columnCustomization}
            open={customizationOpen}
            onOpenChange={setCustomizationOpen}
          />
        </Suspense>
      ) : null}
    </>
  );
}
