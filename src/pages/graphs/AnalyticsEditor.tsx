import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { ChartNoAxesCombined, ChevronDown, ListOrdered, Search, SlidersHorizontal, X } from "lucide-react";
import { ApiFormHandler } from "@/components/api/apiform";
import { normalizeEndpointArgValues } from "@/components/api/endpointArgValues";
import ArgInput from "@/components/cmd/ArgInput";
import QueryComponent, { CompositeQueryComponent } from "@/components/cmd/QueryComponent";
import ListComponent from "@/components/cmd/ListComponent";
import { normalizeArgInitialValue } from "@/components/cmd/argInitialValueNormalization";
import ArgFieldShell from "@/components/cmd/field/ArgFieldShell";
import { Button } from "@/components/ui/button";
import type { ApiEndpoint, CommonEndpoint, QueryResult } from "@/lib/BulkQuery";
import { buildArgsQueryString, type RouteArgValues } from "@/lib/routeArgs";
import { deepEqual } from "@/lib/utils";
import { useScopeGeneration } from "@/lib/sessionScope";
import type { Argument } from "@/utils/Command";
import { createCommandStoreWithDef, type CommandStoreType } from "@/utils/StateUtil";
import { humanizeEndpointLabel } from "@/utils/endpointLabel";
import { TIER_GROUP_KEYS, TIER_METRICS, tierGroupIdentity, allianceTierHref, readProfileComparisonOrigin } from "@/lib/profileComparisonRoute";
import { allianceComparisonHref, readAllianceDirectorySelection } from "@/lib/allianceComparisonRoute";
import { AllianceDirectoryReturnLink, ProfileComparisonReturnLink } from "../a2/ProfileComparisonReturnLink";
import { comparisonMetricLabel, explicitAllianceIds, tierAllianceIds } from "./AnalysisQueryActions";

type Kind = "graph" | "ranking";
type EndpointSummary = Pick<ApiEndpoint<unknown>, "name" | "url" | "desc" | "args">;
const graphComparison = "metric_compare_by_turn";
const tierComparison = "comparetierstats";
const nationRanking = "nationattributeranking";
const allianceRanking = "allianceattributeranking";
const known = {
  [graphComparison]: { label: "Compare alliances", search: "growth history time series cities membership score militarization", defaults: { metric: "CITY", start: "30d" } },
  [tierComparison]: { label: "Compare city tiers", search: "population composition city distribution military infrastructure land", defaults: { metric: "{getNations}", groupBy: "{getCities}", total: "True" } },
  [nationRanking]: { label: "Rank nations", search: "players country leaderboard city tier score infrastructure", defaults: { attribute: "{getcities}" } },
  [allianceRanking]: { label: "Rank alliances", search: "alliance leaderboard city tier score growth", defaults: { attribute: "{getcities}" } },
  alliancesdatabyday: { label: "Alliance attributes by day", search: "historical snapshot administrator", defaults: {} },
} satisfies Record<string, { label: string; search: string; defaults: RouteArgValues }>;
function knownAnalysis(name: string) { return known[name as keyof typeof known]; }
export function analysisLabel(endpoint: Pick<EndpointSummary, "name" | "url">) {
  return knownAnalysis(endpoint.name)?.label ?? humanizeEndpointLabel(endpoint.url.replace(/_/g, " "));
}
function isAttributeRanking(name: string) {
  return name === nationRanking || name === allianceRanking;
}
function analysisHref(kind: Kind, from: EndpointSummary, target: EndpointSummary, args: RouteArgValues) {
  if (from.name === graphComparison && target.name === tierComparison) {
    const tierHref = allianceTierHref(explicitAllianceIds(args.alliances));
    if (tierHref) return tierHref;
  }
  if (from.name === tierComparison && target.name === graphComparison) {
    const groups = TIER_GROUP_KEYS.flatMap(key => args[key] ? [args[key]] : []);
    const selections = groups.map(tierAllianceIds);
    const ids = selections.every(ids => ids.length === 1) ? selections.flat() : [];
    if (groups.length > 0 && ids.length === groups.length) {
      const href = allianceComparisonHref(ids);
      if (href) return href;
    }
  }
  // Copy only same-role, same-type populations. Measures, times and flags in
  // different queries can have entirely different meanings even with the same names.
  const context = Object.fromEntries(Object.entries(args).filter(([name]) =>
    (name === "alliances" || name === "nations") && from.args[name]?.arg.type === target.args[name]?.arg.type && target.args[name]));
  const query = buildArgsQueryString(context);
  return `${process.env.BASE_PATH}edit_${kind}/${target.name}${query ? "?" + query : ""}`;
}
function AnalysisChoices({ kind, current, endpoints, store, initiallyOpen = false }: {
  kind: Kind; current: EndpointSummary; endpoints: readonly EndpointSummary[]; store: CommandStoreType; initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const { state } = useLocation();
  const returnState = { profileComparisonOrigin: readProfileComparisonOrigin(state), allianceDirectorySelection: readAllianceDirectorySelection(state) };
  const [search, setSearch] = useState("");
  const args = useStore(store, s => s.output);
  const searchId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const choicesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (!choicesRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  const toggle = useCallback(() => {
    setOpen(v => !v);
  }, []);
  const close = useCallback(() => { setOpen(false); toggleRef.current?.focus(); }, []);
  const onKeyDown = useCallback((e: React.KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }, [close]);
  const onSearch = useCallback((e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value), []);
  const onOpen = useCallback((node: HTMLInputElement | null) => { node?.focus({ preventScroll: true }); }, []);
  const choices = useMemo(() => {
    const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return [...endpoints].filter(ep => ep.name !== current.name && terms.every(term => [ep.name, ep.url, ep.desc, analysisLabel(ep), knownAnalysis(ep.name)?.search].join(" ").toLowerCase().includes(term)))
      .sort((a, b) => analysisLabel(a).localeCompare(analysisLabel(b)));
  }, [current.name, endpoints, search]);
  const commonRank = isAttributeRanking(current.name);
  const opposite = commonRank ? endpoints.find(ep => ep.name === (current.name === nationRanking ? allianceRanking : nationRanking)) : undefined;
  return <div ref={choicesRef} className="relative ml-auto flex shrink-0 flex-wrap items-center gap-1.5" onKeyDown={onKeyDown}>
    {opposite && <Button size="sm" className="h-8" variant="ghost" asChild><Link to={analysisHref(kind, current, opposite, args)} state={returnState}>{analysisLabel(opposite)}</Link></Button>}
    <Button ref={toggleRef} size="sm" className="h-8" variant="outline" aria-expanded={open} aria-controls={searchId} onClick={toggle}>{kind === "graph" ? "Other charts" : "Other rankings"} <ChevronDown className="size-3.5" /></Button>
    {open && <div id={searchId} className="absolute right-0 top-full z-40 mt-2 w-[min(88vw,26rem)] rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl">
      <div className="flex items-center gap-2 rounded-md border bg-background px-2">
        <Search className="size-4 text-muted-foreground" />
        <input ref={onOpen} className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" value={search} onChange={onSearch} placeholder={kind === "graph" ? "Find a chart…" : "Find a ranking…"} aria-label={kind === "graph" ? "Find a chart" : "Find a ranking"} />
        <Button size="iconSm" variant="ghost" aria-label="Close choices" onClick={close}><X className="size-4" /></Button>
      </div>
      <div className="mt-1 max-h-[min(55vh,24rem)] overflow-y-auto">
        {choices.map(ep => <Link key={ep.name} className={`block rounded px-3 py-2.5 text-sm no-underline! hover:bg-accent focus-visible:bg-accent ${current.name === ep.name ? "font-semibold text-primary" : "text-foreground"}`} aria-current={current.name === ep.name ? "page" : undefined} title={ep.desc} to={analysisHref(kind, current, ep, args)} state={returnState} onClick={close}>{analysisLabel(ep)}</Link>)}
        {!choices.length && <p className="px-3 py-3 text-sm text-muted-foreground">No matches</p>}
      </div>
    </div>}
  </div>;
}
const friendlyFields: Record<string, string> = {
  alliances: "Alliances", nations: "Nations", metric: "Measure", attribute: "Measure",
  start: "From", end: "Until", reverseOrder: "Smallest values first",
  groupByAlliance: "Group by alliance", total: "Total instead of average",
  snapshotDate: "As of", highlight: "Highlight", includeApps: "Include applicants", includeVm: "Include vacation mode", includeInactive: "Include inactive (5+ days)", groupBy: "Group by",
};
function fieldLabel(name: string) { return friendlyFields[name] ?? humanizeEndpointLabel(name.replace(/_/g, " ")); }
function AnalysisField({ arg, initialValue, store, label, showHelp = false }: {
  arg: Argument; initialValue: string | string[] | undefined; store: CommandStoreType; label?: string; showHelp?: boolean;
}) {
  const initial = Array.isArray(initialValue) ? initialValue.join(",") : initialValue ?? "";
  return <fieldset className="min-w-0 space-y-1">
    <legend className="px-0 text-xs font-medium text-muted-foreground">{label ?? fieldLabel(arg.name)}</legend>
    <ArgFieldShell displayMode="focus-pane" isOptional={arg.arg.optional} className="min-h-9 rounded-md border-border bg-background shadow-none">
      <ArgInput argName={arg.name} breakdown={arg.getTypeBreakdown()} min={arg.arg.min} max={arg.arg.max} initialValue={initial} setOutputValue={store.getState().setOutput} isOptional={arg.arg.optional} displayMode="focus-pane" />
    </ArgFieldShell>
    {showHelp && arg.arg.desc && <p className="text-xs text-muted-foreground">{arg.arg.desc}</p>}
  </fieldset>;
}
const nationSources = ["DBNation", "DBAlliance"];
function PopulationField({ arg, store, initialValue, allIfEmpty = false, namedAllianceIds = false, namedNationIds = false, fieldName, fieldAction }: {
  arg: Argument; store: CommandStoreType; initialValue: string | string[] | undefined; allIfEmpty?: boolean; namedAllianceIds?: boolean; namedNationIds?: boolean; fieldName?: string; fieldAction?: ReactNode;
}) {
  const initial = Array.isArray(initialValue) ? initialValue.join(",") : initialValue ?? "";
  // Only a complete explicit ID list is suitable for reopening as named picks.
  // Preserve arbitrary selector expressions as expert values.
  const named = (namedAllianceIds && explicitAllianceIds(initial).length > 0) ||
    (namedNationIds && initial.split(",").every(token => /^(?:nation:[1-9]\d*|AA:0*[1-9]\d*)$/i.test(token.trim())));
  const [allianceGroup] = useState(Boolean(fieldName && (!initial || initial.split(",").every(token => /^AA:\d+$/i.test(token.trim())))));
  const pickerValue = (value: string) => allianceGroup ? explicitAllianceIds(value).join(",") : value;
  const [expression, setExpression] = useState(Boolean(initial) && !named);
  const [expressionInitial, setExpressionInitial] = useState(initial);
  const [pickerInitial, setPickerInitial] = useState(named ? pickerValue(initial) : "");
  const value = useStore(store, state => state.output[arg.name]);
  const [lastPicked, setLastPicked] = useState(named ? initial : "");
  const label = fieldName ?? (arg.name === "alliances" ? "Alliances" : "Nations / alliance members");
  const changeNames = useCallback((key: string, next: string) => {
    const value = allianceGroup ? explicitAllianceIds(next).map(id => `AA:${String(id).padStart(2, "0")}`).join(",") : next;
    setLastPicked(value);
    store.getState().setOutput(key, value);
  }, [store, allianceGroup]);
  const toggle = useCallback(() => {
    if (expression) {
      setPickerInitial(allianceGroup ? explicitAllianceIds(lastPicked).join(",") : lastPicked);
      store.getState().setOutput(arg.name, lastPicked);
    } else {
      setExpressionInitial(Array.isArray(value) ? value.join(",") : value ?? "");
    }
    setExpression(!expression);
  }, [expression, arg.name, store, value, lastPicked, allianceGroup]);
  const hasDifferentExpression = Boolean(value) && value !== lastPicked;
  const toNamesLabel = hasDifferentExpression ? lastPicked ? "Use picked names" : "Clear & pick" : "Names";
  return <fieldset className="min-w-0 space-y-1">
    <legend className={`px-0 text-xs font-medium text-muted-foreground ${fieldAction ? "flex w-full items-center justify-between" : ""}`}><span>{label}{allIfEmpty ? " (all if empty)" : ""}</span>{fieldAction}</legend>
    <div className="flex items-start gap-1">
      <div className="min-w-0 flex-1">
        {expression ? <ArgFieldShell displayMode="focus-pane" isOptional={arg.arg.optional} className="min-h-9 border-border bg-background shadow-none [&>*]:min-w-0 [&>*]:flex-1">
          <ArgInput argName={arg.name} breakdown={arg.getTypeBreakdown()} initialValue={expressionInitial} setOutputValue={store.getState().setOutput} isOptional={arg.arg.optional} displayMode="focus-pane" />
        </ArgFieldShell> : (arg.name === "alliances" || allianceGroup) ? <QueryComponent element="DBAlliance" multi argName={arg.name} initialValue={pickerInitial} setOutputValue={changeNames} allowCustomOption={named} /> : <CompositeQueryComponent composites={nationSources} multi argName={arg.name} initialValue={pickerInitial} setOutputValue={changeNames} allowCustomOption={named} />}
      </div>
      <Button size="sm" variant="ghost" className="h-9 shrink-0" onClick={toggle}>{expression ? toNamesLabel : "Filter"}</Button>
    </div>
  </fieldset>;
}
function MetricField({ arg, store, initialValue }: { arg: Argument; store: CommandStoreType; initialValue: string | string[] | undefined }) {
  const optionData = arg.getTypeBreakdown().getOptionData();
  const options = useMemo(() => (optionData.options ?? []).map((value, index) => ({
    value,
    label: comparisonMetricLabel(value),
    subtext: optionData.subtext?.[index],
  })), [optionData.options, optionData.subtext]);
  if (!options.length) return <AnalysisField arg={arg} store={store} initialValue={initialValue} />;
  return <fieldset className="min-w-0 space-y-1">
    <legend className="px-0 text-xs font-medium text-muted-foreground">Measure</legend>
    <ListComponent argName={arg.name} options={options} isMulti={false} initialValue={Array.isArray(initialValue) ? initialValue.join(",") : initialValue ?? ""} setOutputValue={store.getState().setOutput} />
  </fieldset>;
}
const selectStyle = "h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary";
const rankingSelectStyle = selectStyle.replace("h-9", "h-7 [@media(pointer:coarse)]:h-9");
const attributePresets = [{ label: "Cities", value: "{getcities}" }, { label: "Score", value: "{getscore}" }];
const periods = [{ label: "Last 7 days", value: "7d" }, { label: "Last 30 days", value: "30d" }, { label: "Last 90 days", value: "90d" }];
function RankingMeasure({ arg, store }: { arg: Argument; store: CommandStoreType }) {
  const id = useId();
  const value = useStore(store, s => s.output[arg.name]);
  const preset = attributePresets.find(p => p.value === value);
  const [custom, setCustom] = useState(!preset);
  const customRef = useRef<string>(typeof value === "string" ? value : "");
  const choose = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value;
    if (next === "__custom") {
      setCustom(true);
      store.getState().setOutput(arg.name, customRef.current || (typeof value === "string" ? value : ""));
    } else {
      if (custom && typeof value === "string") customRef.current = value;
      setCustom(false);
      store.getState().setOutput(arg.name, next);
    }
  }, [arg.name, custom, store, value]);
  return <div className={`min-w-0 space-y-1 ${custom ? "col-span-2 md:col-span-1" : ""}`}>
    <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">Measure</label>
    <select id={id} className={rankingSelectStyle} value={custom ? "__custom" : preset?.value ?? "__custom"} onChange={choose}>
      {attributePresets.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
      <option value="__custom">Custom attribute…</option>
    </select>
    {custom && <AnalysisField arg={arg} store={store} initialValue={value} label="Attribute" />}
  </div>;
}
function ComparisonPeriod({ start, end, store, initialPeriod }: { start: Argument; end: Argument; store: CommandStoreType; initialPeriod: string }) {
  const id = useId();
  const [period, setPeriod] = useState(initialPeriod);
  const values = useStore(store, s => s.output);
  const choose = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value;
    setPeriod(next);
    if (next !== "custom") {
      store.getState().setOutput(start.name, normalizeArgInitialValue(start.getTypeBreakdown(), next));
      store.getState().setOutput(end.name, "");
    }
  }, [start, end, store]);
  return <div className={`min-w-0 space-y-1 ${period === "custom" ? "col-span-2 md:col-span-1" : ""}`}>
    <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">Period</label>
    <select id={id} className={selectStyle} value={period} onChange={choose}>
      {periods.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
      <option value="custom">Custom dates…</option>
    </select>
    {period === "custom" && <div className="space-y-2">
      <AnalysisField arg={start} store={store} initialValue={values[start.name]} />
      <AnalysisField arg={end} store={store} initialValue={values[end.name]} label="Until (or now)" />
    </div>}
  </div>;
}
function RankingOrder({ store }: { store: CommandStoreType }) {
  const id = useId();
  const reverse = useStore(store, s => String(s.output.reverseOrder).toLowerCase() === "true");
  const choose = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    store.getState().setOutput("reverseOrder", e.target.value === "asc" ? "True" : "");
  }, [store]);
  return <div className="min-w-0 space-y-1">
    <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">Order</label>
    <select id={id} className={rankingSelectStyle} value={reverse ? "asc" : "desc"} onChange={choose}>
      <option value="desc">Highest first</option><option value="asc">Lowest first</option>
    </select>
  </div>;
}
function NationGrouping({ store }: { store: CommandStoreType }) {
  const id = useId();
  const group = useStore(store, s => String(s.output.groupByAlliance).toLowerCase() === "true");
  const total = useStore(store, s => String(s.output.total).toLowerCase() === "true");
  const choose = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value;
    store.getState().setOutput("groupByAlliance", next === "nation" ? "" : "True");
    if (next !== "nation") store.getState().setOutput("total", next === "total" ? "True" : "");
  }, [store]);
  return <div className="min-w-0 space-y-1">
    <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">Rank by</label>
    <select id={id} className={rankingSelectStyle} value={group ? total ? "total" : "average" : "nation"} onChange={choose}>
      <option value="nation">Nation</option><option value="average">Alliance average</option><option value="total">Alliance total</option>
    </select>
  </div>;
}
function TierMeasure({ arg, store, presets, label }: { arg: Argument; store: CommandStoreType; presets: readonly (readonly [string, string])[]; label: string }) {
  const id = useId();
  const value = useStore(store, state => state.output[arg.name]);
  const matched = presets.find(([, expression]) => expression.toLowerCase() === String(value).toLowerCase());
  const [custom, setCustom] = useState(!matched);
  const choose = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const expression = event.target.value;
    setCustom(expression === "__custom");
    if (expression !== "__custom") {
      store.getState().setOutput(arg.name, expression);
      if (expression === "{getNations}") store.getState().setOutput("total", "True");
    }
  };
  return <div className={`min-w-0 space-y-1 ${arg.name === "metric" || custom ? "col-span-2 @min-[580px]/tier:col-span-1" : ""}`}>
    <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">{label}</label>
      <select id={id} className={rankingSelectStyle} value={custom ? "__custom" : matched?.[1] ?? "__custom"} onChange={choose}>
        {presets.map(([name, expression]) => <option key={expression} value={expression}>{name}</option>)}
        <option value="__custom">Custom attribute…</option>
      </select>
    {custom && <AnalysisField arg={arg} store={store} initialValue={value} label={arg.name === "groupBy" ? "Grouping attribute" : "Measure attribute"} />}
  </div>;
}

function TierFields({ ep, store, defaults }: { ep: EndpointSummary; store: CommandStoreType; defaults: RouteArgValues }) {
  const aggregationId = useId();
  const [active, setActive] = useState(() => TIER_GROUP_KEYS.filter((key, index) => index === 0 || Boolean(defaults[key])));
  const total = useStore(store, state => String(state.output.total).toLowerCase() === "true");
  const add = () => {
    const key = TIER_GROUP_KEYS.find(key => !active.includes(key));
    if (key) setActive(previous => [...previous, key]);
  };
  return <div className="@container/tier col-span-full min-w-0 space-y-3">
    <div className="grid grid-cols-1 items-end gap-x-3 gap-y-2 @min-[580px]/tier:grid-cols-2 @min-[900px]/tier:grid-cols-3">
      {active.map((key, index) => <PopulationField key={key} arg={ep.args[key]} store={store} initialValue={store.getState().output[key]} namedNationIds fieldName={`Group ${index + 1}`}
        fieldAction={key === "coalition1" ? undefined : <Button variant="ghost" size="iconSm" className="[@media(pointer:coarse)]:min-w-9 [@media(pointer:coarse)]:min-h-9" aria-label={`Remove group ${index + 1}`} onClick={() => {
          store.getState().setOutput(key, ""); setActive(previous => previous.filter(item => item !== key));
        }}><X className="size-4" /></Button>} />)}
      {active.length < TIER_GROUP_KEYS.length ? <Button variant="outline" size="sm" className="justify-self-start [@media(pointer:coarse)]:min-h-9" onClick={add}>+ Group</Button> : <span className="self-center text-xs text-muted-foreground">10 groups maximum</span>}
    </div>
    <div className="grid grid-cols-2 gap-x-2 gap-y-2 border-t pt-2 @min-[580px]/tier:grid-cols-3 @min-[580px]/tier:gap-x-3">
      <TierMeasure arg={ep.args.metric} store={store} presets={TIER_METRICS} label="Measure" />
      <TierMeasure arg={ep.args.groupBy} store={store} presets={[["City count", "{getCities}"]]} label="Group by" />
      <div className="min-w-0 space-y-1">
        <label htmlFor={aggregationId} className="block text-xs font-medium text-muted-foreground">Aggregation</label>
        <select id={aggregationId} className={rankingSelectStyle} value={total ? "total" : "average"} onChange={e => store.getState().setOutput("total", e.target.value === "total" ? "True" : "")}>
          <option value="total">Total</option><option value="average">Average per nation</option>
        </select>
      </div>
    </div>
  </div>;
}

type Applied<T> = Omit<QueryResult<T>, "data"> & { data: NonNullable<T> };
export function AnalysisEditor<T>({ kind, endpoint, endpoints, defaultArgs, renderResult, initiallyOpen }: {
  kind: Kind; endpoint: CommonEndpoint<T, RouteArgValues, RouteArgValues>; endpoints: readonly EndpointSummary[];
  defaultArgs: RouteArgValues; renderResult: (result: Applied<T>, controls: ReactNode) => ReactNode; initiallyOpen?: boolean;
}) {
  const ep = endpoint.endpoint;
  const [defaults] = useState(() => normalizeEndpointArgValues(endpoint, { ...knownAnalysis(ep.name)?.defaults, ...(ep.name === tierComparison && defaultArgs.metric !== undefined ? { total: undefined } : {}), ...defaultArgs }));
  const [store] = useState(() => createCommandStoreWithDef(defaults));
  const client = useQueryClient();
  const location = useLocation();
  const generation = useScopeGeneration();
  const [result, setResult] = useState<Applied<T> | null>(() => {
    // Edit from a view should retain the result already in the current scope.
    // Navigation carries a small epoch, not the potentially large chart/table.
    if (location.state?.analysisEditGeneration !== generation) return null;
    const cached = client.getQueryData<QueryResult<T>>([ep.name, defaultArgs]);
    return cached?.data != null && !cached.error && deepEqual(cached.query, defaultArgs) ? cached as Applied<T> : null;
  });
  // A cached view may use a relative date and AA: prefixes while the editor
  // initializes equivalent typed values. The initial editor draft is not an edit.
  const [initialAppliedDraft, setInitialAppliedDraft] = useState<RouteArgValues | null>(() =>
    result && (ep.name === graphComparison || ep.name === tierComparison) ? defaults : null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(!(ep.name === tierComparison && result));
  const [options, setOptions] = useState<boolean | null>(null);
  const [optionsActivated, setOptionsActivated] = useState(false);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const draft = useStore(store, s => s.output);
  const applied = initialAppliedDraft ?? result?.query;
  const comparableDraft = (args: RouteArgValues) => {
    if (ep.name !== graphComparison) return args;
    const ids = explicitAllianceIds(args.alliances);
    return ids.length ? { ...args, alliances: ids.join(",") } : args;
  };
  const dirty = applied != null && !deepEqual(comparableDraft(draft), comparableDraft(applied));
  const handleResponse = useCallback((response: Applied<T>) => {
    setResult(response); setInitialAppliedDraft(null); setError(null);
    if (deepEqual(response.query, store.getState().output)) {
      setExpanded(false);
      // Results occupy the same workspace; don't jump past the chart heading.
      if (window.matchMedia?.("(max-width: 767px)").matches) requestAnimationFrame(() => workspaceRef.current?.scrollIntoView?.({ block: "start" }));
    }
  }, [store]);
  const handleError = useCallback((error: Error) => { setError(error.message); setExpanded(true); }, []);
  const configId = useId();
  const toggleExpanded = useCallback(() => {
    setExpanded(v => !v);
    requestAnimationFrame(() => workspaceRef.current?.scrollIntoView?.({ block: "start" }));
  }, []);
  const comparison = ep.name === graphComparison;
  const tier = ep.name === tierComparison;
  const ranking = isAttributeRanking(ep.name);
  const population = comparison || ep.name === allianceRanking ? "alliances" : "nations";
  const { primary, advanced, required } = useMemo(() => {
    const args = Object.values(ep.args);
    const specialized = tier ? [...TIER_GROUP_KEYS, "metric", "groupBy", "total"] : comparison ? ["alliances", "metric", "start", "end"] : ranking ? [population, "attribute", "reverseOrder", ...(ep.name === nationRanking ? ["groupByAlliance", "total"] : [])] : [];
    return {
      primary: args.filter(arg => !specialized.includes(arg.name) && !arg.arg.optional),
      advanced: args.filter(arg => !specialized.includes(arg.name) && arg.arg.optional && !(ep.name === nationRanking && arg.name === "title")),
      required: args.filter(arg => !arg.arg.optional).map(arg => arg.name),
    };
  }, [comparison, ep, population, ranking, tier]);
  const showOptions = options ?? advanced.some(arg => defaultArgs[arg.name] !== undefined);
  const toggleOptions = useCallback(() => { setOptionsActivated(true); setOptions(!showOptions); }, [showOptions]);
  const label = analysisLabel(ep);
  const groups = tier ? TIER_GROUP_KEYS.flatMap(key => {
    const value = draft[key];
    if (!value) return [];
    const text = Array.isArray(value) ? value.join(",") : value.trim();
    return [tierGroupIdentity(text)];
  }) : [];
  const duplicateGroups = new Set(groups).size !== groups.length;
  const missing = required.some(name => !draft[name]) || duplicateGroups;
  const Icon = kind === "graph" ? ChartNoAxesCombined : ListOrdered;
  const chart = kind === "graph";
  const inlineActions = chart && comparison || ranking;
  const unifiedWorkspace = chart || kind === "ranking";
  const applyHeight = kind === "ranking" ? "h-7 [@media(pointer:coarse)]:h-9 px-3" : "h-9 px-4";
  const configActions = <div className={`flex flex-wrap items-center gap-2 ${inlineActions ? "mt-3 self-end xl:mt-0 xl:shrink-0" : "mt-3"}`}>
          {missing && <Button disabled className={`${applyHeight} text-sm`}>{kind === "graph" ? "Generate chart" : "Run ranking"}</Button>}
          <div className={missing ? "hidden" : "contents"}><ApiFormHandler<T, RouteArgValues, RouteArgValues> endpoint={endpoint} store={store} required={required} label={result ? "Update" : kind === "graph" ? "Generate chart" : "Run ranking"} classes={`${applyHeight} text-sm text-primary-foreground before:bg-primary! before:border-primary! hover:before:bg-primary/90!`} handle_response={handleResponse} handle_error={handleError} /></div>
          {advanced.length > 0 && <Button variant="ghost" size="sm" aria-expanded={showOptions} onClick={toggleOptions}><SlidersHorizontal className="size-4" /> {showOptions ? "Hide options" : "Options"}</Button>}
          {result && expanded && <Button size="sm" variant="ghost" className="md:hidden" onClick={toggleExpanded}>Hide</Button>}
          {dirty && <span role="status" className="text-xs text-muted-foreground">Unapplied changes</span>}
        </div>;
  return <main ref={workspaceRef} className={`mx-auto w-full max-w-[90rem] scroll-mt-2 py-3 sm:px-5 sm:py-4 ${tier ? "px-0" : "px-3"}`}>
    <header className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className={`flex min-w-0 items-center gap-2 ${tier ? "flex-wrap" : ""}`}>
        <ProfileComparisonReturnLink />
        {chart && <AllianceDirectoryReturnLink />}
        <Icon className={`size-5 shrink-0 text-muted-foreground ${tier ? "hidden sm:block" : ""}`} aria-hidden="true" />
        <h1 className={`text-xl font-semibold tracking-tight sm:text-2xl ${tier && result && !expanded ? "sr-only md:not-sr-only" : ""}`}>{label}</h1>
      </div>
      <AnalysisChoices kind={kind} current={ep} endpoints={endpoints} store={store} initiallyOpen={initiallyOpen} />
    </header>
    <div className={unifiedWorkspace ? "rounded-lg border bg-card" : undefined}>
    <section id={configId} aria-label="Configure analysis" className={`${result && !expanded ? "hidden md:block" : ""} ${unifiedWorkspace ? result ? "border-b" : "" : "rounded-lg border bg-card"}`}>
      <div className={kind === "ranking" || tier ? "px-2.5 py-2" : "px-3 py-3"}>
        <div className={inlineActions ? "xl:flex xl:items-end xl:gap-3" : undefined}>
        <div className={comparison || ranking ? `grid min-w-0 flex-1 grid-cols-2 items-start gap-x-3 gap-y-3 ${ep.name === nationRanking ? "md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]" : "md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]"}` : "grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
          {(comparison || ranking) && <div className="col-span-2 min-w-0 md:col-span-1"><PopulationField arg={ep.args[population]} initialValue={defaults[population]} store={store} allIfEmpty={ep.name === allianceRanking} namedAllianceIds={comparison || ep.name === allianceRanking} namedNationIds={ep.name === nationRanking} /></div>}
          {comparison && <>
            <MetricField arg={ep.args.metric} initialValue={defaults.metric} store={store} />
            <ComparisonPeriod start={ep.args.start} end={ep.args.end} store={store} initialPeriod={defaultArgs.end === undefined && (defaultArgs.start === undefined || periods.some(period => period.value === defaultArgs.start)) ? String(defaultArgs.start ?? "30d") : "custom"} />
          </>}
          {ranking && <><RankingMeasure arg={ep.args.attribute} store={store} />{ep.name === nationRanking && <NationGrouping store={store} />}<RankingOrder store={store} /></>}
          {tier && <TierFields ep={ep} store={store} defaults={defaults} />}
          {primary.map(arg => <AnalysisField key={arg.name} arg={arg} initialValue={defaults[arg.name]} store={store} showHelp />)}
        </div>
        {inlineActions && configActions}
        </div>
        {advanced.length > 0 && (showOptions || optionsActivated) && <div className={showOptions ? "mt-3 grid items-start gap-x-3 gap-y-3 border-t pt-3 sm:grid-cols-2 lg:grid-cols-3" : "hidden"}>
          {advanced.map(arg => <AnalysisField key={arg.name} arg={arg} initialValue={defaults[arg.name]} store={store} showHelp={!ranking && !tier} />)}
        </div>}
        {!inlineActions && configActions}
        {tier && draft.snapshotDate && String(draft.includeVm).toLowerCase() === "true" && <p className="mt-2 text-xs text-muted-foreground">Historical snapshots may omit VM nations.</p>}
        {duplicateGroups && <p role="alert" className="mt-2 text-xs text-destructive">Choose distinct comparison groups.</p>}
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
    </section>
    {result && <section aria-label="Analysis result" className={`min-w-0 scroll-mt-3 ${kind === "ranking" || tier ? "p-2 sm:p-2.5" : "p-3 sm:p-4"} ${unifiedWorkspace ? "" : "mt-3 rounded-lg border bg-card"}`}>
      {dirty && (!chart || !expanded) && <div className={`mb-2 text-xs font-medium text-muted-foreground ${chart ? "md:hidden" : ""}`}>Previous result</div>}
      {renderResult(result, !expanded && <Button size="sm" className="h-8 md:hidden" variant="outline" aria-expanded={false} aria-controls={configId} onClick={toggleExpanded}><SlidersHorizontal className="size-3.5" />Adjust</Button>)}
    </section>}
    </div>
  </main>;
}
