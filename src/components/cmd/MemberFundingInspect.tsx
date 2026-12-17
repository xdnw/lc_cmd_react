import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { DropdownActionButton } from "@/components/ui/dropdown-action-button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import ContextualNationActionForm from "./ContextualNationActionForm";
import { Button } from "@/components/ui/button";
import { ResourceBreakdownMatrix, type ResourceBreakdownColumn } from "@/components/ui/ResourceBreakdownPanel";
import { BALANCE, RECORDS } from "@/lib/endpoints";
import { useScopeGeneration } from "@/lib/sessionScope";
import { bulkQueryOptions } from "@/lib/queries";
import { balanceResourceKeys, balanceResources } from "@/pages/balance/withdrawal";
import MemberTransferForm from "./MemberTransferForm";
import MemberHoldInspect from "./MemberHoldInspect";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { GrantList } from "./PersonalEconomyContinuation";
import { RenderResponse, useCommandExecution } from "./useCommandExecution";
import type { MemberTransferRecipient } from "./memberTransferContext";

export default function MemberFundingInspect({ recipient }: { recipient: MemberTransferRecipient }) {
    const generation = useScopeGeneration();
    return <MemberFundingContent key={`${generation}:${recipient.id}`} recipient={recipient} />;
}

function MemberFundingContent({ recipient }: { recipient: MemberTransferRecipient }) {
    const [sending, setSending] = useState<"send" | "correct" | "hold" | null>(null);
    const [holdBusy, setHoldBusy] = useState(false);
    const [grantsOpen, setGrantsOpen] = useState(false);
    const [grantBusy, setGrantBusy] = useState(false);
    const { session, scopePending, scopeUnavailable } = useSession();
    const { showDialog } = useDialog();
    const client = useQueryClient();
    const canInspectGrants = !scopePending && !scopeUnavailable && !!session?.guild && !!session?.nation && session.nation_valid !== false;
    const grants = useCommandExecution({ command: "grant_template list", values: { listDisabled: "true" },
        onStart: () => setGrantBusy(true), onComplete: () => setGrantBusy(false) });
    const grantResult = grants.latestResult;
    const rawGrants = <RenderResponse key={grants.runId} jsonArr={grants.messages} result={grantResult}
        generation={grants.generation} pending={grants.isPending} showDialog={showDialog} />;
    const grantReadback = () => {
        void client.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        void client.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
    };
    const [breakdown, setBreakdown] = useState(false);
    const query = useQuery({
        ...bulkQueryOptions(BALANCE.endpoint, { nation: `nation:${recipient.id}` }),
        staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
    });
    const response = query.data?.data;
    const balance = response && response.id === recipient.id && !response.is_aa ? response : undefined;
    const error = query.error?.message ?? query.data?.error ?? (response && !balance ? "The returned account does not match this nation." : undefined);
    const columns: ResourceBreakdownColumn[] = balance ? [
        { key: "total", label: "Deposit balance", total: true, values: balance.total },
        ...(breakdown ? Object.entries(balance.breakdown).map(([key, values]) => ({
            key, label: key.charAt(0).toUpperCase() + key.slice(1).toLowerCase(),
            values, excluded: key.toUpperCase() === "GRANT" && !balance.include_grants,
        })) : []),
    ] : [];
    const resources = balanceResources.filter(resource => resource.key !== "CREDITS" || columns.some(column => column.values[resource.index] !== 0));

    return <div className="flex min-h-0 flex-col gap-2">
        {grantsOpen && canInspectGrants ? <>
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" disabled={grantBusy || grants.isPending} onClick={() => setGrantsOpen(false)}><ArrowLeft className="size-4" />Deposit balance</Button>
                <span className="text-sm font-semibold">Grants for {recipient.name}</span>
            </div>
            {grantResult && (grantResult.status === "output" || grantResult.status === "success") ?
                <GrantList key={`${session.guild}:${session.nation}:${recipient.id}:${grants.runId}`} result={grantResult} actor={`nation:${recipient.id}`}
                    nationName={recipient.name} own={session.nation === recipient.id} onPendingChange={setGrantBusy}
                    onGrantReadback={grantReadback}>{rawGrants}</GrantList> : rawGrants}
            {!grantBusy && !grants.isPending && <Button variant="ghost" size="sm" onClick={grants.run}>Reload templates</Button>}
        </> : sending ? <>
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" disabled={holdBusy} onClick={() => setSending(null)}><ArrowLeft className="size-4" />Deposit balance</Button>
                <span className="text-sm font-semibold">{sending === "send" ? "Send resources to" : sending === "hold" ? "Hold for" : "Correct recorded deposits for"} {recipient.name}</span>
            </div>
            {sending === "send" ? <MemberTransferForm recipient={recipient} /> : sending === "hold" ?
                <MemberHoldInspect recipient={recipient} balance={balance?.total} onBusy={setHoldBusy} onAccountReadback={() => void query.refetch()} /> :
                <ContextualNationActionForm path="deposits add" context={{ kind: "nation", ...recipient }} initialValues={{}} /> }
        </> : <>
            <div className="flex flex-wrap items-center gap-1.5">
                {balance && <Button variant="outline" size="sm" aria-pressed={breakdown} onClick={() => setBreakdown(value => !value)}>Breakdown</Button>}
                <Button variant="ghost" size="iconSm" aria-label="Refresh deposit balance" title="Refresh deposit balance" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="size-4" /></Button>
                {canInspectGrants && <Button size="sm" variant="outline" className="ml-auto" onClick={() => { setGrantsOpen(true); grants.run(); }}>Grant templates</Button>}
                <DropdownActionButton modalMenu label="Send resources" dropdownLabel="Deposit account actions" align="end"
                    className={canInspectGrants ? "" : "ml-auto"} onDefaultAction={() => setSending("send")}>
                    <DropdownMenuItem onSelect={() => setSending("hold")}>Inspect held resources</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setSending("correct")}>Correct recorded deposits</DropdownMenuItem>
                </DropdownActionButton>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {query.isPending && !error && <p role="status" className="text-sm text-muted-foreground">Loading balance…</p>}
            {balance && !error && <ResourceBreakdownMatrix label={`${recipient.name} deposit balance`} resources={resources}
                resourceKeys={balanceResourceKeys} columns={columns} />}
            {!balance && !query.isPending && !error && <p role="status" className="text-sm text-muted-foreground">Deposit balance unavailable.</p>}
        </>}
    </div>;
}
