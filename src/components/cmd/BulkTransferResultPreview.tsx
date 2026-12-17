import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { useQueries } from "@tanstack/react-query";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { AnchoredInspection } from "@/components/ui/anchored-inspection";
import { InspectableValue } from "@/components/ui/InspectableValue";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { formatCompleteResourceVector, ResourceMapText } from "@/components/ui/resourceMap";
import { balanceResourceKeys } from "@/pages/balance/withdrawal";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { placeholderColumns } from "@/lib/placeholders";
import { cn } from "@/lib/utils";
import { comparableTransferResource, readTransferAggregate, outcomeLabels, parseBulkTransferReceipt, transferKey, transferOutcome, transferStatusLabel, type TransferOutcome, type TransferRecipientDetail } from "./bulkTransferResult";

const outcomeOrder: TransferOutcome[] = ["unconfirmed", "failed", "held", "sent"];
const outcomeColors: Record<TransferOutcome, string> = {
    sent: "text-emerald-700 dark:text-emerald-400",
    held: "text-amber-700 dark:text-amber-400",
    unconfirmed: "text-amber-700 dark:text-amber-400",
    failed: "text-red-700 dark:text-red-300",
};
const emptyDetails = new Map<string, TransferRecipientDetail>();
const getRowId = (row: unknown[]) => String(row[0]);

function receiptColumns(resource: number | undefined): ConfigColumns[] { return [
    {
        index: 1, title: "Recipient", type: "string", width: 150, narrowWidth: 106, pinIdentity: true,
        cell: (value, { row }) => ({
            view: { kind: "custom", rendererKey: "transfer-recipient", props: { id: row[4], kind: row[5], name: value } },
            sortValue: String(value), filterText: `${value} ${row[4]}`, exportText: String(value),
        }),
        customCellRenderers: {
            "transfer-recipient": ({ id, name, kind }) => <GridEntityIdentity kind={kind === "alliance" ? "alliance" : "nation"} id={Number(id)} name={String(name)} />,
        },
    },
    {
        index: 2, title: "Outcome", type: "string", width: 145, narrowWidth: 110,
        cell: (value, { row }) => ({
            view: { kind: "custom", rendererKey: "transfer-status", props: { keyValue: row[0], status: row[7], name: row[1], response: row[6], detail: row[8], note: row[9], label: value, records: row[12] } },
            sortValue: String(value), filterText: `${value} ${row[7]} ${row[6]} ${row[8]} ${row[9]}`, exportText: String(value),
        }),
        customCellRenderers: {
            "transfer-status": ({ keyValue, status, name, response, detail, note, label, records }) => {
                const extra = detail && String(detail).replace(/^- /, "") !== String(response) ? String(detail) : "";
                const exact = [String(response), extra].filter(Boolean).join("\n");
                return <AnchoredInspection subjectKey={String(keyValue) + ":" + status + ":" + exact + ":" + note} label={`Transfer to ${name}`}
                    trigger={<button type="button" className={cn("block w-full truncate text-left font-medium underline decoration-dotted underline-offset-2 [@media(pointer:coarse)]:min-h-8", outcomeColors[transferOutcome(String(status))])}
                        title={String(label)}>{String(label)}</button>}>
                    <div className="space-y-1 max-w-[min(30rem,80vw)]">
                        <div className="font-medium">{String(name)} <span className="text-muted-foreground text-xs">· {String(keyValue)}</span></div>
                        <div className="text-xs font-mono break-all">{String(status)}</div>
                        {note !== null && note !== undefined && <div className="text-xs">Note: <code>{String(note)}</code></div>}
                        {typeof records === "string" && <Link to={records} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">View transactions <ExternalLink className="size-3" /></Link>}
                        {exact && <div className="flex items-start gap-1">
                            <span className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere select-text">{exact}</span>
                            <BlockCopyButton getText={() => exact} aria-label="Copy response" variant="ghost" size="iconSm" />
                        </div>}
                    </div>
                </AnchoredInspection>;
            },
        },
    },
    {
        index: 3, title: "Requested", type: resource === undefined ? "string" : "number", sortable: resource !== undefined, width: 145, narrowWidth: 104,
        cell: (value, { row }) => ({
            view: { kind: "custom", rendererKey: "transfer-amount", props: { keyValue: row[0], text: value, exact: row[10] } },
            sortValue: resource === undefined ? null : Number(row[11]), filterText: String(value), exportText: String(row[10]),
        }),
        customCellRenderers: {
            "transfer-amount": ({ keyValue, text, exact }) => <InspectableValue subjectKey={String(keyValue)} label="Requested resource amounts"
                text={String(text)} inspectText={String(exact)} copyText={String(exact)} align="end" forceInspection className="font-mono" />,
        },
    },
    { index: 6, title: "Response", type: "string", width: 420, narrowWidth: 300 },
]; }

// The receipt never carries names for unsuccessful rows. Resolve only missing
// exact IDs, in one batched lookup (at most one typed table selection per kind).
// No unrestricted roster fetches or per-row lookups; very large receipts retain IDs.
const nameColumns = {
    nation: placeholderColumns("DBNation", ["getid", "getname"]),
    alliance: placeholderColumns("DBAlliance", ["getid", "getname"]),
};
function useReceiptNames(receipt: ReturnType<typeof parseBulkTransferReceipt>, details: ReadonlyMap<string, TransferRecipientDetail>) {
    const requests = useMemo(() => {
        const missing = [...new Map([...receipt.rows, ...receipt.issues].filter(row => !details.has(transferKey(row))).map(row => [transferKey(row), row])).values()];
        if (missing.length > 500) return [];
        return (["nation", "alliance"] as const).flatMap(kind => {
            const ids = missing.filter(row => row.kind === kind).map(row => row.id).sort((a, b) => a - b);
            return ids.length ? [{ kind, ids, args: { type: kind === "nation" ? "DBNation" : "DBAlliance",
                selection_str: ids.map(id => kind === "nation" ? String(id) : `AA:${id}`).join(","),
                columns: nameColumns[kind] } }] : [];
        });
    }, [receipt, details]);
    const queries = useQueries({ queries: requests.map(({ args }) => ({
        ...bulkQueryOptions(TABLE.endpoint, args, false, 60_000),
        retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false,
    })) });
    const names = new Map<string, string>();
    requests.forEach(({ kind, ids }, index) => {
        const allowed = new Set(ids);
        for (const row of queries[index]?.data?.data?.cells?.slice(1) ?? []) {
            const id = Number(row[0]);
            if (allowed.has(id) && typeof row[1] === "string" && row[1].trim()) names.set(transferKey({ kind, id }), row[1]);
        }
    });
    return names;
}

export default function BulkTransferResultPreview({ file, summary, details = emptyDetails }: {
    file: string; summary?: string; details?: ReadonlyMap<string, TransferRecipientDetail>;
}) {
    const receipt = useMemo(() => parseBulkTransferReceipt(file), [file]);
    const names = useReceiptNames(receipt, details);
    const resource = comparableTransferResource(receipt.rows);
    const columns = useMemo(() => receiptColumns(resource), [resource]);
    const aggregate = readTransferAggregate(summary ?? "");
    const [filter, setFilter] = useState<TransferOutcome | null>(null);
    const counts = { sent: 0, held: 0, unconfirmed: 0, failed: 0 };
    for (const row of receipt.rows) counts[transferOutcome(row.status)]++;
    const data = receipt.rows.filter(row => !filter || transferOutcome(row.status) === filter)
        .sort((a, b) => outcomeOrder.indexOf(transferOutcome(a.status)) - outcomeOrder.indexOf(transferOutcome(b.status)))
        .map(row => {
            const key = transferKey(row);
            const source = details.get(key);
            return [key, source?.name ?? names.get(key) ?? `${row.kind === "nation" ? "Nation" : "Alliance"} #${row.id}`,
                transferStatusLabel(row.status), row.requested, row.id, row.kind, source?.response || row.response,
                row.status, row.detail ?? "", source?.note ?? null, formatCompleteResourceVector(row.vector, balanceResourceKeys), resource === undefined ? null : row.vector[resource],
                row.kind === "nation" && row.id <= 2147483647 ? `/records?nation=${row.id}&period=7` : null];
        });
    if (!receipt.rows.length) return <div role="alert" className="text-xs space-y-1 border-l-2 border-amber-500 pl-2">
        <div className="font-medium">Receipt could not be read</div>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap wrap-anywhere">{file}</pre>
    </div>;
    return <section aria-label="Reported transfer outcomes" className="min-w-0 my-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h3 className="text-sm font-semibold">Transfer outcomes</h3>
            <span className="text-xs text-muted-foreground">{receipt.rows.length} reported</span>
        </div>
        {aggregate && <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="text-muted-foreground">Sent, held &amp; routed requests</span>
            <div className="min-w-0 max-w-full">
                <AnchoredInspection subjectKey={aggregate.amount} label="Processed request amounts"
                    trigger={<button type="button" className="max-w-full text-left underline decoration-dotted underline-offset-2 [@media(pointer:coarse)]:min-h-8"><ResourceMapText value={aggregate.amount} /></button>}>
                    <div className="flex items-start gap-1 text-sm">
                        <code className="whitespace-pre-wrap wrap-anywhere select-text">{aggregate.amount}</code>
                        <BlockCopyButton getText={() => aggregate.amount} aria-label="Copy processed amounts" variant="ghost" size="iconSm" />
                    </div>
                </AnchoredInspection>
            </div>
            <span className="tabular-nums text-muted-foreground">Est. worth <span className="font-medium text-foreground">{aggregate.worth}</span></span>
        </div>}
        <div className="flex flex-wrap gap-x-1 gap-y-1" aria-label="Filter outcomes">
            {(["sent", "held", "unconfirmed", "failed"] as const).filter(outcome => counts[outcome] > 0).map(outcome =>
                <button type="button" key={outcome} aria-pressed={filter === outcome} onClick={() => setFilter(current => current === outcome ? null : outcome)}
                    className={cn("rounded border px-2 py-0.5 text-xs font-medium tabular-nums [@media(pointer:coarse)]:min-h-8",
                        outcomeColors[outcome], filter === outcome ? "border-current bg-accent" : "border-border hover:bg-accent")}>
                    {counts[outcome]} {outcomeLabels[outcome]}
                </button>)}
        </div>
        <div className="max-h-[48dvh] overflow-auto rounded-md border">
            <InMemoryDataTable columnsInfo={columns} data={data} getRowId={getRowId}
                showExports={false} showCustomize={false} showIndexColumn={false} density="compact"
                showFilters={receipt.rows.length > 10} searchLabel="Search transfers" />
        </div>
        {counts.unconfirmed > 0 || counts.held > 0 || counts.failed > 0 ?
            <p className="text-xs text-muted-foreground">Check transactions before resubmitting. Exclude sent, held and unresolved transfers.</p> : null}
        {receipt.issues.length > 0 && <div role="alert" className="space-y-1 border-l-2 border-amber-500 pl-2">
            <div className="text-xs font-medium">Additional reported issues · {receipt.issues.length}</div>
            <div className="max-h-32 overflow-auto space-y-1">
                {receipt.issues.map((issue, index) => <div key={index} className="text-xs">
                    <div className="flex flex-wrap items-center gap-x-2">
                        <GridEntityIdentity kind={issue.kind} id={issue.id} name={details.get(transferKey(issue))?.name ?? names.get(transferKey(issue)) ?? `${issue.kind === "nation" ? "Nation" : "Alliance"} #${issue.id}`} />
                        <span className="font-medium text-amber-700 dark:text-amber-400" title={issue.status}>{transferStatusLabel(issue.status)}</span>
                    </div>
                    <div className="whitespace-pre-wrap wrap-anywhere">{issue.response.replace(/^- /, "")}</div>
                </div>)}
            </div>
        </div>}
        {receipt.unmatched.length > 0 && <div role="alert" className="space-y-1 border-l-2 border-amber-500 pl-2">
            <div className="text-xs font-medium">Additional receipt output</div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap wrap-anywhere text-xs">{receipt.unmatched.join("\n")}</pre>
        </div>}
    </section>;
}

const warningColumns: ConfigColumns[] = [
    { index: 1, title: "Recipient", type: "string", width: 116, pinIdentity: true },
    { index: 2, title: "Status", type: "string", width: 124 },
    { index: 3, title: "Reason", type: "string", width: 290 },
];

// TransferResult.toFileString uses a headered TSV despite its .csv name.
// Status here is a reported preflight issue, not proof a recipient was skipped.
export function TransferWarningsPreview({ file }: { file: string }) {
    const data = useMemo(() => {
        const [header, ...lines] = file.split(/\r?\n/);
        if (header !== "Receiver\tStatus\tNote\tMessage") return [];
        return lines.flatMap((line, index) => {
            const [name, status, , ...message] = line.split("\t");
            return name && /^[A-Z][A-Z_0-9]+$/.test(status ?? "") && message.length ? [
                [String(index), name, status.toLowerCase().replace(/_/g, " ").replace(/^./, c => c.toUpperCase()), message.join("\t")],
            ] : [];
        });
    }, [file]);
    if (!data.length) return null;
    return <section aria-label="Reported transfer warnings" className="min-w-0 my-1.5">
        <div className="max-h-[25dvh] overflow-auto rounded-md border">
            <InMemoryDataTable columnsInfo={warningColumns} data={data} getRowId={row => String(row[0])}
                showExports={false} showCustomize={false} showIndexColumn={false} density="compact"
                showFilters={data.length > 10} searchLabel="Search warnings" />
        </div>
    </section>;
}
