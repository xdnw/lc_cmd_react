import { useMemo, type ReactNode } from "react";

import { BlockCopyButton } from "./block-copy-button";
import { decimalResourceAmount, formatResourceQuantity } from "./resourceQuantity";
import type { JSONValue } from "@/lib/internaltypes";
import { cn } from "@/lib/utils";
import type { ObjectColumnRender, RenderContext } from "@/pages/custom_table/DataTable";

type ResourceMapRecord = Record<string, number>;

type ResourceMapFormatOptions = {
  resourceKeys?: readonly string[];
};

type CopyableResourceMapRendererOptions = {
  getButtonLabel?: (value: JSONValue, context?: RenderContext) => ReactNode;
  getCopySource?: (value: JSONValue, context?: RenderContext) => JSONValue | null | undefined;
  getTitle?: (copyText: string, value: JSONValue, context?: RenderContext) => string | undefined;
  getResourceKeys?: (value: JSONValue, context?: RenderContext) => readonly string[] | undefined;
  className?: string;
  emptyLabel?: ReactNode;
};

function parseResourceAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null;
  const normalized = trimmed.replace(/,/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function readResourceMap(value: JSONValue | null | undefined, options: ResourceMapFormatOptions) {
  const record: ResourceMapRecord = {};
  const seen = new Set<string>();
  let complete = true;
  const addEntry = (resourceKey: string, resourceValue: unknown) => {
    const key = resourceKey.trim().toLowerCase();
    const amount = parseResourceAmount(resourceValue);
    if (!/^[a-z]+$/.test(key) || amount === null || seen.has(key)) {
      complete = false;
      return;
    }
    seen.add(key);
    if (amount !== 0) record[key] = amount;
  };

  if (Array.isArray(value)) {
    const keys = options.resourceKeys;
    complete = !!keys && keys.length === value.length;
    keys?.forEach((key, index) => addEntry(key, value[index]));
  } else if (value && typeof value === "object") {
    Object.entries(value).forEach(([key, amount]) => addEntry(key, amount));
  } else if (typeof value === "string") {
    const text = value.trim();
    const braced = text.startsWith("{") && text.endsWith("}");
    const body = braced ? text.slice(1, -1).trim() : text;
    complete = !!text && (braced || (!text.startsWith("{") && !text.endsWith("}")));
    if (body) body.split(/,(?=\s*[A-Za-z]+\s*=)/).forEach(entry => {
      const separator = entry.indexOf("=");
      if (separator < 0) complete = false;
      else addEntry(entry.slice(0, separator), entry.slice(separator + 1));
    });
  } else {
    complete = false;
  }
  return { record, complete };
}

export function parseResourceMap(value: JSONValue | null | undefined, options: ResourceMapFormatOptions = {}): ResourceMapRecord {
  return readResourceMap(value, options).record;
}

export function formatResourceMapText(value: JSONValue | null | undefined, options: ResourceMapFormatOptions = {}): string {
  const { record, complete } = readResourceMap(value, options);
  if (!complete) return "—";
  return `{${Object.entries(record).map(([resource, amount]) => `${resource}=${decimalResourceAmount(amount)}`).join(",")}}`;
}

// A positional vector can only be copied as a complete command map when every
// expected quantity is known. Do not silently interpret missing cells as zero.
export function formatCompleteResourceVector(values: readonly (number | null | undefined)[], resourceKeys: readonly string[]): string | null {
  if (values.length !== resourceKeys.length || resourceKeys.some((_, index) => typeof values[index] !== "number" || !Number.isFinite(values[index]))) return null;
  const text = formatResourceMapText(Object.fromEntries(resourceKeys.map((key, index) => [key, values[index]!])));
  return text === "—" ? null : text;
}

export function ResourceVectorCopyButton({ values, resourceKeys, label, className }: {
  values: readonly (number | null | undefined)[];
  resourceKeys: readonly string[];
  label: string;
  className?: string;
}) {
  const text = formatCompleteResourceVector(values, resourceKeys);
  return <BlockCopyButton getText={() => text ?? ""} disabled={text === null}
    aria-label={label} title={text === null ? "Some quantities are unavailable" : label}
    variant="ghost" className={cn("h-8 w-8 sm:h-7 sm:w-7 shrink-0", className)} />;
}

export function ResourceMapText({
  value,
  className,
  resourceKeys,
}: {
  value: JSONValue | null | undefined;
  className?: string;
  resourceKeys?: readonly string[];
}) {
  const { record, complete } = useMemo(() => readResourceMap(value, { resourceKeys }), [resourceKeys, value]);
  const text = Object.entries(record).map(([key, amount]) => `${key[0].toUpperCase()}${key.slice(1)} ${formatResourceQuantity(key, amount)}`).join(" · ");
  const display = complete ? text || "0" : text ? `${text} · —` : "—";

  return (
    <span className={cn("block overflow-hidden text-ellipsis whitespace-nowrap font-mono", className)} title={complete ? display : `${display} (Some quantities unavailable)`}>
      {display}
    </span>
  );
}

export function ResourceMapCopyButton({
  value,
  label,
  title,
  className,
  emptyLabel = "0",
  resourceKeys,
}: {
  value: JSONValue | null | undefined;
  label?: ReactNode;
  title?: string;
  className?: string;
  emptyLabel?: ReactNode;
  resourceKeys?: readonly string[];
}) {
  const copyText = useMemo(() => formatResourceMapText(value, { resourceKeys }), [resourceKeys, value]);

  if (copyText === "{}") {
    return <span className="text-muted-foreground">{emptyLabel}</span>;
  }
  const unavailable = copyText === "—";

  return (
    <span className={cn("inline-flex max-w-full items-center gap-1", className)}>
      <span className="min-w-0 overflow-hidden" title={title ?? copyText}>
        {label ?? <ResourceMapText value={value} resourceKeys={resourceKeys} />}
      </span>
      <BlockCopyButton getText={() => copyText} variant="ghost" className="h-7 w-7 shrink-0"
        disabled={unavailable} aria-label="Copy resource amounts" title={unavailable ? "Some quantities are unavailable" : copyText} />
    </span>
  );
}

export function createCopyableResourceMapRenderer(options: CopyableResourceMapRendererOptions = {}): ObjectColumnRender {
  return {
    display: (value, context) => {
      const copySource = options.getCopySource ? options.getCopySource(value, context) ?? null : value;
      const resourceKeys = options.getResourceKeys?.(copySource, context);
      const label = options.getButtonLabel?.(value, context) ?? <ResourceMapText value={copySource} resourceKeys={resourceKeys} />;
      const title = options.getTitle?.(formatResourceMapText(copySource, { resourceKeys }), value, context);
      return (
        <ResourceMapCopyButton
          value={copySource}
          label={label}
          title={title}
          className={options.className}
          emptyLabel={options.emptyLabel}
          resourceKeys={resourceKeys}
        />
      );
    },
  };
}
