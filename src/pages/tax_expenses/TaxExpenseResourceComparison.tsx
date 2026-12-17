import { useMemo, useState } from "react";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { ResourceBreakdownMatrix } from "@/components/ui/ResourceBreakdownPanel";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { createTableCellModel } from "@/pages/custom_table/grid/types";
import type { JSONValue } from "@/lib/internaltypes";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { TAX_EXPENSE_RESOURCE_TYPES, formatTaxExpenseResourceLabel, subtractResourceArrays, type TaxExpenseResourcePriceMap, type TaxExpenseDisplayMode } from "./taxExpensesState";

const resourceKeys = TAX_EXPENSE_RESOURCE_TYPES.map(resource => resource.toLowerCase());
const allResources = TAX_EXPENSE_RESOURCE_TYPES.map((resource, index) => ({ key: resource, label: formatTaxExpenseResourceLabel(resource), index }));
const modes = [{ value: "raw", label: "Quantities" }, { value: "value", label: "Market value" }] as const;

export function marketValue(resource: typeof TAX_EXPENSE_RESOURCE_TYPES[number], amount: number, prices?: TaxExpenseResourcePriceMap): number | null {
  if (!Number.isFinite(amount)) return null;
  if (amount === 0) return 0;
  const price = resource === "MONEY" ? 1 : prices?.[resource];
  return typeof price === "number" && Number.isFinite(price) && price > 0 ? amount * price : null;
}

export function totalMarketValue(vector: readonly number[], prices?: TaxExpenseResourcePriceMap): number | null {
  let sum = 0;
  for (let i = 0; i < TAX_EXPENSE_RESOURCE_TYPES.length; i++) {
    const value = marketValue(TAX_EXPENSE_RESOURCE_TYPES[i], vector[i] ?? 0, prices);
    if (value === null) return null;
    sum += value;
  }
  return sum;
}

function valueCell(value: JSONValue) {
  const amount = typeof value === "number" && Number.isFinite(value) ? value : null;
  const text = formatResourceQuantity("MONEY", amount);
  return createTableCellModel({
    view: { kind: "text", text }, sortValue: amount, exportText: amount === null ? "" : String(amount),
  });
}

const marketColumns: ConfigColumns[] = [
  { title: "Resource", key: "resource", index: 0, width: 124, sortable: true, pinIdentity: true },
  ...["Income", "Expense", "Net"].map((title, index): ConfigColumns => ({
    title, key: title, index: index + 1, width: 154, sortable: true, align: "end", cell: valueCell, cellClassName: "text-right tabular-nums",
  })),
];

export function TaxExpenseResourceComparison({ income, expense, prices }: {
  income: readonly number[]; expense: readonly number[]; prices?: TaxExpenseResourcePriceMap;
}) {
  const [mode, setMode] = useState<TaxExpenseDisplayMode>("raw");
  const net = useMemo(() => subtractResourceArrays(income, expense), [income, expense]);
  const resources = useMemo(() => allResources.filter(({ index }) => Boolean(income[index] || expense[index])), [income, expense]);
  const columns = useMemo(() => [
    { key: "income", label: "Income", values: income },
    { key: "expense", label: "Expense", values: expense },
    { key: "net", label: "Net", values: net, total: true },
  ], [income, expense, net]);
  const rows = useMemo<JSONValue[][]>(() => resources.map(({ index, label }) => [
    label, marketValue(TAX_EXPENSE_RESOURCE_TYPES[index], income[index] ?? 0, prices),
    marketValue(TAX_EXPENSE_RESOURCE_TYPES[index], expense[index] ?? 0, prices),
    marketValue(TAX_EXPENSE_RESOURCE_TYPES[index], net[index] ?? 0, prices),
  ]), [resources, income, expense, net, prices]);

  return <div className="space-y-1 w-full max-w-3xl">
    <CompactSegmentedControl ariaLabel="Resource units" options={modes} value={mode} onChange={setMode} />
    {resources.length === 0 ? <p className="text-xs text-muted-foreground">No resource movement in this period.</p>
      : mode === "raw" ? <ResourceBreakdownMatrix resources={resources} resourceKeys={resourceKeys} columns={columns} label="Income, expense and net resource quantities" />
        : <InMemoryDataTable columnsInfo={marketColumns} data={rows} showIndexColumn={false} showExports={false} showCustomize={false} density="compact" />}
  </div>;
}
