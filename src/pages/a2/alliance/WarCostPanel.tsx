import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { RenderResponse, useCommandExecution, type CommandMessage } from "@/components/cmd/useCommandExecution";
import { Button } from "@/components/ui/button";
import { ResourceMapCopyButton, ResourceMapText, formatResourceMapText } from "@/components/ui/resourceMap";
import { BALANCE, RECORDS } from "@/lib/endpoints";
import { type WarRecord } from "./allianceWars";
import { isAlreadyReimbursed, reimbursementRecipient, returnedReimbursementPrompt, returnedWarLosses, warCostActionFrames, type ReturnedWarLoss } from "./warCostResult";

function CostMap({ value, copy = false }: { value: string; copy?: boolean }) {
    if (formatResourceMapText(value) === "—") return <span className="break-words">{value}</span>;
    const display = <ResourceMapText value={value} className="whitespace-normal break-words" />;
    return copy ? <ResourceMapCopyButton className="text-xs" value={value} label={display} /> : display;
}

function LossComparison({ losses }: { losses: [ReturnedWarLoss, ReturnedWarLoss] }) {
    const rows: { label: string; key: keyof ReturnedWarLoss; resources?: boolean }[] = [
        { label: "Units", key: "units" }, { label: "Infra", key: "infra" },
        { label: "Consumption", key: "consumption", resources: true }, { label: "Loot", key: "loot", resources: true },
        { label: "Buildings", key: "buildings" },
    ];
    return <div className="space-y-1">
        <div className="grid grid-cols-2 gap-2 text-sm tabular-nums">
            {losses.map((side, i) => <div key={i} className="min-w-0 border-l-2 border-border pl-2">
                <div className="text-xs text-muted-foreground break-words">{side.name}</div>
                <div className="font-semibold text-base" title="Converted total">{side.converted}</div>
                <CostMap value={side.total} copy />
            </div>)}
        </div>
        <details className="text-sm">
            <summary className="cursor-pointer text-xs text-primary">Loss breakdown</summary>
            <div className="mt-1 overflow-auto" role="region" aria-label="War loss breakdown" tabIndex={0}>
                <table className="w-full min-w-64 text-xs tabular-nums">
                    <thead><tr><th scope="col" className="text-left font-medium text-muted-foreground">Losses</th>
                        {losses.map((side, i) => <th scope="col" key={i} className="px-1 text-left font-medium">{side.name}</th>)}</tr></thead>
                    <tbody>{rows.map(row => <tr key={row.key} className="border-t border-border/50 align-top">
                        <th scope="row" className="py-1 pr-1 text-left font-medium">{row.label}</th>
                        {losses.map((side, i) => <td key={i} className="px-1 py-1 break-words">
                            {row.resources ? <CostMap value={side[row.key]} /> :
                                <span className="break-words">{side[row.key]}</span>}
                        </td>)}
                    </tr>)}</tbody>
                </table>
            </div>
        </details>
    </div>;
}

export default function WarCostPanel({ record, defenderFirst, children, onActionPending }: { record: WarRecord; defenderFirst: boolean; children: ReactNode; onActionPending: (pending: boolean) => void }) {
    const { session } = useSession();
    const { showDialog } = useDialog();
    const queryClient = useQueryClient();
    const values = useMemo(() => ({ war: String(record.id) }), [record.id]);
    const readback = useCommandExecution({ command: "stats_war warcost", values });
    const read = useCommandExecution({ command: "stats_war warcost", values, onStart: readback.clear });
    const [actionPending, setActionPending] = useState(false);
    const [actionAttempted, setActionAttempted] = useState(false);
    const onPendingChange = useCallback((pending: boolean) => {
        setActionPending(pending);
        if (pending) setActionAttempted(true);
        onActionPending(pending);
    }, [onActionPending]);
    const refresh = useCallback(() => {
        setActionAttempted(false);
        read.run();
    }, [read.run]);
    const onComplete = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        void queryClient.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
        readback.run();
    }, [queryClient, readback.run]);
    const recipient = reimbursementRecipient(record, session);
    const frames = useMemo(() => warCostActionFrames(read.messages, record.id, recipient !== null),
        [read.messages, record.id, recipient]);
    const lossFrame = !read.isPending && !read.latestResult?.interruption &&
        read.latestResult?.status !== "error" ? frames.find(frame => returnedWarLosses(frame.content)) : undefined;
    const sourceLosses = returnedWarLosses(lossFrame?.content);
    const losses: [ReturnedWarLoss, ReturnedWarLoss] | null = sourceLosses && defenderFirst ? [sourceLosses[1], sourceLosses[0]] : sourceLosses;
    const otherFrames = useMemo(() => frames.filter(frame => frame !== lossFrame), [frames, lossFrame]);
    const checked = readback.latestResult?.messages.some(isAlreadyReimbursed);
    const busy = read.isPending || actionPending || readback.isPending;
    const report = read.isPending || read.messages.length > 0 || read.latestResult !== undefined;
    const account = session?.guild_name?.trim() || (session?.guild ? "Server " + session.guild : "");
    const renderDecisionBody = useCallback((frame: CommandMessage): ReactNode | undefined => {
        if (!recipient || !Array.isArray(frame.buttons) || !frame.buttons.length) return undefined;
        const prompt = returnedReimbursementPrompt(frame);
        if (!prompt) return undefined;
        return <div className="space-y-1 border-t border-border/60 pt-1.5 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold">{prompt.title}</span>
                <span className="text-xs text-muted-foreground">{prompt.type}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-1">
                <span className="font-medium">{recipient.name}</span>
                <span className="text-muted-foreground text-xs">· {account} deposit balance</span>
            </div>
            <CostMap value={prompt.amount} copy />
        </div>;
    }, [recipient, account]);
    return <section aria-label="War costs" className="space-y-1.5">
        <div className="flex flex-wrap gap-1 items-center">
            {children}
            <Button size="sm" type="button" variant="outline" disabled={busy} onClick={refresh}
                className="pointer-coarse:min-h-9">{report ? "Refresh war costs" : "War costs"}</Button>
            {report && <span className="text-xs text-muted-foreground">Net losses · estimated value</span>}
        </div>
        {losses && <LossComparison losses={losses} />}
        {report && <RenderResponse key={read.runId} jsonArr={otherFrames} result={read.latestResult}
            showDialog={showDialog} generation={read.generation} pending={read.isPending}
            onComplete={onComplete} onPendingChange={onPendingChange}
            commandsDisabled={actionAttempted && !actionPending} renderDecisionBody={renderDecisionBody} />}
        {readback.isPending && <p role="status" className="text-xs text-muted-foreground">Checking reimbursement…</p>}
        {readback.latestResult && (checked
            ? <p role="status" className="text-sm font-medium">Already reimbursed</p>
            : <p role="status" className="text-xs text-muted-foreground">No reimbursement status returned on refresh. Check war costs before another attempt.</p>)}
    </section>;
}
