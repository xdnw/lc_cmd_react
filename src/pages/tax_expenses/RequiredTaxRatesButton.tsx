import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import Loading from "@/components/ui/loading";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useScopeGeneration } from "@/lib/sessionScope";
import { TaxPolicyRules } from "./TaxPolicyRules";
import { useCurrentTaxBrackets, type CurrentTaxCatalog } from "./TaxBracketActions";
import { REQUIRED_TAX_RATES, TABLE } from "@/lib/endpoints";
import { placeholder } from "@/lib/placeholders";
import type { TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import { CURRENT_MEMBER_COLUMNS, parseCurrentMember } from "./currentTaxBrackets";
import { buildEntitySelection } from "./taxExpensesState";
import { TaxPolicyMemberButton } from "./TaxPolicyMemberActions";
import { requiredRateNation } from "./taxPolicy";
import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { createWebTableColumnsInfo } from "@/pages/custom_table/legacyTableAdapter";

function RequiredTaxRatesTable({ table, catalog }: { table: WebTable; catalog: CurrentTaxCatalog }) {
  const columnsInfo = useMemo(
    () => createWebTableColumnsInfo({ webTable: table, requestedColumns: new Map() }),
    [table],
  );
  const rows = useMemo(() => table.cells.slice(1) as JSONValue[][], [table]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [reviewSelection, setReviewSelection] = useState(false);
  const subjects = useMemo(() => {
    const result = new Map<number, string>();
    for (const row of rows) {
      const subject = requiredRateNation(row);
      if (subject) result.set(subject.id, subject.name);
    }
    return result;
  }, [rows]);
  const ids = useMemo(() => [...selectedIds].sort((a, b) => a - b), [selectedIds]);
  const selectedMembersQuery = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, {
      type: "DBNation", selection_str: buildEntitySelection(ids), columns: [placeholder("DBNation", "getid"), ...CURRENT_MEMBER_COLUMNS],
    }),
    enabled: ids.length > 0,
  });
  const members = useMemo(() => {
    const result = new Map<number, ReturnType<typeof parseCurrentMember>>();
    for (const row of selectedMembersQuery.data?.data?.cells?.slice(1) ?? []) {
      const id = Number(row[0]);
      const name = subjects.get(id);
      if (name) result.set(id, parseCurrentMember(id, name, row as JSONValue[], 1));
    }
    return ids.map(id => result.get(id) ?? null);
  }, [ids, selectedMembersQuery.data?.data, subjects]);
  const getRowId = useCallback((row: JSONValue[]) => requiredRateNation(row)?.id ?? null, []);
  const rowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds,
    onSelectedIdsChange: (next: Set<TableRowSelectionId>) => setSelectedIds(new Set([...next].filter((id): id is number => typeof id === "number"))),
    getLabel: id => selectedIds.has(Number(id)) ? `Deselect nation ${id}` : `Select nation ${id}`,
    showRowNumber: false,
    copySelection: { label: "Copy selected nations", serialize: selected => buildEntitySelection([...selected].map(Number).sort((a, b) => a - b)) },
  }), [selectedIds]);
  const toggleSelection = useCallback(() => setReviewSelection(current => !current), []);
  const displayedRows = useMemo(() => reviewSelection ? rows.filter(row => selectedIds.has(requiredRateNation(row)?.id ?? 0)) : rows, [reviewSelection, rows, selectedIds]);
  const { refetch: refetchMembers } = selectedMembersQuery;
  const retryMemberDetails = useCallback(() => void refetchMembers(), [refetchMembers]);
  const unavailable = selectedMembersQuery.isFetching || Boolean(selectedMembersQuery.error);
  return rows.length === 0 ? (
    <p className="py-6 text-sm text-muted-foreground">No alliance nations found.</p>
  ) : (
    <InMemoryDataTable columnsInfo={columnsInfo} data={displayedRows} showIndexColumn showFilters searchLabel="Search members"
      getRowId={getRowId} rowSelection={rowSelection} selectionReview={{ active: reviewSelection, toggle: toggleSelection }}
      toolbarLeadingActions={selectedMembersQuery.error ? <Button size="sm" variant="outline" onClick={retryMemberDetails}>Retry member details</Button> : undefined}
      selectionActions={<>
        <TaxPolicyMemberButton mode="credit" members={members} catalog={catalog} disabled={unavailable} />
        <TaxPolicyMemberButton mode="auto" members={members} catalog={catalog} disabled={unavailable} />
      </>} />
  );
}

function RequiredTaxRatesContent({ catalog }: { catalog: CurrentTaxCatalog }) {
  const query = useQuery(bulkQueryOptions(REQUIRED_TAX_RATES.endpoint, {}, false, 0));
  const { refetch } = query;
  const retry = useCallback(() => void refetch(), [refetch]);
  if (query.isPending) return <Loading variant="ripple" />;
  if (query.error || !query.data?.data) {
    return (
      <div className="flex items-center justify-between gap-3 py-4">
        <p role="alert" className="text-sm text-destructive">
          {query.error?.message || "Unable to load required tax rates."}
        </p>
        <Button size="sm" variant="outline" onClick={retry} disabled={query.isFetching}>
          Retry
        </Button>
      </div>
    );
  }
  return <RequiredTaxRatesTable table={query.data.data} catalog={catalog} />;
}

export function TaxPolicyButton() {
  const catalog = useCurrentTaxBrackets();
  const generation = useScopeGeneration();
  const [openedGeneration, setOpenedGeneration] = useState<number | null>(null);
  const [tab, setTab] = useState("rules");
  const [reportVisited, setReportVisited] = useState(false);
  const open = openedGeneration === generation;
  const setOpen = useCallback((next: boolean) => { if (next) { setTab("rules"); setReportVisited(false); } setOpenedGeneration(next ? generation : null); }, [generation]);
  const changeTab = useCallback((next: string) => { setTab(next); if (next === "required") setReportVisited(true); }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">Tax policy</Button>
      </DialogTrigger>
      <DialogContent className={tab === "required" ? "sm:max-w-[min(96vw,80rem)] max-h-[90vh] sm:max-h-[90vh] overflow-auto sm:overflow-auto" : "sm:max-w-3xl max-h-[90vh] sm:max-h-[90vh] overflow-auto sm:overflow-auto"} aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Tax policy</DialogTitle></DialogHeader>
        {open && <Tabs value={tab} onValueChange={changeTab}>
          <TabsList><TabsTrigger value="rules">Saved rules</TabsTrigger><TabsTrigger value="required">Required tax rates</TabsTrigger></TabsList>
          <TabsContent value="rules" forceMount><TaxPolicyRules catalog={catalog} /></TabsContent>
          <TabsContent value="required" forceMount={reportVisited}><RequiredTaxRatesContent catalog={catalog} /></TabsContent>
        </Tabs>}
      </DialogContent>
    </Dialog>
  );
}
