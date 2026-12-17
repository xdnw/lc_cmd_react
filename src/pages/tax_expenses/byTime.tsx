import { memo, useCallback, useMemo, useState } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import { useSession } from "@/components/api/SessionContext";
import { useSearchParamFilterDraft } from "@/components/api/useSearchParamFilterDraft";
import { usePageHeader, type PageHeaderConfig } from "@/components/layout/PageHeaderContext";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl, type CompactSegmentedOption } from "@/components/ui/compact-segmented-control";
import Loading from "@/components/ui/loading";
import { Select } from "@/components/ui/select";
import type { ResourceType, TaxExpenseTime, TaxExpenseTimeBracketSummary } from "@/lib/apitypes";
import { TABLE, TAX_EXPENSE_BY_TIME, TAX_EXPENSE_BY_TIME_BRACKET, TAX_EXPENSE_BY_TIME_RESOURCES } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import LoginPickerPage from "@/pages/login_picker";
import { GraphResult } from "@/pages/graphs/SimpleChart";

import { TaxExpenseChartControls } from "./TaxExpenseFilterPanel";
import { TaxExpenseSummaryFilter } from "./TaxExpenseSummaryFilter";
import { TaxExpenseValueStrip } from "./TaxExpenseValueStrip";
import { taxTimePlot, scaleTaxTimeResource, type TaxTimeBreakdown, type TaxTimeSeries } from "./taxTimeSeries";
import {
  TAX_EXPENSE_DEFAULT_START,
  TAX_EXPENSE_RESOURCE_PRICE_COLUMNS,
  TAX_EXPENSE_RESOURCE_TYPES,
  buildResourceTypeSelection,
  buildSummaryFilterSignature,
  buildTaxExpenseTimeGraph,
  buildTimeBracketArgs,
  buildTimeEndpointArgs,
  buildTimeFilterSignature,
  buildTimeResourceArgs,
  formatBracketMeta,
  formatBracketTitle,
  formatCountLabel,
  formatTaxExpenseResourceLabel,
  parseTaxExpenseResourcePrices,
  parseTaxExpenseTimeFilters,
  writeTaxExpenseTimeFilters,
  writeTaxExpenseTimeQueryFilters,
  type TaxExpenseChartMode,
  type TaxExpenseDisplayMode,
  type TaxExpenseSummaryFilters,
  type TaxExpenseTimeFilters,
  type TaxExpenseTimeQueryFilters,
} from "./taxExpensesState";

const DEFAULT_QUERY_FILTERS: TaxExpenseTimeQueryFilters = { start: TAX_EXPENSE_DEFAULT_START };
const BREAKDOWNS: readonly CompactSegmentedOption<TaxTimeBreakdown>[] = [
  { value: "flows", label: "Income / expense / net" },
  { value: "categories", label: "By transaction type" },
];
const RESOURCE_MODES: readonly CompactSegmentedOption<TaxExpenseDisplayMode>[] = [
  { value: "value", label: "Market value" },
  { value: "raw", label: "Amount" },
];

function summaryFilters({ nationFilter, ...rest }: TaxExpenseTimeQueryFilters): TaxExpenseSummaryFilters {
  return { ...rest, nationList: nationFilter };
}

function bracketTitle(bracket: TaxExpenseTimeBracketSummary) {
  return bracket.taxId === -1 ? "All brackets" : formatBracketTitle(bracket.taxId, bracket.bracket);
}

function bracketOption(bracket: TaxExpenseTimeBracketSummary, summaries: readonly TaxExpenseTimeBracketSummary[]) {
  const name = bracketTitle(bracket);
  const rates = formatBracketMeta(bracket.bracket);
  const duplicate = bracket.taxId !== -1 && summaries.some(other => other.taxId !== bracket.taxId && bracketTitle(other) === name);
  return [name, rates, duplicate ? `#${bracket.taxId}` : null].filter(Boolean).join(" · ");
}

function ReportTotals({ bracket, title, scale }: { bracket: TaxExpenseTimeBracketSummary; title: string; scale: number }) {
  return <div className="contents @min-[650px]/tax-time:block @min-[650px]/tax-time:flex-1 @min-[650px]/tax-time:basis-64">
    <div className="min-w-0 self-center @min-[650px]/tax-time:mb-1 @min-[650px]/tax-time:flex @min-[650px]/tax-time:flex-wrap @min-[650px]/tax-time:items-baseline @min-[650px]/tax-time:gap-x-2">
      <span className="block break-words text-xs font-medium @min-[650px]/tax-time:inline @min-[650px]/tax-time:text-sm">{title}</span>
      <span className="block text-[11px] leading-tight text-muted-foreground @min-[650px]/tax-time:inline @min-[650px]/tax-time:text-xs">{formatCountLabel(bracket.nationCount, "current member")}</span>
    </div>
    <TaxExpenseValueStrip incomeValue={bracket.incomeValue} expenseValue={bracket.expenseValue} netValue={bracket.netValue} scale={scale} />
  </div>;
}

const TimeComparison = memo(function TimeComparison({ data, filters, onChartChange }: {
  data: TaxExpenseTime;
  filters: Pick<TaxExpenseTimeFilters, "chartMode" | "movingAverageWindow">;
  onChartChange: (mode: TaxExpenseChartMode, window: number) => void;
}) {
  const [subject, setSubject] = useState("total");
  const [compare, setCompare] = useState("");
  const [breakdown, setBreakdown] = useState<TaxTimeBreakdown>("flows");
  const [displayMode, setDisplayMode] = useState<TaxExpenseDisplayMode>("raw");
  const resource = subject.startsWith("resource:") ? subject.slice(9) as ResourceType : null;
  const compareResource = resource && displayMode === "value" && compare.startsWith("resource:") && compare !== subject
    ? compare.slice(9) as ResourceType : null;
  const summaries = useMemo(() => [data.total, ...data.brackets], [data]);
  const keyFor = (bracket: TaxExpenseTimeBracketSummary) => bracket.taxId === -1 ? "total" : `bracket:${bracket.taxId}`;
  const selectedBracket = summaries.find(bracket => keyFor(bracket) === subject);
  const comparedBracket = resource ? undefined : summaries.find(bracket => keyFor(bracket) === compare && compare !== subject);
  const selected = [selectedBracket, comparedBracket].filter((b): b is TaxExpenseTimeBracketSummary => !!b);
  const compareScale = Math.max(1, ...selected.flatMap(bracket => [Math.abs(bracket.incomeValue), Math.abs(bracket.expenseValue)]));
  const labelFor = (bracket: TaxExpenseTimeBracketSummary) => selected.some(other => other.taxId !== bracket.taxId && bracketTitle(other) === bracketTitle(bracket))
    ? `${bracketTitle(bracket)} #${bracket.taxId}` : bracketTitle(bracket);
  const requested = selected.filter(bracket => bracket.taxId !== -1);
  const bracketQueries = useQueries({
    queries: requested.map(bracket => ({
      ...bulkQueryOptions(TAX_EXPENSE_BY_TIME_BRACKET.endpoint, buildTimeBracketArgs(data.datasetId, bracket.taxId)),
      staleTime: Infinity,
    })),
  });
  const resourceQuery = useQuery({
    ...bulkQueryOptions(TAX_EXPENSE_BY_TIME_RESOURCES.endpoint, buildTimeResourceArgs(data.datasetId)),
    enabled: resource !== null,
    staleTime: Infinity,
  });
  const pricesQuery = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, {
      type: "ResourceType",
      selection_str: buildResourceTypeSelection(),
      columns: [...TAX_EXPENSE_RESOURCE_PRICE_COLUMNS],
    }),
    enabled: resource !== null && displayMode === "value",
    staleTime: 300_000,
  });
  const prices = useMemo(() => parseTaxExpenseResourcePrices(pricesQuery.data?.data), [pricesQuery.data?.data]);
  const hasMarketPrice = (type: ResourceType) => Number.isFinite(prices[type]) && (prices[type] ?? 0) > 0;
  const hasPrice = resource && hasMarketPrice(resource);
  const resourceSubjects = [resource, compareResource].filter((type): type is ResourceType => type !== null);
  const resourceSeries = resourceQuery.data?.data?.byResourceOrdinalByCategory;
  const activeResources = useMemo(() => TAX_EXPENSE_RESOURCE_TYPES.filter((_, ordinal) =>
    resourceSeries?.[ordinal]?.some(values => values.some(Boolean))), [resourceSeries]);
  const plottedSubjects: TaxTimeSeries[] = resource
    ? resourceSubjects.flatMap(type => {
      const raw = resourceSeries?.[TAX_EXPENSE_RESOURCE_TYPES.indexOf(type)];
      if (!raw || (displayMode === "value" && !hasMarketPrice(type))) return [];
      return [{ name: formatTaxExpenseResourceLabel(type), series: displayMode === "value" ? scaleTaxTimeResource(raw, prices[type]!) : raw }];
    })
    : selected.flatMap(bracket => {
      const series = bracket.taxId === -1 ? data.total.overallByCategory
        : bracketQueries[requested.findIndex(item => item.taxId === bracket.taxId)]?.data?.data?.overallByCategory;
      return series ? [{ name: labelFor(bracket), series }] : [];
    });
  const pending = resource ? resourceQuery.isLoading || (displayMode === "value" && pricesQuery.isLoading)
    : bracketQueries.some(query => query.isLoading);
  const error = resource ? resourceQuery.error || (displayMode === "value" && pricesQuery.error)
    : bracketQueries.find(query => query.error)?.error;
  const missingPrice = resource && displayMode === "value" && !pending && !error && resourceSubjects.some(type => !hasMarketPrice(type));
  const ready = plottedSubjects.length === (resource ? resourceSubjects.length : selected.length) && plottedSubjects.length > 0;
  const plot = ready ? taxTimePlot(plottedSubjects, data.categories, data.timestamps.length, breakdown) : null;
  const graph = plot ? buildTaxExpenseTimeGraph({
    title: resource ? resourceSubjects.map(formatTaxExpenseResourceLabel).join(" vs ") : selected.map(labelFor).join(" vs "),
    timestamps: data.timestamps,
    categories: plot.categories,
    series: plot.series,
    mode: filters.chartMode,
    movingAverageWindow: filters.movingAverageWindow,
    yLabel: resource && displayMode === "raw" && resource !== "MONEY" ? formatTaxExpenseResourceLabel(resource) : "Value ($)",
  }) : null;

  function chooseSubject(value: string) {
    setSubject(value);
    if (value === compare || value.startsWith("resource:") !== Boolean(resource)) setCompare("");
  }
  function retry() {
    if (resourceQuery.error && resource) void resourceQuery.refetch();
    if (pricesQuery.error && resource && displayMode === "value") void pricesQuery.refetch();
    bracketQueries.forEach(query => { if (query.error) void query.refetch(); });
  }

  return <section className="@container/tax-time min-w-0 space-y-1.5 @min-[650px]/tax-time:space-y-2">
    <div className="flex flex-wrap items-end gap-x-2 gap-y-1.5">
      <label className="min-w-0 max-w-full flex-1 basis-0 @min-[650px]/tax-time:flex-none @min-[650px]/tax-time:min-w-40">
        <span className="mb-0.5 block text-xs text-muted-foreground">Series</span>
        <Select className="w-full @min-[650px]/tax-time:w-auto" aria-label="Tax series" value={subject} onChange={event => chooseSubject(event.target.value)}>
          <optgroup label="Brackets">{summaries.map(bracket =>
            <option key={keyFor(bracket)} value={keyFor(bracket)}>{bracketOption(bracket, summaries)}</option>)}</optgroup>
          <optgroup label="Resources (all brackets)">{TAX_EXPENSE_RESOURCE_TYPES.map(type =>
            <option key={type} value={`resource:${type}`}>{formatTaxExpenseResourceLabel(type)}</option>)}</optgroup>
        </Select>
      </label>
      {!resource && summaries.length > 1 && <label className="min-w-0 max-w-full flex-1 basis-0 @min-[650px]/tax-time:flex-none @min-[650px]/tax-time:min-w-36">
        <span className="mb-0.5 block text-xs text-muted-foreground">Compare with</span>
        <Select className="w-full @min-[650px]/tax-time:w-auto" aria-label="Compare bracket" value={compare} onChange={event => setCompare(event.target.value)}>
          <option value="">None</option>
          {summaries.filter(bracket => keyFor(bracket) !== subject).map(bracket =>
            <option key={keyFor(bracket)} value={keyFor(bracket)}>{bracketOption(bracket, summaries)}</option>)}
        </Select>
      </label>}
      {resource && <CompactSegmentedControl ariaLabel="Resource units" value={displayMode} options={RESOURCE_MODES} onChange={setDisplayMode} />}
      {resource && displayMode === "value" && hasPrice && <label className="min-w-0 max-w-full flex-1 basis-0 @min-[650px]/tax-time:flex-none @min-[650px]/tax-time:min-w-36">
        <span className="mb-0.5 block text-xs text-muted-foreground">Compare with</span>
        <Select className="w-full @min-[650px]/tax-time:w-auto" aria-label="Compare resource" value={compareResource ? compare : ""} onChange={event => setCompare(event.target.value)}>
          <option value="">None</option>
          {activeResources.filter(type => type !== resource && hasMarketPrice(type)).map(type =>
            <option key={type} value={`resource:${type}`}>{formatTaxExpenseResourceLabel(type)}</option>)}
        </Select>
      </label>}
      {resource && displayMode === "value" && hasPrice && <span className="text-xs self-center text-muted-foreground">Current market price: {resourceSubjects.filter(hasMarketPrice).map(type => (compareResource ? formatTaxExpenseResourceLabel(type) + " " : "") + "$" + prices[type]!.toLocaleString()).join(" · ")}</span>}
    </div>

    {!resource && <div className="grid grid-cols-[minmax(0,1.2fr)_repeat(3,minmax(0,1fr))] items-center gap-x-1.5 gap-y-1 border-y border-border/60 py-1.5 @min-[650px]/tax-time:flex @min-[650px]/tax-time:flex-wrap @min-[650px]/tax-time:gap-x-6 @min-[650px]/tax-time:gap-y-2 @min-[650px]/tax-time:py-2">
      <div className="contents text-[11px] text-muted-foreground @min-[650px]/tax-time:hidden"><span /><span className="text-right">Income</span><span className="text-right">Expense</span><span className="text-right">Net</span></div>
      {selected.map(bracket => <ReportTotals key={bracket.taxId} bracket={bracket} title={labelFor(bracket)} scale={compareScale} />)}
    </div>}
    <div className="flex min-w-0 items-center justify-between gap-1 @min-[650px]/tax-time:flex-wrap @min-[650px]/tax-time:gap-1.5">
      <CompactSegmentedControl ariaLabel="Series breakdown" className="hidden @min-[650px]/tax-time:inline-flex" value={breakdown} options={BREAKDOWNS} onChange={setBreakdown} />
      <Select aria-label="Series breakdown" className="min-w-0 w-[46%] text-xs @min-[650px]/tax-time:hidden" value={breakdown} onChange={event => setBreakdown(event.target.value as TaxTimeBreakdown)}>
        <option value="flows">Income, expense, net</option>
        <option value="categories">Transaction types</option>
      </Select>
      <TaxExpenseChartControls chartMode={filters.chartMode} movingAverageWindow={filters.movingAverageWindow} onChange={onChartChange} />
    </div>
    {pending ? <div className="py-12"><Loading variant="ripple" /></div>
      : error ? <div className="text-sm text-destructive">Failed to load chart data. <Button size="sm" variant="outline" onClick={retry}>Retry</Button></div>
      : missingPrice ? <div className="text-sm text-muted-foreground">Market price unavailable. <Button size="sm" variant="outline" onClick={() => setDisplayMode("raw")}>Show amount</Button></div>
      : graph && data.timestamps.length && graph.labels.length
        ? <GraphResult key={`${subject}:${resource ? compareResource ?? "" : compare}:${breakdown}`} graph={graph} />
        : <p className="py-6 text-sm text-muted-foreground">No series for this selection.</p>}
  </section>;
});

export default function TaxExpensesByTimePage() {
  const { session, scopePending, scopeUnavailable } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseTaxExpenseTimeFilters(searchParams), [searchParams]);
  const signature = buildTimeFilterSignature(filters);
  const queryFilters = useMemo(() => JSON.parse(signature) as TaxExpenseTimeQueryFilters, [signature]);
  // The route retains one report instance; only endpoint arguments synchronize the draft.
  const { draftFilters, setDraftValue, applyFilters, resetFilters } = useSearchParamFilterDraft({
    filters: queryFilters,
    syncKey: signature,
    defaultFilters: DEFAULT_QUERY_FILTERS,
    searchParams,
    setSearchParams,
    writeFilters: writeTaxExpenseTimeQueryFilters,
  });
  const setReportValue = useCallback((name: string, value: string) => setDraftValue(name === "nationList" ? "nationFilter" : name, value), [setDraftValue]);
  const onChartChange = useCallback((chartMode: TaxExpenseChartMode, movingAverageWindow: number) => {
    setSearchParams(writeTaxExpenseTimeFilters(searchParams, { ...filters, chartMode, movingAverageWindow }), { replace: true, preventScrollReset: true });
  }, [filters, searchParams, setSearchParams]);

  const timeQuery = useQuery({
    ...bulkQueryOptions(TAX_EXPENSE_BY_TIME.endpoint, buildTimeEndpointArgs(queryFilters)),
    enabled: Boolean(session?.guild && !scopePending && !scopeUnavailable),
  });
  const data = timeQuery.data?.data;
  const header = useMemo<PageHeaderConfig>(() => ({
    className: "max-sm:space-y-1",
    title: <h1 className="sr-only font-semibold tracking-tight sm:not-sr-only sm:text-xl md:text-2xl">Taxes over time</h1>,
    content: session?.guild && !scopePending && !scopeUnavailable ? <TaxExpenseSummaryFilter
      key={signature} fieldKey={buildSummaryFilterSignature(summaryFilters(queryFilters))}
      draft={summaryFilters(draftFilters)} compactApplied={summaryFilters(queryFilters)} setDraftValue={setReportValue}
      populationArgument={TAX_EXPENSE_BY_TIME.endpoint.args.nationFilter}
      onApply={applyFilters} onReset={resetFilters} isLoading={timeQuery.isFetching} /> : undefined,
  }), [applyFilters, draftFilters, queryFilters, resetFilters, scopePending, scopeUnavailable, session?.guild, setReportValue, signature, timeQuery.isFetching]);
  usePageHeader(header);

  if (scopePending) return <Loading variant="ripple" />;
  if (scopeUnavailable) return <p className="p-3 text-sm text-destructive">Unable to verify the current server.</p>;
  if (!session?.guild) return <LoginPickerPage />;
  return <div className="min-w-0 pb-6 sm:px-4">
    {timeQuery.isLoading ? <div className="py-8"><Loading variant="ripple" /></div>
      : timeQuery.error || !data ? <div className="text-sm text-destructive">Failed to load tax trends. <Button variant="outline" size="sm" onClick={() => void timeQuery.refetch()}>Retry</Button></div>
      : <TimeComparison key={`${session.guild}:${data.datasetId}`} data={data} filters={filters} onChartChange={onChartChange} />}
  </div>;
}
