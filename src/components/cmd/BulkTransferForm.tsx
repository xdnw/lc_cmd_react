import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import CommandDialogForm, { type CommandDialogFormProps } from "./CommandDialogForm";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/api/SessionContext";
import { readBulkTransferResults } from "./bulkTransferResult";
import { BALANCE, RECORDS } from "@/lib/endpoints";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { BULK_TRANSFER_PATH, bulkTransferDraftError, bulkTransferInitialValues, isBulkTransferReviewArgument } from "./bulkTransferSheet";
import type { CommandActionResult } from "./useCommandExecution";
import type { Argument } from "@/utils/Command";

const editableArgument = (argument: Argument) => isBulkTransferReviewArgument(argument.name);
type Props = {
    initialValues: Record<string, string>;
    onReceiptSession?: () => void;
} & Pick<CommandDialogFormProps<typeof BULK_TRANSFER_PATH>, "onOutputChange" | "onRequestBack" | "backHint" | "shellHint">;
type Attempt = {
    draft: Record<string, string>;
    completion?: { result: CommandActionResult; reviewed: Record<string, string | string[]> };
};

export default function BulkTransferForm(props: Props) {
    const generation = useScopeGeneration();
    // Neither receipt nor a draft prepared from another guild survives a scope change.
    return <BulkTransferSession key={generation} {...props} generation={generation} />;
}

function BulkTransferSession({ initialValues, generation, onReceiptSession, ...form }: Props & { generation: number }) {
    const client = useQueryClient();
    const [attempts, setAttempts] = useState<Attempt[]>(() => [{ draft: bulkTransferInitialValues(initialValues) }]);
    const [selected, setSelected] = useState(0);
    const readback = useCallback(() => {
        if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
        // Mark existing bank reads stale once; no per-recipient requests.
        void client.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        void client.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
    }, [client, generation]);

    const complete = (index: number, result: CommandActionResult, reviewed: Record<string, string | string[]>) => {
        if (attempts[index]?.completion || generation !== getScopeGeneration() || isScopeTransitioning()) return;
        // The launcher history stores only drafts, never an actionable completed receipt.
        form.onOutputChange?.({});
        onReceiptSession?.();
        setAttempts(current => current.map((attempt, i) => i === index && !attempt.completion
            ? { ...attempt, completion: { result, reviewed } } : attempt));
    };
    const next = () => {
        // A new transfer always starts with no sheet or confirmation key.
        if (!attempts[attempts.length - 1]?.completion || generation !== getScopeGeneration() || isScopeTransitioning()) return;
        setAttempts(current => current[current.length - 1]?.completion ? [...current, { draft: {} }] : current);
        setSelected(attempts.length);
    };

    return <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
        {attempts.length > 1 && <div className="flex items-center gap-2 text-xs">
            <label htmlFor="bulk-transfer-history">Transfers</label>
            <select id="bulk-transfer-history" className="min-w-0 max-w-full rounded border bg-background px-2 h-7 [@media(pointer:coarse)]:h-10"
                value={selected} onChange={event => setSelected(Number(event.target.value))}>
                {attempts.map((attempt, i) => <option key={i} value={i}>{attempt.completion
                    ? `Transfer ${i + 1} · ${attempt.completion.result.interruption || attempt.completion.result.status === "unknown" ? "Unconfirmed" : "Result"}`
                    : "Current draft"}</option>)}
            </select>
        </div>}
        {attempts.map((attempt, i) => <div key={i} className={i === selected ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"}>
            <CommandDialogForm {...form} commandPath={BULK_TRANSFER_PATH} initialValues={attempt.draft}
                onOutputChange={i === selected && !attempt.completion ? form.onOutputChange : undefined}
                showCommandTitle={false} autoFocusFirstField actionsLayout="sticky"
                description="The Google sheet determines recipients and amounts. Review again if you edit it."
                runLabel="Review transfer" filterArguments={editableArgument}
                draftError={bulkTransferDraftError} onReadback={readback}
                hideDraft={Boolean(attempt.completion)}
                onDecisionComplete={(result, reviewed) => complete(i, result, reviewed)}
                resultActions={attempt.completion && <CompletedTransferActions completion={attempt.completion}
                    onNext={i === attempts.length - 1 ? next : undefined} />} />
        </div>)}
    </div>;
}

function CompletedTransferActions({ completion, onNext }: { completion: NonNullable<Attempt["completion"]>; onNext?: () => void }) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const own = !scopePending && !scopeUnavailable && session?.guild && session.nation_valid !== false ? session.nation : undefined;
    const ownRecipient = useMemo(() => own && completion.result.messages.some(frame => {
        const files = frame.files;
        const file = files && typeof files === "object" && "transfer-results.csv" in files ? files["transfer-results.csv"] : undefined;
        return typeof file === "string" && readBulkTransferResults(file).some(row => row.kind === "nation" && row.id === own);
    }), [completion.result, own]);
    const account = completion.reviewed.nation_account;
    const source = typeof account === "string" ? /^(?:nation:|https:\/\/(?:test\.)?politicsandwar\.com\/nation\/id=)?([1-9]\d*)$/i.exec(account.trim())?.[1] : undefined;
    const sourceId = source && Number(source) <= 2147483647 ? source : undefined;
    const scope = sourceId ?? (ownRecipient ? String(own) : undefined);
    return <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-2">
        {scope && !scopePending && !scopeUnavailable && <Button asChild size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-9">
            <Link to={`/records?nation=${scope}&period=7`} target="_blank" rel="noreferrer">{sourceId ? "Source account transactions" : "My transactions"} <ExternalLink className="size-3" /></Link>
        </Button>}
        {onNext && <Button type="button" size="sm" variant="outline" className="ml-auto [@media(pointer:coarse)]:min-h-9" onClick={onNext}>Prepare another transfer</Button>}
    </div>;
}
