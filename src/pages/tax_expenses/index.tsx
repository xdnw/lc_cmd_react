import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import { useSession } from "@/components/api/SessionContext";
import { useSearchParamFilterDraft } from "@/components/api/useSearchParamFilterDraft";
import GrowthCostsButton from "@/components/cmd/GrowthCostsButton";
import { usePageHeader, type PageHeaderConfig } from "@/components/layout/PageHeaderContext";
import { ResourceMapText } from "@/components/ui/resourceMap";
import { TransactionNoteBadges } from "@/components/ui/TransactionNoteBadges";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Loading from "@/components/ui/loading";
import { getRenderer, isRendererType, type RendererType } from "@/components/ui/renderers";
import type { TaxExpenseBracket, WebTable } from "@/lib/apitypes";
import { TABLE, TAX_EXPENSE, TAX_EXPENSE_BRACKET_ROWS, TAX_EXPENSE_NATION } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { placeholder } from "@/lib/placeholders";
import { bulkQueryOptions } from "@/lib/queries";
import { cn } from "@/lib/utils";
import LoginPickerPage from "@/pages/login_picker";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import { createTableCellModel } from "@/pages/custom_table/grid/types";
import { createLegacyRendererColumnBridge } from "@/pages/custom_table/legacyRendererNormalization";
import PlaceholderTableDialogButton from "@/pages/custom_table/PlaceholderTableDialogButton";
import type { TableColumnCustomization, TableColumnCustomizationItem } from "@/pages/custom_table/TableToolbar";
import { formatColName, normalizePlaceholderColumnExpression, toPlaceholderColumnId, type TableUrlColumnInput } from "@/pages/custom_table/table_util";

import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { InspectableValue } from "@/components/ui/InspectableValue";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { TaxPolicyButton } from "./RequiredTaxRatesButton";
import { SelectedTaxMemberActions, TaxPolicyMemberButton } from "./TaxPolicyMemberActions";
import { TaxBracketAssignmentButton, useCurrentTaxBrackets, type CurrentTaxCatalog } from "./TaxBracketActions";
import { TaxExpenseSummaryFilter } from "./TaxExpenseSummaryFilter";
import { TaxExpenseComparison, type SummarySection } from "./TaxExpenseComparison";
import { TaxExpenseResourceComparison, totalMarketValue } from "./TaxExpenseResourceComparison";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CURRENT_MEMBER_COLUMNS, currentBracketLabel, parseCurrentMember } from "./currentTaxBrackets";
import {
  TAX_EXPENSE_NATION_TABLE_COLUMNS,
  TAX_EXPENSE_RESOURCE_PRICE_COLUMNS,
  TAX_EXPENSE_RESOURCE_TYPES,
  TAX_EXPENSE_SUMMARY_DEFAULT_FILTERS,
  TAX_EXPENSE_TOTAL_TAX_ID,
  buildEntitySelection,
  buildResourceTypeSelection,
  buildSummaryBracketArgs,
  buildSummaryEndpointArgs,
  buildSummaryFilterSignature,
  buildSummaryNationArgs,
  formatBracketTitle,
  formatCountLabel,
  formatMonetaryAmount,
  formatTaxExpenseTimestamp,
  parseTaxExpenseNationTable,
  parseTaxExpenseResourcePrices,
  parseTaxExpenseSummaryFilters,
  writeTaxExpenseSummaryFilters,
  type TaxExpenseNationMeta,
  type TaxExpenseResourcePriceMap,
  type TaxExpenseSummaryFilters,
} from "./taxExpensesState";

const EMPTY_MEMBER_SELECTION = new Set<number>();

type TaxExpenseBracketRowLike = {
  nationId: number;
  netValue: number;
  incomeValue?: number;
  expenseValue?: number;
};

type NationInspectionState = {
  datasetId: number;
  taxId: number;
  bracket?: TaxExpenseBracket["bracket"];
  nationId: number;
  nationMeta: TaxExpenseNationMeta | null;
};

const NATION_QUERY_INDEX = {
  nationId: 0,
  nationMarkup: 1,
  allianceMarkup: 2,
  cities: 3,
  freeProjectSlots: 4,
  projectSlots: 5,
  builtProjects: 6,
  avgInfra: 7,
  avgLand: 8,
  color: 9,
  score: 10,
} as const;

const TAX_EXPENSE_NATION_VISIBLE_PLACEHOLDERS = [
  { value: TAX_EXPENSE_NATION_TABLE_COLUMNS[1], title: "Nation", width: 184 },
  { value: TAX_EXPENSE_NATION_TABLE_COLUMNS[3], title: "Cities", width: 84 },
  { value: TAX_EXPENSE_NATION_TABLE_COLUMNS[6], title: "Projects", width: 96 },
  { value: TAX_EXPENSE_NATION_TABLE_COLUMNS[7], title: "Infra", width: 96 },
  { value: TAX_EXPENSE_NATION_TABLE_COLUMNS[8], title: "Land", width: 96 },
  { value: TAX_EXPENSE_NATION_TABLE_COLUMNS[9], title: "Color", width: 74 },
] as const;

const TAX_EXPENSE_NATION_SUPPORT_PLACEHOLDER_SET = new Set<string>([...TAX_EXPENSE_NATION_TABLE_COLUMNS, ...CURRENT_MEMBER_COLUMNS]);
const TAX_EXPENSE_NATION_VISIBLE_PLACEHOLDER_ID_SET = new Set<string>(
  TAX_EXPENSE_NATION_VISIBLE_PLACEHOLDERS.map((column) => toPlaceholderColumnId(column.value)),
);
const TAX_EXPENSE_NATION_TAX_ID_COLUMN_ID = "tax-expense:current-bracket";
const TAX_EXPENSE_NATION_INCOME_COLUMN_ID = "tax-expense:income";
const TAX_EXPENSE_NATION_EXPENSE_COLUMN_ID = "tax-expense:expense";
const TAX_EXPENSE_NATION_NET_COLUMN_ID = "tax-expense:net";

type TaxExpenseNationTableCustomizationState = {
  items: TableColumnCustomizationItem[] | null;
};

function createTaxExpenseNationDefaultItems(options: {
  includeIncomeExpenseColumns: boolean;
}): TableColumnCustomizationItem[] {
  const items = TAX_EXPENSE_NATION_VISIBLE_PLACEHOLDERS.map<TableColumnCustomizationItem>((column) => ({
    id: toPlaceholderColumnId(column.value),
    source: "placeholder",
    title: column.title,
    rawTitle: column.title,
    value: column.value,
    titleEditable: true,
    removable: true,
  }));

  items.splice(1, 0, {
    id: TAX_EXPENSE_NATION_TAX_ID_COLUMN_ID,
    source: "client",
    title: "Current bracket",
    rawTitle: "Current bracket",
    titleEditable: true,
    removable: true,
  });

  if (options.includeIncomeExpenseColumns) {
    items.splice(2, 0,
      {
        id: TAX_EXPENSE_NATION_INCOME_COLUMN_ID,
        source: "client",
        title: "Income",
        rawTitle: "Income",
        titleEditable: true,
        removable: true,
      },
      {
        id: TAX_EXPENSE_NATION_EXPENSE_COLUMN_ID,
        source: "client",
        title: "Expense",
        rawTitle: "Expense",
        titleEditable: true,
        removable: true,
      },
    );
  }

  items.splice(options.includeIncomeExpenseColumns ? 4 : 2, 0, {
    id: TAX_EXPENSE_NATION_NET_COLUMN_ID,
    source: "client",
    title: "Net",
    rawTitle: "Net",
    titleEditable: true,
    removable: true,
  });

  return items;
}

function normalizeTaxExpenseNationCustomizationItems(
  items: readonly TableColumnCustomizationItem[],
  systemItems: readonly TableColumnCustomizationItem[],
): TableColumnCustomizationItem[] {
  const systemItemsById = new Map(systemItems.map((item) => [item.id, item]));
  const normalizedItems: TableColumnCustomizationItem[] = [];
  const seenIds = new Set<string>();

  for (const item of items) {
    const systemItem = systemItemsById.get(item.id);
    if (systemItem) {
      if (seenIds.has(systemItem.id)) {
        continue;
      }

      seenIds.add(systemItem.id);
      normalizedItems.push({
        ...systemItem,
        rawTitle: (item.rawTitle ?? item.title ?? systemItem.rawTitle ?? systemItem.title).trim() || systemItem.title,
      });
      continue;
    }

    const normalizedValue = normalizePlaceholderColumnExpression(item.value ?? "");
    if (!normalizedValue) {
      continue;
    }

    const customId = toPlaceholderColumnId(normalizedValue);
    if (seenIds.has(customId)) {
      continue;
    }

    const systemPlaceholderItem = systemItemsById.get(customId);
    if (systemPlaceholderItem) {
      seenIds.add(customId);
      normalizedItems.push({
        ...systemPlaceholderItem,
        rawTitle: (item.rawTitle ?? item.title ?? systemPlaceholderItem.rawTitle ?? systemPlaceholderItem.title).trim() || systemPlaceholderItem.title,
      });
      continue;
    }

    const defaultTitle = formatColName(normalizedValue);
    seenIds.add(customId);
    normalizedItems.push({
      id: customId,
      source: "placeholder",
      title: defaultTitle,
      rawTitle: (item.rawTitle ?? item.title ?? defaultTitle).trim() || defaultTitle,
      value: normalizedValue,
      valueEditable: true,
      titleEditable: true,
      removable: true,
    });
  }

  return normalizedItems;
}

function buildTaxExpenseNationFallbackRow(
  nationId: number,
  nationMeta: TaxExpenseNationMeta | null | undefined,
  columnCount: number,
): JSONValue[] {
  const cells = Array.from({ length: columnCount }, () => null as JSONValue);
  cells[NATION_QUERY_INDEX.nationId] = nationId;
  cells[NATION_QUERY_INDEX.nationMarkup] = nationMeta?.nationMarkup ?? `[Nation #${nationId}](${buildNationUrl(nationId)})`;
  cells[NATION_QUERY_INDEX.allianceMarkup] = nationMeta?.allianceMarkup ?? "";
  cells[NATION_QUERY_INDEX.cities] = nationMeta?.cities ?? null;
  cells[NATION_QUERY_INDEX.freeProjectSlots] = nationMeta?.freeProjectSlots ?? null;
  cells[NATION_QUERY_INDEX.projectSlots] = nationMeta?.projectSlots ?? null;
  cells[NATION_QUERY_INDEX.builtProjects] = nationMeta?.builtProjects ?? null;
  cells[NATION_QUERY_INDEX.avgInfra] = nationMeta?.avgInfra ?? null;
  cells[NATION_QUERY_INDEX.avgLand] = nationMeta?.avgLand ?? null;
  cells[NATION_QUERY_INDEX.color] = nationMeta?.color ?? "-";
  cells[NATION_QUERY_INDEX.score] = nationMeta?.score ?? null;
  return cells;
}

const COLOR_RENDERER = getRenderer("color") ?? {
  display: (value: unknown) => String(value ?? "-"),
};


const INLINE_DIALOG_BUTTON_CLASS_NAME = "h-5 max-w-full rounded-sm px-1.5 text-[11px] font-medium whitespace-nowrap";
const TAX_EXPENSE_RESOURCE_COPY_KEYS = TAX_EXPENSE_RESOURCE_TYPES.map((resource) => resource.toLowerCase());
const TAX_EXPENSE_TRANSACTION_NOTE_RENDERER_KEY = "tax-expense-transaction-note";
const TAX_EXPENSE_TRANSACTION_RESOURCES_RENDERER_KEY = "tax-expense-transaction-resources";
const TAX_EXPENSE_NATION_RENDERER_KEY = "tax-expense-nation";
const TAX_EXPENSE_CITY_RENDERER_KEY = "tax-expense-cities";
const TAX_EXPENSE_PROJECTS_RENDERER_KEY = "tax-expense-projects";
const TAX_EXPENSE_INFRA_RENDERER_KEY = "tax-expense-infra";
const TAX_EXPENSE_LAND_RENDERER_KEY = "tax-expense-land";
const TAX_EXPENSE_COLOR_RENDERER_KEY = "tax-expense-color";

const NATION_CITY_TABLE_COLUMNS: readonly TableUrlColumnInput[] = [
  [placeholder("DBCity", "getmarkdownurl"), "City"],
  [placeholder("DBCity", "getinfra"), "Infra"],
  [placeholder("DBCity", "getland"), "Land"],
  [placeholder("DBCity", "getagedays"), "Age"],
  [placeholder("DBCity", "getnumbuildings"), "Buildings"],
  [placeholder("DBCity", "getmmr"), "MMR"],
  [placeholder("DBCity", "tojson"), "Build JSON"],
];

function formatMetricNumber(value: number | null | undefined, maximumFractionDigits = 0): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "-";
  }

  return value.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  });
}

function formatCellInspectText(value: JSONValue): string {
  if (value === null || value === undefined) {
    return "";
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function createMoneyValueCell(value: JSONValue) {
  const numericValue = typeof value === "number" ? value : NaN;
  return createTableCellModel({
    view: Number.isFinite(numericValue)
      ? { kind: "money", text: formatMonetaryAmount(numericValue), value: numericValue }
      : { kind: "empty" },
    sortValue: Number.isFinite(numericValue) ? numericValue : null,
    exportText: Number.isFinite(numericValue) ? String(numericValue) : "",
    inspectText: Number.isFinite(numericValue) ? String(numericValue) : "",
    copyText: Number.isFinite(numericValue) ? String(numericValue) : "",
  });
}

function getRowNumberValue(row: JSONValue[] | undefined, index: number): number | null {
  const value = row?.[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatProjectProgress(meta: Pick<TaxExpenseNationMeta, "builtProjects" | "projectSlots">): string | null {
  if (meta.builtProjects === null || meta.projectSlots === null) {
    return null;
  }

  return `${meta.builtProjects}/${meta.projectSlots}`;
}

function buildNationUrl(nationId: number): string {
  return `https://politicsandwar.com/nation/id=${nationId}`;
}

function extractMarkupLabel(markup: string | null | undefined, fallback: string): string {
  const trimmed = markup?.trim();
  if (!trimmed) {
    return fallback;
  }

  const exactMarkdownLink = trimmed.match(/^\[([^\]]+)\]\([^)]+\)$/);
  if (exactMarkdownLink?.[1]) {
    return exactMarkdownLink[1].trim();
  }

  const stripped = trimmed
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim();
  return stripped || fallback;
}

function resolveCustomizationItemTitle(item: TableColumnCustomizationItem, fallback: string): string {
  const title = (item.rawTitle ?? item.title).trim();
  return title || fallback;
}

function TransactionResourceList({ resources }: { resources: readonly number[] }) {
  return <ResourceMapText value={resources as unknown as JSONValue} className="text-[11px]" resourceKeys={TAX_EXPENSE_RESOURCE_COPY_KEYS} />;
}

function TaxExpenseBreakdownSection({
  incomeValue,
  expenseValue,
  netValue,
  income,
  expense,
  resourcePrices,
  resetKey,
  breakdownContainerClassName,
}: {
  incomeValue: number;
  expenseValue: number;
  netValue: number;
  income: readonly number[];
  expense: readonly number[];
  resourcePrices?: TaxExpenseResourcePriceMap;
  resetKey: string | number;
  breakdownContainerClassName?: string;
}) {
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const handleToggleBreakdown = useCallback(() => {
    setBreakdownOpen((current) => !current);
  }, []);

  useEffect(() => {
    setBreakdownOpen(false);
  }, [resetKey]);

  return (
    <>
      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
        <span>Income <strong className="text-emerald-700 dark:text-emerald-300">{formatMonetaryAmount(incomeValue)}</strong></span>
        <span>Expense <strong className="text-rose-700 dark:text-rose-300">{formatMonetaryAmount(expenseValue)}</strong></span>
        <span>Net <strong className={netValue < 0 ? "text-rose-700 dark:text-rose-300" : netValue > 0 ? "text-emerald-700 dark:text-emerald-300" : undefined}>{formatMonetaryAmount(netValue)}</strong></span>
        <Button variant="ghost" size="sm" aria-expanded={breakdownOpen} onClick={handleToggleBreakdown}>
          {breakdownOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} Resource totals
        </Button>
      </div>

      {breakdownOpen ? (
        <div className={cn("border-t border-border/50 px-3 py-2", breakdownContainerClassName)}>
          <TaxExpenseResourceComparison income={income} expense={expense} prices={resourcePrices} />
        </div>
      ) : null}
    </>
  );
}

function CityCostButton({ nationId, cities, children, className }: {
  nationId: number;
  cities: number | null | undefined;
  children: ReactNode;
  className?: string;
}) {
  if (!Number.isSafeInteger(nationId) || nationId <= 0 || typeof cities !== "number" || cities <= 0) {
    return <span className={cn("text-muted-foreground", className)}>-</span>;
  }
  return <GrowthCostsButton nationId={nationId} knownCityCount={cities} className={cn(INLINE_DIALOG_BUTTON_CLASS_NAME, "overflow-hidden", className)}>
    <span className="block overflow-hidden text-ellipsis whitespace-nowrap" title={String(children)}>{children}</span>
  </GrowthCostsButton>;
}

function NationCityTableButton({
  nationId,
  title,
  children,
  className,
}: {
  nationId: number;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  if (nationId <= 0) {
    return <span className={cn("text-muted-foreground", className)}>-</span>;
  }

  return (
    <PlaceholderTableDialogButton
      title={title}
      typeName="DBCity"
      selection={`nation:${nationId}`}
      columns={NATION_CITY_TABLE_COLUMNS}
      sort={{ idx: 1, dir: "desc" }}
      variant="outline"
      size="sm"
      className={cn(INLINE_DIALOG_BUTTON_CLASS_NAME, "overflow-hidden", className)}
    >
      <span className="block overflow-hidden text-ellipsis whitespace-nowrap" title={String(children)}>{children}</span>
    </PlaceholderTableDialogButton>
  );
}

function ProjectsButton({ nationId, children, className }: { nationId: number; children: ReactNode; className?: string }) {
  if (!Number.isSafeInteger(nationId) || nationId <= 0) return <span className={cn("text-muted-foreground", className)}>-</span>;
  return <GrowthCostsButton nationId={nationId} startKind="project" className={cn(INLINE_DIALOG_BUTTON_CLASS_NAME, "overflow-hidden", className)}>
    <span className="block overflow-hidden text-ellipsis whitespace-nowrap" title={String(children)}>{children}</span>
  </GrowthCostsButton>;
}

function NationButtonCell({
  inspectionState,
  nationMarkup,
  onOpenNation,
}: {
  inspectionState: NationInspectionState;
  nationMarkup: string;
  onOpenNation: (next: NationInspectionState) => void;
}) {
  const nationId = inspectionState.nationId;
  const label = useMemo(
    () => extractMarkupLabel(nationMarkup, `Nation #${nationId}`),
    [nationId, nationMarkup],
  );
  const handleClick = useCallback(() => {
    onOpenNation(inspectionState);
  }, [inspectionState, onOpenNation]);

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-6 max-w-full justify-start overflow-hidden px-2 text-left text-xs font-semibold whitespace-nowrap"
      onClick={handleClick}
      disabled={nationId <= 0}
      title={label}
    >
      <span className="block overflow-hidden text-ellipsis whitespace-nowrap">{label}</span>
    </Button>
  );
}

function TaxExpenseNationDialog({
  inspection,
  onClose,
  resourcePrices,
  catalog,
}: {
  catalog: CurrentTaxCatalog;
  inspection: NationInspectionState | null;
  onClose: () => void;
  resourcePrices?: TaxExpenseResourcePriceMap;
}) {
  const open = inspection !== null;
  const detailQuery = useQuery({
    ...bulkQueryOptions(
      TAX_EXPENSE_NATION.endpoint,
      buildSummaryNationArgs(inspection?.datasetId ?? 0, inspection?.taxId ?? 0, inspection?.nationId ?? 0),
    ),
    enabled: Boolean(open && inspection && inspection.nationId > 0),
  });
  const detail = detailQuery.data?.data;
  const transactionTableData = useMemo<JSONValue[][]>(() => {
    if (!detail) {
      return [];
    }

    return detail.transactions.map(transaction => [
      transaction.txDatetime,
      transaction.note,
      transaction.resources,
      totalMarketValue(transaction.resources, resourcePrices),
    ] as JSONValue[]);
  }, [detail, resourcePrices]);
  const transactionColumns = useMemo<ConfigColumns[]>(() => [
    {
      title: "Time",
      index: 0,
      sortable: true,
      editable: false,
      draggable: false,
      width: 112,
      cell: (value) => {
        const timestamp = Number(value ?? 0);
        return createTableCellModel({
          view: { kind: "date", text: formatTaxExpenseTimestamp(timestamp), value: Number.isFinite(timestamp) ? timestamp : null },
          sortValue: Number.isFinite(timestamp) ? timestamp : null,
          exportText: String(value ?? ""),
          inspectText: String(value ?? ""),
          copyText: String(value ?? ""),
        });
      },
    },
    {
      title: "Value",
      index: 3,
      sortable: true,
      editable: false,
      draggable: false,
      width: 106,
      cell: createMoneyValueCell,
      cellClassName: "font-mono",
    },
    {
      title: "Note",
      index: 1,
      sortable: false,
      editable: false,
      draggable: false,
      width: 146,
      cell: (value) => createTableCellModel({
        view: value == null
          ? { kind: "empty" }
          : {
              kind: "custom",
              rendererKey: TAX_EXPENSE_TRANSACTION_NOTE_RENDERER_KEY,
              props: { note: value },
            },
        exportText: formatCellInspectText(value),
        inspectText: formatCellInspectText(value),
        copyText: formatCellInspectText(value),
      }),
      customCellRenderers: {
        [TAX_EXPENSE_TRANSACTION_NOTE_RENDERER_KEY]: ({ note }) => <TransactionNoteBadges note={note as string | readonly number[] | Uint8Array | null | undefined} maxVisibleBadges={3} />,
      },
    },
    {
      title: "Resources",
      index: 2,
      sortable: false,
      editable: false,
      draggable: false,
      width: 280,
      cell: (value) => createTableCellModel({
        view: Array.isArray(value)
          ? {
              kind: "custom",
              rendererKey: TAX_EXPENSE_TRANSACTION_RESOURCES_RENDERER_KEY,
              props: { resources: value },
            }
          : { kind: "empty" },
        exportText: formatCellInspectText(value),
        inspectText: formatCellInspectText(value),
        copyText: formatCellInspectText(value),
      }),
      customCellRenderers: {
        [TAX_EXPENSE_TRANSACTION_RESOURCES_RENDERER_KEY]: ({ resources }) => Array.isArray(resources)
          ? <TransactionResourceList resources={resources as number[]} />
          : "-",
      },
    },
  ], []);
  const nationTitle = inspection
    ? extractMarkupLabel(inspection.nationMeta?.nationMarkup, `Nation #${inspection.nationId}`)
    : "Nation";
  const sectionTitle = inspection ? formatBracketTitle(inspection.taxId, inspection.bracket) : "";
  const currentMemberQuery = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, {
      type: "DBNation",
      selection_str: inspection ? String(inspection.nationId) : "",
      columns: [placeholder("DBNation", "getid"), ...CURRENT_MEMBER_COLUMNS],
    }),
    enabled: Boolean(inspection),
  });
  const { refetch: refetchCurrentMember } = currentMemberQuery;
  const retryCurrentMember = useCallback(() => void refetchCurrentMember(), [refetchCurrentMember]);
  const currentMember = useMemo(() => {
    if (!inspection) return null;
    const row = currentMemberQuery.data?.data?.cells?.[1] as JSONValue[] | undefined;
    return Number(row?.[0]) === inspection.nationId
      ? parseCurrentMember(inspection.nationId, nationTitle, row, 1) : null;
  }, [inspection, currentMemberQuery.data?.data, nationTitle]);
  const currentMembers = useMemo(() => [currentMember], [currentMember]);
  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      onClose();
    }
  }, [onClose]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {inspection ? (
        <DialogContent className="max-w-6xl gap-3 sm:max-h-[85vh]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-left text-lg font-semibold tracking-tight">{nationTitle}</DialogTitle>
            {sectionTitle && sectionTitle !== "Total" ? (
              <div className="text-left text-xs text-muted-foreground">Report: {sectionTitle}</div>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-muted-foreground">Current bracket</span>
              <span className="font-medium tabular-nums">{currentBracketLabel(currentMember, catalog.byId)}</span>
              <TaxBracketAssignmentButton members={currentMembers} catalog={catalog} compact disabled={!currentMember || currentMemberQuery.isFetching || Boolean(currentMemberQuery.error)} />
              <TaxPolicyMemberButton mode="credit" members={currentMembers} catalog={catalog} disabled={!currentMember || currentMemberQuery.isFetching || Boolean(currentMemberQuery.error)} />
              {currentMemberQuery.error && (
                <Button variant="outline" size="sm" className="h-7" onClick={retryCurrentMember}>Retry current bracket</Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <CityCostButton nationId={inspection.nationId} cities={inspection.nationMeta?.cities}>
                cities:{formatMetricNumber(inspection.nationMeta?.cities)}
              </CityCostButton>
              {inspection.nationMeta ? (
                <ProjectsButton nationId={inspection.nationId}>
                  project:{formatProjectProgress(inspection.nationMeta) ?? "-"}
                </ProjectsButton>
              ) : null}
              <NationCityTableButton nationId={inspection.nationId} title="Nation Cities">
                infra:{formatMetricNumber(inspection.nationMeta?.avgInfra, 1)}
              </NationCityTableButton>
              <NationCityTableButton nationId={inspection.nationId} title="Nation Cities">
                land:{formatMetricNumber(inspection.nationMeta?.avgLand, 1)}
              </NationCityTableButton>
              {inspection.nationMeta?.score !== null && inspection.nationMeta?.score !== undefined ? <Badge variant="outline">Score {inspection.nationMeta.score.toLocaleString()}</Badge> : null}
              {inspection.nationMeta?.color ? (
                <div className="inline-flex items-center gap-1 rounded-sm border border-border/70 bg-muted/15 px-1.5 py-0 text-[11px] leading-5 text-foreground/85">
                  <span className="shrink-0">{COLOR_RENDERER.display(inspection.nationMeta.color)}</span>
                  <span>{inspection.nationMeta.color}</span>
                </div>
              ) : null}
              {typeof detail?.depositCount === "number" ? <Badge variant="outline">{formatCountLabel(detail.depositCount, "tax record")}</Badge> : null}
              {typeof detail?.transactionCount === "number" ? <Badge variant="outline">{formatCountLabel(detail.transactionCount, "transfer")}</Badge> : null}
            </div>
          </DialogHeader>

          {detailQuery.isLoading ? (
            <div className="py-8">
              <Loading variant="ripple" />
            </div>
          ) : detailQuery.error || !detail ? (
            <div className="border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              Failed to load nation detail.
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto pr-1">
              <section className="space-y-2 border border-border/60 bg-background/35 px-3 py-3">
                <TaxExpenseBreakdownSection
                  incomeValue={detail.incomeValue}
                  expenseValue={detail.expenseValue}
                  netValue={detail.netValue}
                  income={detail.income}
                  expense={detail.expense}
                  resourcePrices={resourcePrices}
                  resetKey={`${inspection.taxId}:${inspection.nationId}`}
                  breakdownContainerClassName="px-0 pb-0"
                />
              </section>

              <section className="border border-border/60 bg-background/35 px-3 py-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold tracking-tight text-foreground">Transfers</h3>
                </div>
                {transactionTableData.length === 0 ? (
                  <div className="text-sm text-muted-foreground">No matching transfers in this period.</div>
                ) : (
                  <InMemoryDataTable
                    columnsInfo={transactionColumns}
                    data={transactionTableData}
                    showExports={false}
                    showIndexColumn={false}
                  />
                )}
              </section>
            </div>
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function NationTable({
  datasetId,
  section,
  inspection,
  onInspectNation,
  customizationState,
  onCustomizationChange,
  catalog,
  selectedIds,
  onSelectedIdsChange,
  narrow,
}: {
  catalog: CurrentTaxCatalog;
  datasetId: number;
  section: SummarySection;
  inspection: NationInspectionState | null;
  onInspectNation: (next: NationInspectionState) => void;
  customizationState: TaxExpenseNationTableCustomizationState;
  onCustomizationChange: (next: TaxExpenseNationTableCustomizationState) => void;
  selectedIds: Set<number>;
  onSelectedIdsChange: (next: Set<number>) => void;
  narrow: boolean;
}) {
  const rowsQuery = useQuery({
    ...bulkQueryOptions(TAX_EXPENSE_BRACKET_ROWS.endpoint, buildSummaryBracketArgs(datasetId, section.taxId)),
    enabled: section.nationCount > 0,
  });

  const rows = useMemo(
    () => (rowsQuery.data?.data?.rows ?? []) as TaxExpenseBracketRowLike[],
    [rowsQuery.data?.data?.rows],
  );
  const nationSelection = useMemo(() => buildEntitySelection(rows.map((row) => row.nationId)), [rows]);
  const hasIncomeExpenseColumns = useMemo(
    () => rows.some((row) => typeof row.incomeValue === "number" || typeof row.expenseValue === "number"),
    [rows],
  );
  const systemCustomizationItems = useMemo(
    () => createTaxExpenseNationDefaultItems({
      includeIncomeExpenseColumns: hasIncomeExpenseColumns,
    }),
    [hasIncomeExpenseColumns],
  );
  const effectiveCustomizationItems = useMemo(() => {
    if (customizationState.items) return customizationState.items;
    if (!narrow) return systemCustomizationItems;
    // The primary financial result belongs adjacent to the nation on narrow
    // default views. Explicitly customized order always takes precedence.
    const identityId = toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[1]);
    return [
      ...systemCustomizationItems.filter(item => item.id === identityId),
      ...systemCustomizationItems.filter(item => item.id === TAX_EXPENSE_NATION_NET_COLUMN_ID),
      ...systemCustomizationItems.filter(item => item.id !== TAX_EXPENSE_NATION_NET_COLUMN_ID && item.id !== identityId),
    ];
  }, [customizationState.items, systemCustomizationItems, narrow]);
  const customPlaceholderItems = useMemo(
    () => effectiveCustomizationItems.filter((item) => (
      item.source === "placeholder"
      && typeof item.value === "string"
      && !TAX_EXPENSE_NATION_VISIBLE_PLACEHOLDER_ID_SET.has(item.id)
    )),
    [effectiveCustomizationItems],
  );
  const extraPlaceholderColumns = useMemo(() => {
    const seen = new Set<string>();
    const nextColumns: string[] = [];
    for (const item of customPlaceholderItems) {
      const normalizedValue = normalizePlaceholderColumnExpression(item.value ?? "");
      if (!normalizedValue || seen.has(normalizedValue) || TAX_EXPENSE_NATION_SUPPORT_PLACEHOLDER_SET.has(normalizedValue)) {
        continue;
      }

      seen.add(normalizedValue);
      nextColumns.push(normalizedValue);
    }

    return nextColumns;
  }, [customPlaceholderItems]);
  const nationQueryColumns = useMemo(
    () => [...TAX_EXPENSE_NATION_TABLE_COLUMNS, ...CURRENT_MEMBER_COLUMNS, ...extraPlaceholderColumns],
    [extraPlaceholderColumns],
  );
  const nationInfoQuery = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, {
      type: "DBNation",
      selection_str: nationSelection,
      columns: nationQueryColumns,
    }),
    enabled: rows.length > 0,
  });
  const { refetch: refetchNationInfo } = nationInfoQuery;
  const retryNationInfo = useCallback(() => void refetchNationInfo(), [refetchNationInfo]);
  const nationInfoTable = nationInfoQuery.data?.data as WebTable | null | undefined;
  const nationLookup = useMemo(
    () => parseTaxExpenseNationTable(nationInfoTable),
    [nationInfoTable],
  );
  const nationTableRowsById = useMemo(() => {
    const lookup = new Map<number, JSONValue[]>();
    const tableRows = nationInfoTable?.cells?.slice(1) ?? [];
    for (const row of tableRows) {
      const nationId = getRowNumberValue(row as JSONValue[], NATION_QUERY_INDEX.nationId);
      if (nationId === null) {
        continue;
      }

      lookup.set(nationId, row as JSONValue[]);
    }

    return lookup;
  }, [nationInfoTable?.cells]);
  const currentMembersById = useMemo(() => new Map(rows.map(row => [
    row.nationId,
    parseCurrentMember(
      row.nationId,
      extractMarkupLabel(nationLookup[row.nationId]?.nationMarkup, `Nation #${row.nationId}`),
      nationTableRowsById.get(row.nationId),
      TAX_EXPENSE_NATION_TABLE_COLUMNS.length,
    ),
  ])), [rows, nationLookup, nationTableRowsById]);
  const rendererTypeByPlaceholderValue = useMemo(() => {
    const nextRenderers = new Map<string, RendererType>();
    const rendererTypes = nationInfoTable?.renderers ?? [];
    nationQueryColumns.forEach((column, index) => {
      const rendererType = rendererTypes[index];
      if (rendererType && isRendererType(rendererType)) {
        nextRenderers.set(column, rendererType);
      }
    });
    return nextRenderers;
  }, [nationInfoTable?.renderers, nationQueryColumns]);
  const [reviewSelection, setReviewSelection] = useState(false);
  const toggleSelectionReview = useCallback(() => setReviewSelection(current => !current), []);
  const selectedNationIds = useMemo(
    () => Array.from(selectedIds).sort((left, right) => left - right),
    [selectedIds],
  );
  const selectedNationSelection = useMemo(
    () => buildEntitySelection(selectedNationIds),
    [selectedNationIds],
  );
  const selectedCurrentMembers = useMemo(
    () => selectedNationIds.map(id => currentMembersById.get(id) ?? null),
    [selectedNationIds, currentMembersById],
  );
  const currentTaxIdIndex = nationQueryColumns.length;
  const incomeValueIndex = currentTaxIdIndex + 1;
  const expenseValueIndex = incomeValueIndex + 1;
  const netValueIndex = expenseValueIndex + 1;
  const tableData = useMemo<JSONValue[][]>(() => rows.map((row) => {
    const meta = nationLookup[row.nationId] ?? null;
    const queryRow = nationTableRowsById.get(row.nationId)
      ?? buildTaxExpenseNationFallbackRow(row.nationId, meta, nationQueryColumns.length);
    return [
      ...queryRow,
      currentBracketLabel(currentMembersById.get(row.nationId) ?? null, catalog.byId),
      row.incomeValue ?? null,
      row.expenseValue ?? null,
      row.netValue,
    ] as JSONValue[];
  }), [nationLookup, nationQueryColumns.length, nationTableRowsById, rows, currentMembersById, catalog.byId]);

  useEffect(() => {
    if (!rowsQuery.data?.data) return;
    const availableNationIds = new Set(rows.map(row => row.nationId));
    const next = new Set(Array.from(selectedIds).filter(id => availableNationIds.has(id)));
    if (next.size !== selectedIds.size) onSelectedIdsChange(next);
  }, [rows, rowsQuery.data?.data, selectedIds, onSelectedIdsChange]);

  const getNationRowId = useCallback((row: JSONValue[]) => {
    return getRowNumberValue(row, NATION_QUERY_INDEX.nationId);
  }, []);

  const rowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds,
    onSelectedIdsChange: (nextSelectedIds: Set<TableRowSelectionId>) => {
      onSelectedIdsChange(new Set(Array.from(nextSelectedIds).filter((nationId): nationId is number => typeof nationId === "number")));
    },
    getLabel: (nationId) => typeof nationId === "number" && selectedIds.has(nationId) ? `Deselect nation ${nationId}` : `Select nation ${nationId}`,
    copySelection: {
      label: "Copy selected nations",
      serialize: (nextSelectedIds) => buildEntitySelection(
        Array.from(nextSelectedIds)
          .filter((nationId): nationId is number => typeof nationId === "number")
          .sort((left, right) => left - right),
      ),
    },
    showRowNumber: false,
    debugTagPrefix: "tax-expense-nation-select",
  }), [selectedIds, onSelectedIdsChange]);
  const displayedRows = useMemo(() => reviewSelection ? tableData.filter(row => selectedIds.has(Number(row[NATION_QUERY_INDEX.nationId]))) : tableData, [reviewSelection, selectedIds, tableData]);
  const inspectedNationId = inspection && inspection.taxId === section.taxId
    ? inspection.nationId
    : null;
  const highlightedRowClassName = useCallback((row: JSONValue[]) => {
    const nationId = getRowNumberValue(row, NATION_QUERY_INDEX.nationId);
    if (nationId === null || inspectedNationId === null || nationId !== inspectedNationId) {
      return undefined;
    }

    return "bg-blue-100/90 dark:bg-blue-800/30";
  }, [inspectedNationId]);
  const handleApplyCustomization = useCallback((nextItems: TableColumnCustomizationItem[]) => {
    onCustomizationChange({
      items: normalizeTaxExpenseNationCustomizationItems(nextItems, systemCustomizationItems),
    });
  }, [onCustomizationChange, systemCustomizationItems]);
  const columnCustomization = useMemo<TableColumnCustomization>(() => ({
    items: effectiveCustomizationItems,
    composer: {
      placeholderType: "DBNation",
    },
    onApply: handleApplyCustomization,
  }), [effectiveCustomizationItems, handleApplyCustomization]);
  const columns = useMemo<ConfigColumns[]>(() => {
    const availableColumnsById = new Map<string, ConfigColumns>();

    availableColumnsById.set(toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[1]), {
      title: "Nation",
      key: TAX_EXPENSE_NATION_TABLE_COLUMNS[1],
      columnId: toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[1]),
      source: "placeholder",
      index: NATION_QUERY_INDEX.nationMarkup,
      sortable: true,
      editable: false,
      draggable: false,
      width: 148,
      narrowWidth: 116,
      pinIdentity: true,
      cell: (value, context) => {
        const nationId = getRowNumberValue(context.row, NATION_QUERY_INDEX.nationId) ?? 0;
        const label = extractMarkupLabel(typeof value === "string" ? value : null, `Nation #${nationId}`);
        return createTableCellModel({
          sortValue: label,
          filterText: `${label} ${nationId} ${buildNationUrl(nationId)}`,
          view: nationId > 0
            ? {
                kind: "custom",
                rendererKey: TAX_EXPENSE_NATION_RENDERER_KEY,
                props: {
                  nationId,
                  nationMarkup: typeof value === "string" ? value : "",
                },
              }
            : { kind: "empty" },
          exportText: formatCellInspectText(value),
          inspectText: formatCellInspectText(value),
          copyText: formatCellInspectText(value),
        });
      },
      customCellRenderers: {
        [TAX_EXPENSE_NATION_RENDERER_KEY]: ({ nationId, nationMarkup }) => {
          const resolvedNationId = typeof nationId === "number" ? nationId : 0;
          return (
            <NationButtonCell
              inspectionState={{
                datasetId,
                taxId: section.taxId,
                bracket: section.bracket,
                nationId: resolvedNationId,
                nationMeta: nationLookup[resolvedNationId] ?? null,
              }}
              nationMarkup={typeof nationMarkup === "string" ? nationMarkup : ""}
              onOpenNation={onInspectNation}
            />
          );
        },
      },
    });

    availableColumnsById.set(toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[3]), {
      title: "Cities",
      key: TAX_EXPENSE_NATION_TABLE_COLUMNS[3],
      columnId: toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[3]),
      source: "placeholder",
      index: NATION_QUERY_INDEX.cities,
      sortable: true,
      editable: false,
      draggable: false,
      width: 84,
      cell: (value, context) => {
        const nationId = getRowNumberValue(context.row, NATION_QUERY_INDEX.nationId) ?? 0;
        const cities = typeof value === "number" ? value : getRowNumberValue(context.row, NATION_QUERY_INDEX.cities);
        return createTableCellModel({
          view: nationId > 0
            ? {
                kind: "custom",
                rendererKey: TAX_EXPENSE_CITY_RENDERER_KEY,
                props: {
                  nationId,
                  cities,
                },
              }
            : { kind: "empty" },
          sortValue: typeof cities === "number" ? cities : null,
          exportText: typeof cities === "number" ? String(cities) : "",
          inspectText: typeof cities === "number" ? String(cities) : "",
          copyText: typeof cities === "number" ? String(cities) : "",
        });
      },
      customCellRenderers: {
        [TAX_EXPENSE_CITY_RENDERER_KEY]: ({ cities, nationId }) => <CityCostButton nationId={typeof nationId === "number" ? nationId : 0} cities={typeof cities === "number" ? cities : null} className="w-full justify-start">{formatMetricNumber(typeof cities === "number" ? cities : null)}</CityCostButton>,
      },
    });

    availableColumnsById.set(toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[6]), {
      title: "Projects",
      key: TAX_EXPENSE_NATION_TABLE_COLUMNS[6],
      columnId: toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[6]),
      source: "placeholder",
      index: NATION_QUERY_INDEX.builtProjects,
      sortable: true,
      editable: false,
      draggable: false,
      width: 96,
      cell: (_value, context) => {
        const nationId = getRowNumberValue(context.row, NATION_QUERY_INDEX.nationId);
        const builtProjects = getRowNumberValue(context.row, NATION_QUERY_INDEX.builtProjects);
        const projectSlots = getRowNumberValue(context.row, NATION_QUERY_INDEX.projectSlots);
        const progress = formatProjectProgress({ builtProjects, projectSlots });
        return createTableCellModel({
          view: nationId !== null
            ? {
                kind: "custom",
                rendererKey: TAX_EXPENSE_PROJECTS_RENDERER_KEY,
                props: {
                  nationId,
                  builtProjects,
                  projectSlots,
                },
              }
            : { kind: "empty" },
          sortValue: typeof builtProjects === "number" ? builtProjects : null,
          exportText: progress ?? "",
          inspectText: progress ?? "",
          copyText: progress ?? "",
        });
      },
      customCellRenderers: {
        [TAX_EXPENSE_PROJECTS_RENDERER_KEY]: ({ nationId, builtProjects, projectSlots }) => {
          if (typeof nationId !== "number") {
            return "-";
          }

          return (
            <ProjectsButton nationId={nationId} className="w-full justify-start">
              {formatProjectProgress({
                builtProjects: typeof builtProjects === "number" ? builtProjects : null,
                projectSlots: typeof projectSlots === "number" ? projectSlots : null,
              }) ?? "-"}
            </ProjectsButton>
          );
        },
      },
    });

    availableColumnsById.set(toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[7]), {
      title: "Infra",
      key: TAX_EXPENSE_NATION_TABLE_COLUMNS[7],
      columnId: toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[7]),
      source: "placeholder",
      index: NATION_QUERY_INDEX.avgInfra,
      sortable: true,
      editable: false,
      draggable: false,
      width: 96,
      cell: (value, context) => {
        const nationId = getRowNumberValue(context.row, NATION_QUERY_INDEX.nationId) ?? 0;
        const avgInfra = typeof value === "number" ? value : getRowNumberValue(context.row, NATION_QUERY_INDEX.avgInfra);
        return createTableCellModel({
          view: nationId > 0
            ? {
                kind: "custom",
                rendererKey: TAX_EXPENSE_INFRA_RENDERER_KEY,
                props: {
                  nationId,
                  avgInfra,
                },
              }
            : { kind: "empty" },
          sortValue: typeof avgInfra === "number" ? avgInfra : null,
          exportText: typeof avgInfra === "number" ? String(avgInfra) : "",
          inspectText: typeof avgInfra === "number" ? String(avgInfra) : "",
          copyText: typeof avgInfra === "number" ? String(avgInfra) : "",
        });
      },
      customCellRenderers: {
        [TAX_EXPENSE_INFRA_RENDERER_KEY]: ({ nationId, avgInfra }) => (
          <NationCityTableButton nationId={typeof nationId === "number" ? nationId : 0} title="Nation Cities" className="w-full justify-start">
            {formatMetricNumber(typeof avgInfra === "number" ? avgInfra : null, 1)}
          </NationCityTableButton>
        ),
      },
    });

    availableColumnsById.set(toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[8]), {
      title: "Land",
      key: TAX_EXPENSE_NATION_TABLE_COLUMNS[8],
      columnId: toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[8]),
      source: "placeholder",
      index: NATION_QUERY_INDEX.avgLand,
      sortable: true,
      editable: false,
      draggable: false,
      width: 96,
      cell: (value, context) => {
        const nationId = getRowNumberValue(context.row, NATION_QUERY_INDEX.nationId) ?? 0;
        const avgLand = typeof value === "number" ? value : getRowNumberValue(context.row, NATION_QUERY_INDEX.avgLand);
        return createTableCellModel({
          view: nationId > 0
            ? {
                kind: "custom",
                rendererKey: TAX_EXPENSE_LAND_RENDERER_KEY,
                props: {
                  nationId,
                  avgLand,
                },
              }
            : { kind: "empty" },
          sortValue: typeof avgLand === "number" ? avgLand : null,
          exportText: typeof avgLand === "number" ? String(avgLand) : "",
          inspectText: typeof avgLand === "number" ? String(avgLand) : "",
          copyText: typeof avgLand === "number" ? String(avgLand) : "",
        });
      },
      customCellRenderers: {
        [TAX_EXPENSE_LAND_RENDERER_KEY]: ({ nationId, avgLand }) => (
          <NationCityTableButton nationId={typeof nationId === "number" ? nationId : 0} title="Nation Cities" className="w-full justify-start">
            {formatMetricNumber(typeof avgLand === "number" ? avgLand : null, 1)}
          </NationCityTableButton>
        ),
      },
    });

    availableColumnsById.set(toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[9]), {
      title: "Color",
      key: TAX_EXPENSE_NATION_TABLE_COLUMNS[9],
      columnId: toPlaceholderColumnId(TAX_EXPENSE_NATION_TABLE_COLUMNS[9]),
      source: "placeholder",
      index: NATION_QUERY_INDEX.color,
      sortable: true,
      editable: false,
      draggable: false,
      width: 74,
      cell: (value) => createTableCellModel({
        view: value == null
          ? { kind: "empty" }
          : {
              kind: "custom",
              rendererKey: TAX_EXPENSE_COLOR_RENDERER_KEY,
              props: { color: value },
            },
        exportText: formatCellInspectText(value),
        inspectText: formatCellInspectText(value),
        copyText: formatCellInspectText(value),
      }),
      customCellRenderers: {
        [TAX_EXPENSE_COLOR_RENDERER_KEY]: ({ color }) => COLOR_RENDERER.display(color),
      },
    });

    availableColumnsById.set(TAX_EXPENSE_NATION_TAX_ID_COLUMN_ID, {
      title: "Current bracket",
      key: TAX_EXPENSE_NATION_TAX_ID_COLUMN_ID,
      columnId: TAX_EXPENSE_NATION_TAX_ID_COLUMN_ID,
      source: "client",
      index: currentTaxIdIndex,
      sortable: true,
      editable: false,
      draggable: false,
      width: 148,
      narrowWidth: 114,
      narrowTitle: "Bracket now",
    });

    if (hasIncomeExpenseColumns) {
      availableColumnsById.set(TAX_EXPENSE_NATION_INCOME_COLUMN_ID, {
        title: "Income",
        key: TAX_EXPENSE_NATION_INCOME_COLUMN_ID,
        columnId: TAX_EXPENSE_NATION_INCOME_COLUMN_ID,
        source: "client",
        index: incomeValueIndex,
        sortable: true,
        editable: false,
        draggable: false,
        width: 110,
        narrowWidth: 78,
        cell: createMoneyValueCell,
        cellClassName: "font-mono",
      });
      availableColumnsById.set(TAX_EXPENSE_NATION_EXPENSE_COLUMN_ID, {
        title: "Expense",
        key: TAX_EXPENSE_NATION_EXPENSE_COLUMN_ID,
        columnId: TAX_EXPENSE_NATION_EXPENSE_COLUMN_ID,
        source: "client",
        index: expenseValueIndex,
        sortable: true,
        editable: false,
        draggable: false,
        width: 110,
        narrowWidth: 78,
        cell: createMoneyValueCell,
        cellClassName: "font-mono",
      });
    }

    availableColumnsById.set(TAX_EXPENSE_NATION_NET_COLUMN_ID, {
      title: "Net",
      key: TAX_EXPENSE_NATION_NET_COLUMN_ID,
      columnId: TAX_EXPENSE_NATION_NET_COLUMN_ID,
      source: "client",
      index: netValueIndex,
      sortable: true,
      editable: false,
      draggable: false,
      width: 110,
      narrowWidth: 78,
      cell: createMoneyValueCell,
      cellClassName: "font-mono",
    });

    return effectiveCustomizationItems.map<ConfigColumns | null>((item) => {
      const existingColumn = availableColumnsById.get(item.id);
      if (existingColumn) {
        const title = resolveCustomizationItemTitle(item, existingColumn.title);
        return {
          ...existingColumn,
          title,
          narrowTitle: title === existingColumn.title ? existingColumn.narrowTitle : undefined,
        };
      }

      const normalizedValue = normalizePlaceholderColumnExpression(item.value ?? "");
      if (!normalizedValue) {
        return null;
      }

      const queryIndex = nationQueryColumns.indexOf(normalizedValue);
      if (queryIndex < 0) {
        return null;
      }

      const rendererType = rendererTypeByPlaceholderValue.get(normalizedValue);
      return {
        title: resolveCustomizationItemTitle(item, formatColName(normalizedValue)),
        key: normalizedValue,
        columnId: toPlaceholderColumnId(normalizedValue),
        source: "placeholder",
        index: queryIndex,
        ...createLegacyRendererColumnBridge({
          columnKey: toPlaceholderColumnId(normalizedValue),
          renderer: rendererType,
        }),
        sortable: true,
        editable: false,
        draggable: false,
        width: 140,
      } satisfies ConfigColumns;
    }).filter((column): column is ConfigColumns => Boolean(column));
  }, [
    currentTaxIdIndex,
    datasetId,
    effectiveCustomizationItems,
    expenseValueIndex,
    hasIncomeExpenseColumns,
    incomeValueIndex,
    nationLookup,
    nationQueryColumns,
    netValueIndex,
    onInspectNation,
    rendererTypeByPlaceholderValue,
    section.bracket,
    section.taxId,
  ]);

  if (rowsQuery.isLoading) {
    return (
      <div className="py-4">
        <Loading variant="ripple" />
      </div>
    );
  }

  if (rowsQuery.error || !rowsQuery.data?.data) {
    return <div className="text-sm text-destructive">Failed to load bracket rows.</div>;
  }

  if (rows.length === 0) {
    return <div className="text-sm text-muted-foreground">No nations matched this bracket for the current filters.</div>;
  }

  return (
    <InMemoryDataTable
      columnsInfo={columns}
      data={displayedRows}
      rowClassName={highlightedRowClassName}
      getRowId={getNationRowId}
      showIndexColumn
      indexColumnWidth={30}
      sourceSelection={{ value: nationSelection, label: "Copy source selection" }}
      rowSelection={rowSelection}
      columnCustomization={columnCustomization}
      showFilters
      searchLabel="Search members"
      selectionReview={{ active: reviewSelection, toggle: toggleSelectionReview, returnLabel: "Back to members" }}
      toolbarLeadingActions={nationInfoQuery.error ? <Button variant="outline" size="sm" onClick={retryNationInfo}>Retry member details</Button> : undefined}
      selectionActions={<>
        <TaxBracketAssignmentButton members={selectedCurrentMembers} catalog={catalog} compact disabled={nationInfoQuery.isFetching || Boolean(nationInfoQuery.error)} />
        <SelectedTaxMemberActions members={selectedCurrentMembers} catalog={catalog}
          receivers={selectedNationSelection} disabled={nationInfoQuery.isFetching || Boolean(nationInfoQuery.error)} />
      </>}
    />
  );
}

function SummaryDetail({
  datasetId, section, inspection, onInspectNation, catalog, customizationState,
  onCustomizationChange, selectedIds, onSelectedIdsChange, resourcePrices, narrow, onBack,
}: {
  datasetId: number;
  section: SummarySection;
  inspection: NationInspectionState | null;
  onInspectNation: (next: NationInspectionState) => void;
  catalog: CurrentTaxCatalog;
  customizationState: TaxExpenseNationTableCustomizationState;
  onCustomizationChange: (taxId: number, next: TaxExpenseNationTableCustomizationState) => void;
  selectedIds: Set<number>;
  onSelectedIdsChange: (taxId: number, next: Set<number>) => void;
  resourcePrices?: TaxExpenseResourcePriceMap;
  narrow: boolean;
  onBack: () => void;
}) {
  const title = catalog.byId.get(section.taxId)?.name ?? formatBracketTitle(section.taxId, section.bracket);
  const changeCustomization = useCallback((next: TaxExpenseNationTableCustomizationState) => onCustomizationChange(section.taxId, next), [onCustomizationChange, section.taxId]);
  const changeSelection = useCallback((next: Set<number>) => onSelectedIdsChange(section.taxId, next), [onSelectedIdsChange, section.taxId]);

  const current = catalog.byId.get(section.taxId);
  const alliance = current?.allianceId ?? section.bracket?.allianceId;
  return <section className={cn("min-w-0", !narrow && "border-t border-border pt-2")}>
    <div className="flex flex-wrap items-center gap-x-2 mb-1">
      {narrow && <Button size="sm" variant="ghost" className="-ml-1 shrink-0 pointer-coarse:min-h-9" onClick={onBack}>
        <ArrowLeft size={14} aria-hidden /> Brackets
      </Button>}
      <h2 tabIndex={-1} className={cn("min-w-0 break-words text-sm font-semibold", narrow && "text-base")}>{title}</h2>
      {section.taxId !== TAX_EXPENSE_TOTAL_TAX_ID && <span className="text-xs text-muted-foreground">#{section.taxId}</span>}
      {narrow && alliance && catalog.allianceIds.length > 1 && <span className="text-xs text-muted-foreground">{catalog.alliances.get(alliance)}</span>}
      {narrow && current && <span className="text-xs tabular-nums text-muted-foreground" title="Current configured rates">Money {current.money}% · Resources {current.resources}%</span>}
    </div>
    {narrow && <div className="mb-1 grid grid-cols-3 divide-x divide-border/60 rounded border border-border/60 bg-muted/20 text-xs">
      {([
        ["Net", section.netValue],
        ["Income", section.incomeValue],
        ["Expense", section.expenseValue],
      ] as const).map(([label, amount]) => <div key={label} className="min-w-0 px-2 py-1">
        <span className="block text-muted-foreground">{label}</span>
        <InspectableValue label={label + " value"} align="start" text={formatMonetaryAmount(amount)}
          inspectText={formatResourceQuantity("MONEY", amount)} copyText={String(amount)}
          subjectKey={`tax-selected:${section.taxId}:${label}`}
          className={cn("font-semibold tabular-nums", amount !== 0 && (label === "Expense" || amount < 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300"))} />
      </div>)}
    </div>}
    <Tabs defaultValue={section.nationCount > 0 ? "members" : "resources"}>
      <TabsList>
        <TabsTrigger value="members">Members ({section.nationCount})</TabsTrigger>
        <TabsTrigger value="resources">Resources</TabsTrigger>
      </TabsList>
      <TabsContent value="members" forceMount={section.nationCount > 0}>
        {section.nationCount > 0 ? <NationTable datasetId={datasetId} section={section} inspection={inspection}
          onInspectNation={onInspectNation} catalog={catalog} customizationState={customizationState}
          onCustomizationChange={changeCustomization} selectedIds={selectedIds} onSelectedIdsChange={changeSelection} narrow={narrow} />
          : <p className="text-sm text-muted-foreground">No current members matched this report.</p>}
      </TabsContent>
      <TabsContent value="resources">
        <TaxExpenseResourceComparison income={section.income} expense={section.expense} prices={resourcePrices} />
      </TabsContent>
    </Tabs>
  </section>;
}

export default function TaxExpensesPage() {
  const { session, scopePending, scopeUnavailable } = useSession();
  const queryClient = useQueryClient();
  const catalog = useCurrentTaxBrackets();
  const [searchParams, setSearchParams] = useSearchParams();
  const [inspection, setInspection] = useState<NationInspectionState | null>(null);
  const [nationTableCustomizationByTaxId, setNationTableCustomizationByTaxId] = useState<Record<number, TaxExpenseNationTableCustomizationState>>({});
  const filters = useMemo(() => parseTaxExpenseSummaryFilters(searchParams), [searchParams]);
  const filtersSignature = useMemo(() => buildSummaryFilterSignature(filters), [filters]);
  const [selectedTaxId, setSelectedTaxId] = useState<number | null>(null);
  // Retain the last selected report while returning to the same comparison:
  // member search, sort, review mode, tabs and scroll need not be reconstructed.
  const [detailOpen, setDetailOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const comparisonRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const returnButtonRef = useRef<HTMLButtonElement | null>(null);
  const navigationRef = useRef<"detail" | "comparison" | null>(null);
  useLayoutEffect(() => {
    const element = workspaceRef.current;
    if (!element) return;
    const update = () => setNarrow(element.clientWidth < 700);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [session?.guild, scopePending, scopeUnavailable]);
  useLayoutEffect(() => {
    const navigation = navigationRef.current;
    if (!navigation) return;
    navigationRef.current = null;
    if (navigation === "detail") {
      const heading = detailRef.current?.querySelector("h2");
      if (!heading) return;
      // Desktop retains the comparison above its detail. For a long
      // bracket table, bring the actual selected report into the working frame.
      const top = detailRef.current!.getBoundingClientRect().top;
      if (narrow || top > window.innerHeight - 300) {
        heading.focus({ preventScroll: true });
        if (top < 0 || top > window.innerHeight - 300) detailRef.current!.scrollIntoView({ block: "start" });
      }
    } else {
      const button = returnButtonRef.current;
      const target = button?.isConnected ? button : comparisonRef.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    }
  }, [detailOpen, selectedTaxId, narrow]);
  const [selectionByTaxId, setSelectionByTaxId] = useState<Record<number, Set<number>>>({});

  const {
    draftFilters,
    setDraftValue,
    applyFilters,
    resetFilters,
  } = useSearchParamFilterDraft<TaxExpenseSummaryFilters>({
    filters,
    syncKey: filtersSignature,
    defaultFilters: TAX_EXPENSE_SUMMARY_DEFAULT_FILTERS,
    searchParams,
    setSearchParams,
    writeFilters: writeTaxExpenseSummaryFilters,
  });

  useEffect(() => {
    setSelectedTaxId(null);
    setDetailOpen(false);
    setSelectionByTaxId({});
    setInspection(null);
    queryClient.removeQueries({ queryKey: [TAX_EXPENSE_BRACKET_ROWS.endpoint.name] });
    queryClient.removeQueries({ queryKey: [TAX_EXPENSE_NATION.endpoint.name] });
  }, [filtersSignature, session?.guild, queryClient]);

  const summaryQuery = useQuery({
    ...bulkQueryOptions(TAX_EXPENSE.endpoint, buildSummaryEndpointArgs(filters)),
    enabled: Boolean(session?.guild && !scopePending && !scopeUnavailable),
  });
  const resourcePricesQuery = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, {
      type: "ResourceType",
      selection_str: buildResourceTypeSelection(),
      columns: [...TAX_EXPENSE_RESOURCE_PRICE_COLUMNS],
    }),
    enabled: Boolean(session?.guild && !scopePending && !scopeUnavailable),
    staleTime: 300_000,
  });

  const summaryData = summaryQuery.data?.data;
  useEffect(() => {
    setSelectedTaxId(null);
    setDetailOpen(false);
    setSelectionByTaxId({});
    setInspection(null);
  }, [summaryData?.datasetId]);
  const resourcePrices = useMemo(
    () => parseTaxExpenseResourcePrices(resourcePricesQuery.data?.data as WebTable | null | undefined),
    [resourcePricesQuery.data?.data],
  );
  const sections = useMemo<SummarySection[]>(() => {
    if (!summaryData) {
      return [];
    }

    return [
      {
        taxId: TAX_EXPENSE_TOTAL_TAX_ID,
        bracket: summaryData.total.bracket,
        nationCount: summaryData.total.nationCount,
        incomeValue: summaryData.total.incomeValue,
        expenseValue: summaryData.total.expenseValue,
        netValue: summaryData.total.netValue,
        income: summaryData.total.income,
        expense: summaryData.total.expense,
      },
      ...summaryData.brackets
        .map((bracket) => ({
          taxId: bracket.taxId,
          bracket: bracket.bracket,
          nationCount: bracket.nationCount,
          incomeValue: bracket.incomeValue,
          expenseValue: bracket.expenseValue,
          netValue: bracket.netValue,
          income: bracket.income,
          expense: bracket.expense,
        }))
        .sort((left, right) => {
          const leftActivity = left.incomeValue + left.expenseValue;
          const rightActivity = right.incomeValue + right.expenseValue;
          return rightActivity - leftActivity || left.taxId - right.taxId;
        }),
    ];
  }, [summaryData]);

  const selectedSection = sections.find(section => section.taxId === selectedTaxId);
  const handleSelectTaxId = useCallback((taxId: number, button: HTMLButtonElement) => {
    returnButtonRef.current = button;
    if (detailOpen && selectedTaxId === taxId) {
      setDetailOpen(false);
      return;
    }
    navigationRef.current = "detail";
    setSelectedTaxId(taxId);
    setDetailOpen(true);
  }, [detailOpen, selectedTaxId]);
  const handleBackToComparison = useCallback(() => {
    navigationRef.current = "comparison";
    setDetailOpen(false);
  }, []);
  const handleChangeSelection = useCallback((taxId: number, next: Set<number>) => {
    setSelectionByTaxId(current => ({ ...current, [taxId]: next }));
  }, []);

  const pageHeaderConfig = useMemo<PageHeaderConfig>(() => ({
    title: (
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">Taxes</h1>
        {summaryData && <span className="text-xs text-muted-foreground">{formatCountLabel(summaryData.taxRecordCount, "tax record")}</span>}
      </div>
    ),
    actions: session?.guild ? <TaxPolicyButton /> : undefined,
    content: session?.guild ? <TaxExpenseSummaryFilter key={filtersSignature} draft={draftFilters} compactApplied={filters} fieldKey={filtersSignature}
      setDraftValue={setDraftValue} onApply={applyFilters} onReset={resetFilters} isLoading={summaryQuery.isFetching} /> : undefined,
  }), [applyFilters, draftFilters, filters, filtersSignature, resetFilters, session?.guild, setDraftValue, summaryData, summaryQuery.isFetching]);

  usePageHeader(pageHeaderConfig);

  const handleInspectNation = useCallback((next: NationInspectionState) => {
    setInspection(next);
  }, []);
  const handleCloseInspection = useCallback(() => {
    setInspection(null);
  }, []);
  const handleNationTableCustomizationChange = useCallback((taxId: number, next: TaxExpenseNationTableCustomizationState) => {
    setNationTableCustomizationByTaxId((current) => {
      if (current[taxId] === next) {
        return current;
      }

      return {
        ...current,
        [taxId]: next,
      };
    });
  }, []);
  const { refetch: refetchSummary } = summaryQuery;
  const { refetch: refetchCatalog } = catalog.query;
  const retrySummary = useCallback(() => void refetchSummary(), [refetchSummary]);
  const retryCatalog = useCallback(() => void refetchCatalog(), [refetchCatalog]);
  if (scopePending) return <Loading variant="ripple" />;
  if (scopeUnavailable) return <p className="p-3 text-sm text-destructive">Unable to verify the current server.</p>;
  if (!session?.guild) {
    return <LoginPickerPage />;
  }

  return (
    <>
      <div ref={workspaceRef} className="pb-6 px-3 sm:px-4 min-w-0 space-y-2">
        {summaryQuery.isLoading ? (
          <div className="py-5"><Loading variant="ripple" /></div>
        ) : summaryQuery.error || !summaryData ? (
          <div className="text-sm text-destructive">Failed to load taxes. <Button size="sm" variant="outline" onClick={retrySummary}>Retry</Button></div>
        ) : (
          <>
            {catalog.query.error && <div className="text-xs text-muted-foreground">Current bracket rates unavailable. <Button size="sm" variant="outline" onClick={retryCatalog}>Retry</Button></div>}
            <div ref={comparisonRef} tabIndex={-1} className={cn(narrow && detailOpen && selectedSection && "hidden")}>
              <TaxExpenseComparison sections={sections} catalog={catalog} selectedTaxId={detailOpen ? selectedTaxId : null} onSelect={handleSelectTaxId} desktop={!narrow} />
            </div>
            {selectedSection && <div ref={detailRef} className={cn(!detailOpen && "hidden")}>
              <SummaryDetail key={`${summaryData.datasetId}:${selectedSection.taxId}`}
                datasetId={Number(summaryData.datasetId)} section={selectedSection} catalog={catalog} inspection={inspection}
                onInspectNation={handleInspectNation} customizationState={nationTableCustomizationByTaxId[selectedSection.taxId] ?? { items: null }}
                onCustomizationChange={handleNationTableCustomizationChange} selectedIds={selectionByTaxId[selectedSection.taxId] ?? EMPTY_MEMBER_SELECTION}
                onSelectedIdsChange={handleChangeSelection} resourcePrices={resourcePrices} narrow={narrow} onBack={handleBackToComparison} />
            </div>}
          </>
        )}
      </div>
      <TaxExpenseNationDialog
        inspection={inspection}
        catalog={catalog}
        onClose={handleCloseInspection}
        resourcePrices={resourcePrices}
      />
    </>
  );
}
