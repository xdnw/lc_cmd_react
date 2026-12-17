import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { bankResources, formatBankQuantity, type WithdrawalDraft } from "@/pages/balance/withdrawal";
import { downloadTextFile } from "@/utils/delimitedExport";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { useCommandLauncher } from "./CommandLauncherContext";
import { prepareBulkTransfer, type BulkTransferNation } from "./bulkTransferSheet";

const identityColumn: ConfigColumns = {
    index: 1, title: "Nation", type: "string", width: 190, pinIdentity: true,
    cell: (value, { row }) => ({
        view: { kind: "custom", rendererKey: "transfer-nation", props: { id: row[0], name: value } },
        sortValue: String(value), filterText: `${value} ${row[0]}`, exportText: String(value),
    }),
    customCellRenderers: {
        "transfer-nation": ({ id, name }) => <GridEntityIdentity kind="nation" id={Number(id)} name={String(name)} />,
    },
};

function SheetPreparation({ nations, onContinue }: { nations: readonly BulkTransferNation[]; onContinue: () => void }) {
    const [draft, setDraft] = useState<WithdrawalDraft>({});
    const [note, setNote] = useState("");
    const prepared = useMemo(() => prepareBulkTransfer(nations, draft, note), [nations, draft, note]);
    const columns = useMemo<ConfigColumns[]>(() => [
        identityColumn, ...(prepared?.amounts ?? []).map(({ key, label }, i): ConfigColumns => ({
            index: i + 2, title: label, type: "number", width: 115, align: "end",
            cell: value => ({ view: { kind: "number", value: Number(value), text: formatBankQuantity(key, Number(value)) },
                sortValue: Number(value), exportText: String(value), align: "end" }),
        })),
    ], [prepared]);
    const data = useMemo(() => nations.map(nation => [nation.id, nation.name, ...(prepared?.amounts ?? []).map(({ amount }) => amount)]), [nations, prepared]);
    const copy = useCallback(() => prepared?.tsv ?? "", [prepared]);
    const download = useCallback(() => {
        if (prepared) downloadTextFile(prepared.tsv, "transfer-sheet.tsv", "text/tab-separated-values;charset=utf-8");
    }, [prepared]);

    return <div className="space-y-3 min-w-0">
        <fieldset>
            <legend className="mb-1 text-sm font-medium">Amount per nation</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5">
                {bankResources.map(({ key, label }) => <label key={key} className="flex min-w-0 items-center gap-1.5 text-xs">
                    <span className="w-16 shrink-0">{label}</span>
                    <Input aria-label={label} inputMode="decimal" placeholder="0" value={draft[key] ?? ""}
                        onChange={event => setDraft(previous => ({ ...previous, [key]: event.target.value }))}
                        className="min-w-0 text-right tabular-nums" />
                </label>)}
            </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm">Note <Input aria-label="Sheet note" value={note} placeholder="#deposit (default)"
            onChange={event => setNote(event.target.value)} /></label>
        {!prepared && Object.values(draft).some(value => value.trim()) && <p role="status" className="text-xs text-muted-foreground">Enter positive resource quantities with at most two decimal places.</p>}
        {prepared && <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
            <span className="font-medium">Total · {nations.length} nations</span>
            {prepared.amounts.map(({ key, label, amount }) => <span key={key}>{label} <b>{formatBankQuantity(key, amount * nations.length)}</b></span>)}
        </div>}
        <div className="max-h-[35dvh] min-h-0 overflow-auto rounded-md border">
            <InMemoryDataTable columnsInfo={columns} data={data} getRowId={row => Number(row[0])}
                showExports={false} showCustomize={false} showIndexColumn={false} density="compact" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
            <BlockCopyButton getText={copy} disabled={!prepared} size="sm" aria-label="Copy transfer rows" className="gap-1">Copy rows</BlockCopyButton>
            <Button type="button" size="sm" variant="outline" disabled={!prepared} onClick={download}>Download TSV</Button>
            <Button type="button" size="sm" className="ml-auto" onClick={onContinue}>Review a Google sheet</Button>
        </div>
        <p className="text-xs text-muted-foreground">Paste the rows into a Google spreadsheet or import the TSV. Edit individual amounts there, then review that sheet before sending.</p>
    </div>;
}

export function SelectedBulkTransferButton({ nations, disabled }: { nations: readonly BulkTransferNation[]; disabled?: boolean }) {
    const generation = useScopeGeneration();
    const { openCommand } = useCommandLauncher();
    const [snapshot, setSnapshot] = useState<{ nations: readonly BulkTransferNation[]; generation: number } | null>(null);
    const open = snapshot !== null && snapshot.generation === generation && !disabled &&
        snapshot.nations.length === nations.length && snapshot.nations.every((nation, index) => nation.id === nations[index]?.id);
    const changeOpen = useCallback((next: boolean) => {
        setSnapshot(next && !disabled && nations.length && !isScopeTransitioning() ? { nations: [...nations], generation } : null);
    }, [disabled, generation, nations]);
    const proceed = useCallback(() => {
        if (!open || generation !== getScopeGeneration() || isScopeTransitioning()) return;
        setSnapshot(null);
        // A sheet is an independent source of recipients; never pass roster IDs as a command constraint.
        openCommand("transfer bulk", {}, null);
    }, [generation, open, openCommand]);
    return <Dialog open={open} onOpenChange={changeOpen}>
        <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled || !nations.length}>Prepare transfer sheet</Button></DialogTrigger>
        {open && snapshot && <DialogContent aria-describedby={undefined} className="w-[calc(100vw-1rem)] max-w-[min(96vw,780px)] sm:max-w-[min(96vw,780px)] max-h-[88dvh] overflow-auto gap-3 p-3">
            <DialogTitle className="pr-9 text-base">Transfer sheet · {snapshot.nations.length} selected</DialogTitle>
            <SheetPreparation nations={snapshot.nations} onContinue={proceed} />
        </DialogContent>}
    </Dialog>;
}
