import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { placeholderColumns } from "@/lib/placeholders";
import { LinkIcon, ExternalLink, Share2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { useScopeGeneration } from "@/lib/sessionScope";
import { buildArgsQueryString, type RouteArgValues } from "@/lib/routeArgs";
import { TIER_GROUP_KEYS, tierMissingGroups, readProfileComparisonOrigin } from "@/lib/profileComparisonRoute";
import { readAllianceDirectorySelection } from "@/lib/allianceComparisonRoute";

export function useAnalysisEditState() {
  const generation = useScopeGeneration();
  const { state } = useLocation();
  return useMemo(() => ({
    analysisEditGeneration: generation,
    allianceDirectorySelection: readAllianceDirectorySelection(state),
    profileComparisonOrigin: readProfileComparisonOrigin(state),
  }), [generation, state]);
}

export function AnalysisViewLink({ kind, endpointName, args, showOpen = true, children }: { kind: "graph" | "ranking"; endpointName: string; args: RouteArgValues; showOpen?: boolean; children?: ReactNode }) {
  const { state } = useLocation();
  const query = buildArgsQueryString(args);
  const href = `${process.env.BASE_PATH}view_${kind}/${endpointName}${query ? "?" + query : ""}`;
  const [copiedHref, setCopiedHref] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const copy = useCallback(async () => {
    try {
      const url = new URL(window.location.href);
      url.search = "";
      url.hash = href.startsWith("/") ? href : "/" + href;
      await navigator.clipboard.writeText(url.href);
      setCopiedHref(href); setCopyError(false);
    } catch { setCopyError(true); }
  }, [href]);
  return <div className="flex items-center gap-1.5">
    <DropdownMenu>
      <DropdownMenuTrigger className={`${buttonVariants({ size: "sm", variant: "outline" })} relative ui-button h-8`}><Share2 className="size-3.5" />{copiedHref === href ? "Copied" : "Share"}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem className="gap-2" onClick={copy}><LinkIcon className="size-4" />Copy link</DropdownMenuItem>
        {showOpen && <DropdownMenuItem asChild className="gap-2"><Link to={href} state={{ allianceDirectorySelection: readAllianceDirectorySelection(state), profileComparisonOrigin: readProfileComparisonOrigin(state) }}><ExternalLink className="size-4" />Open view</Link></DropdownMenuItem>}
        {children && <><DropdownMenuSeparator />{children}</>}
      </DropdownMenuContent>
    </DropdownMenu>
    {copyError && <span role="status" className="text-sm text-muted-foreground">Could not copy link.</span>}
  </div>;
}

export function comparisonMetricLabel(value: string): string {
  if (value === "AIRCRAFT_PCT") return "Aircraft capacity %";
  if (value === "INFRA_AVG") return "Infrastructure per city";
  if (value === "LAND_AVG") return "Land per city";
  if (value === "TREASURE") return "Treasures";
  return value === "CITY" ? "Cities" : value.replace(/_PCT$/, " %").replace(/_/g, " ").toLowerCase().replace(/^./, c => c.toUpperCase());
}

// Only explicit alliance IDs can be hydrated without re-evaluating a selector.
// Never zip the argument order to the graph labels (the endpoint accepts a Set).
export function explicitAllianceIds(value: RouteArgValues[string]): number[] {
  const parts = (Array.isArray(value) ? value : value?.split(",") ?? []).map(part => part.trim());
  if (!parts.length || parts.some(part => !/^(?:AA:\d+|[1-9]\d*)$/i.test(part))) return [];
  const ids = parts.map(part => Number(part.replace(/^AA:/i, "")));
  return ids.every(id => Number.isSafeInteger(id) && id > 0 && id <= 2147483647) ? [...new Set(ids)].sort((a, b) => a - b) : [];
}

export function matchComparisonAlliances(ids: readonly number[], labels: readonly string[], cells: unknown[][] | undefined): (number | undefined)[] {
  const names = new Map<number, string>();
  const allowed = new Set(ids);
  for (const row of cells?.slice(1) ?? []) {
    const id = Number(row[0]);
    if (allowed.has(id) && typeof row[1] === "string") names.set(id, row[1]);
  }
  // Incomplete hydration cannot disambiguate repeated or renamed names.
  if (names.size !== ids.length) return labels.map(() => undefined);
  const byName = new Map<string, number | undefined>();
  for (const [id, name] of names) byName.set(name, byName.has(name) ? undefined : id);
  const seen = new Set<string>(), repeated = new Set<string>();
  for (const name of labels) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return labels.map(label => repeated.has(label) ? undefined : byName.get(label));
}

// A group is a single series, even when it contains multiple named alliances.
// Do not reinterpret bare numbers or expressions (nation selectors).
export function tierAllianceIds(value: RouteArgValues[string]): number[] {
  const parts = (Array.isArray(value) ? value : value?.split(",") ?? []).map(part => part.trim());
  return parts.length && parts.every(part => /^AA:\d+$/i.test(part)) ? explicitAllianceIds(parts) : [];
}

export function matchTierAlliances(args: RouteArgValues | undefined, labels: readonly string[], cells: unknown[][] | undefined) {
  const groups = new Set(TIER_GROUP_KEYS.map(key => tierAllianceIds(args?.[key]).join(",")).filter(Boolean));
  const allowed = new Set(TIER_GROUP_KEYS.flatMap(key => tierAllianceIds(args?.[key])));
  const names = new Map<number, string>();
  for (const row of cells?.slice(1) ?? []) {
    const id = Number(row[0]);
    if (allowed.has(id) && typeof row[1] === "string" && row[1].trim()) names.set(id, row[1]);
  }
  const resolved = labels.map(label => {
    const ids = tierAllianceIds(label);
    return groups.has(ids.join(",")) ? ids : [];
  });
  return {
    ids: resolved.map(ids => ids.length === 1 ? ids[0] : undefined),
    labels: labels.map((label, index) => {
      const ids = resolved[index];
      return ids.length ? ids.map(id => names.get(id) ?? `Alliance #${id}`).join(" + ") : label;
    }),
  };
}

const allianceColumns = placeholderColumns("DBAlliance", ["getid", "getname"]);
export function useComparisonSeries(endpointName: string | undefined, args: RouteArgValues | undefined, labels: readonly string[]) {
  const tier = endpointName === "comparetierstats";
  const ids = useMemo(() => {
    if (endpointName === "metric_compare_by_turn") return explicitAllianceIds(args?.alliances);
    if (!tier) return [];
    return [...new Set(TIER_GROUP_KEYS.flatMap(key => tierAllianceIds(args?.[key])))].sort((a, b) => a - b);
  }, [endpointName, args, tier]);
  const query = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, { type: "DBAlliance", selection_str: ids.map(id => `AA:${id}`).join(","), columns: allianceColumns }, false, 300_000),
    enabled: ids.length > 0,
  });
  return useMemo(() => {
    const cells = query.data?.data?.cells;
    if (!tier) return { ids: matchComparisonAlliances(ids, labels, cells), labels, missingLabels: [] as string[] };
    const missing = tierMissingGroups(args, labels);
    const displayed = matchTierAlliances(args, [...labels, ...missing], cells);
    return { ids: displayed.ids.slice(0, labels.length), labels: displayed.labels.slice(0, labels.length), missingLabels: displayed.labels.slice(labels.length) };
  }, [args, ids, labels, query.data?.data?.cells, tier]);
}
