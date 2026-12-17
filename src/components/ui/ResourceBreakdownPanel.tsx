import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { formatResourceQuantity, RESOURCE_EMOJIS } from "./resourceQuantity";
import { ResourceVectorCopyButton } from "./resourceMap";

export type ResourceBreakdownEntry = {
  key: string;
  label: string;
  displayValue?: string;
  value: number | null | undefined;
  rawValue?: number;
  excluded?: boolean;
};

type ResourceBreakdownTone = "income" | "expense" | "net" | "neutral";

function quantityTone(value: number | null | undefined, excluded = false, tone: ResourceBreakdownTone = "neutral") {
  if (value == null || !Number.isFinite(value) || value === 0) return "text-muted-foreground";
  if (value < 0 || tone === "expense") return "text-red-600 dark:text-red-400";
  if (excluded) return "text-muted-foreground";
  if (tone === "income" || tone === "net") return "text-emerald-700 dark:text-emerald-300";
  return "text-foreground";
}

export function ResourceBreakdownPanel({
  title,
  entries,
  tone = "neutral",
  emptyLabel = "No movement",
  compact = false,
  layout = "list",
  showEntryCount = true,
  resourceIcons = false,
  headerActions,
  className,
}: {
  title: string;
  entries: readonly ResourceBreakdownEntry[];
  tone?: ResourceBreakdownTone;
  emptyLabel?: string;
  compact?: boolean;
  layout?: "list" | "strip";
  showEntryCount?: boolean;
  resourceIcons?: boolean;
  headerActions?: ReactNode;
  className?: string;
}) {
  const strip = layout === "strip";
  return <section aria-label={title} className={cn("min-w-0",
    strip ? "flex items-start gap-2" : "rounded-md border border-border/50 bg-background/70", className)}>
    {!strip && <div className={cn("flex items-center justify-between gap-2 border-b border-border/40 bg-muted/10", compact ? "px-2 py-0.5" : "px-3 py-2")}>
      <h3 className="text-xs font-semibold">{title}</h3>
      <div className="flex items-center gap-1">
        {showEntryCount && entries.length > 0 && <span className="text-xs text-muted-foreground">{entries.length} resources</span>}
        {headerActions}
      </div>
    </div>}
    {entries.length === 0 ? <p className="px-3 py-2 text-sm text-muted-foreground">{emptyLabel}</p> :
      <dl className={cn("min-w-0 text-sm tabular-nums",
        strip ? "grid flex-1 grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-2 gap-y-1" : cn("divide-y divide-border/40", compact ? "px-2" : "px-3"))}>
        {entries.map(entry => <div key={entry.key} className={cn(strip ? "min-w-0" : cn("flex items-baseline justify-between gap-3", compact ? "py-1" : "py-1.5"))}>
          <dt className={cn("min-w-0 break-words", strip && "text-xs text-muted-foreground")}>{resourceIcons && RESOURCE_EMOJIS[entry.key.toUpperCase()] && <span aria-hidden="true" className="mr-1">{RESOURCE_EMOJIS[entry.key.toUpperCase()]}</span>}{entry.label}{entry.excluded && <span className="text-xs text-muted-foreground"> (excluded)</span>}</dt>
          <dd className={cn("break-all font-medium", !strip && "text-right", quantityTone(entry.value, entry.excluded, tone))}
            title={entry.rawValue === undefined ? undefined : formatResourceQuantity(entry.key, entry.rawValue)}>
            {entry.displayValue ?? formatResourceQuantity(entry.key, entry.value)}
          </dd>
        </div>)}
      </dl>}
    {strip && headerActions}
  </section>;
}

export type ResourceBreakdownColumn = {
  key: string;
  label: string;
  values: readonly (number | null | undefined)[];
  excluded?: boolean;
  total?: boolean;
};

export type ResourceBreakdownResource = { key: string; label: string; index: number };

// Column vectors retain their original ordinal mapping. Only like resources
// are compared across columns; no sum or bar across incompatible units.
export function ResourceBreakdownMatrix({ resources, resourceKeys, columns, label, compact = false }: {
  resources: readonly ResourceBreakdownResource[];
  resourceKeys: readonly string[];
  columns: readonly ResourceBreakdownColumn[];
  label: string;
  compact?: boolean;
}) {
  return <div role="region" aria-label={label} tabIndex={0}
    className={cn("min-w-0 max-h-[calc(100dvh-7rem)] overflow-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", compact && "@container")}>
    <table className={cn("w-full border-separate border-spacing-0 text-sm tabular-nums", compact && "@max-sm:text-xs")}>
      <thead className="sticky top-0 z-20">
        <tr>
          <th scope="col" className={cn("sticky left-0 z-30 bg-muted px-2 py-1.5 text-left text-xs font-medium border-b border-r border-border", compact && "@max-sm:px-1")}>Resource</th>
          {columns.map(column => <th key={column.key} scope="col" className={cn("min-w-24 border-b border-border bg-muted px-2 py-1 text-right align-middle", column.total && "border-r border-primary/30", compact && "@max-sm:min-w-0 @max-sm:px-1")}>
            <div className={cn("flex items-center justify-end gap-1", compact && "@max-sm:gap-0")}>
              <span className={cn("text-xs font-medium whitespace-nowrap", column.excluded && "text-muted-foreground")}>{column.label}{column.excluded && <span className="block">(excluded)</span>}</span>
              <ResourceVectorCopyButton values={column.values} resourceKeys={resourceKeys} label={`Copy ${column.label.toLowerCase()} amounts`} className={cn("h-8 w-7 sm:h-6 sm:w-6", compact && "@max-sm:w-7 @max-sm:h-8 @max-sm:[&_svg]:size-3")} />
            </div>
          </th>)}
        </tr>
      </thead>
      <tbody>
        {resources.map(resource => <tr key={resource.key} className="group">
          <th scope="row" className={cn("sticky left-0 z-10 border-b border-r border-border bg-popover group-hover:bg-muted px-2 py-1.5 text-left font-medium whitespace-nowrap", compact && "@max-sm:px-1")}>{resource.label}</th>
          {columns.map(column => {
            const value = column.values[resource.index];
            return <td key={column.key} className={cn("border-b border-border/50 px-2 py-1.5 text-right whitespace-nowrap group-hover:bg-muted/40",
              column.excluded && "bg-muted/25", column.total && "border-r border-primary/30 bg-primary/5 font-semibold", quantityTone(value, column.excluded), compact && "@max-sm:px-1")}>
              {formatResourceQuantity(resource.key, value)}
            </td>;
          })}
        </tr>)}
      </tbody>
    </table>
  </div>;
}
