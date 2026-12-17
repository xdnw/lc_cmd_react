import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { TaxExpenseBracket } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { createTableCellModel } from "@/pages/custom_table/grid/types";
import { InspectableValue } from "@/components/ui/InspectableValue";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { cn } from "@/lib/utils";
import type { CurrentTaxCatalog } from "./TaxBracketActions";
import { formatBracketTitle, formatMonetaryAmount, TAX_EXPENSE_TOTAL_TAX_ID } from "./taxExpensesState";

export type SummarySection = {
  taxId: number;
  bracket?: TaxExpenseBracket["bracket"];
  nationCount: number;
  incomeValue: number;
  expenseValue: number;
  netValue: number;
  income: number[];
  expense: number[];
};

export function buildComparisonRows(sections: readonly SummarySection[], catalog: Pick<CurrentTaxCatalog, "brackets" | "byId" | "alliances">): JSONValue[][] {
  const reported = new Set(sections.map(section => section.taxId));
  const rows: JSONValue[][] = sections.map(section => {
    const current = catalog.byId.get(section.taxId);
    const allianceId = current?.allianceId ?? section.bracket?.allianceId;
    return [
      section.taxId, current?.name ?? formatBracketTitle(section.taxId, section.bracket),
      section.nationCount, current?.money ?? null, current?.resources ?? null,
      section.incomeValue, section.expenseValue, section.netValue,
      allianceId ? catalog.alliances.get(allianceId) ?? `#${allianceId}` : null, true,
    ];
  });
  for (const current of catalog.brackets) {
    if (reported.has(current.id)) continue;
    // The dataset supplies neither a member count nor amounts for absent sections.
    rows.push([current.id, current.name, null, current.money, current.resources,
      null, null, null, catalog.alliances.get(current.allianceId) ?? `#${current.allianceId}`, false]);
  }
  return rows;
}

function numeric(value: JSONValue): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const getBracketRowId = (row: JSONValue[]) => numeric(row[0]);

function rateCell(value: JSONValue) {
  const rate = numeric(value);
  const text = rate === null ? "—" : `${rate}%`;
  return createTableCellModel({ view: { kind: "text", text }, sortValue: rate, exportText: rate === null ? "" : text });
}

export function commonActivityScale(sections: readonly SummarySection[]): number {
  return sections.reduce((scale, section) => Math.max(scale, Number.isFinite(section.incomeValue) ? Math.abs(section.incomeValue) : 0, Number.isFinite(section.expenseValue) ? Math.abs(section.expenseValue) : 0), 1);
}

function moneyColumn(title: string, index: number, tone: "income" | "expense" | "net", scale: number): ConfigColumns {
  const rendererKey = `tax-bracket-${tone}`;
  return {
    title, index, key: tone, sortable: true, editable: false, draggable: false, width: 104, narrowWidth: 76, narrowTitle: tone === "net" ? "Net" : tone === "income" ? "Income" : "Expense", align: "end",
    headerTitle: tone === "net" ? "Period income less expenses, market value" : tone === "income" ? "Period tax receipts after deposit credit, plus included deposits (market value)" : "Period expenses, market value (shared bar scale)",
    cellClassName: "tabular-nums text-right",
    cell: (value, context) => {
      const amount = numeric(value);
      if (amount === null) return createTableCellModel({ view: { kind: "text", text: "—" }, sortValue: null, exportText: "" });
      const exact = formatResourceQuantity("MONEY", amount);
      return createTableCellModel({
        view: { kind: "custom", rendererKey, props: { amount, taxId: context.row[0] } },
        sortValue: amount, exportText: exact, inspectText: exact, copyText: String(amount),
      });
    },
    customCellRenderers: {
      [rendererKey]: ({ amount, taxId }) => {
        if (typeof amount !== "number") return null;
        const color = tone === "expense" || amount < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300";
        return <span className="relative block w-full text-right tabular-nums">
          {tone !== "net" && amount > 0 && <span aria-hidden="true" className={cn("absolute bottom-0 left-0 h-0.5", tone === "income" ? "bg-emerald-500/75" : "bg-rose-500/75")} style={{ width: `${amount / scale * 100}%` }} />}
          <InspectableValue subjectKey={`tax-bracket:${taxId}:${tone}`} label={title} align="end"
            text={formatMonetaryAmount(amount)} inspectText={formatResourceQuantity("MONEY", amount)}
            copyText={String(amount)} className={cn(amount !== 0 && color)} />
        </span>;
      },
    },
  };
}

export function TaxExpenseComparison({ sections, catalog, selectedTaxId, onSelect, desktop }: {
  sections: readonly SummarySection[];
  catalog: CurrentTaxCatalog;
  selectedTaxId: number | null;
  desktop: boolean;
  onSelect: (taxId: number, button: HTMLButtonElement) => void;
}) {
  const { brackets, byId, alliances } = catalog;
  const comparisonRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = comparisonRef.current;
    if (!element) return;
    const update = () => { if (element.clientWidth > 0) setNarrow(element.clientWidth < 480); };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const rows = useMemo(() => buildComparisonRows(sections, { brackets, byId, alliances }), [sections, brackets, byId, alliances]);
  const scale = useMemo(() => commonActivityScale(sections), [sections]);
  const columns = useMemo<ConfigColumns[]>(() => {
    const income = moneyColumn("Income value", 5, "income", scale);
    const expense = moneyColumn("Expense value", 6, "expense", scale);
    const net = moneyColumn("Net value", 7, "net", scale);
    return [
      {
        title: "Bracket", key: "bracket", index: 1, sortable: true, width: 126, narrowWidth: 106, pinIdentity: true,
        cell: (value, context) => {
          const id = context.row[0];
          const available = context.row[9] === true;
          const name = String(value ?? "");
          return createTableCellModel({
            view: { kind: "custom", rendererKey: "tax-bracket-name", props: { name, id, available } },
            sortValue: name, exportText: name, inspectText: id === TAX_EXPENSE_TOTAL_TAX_ID ? name : `${name} (#${id})`,
          });
        },
        customCellRenderers: {
          "tax-bracket-name": ({ name, id, available }) => available && typeof id === "number"
            ? <button type="button" className="flex w-full items-center gap-1 truncate text-left font-medium text-blue-700 dark:text-blue-300 hover:underline focus-visible:underline aria-pressed:font-semibold pointer-coarse:min-h-8" onClick={event => onSelect(id, event.currentTarget)} aria-pressed={selectedTaxId === id} title={id === TAX_EXPENSE_TOTAL_TAX_ID ? "All report members and resources" : `${name} (#${id})`}>
              <ChevronRight className={cn("size-3 shrink-0", selectedTaxId === id && "rotate-90")} aria-hidden="true" /><span className="truncate">{String(name ?? "")}</span>
            </button>
            : <span className="pl-4" title={`${name} (#${id}) · No period section`}>{String(name ?? "")}</span>,
        },
      },
      ...(narrow ? [net, income, expense] : [income, expense, net]),
      { title: "Money rate now", headerTitle: "Current configured money tax rate", key: "moneyRate", index: 3, sortable: true, width: 105, align: "end", cell: rateCell, cellClassName: "tabular-nums" },
      { title: "Resource rate now", headerTitle: "Current configured resource tax rate", key: "resourceRate", index: 4, sortable: true, width: 115, align: "end", cell: rateCell, cellClassName: "tabular-nums" },
      { title: "Report members", headerTitle: "Eligible current membership when report was fetched; historical receipts may include different members", key: "members", index: 2, sortable: true, width: 118, align: "end", cellClassName: "tabular-nums" },
      ...(catalog.allianceIds.length > 1 ? [{ title: "Alliance", key: "alliance", index: 8, sortable: true, width: 142 }] : []),
    ];
  }, [catalog.allianceIds.length, narrow, onSelect, scale, selectedTaxId]);
  // Preserve the dense ordinary comparison, but let long desktop reports
  // scroll within the comparison so the selected report can begin nearby.
  const bounded = desktop && rows.length > 12;
  return <div ref={comparisonRef} className={cn("min-w-0", bounded && "h-[min(36vh,340px)]")}><InMemoryDataTable columnsInfo={columns} data={rows} showIndexColumn={false} showExports={false} showCustomize={false}
    getRowId={getBracketRowId} rowClassName={row => row[0] === selectedTaxId ? "bg-primary/10" : row[0] === TAX_EXPENSE_TOTAL_TAX_ID ? "font-semibold" : undefined}
    density="compact" fillAvailableHeight={bounded} /></div>;
}
