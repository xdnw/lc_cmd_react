import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ArgInput from "./ArgInput";
import { bankResourceMapBreakdown } from "./bankResourceArguments";
import { ResourceBreakdownMatrix, type ResourceBreakdownColumn } from "@/components/ui/ResourceBreakdownPanel";
import { balanceResourceKeys, balanceResources } from "@/pages/balance/withdrawal";
import Timestamp from "@/components/ui/timestamp";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import type { Argument } from "@/utils/Command";
import CommandDialogForm from "./CommandDialogForm";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";
import { holdDraftError, holdReviewBlock, memberHeldFunds, type HoldOperation } from "./memberHoldContext";
import type { MemberTransferRecipient } from "./memberTransferContext";

const editableFields = (arg: Argument) => arg.name === "amountBase" || arg.name === "expireAfter";
const visibleFields = ["amountBase", "expireAfter"] as const;
const renderHoldArgument: NonNullable<React.ComponentProps<typeof CommandDialogForm>["renderArgumentInput"]> = (arg, value, setValue) => {
    if (arg.name === "amountBase") return <ArgInput argName={arg.name} breakdown={bankResourceMapBreakdown(arg.getTypeBreakdown())}
        initialValue={value} displayMode="focus-pane" setOutputValue={(_, next) => setValue(next)} />;
    if (arg.name === "expireAfter") return <Input aria-label="Expire after (duration)" value={value} placeholder="Unchanged (e.g. 2d)"
        onChange={event => setValue(event.currentTarget.value)} />;
};

export default function MemberHoldInspect({ recipient, balance, onBusy, onAccountReadback }: {
    recipient: MemberTransferRecipient;
    balance?: readonly number[];
    onBusy: (busy: boolean) => void;
    onAccountReadback: () => void;
}) {
    const generation = useScopeGeneration();
    const { scopePending, scopeUnavailable } = useSession();
    const { showDialog } = useDialog();
    const checkValues = useMemo(() => ({ nationOrAllianceOrGuild: `nation:${recipient.id}`, showCategories: "true" }), [recipient.id]);
    const check = useCommandExecution({ command: "deposits check", values: checkValues });
    const allowedScope = !scopePending && !scopeUnavailable;
    const addPermission = usePermission(["escrow", "add"], { enabled: allowedScope });
    const setPermission = usePermission(["escrow", "set"], { enabled: allowedScope });
    const [operation, setOperation] = useState<HoldOperation>();
    const [finished, setFinished] = useState(false);
    const [writePending, setWritePending] = useState(false);
    const [initialValues, setInitialValues] = useState<Record<string, string>>({});
    const [originalHold, setOriginalHold] = useState<ReturnType<typeof memberHeldFunds>>();
    const held = allowedScope && !check.isPending && check.latestResult ? memberHeldFunds(check.latestResult, recipient) : undefined;
    const busy = check.isPending || writePending;
    const runCheck = check.run;
    useEffect(() => { if (allowedScope) runCheck(); }, [runCheck, allowedScope]);
    useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
    const readback = useCallback((result: CommandActionResult) => {
        if (result.status === "action" || generation !== getScopeGeneration() || isScopeTransitioning()) return;
        // Preserve the command result and re-read the same account before
        // permitting another correction, including after an uncertain result.
        setFinished(true);
        onAccountReadback();
        runCheck();
    }, [generation, onAccountReadback, runCheck]);
    const select = (mode: HoldOperation) => {
        if (!held || busy || !allowedScope) return;
        setOriginalHold(held);
        setInitialValues({
            nations: `nation:${recipient.id}`,
            ...(mode === "set" && held.amount ? { amountBase: held.amount } : {}),
        });
        setFinished(false);
        setOperation(mode);
    };
    const columns: ResourceBreakdownColumn[] = [
        ...(balance ? [{ key: "balance", label: "Deposit balance", values: balance }] : []),
        ...(held?.amounts ? [{ key: "held", label: "Held resources", total: true,
            values: balanceResourceKeys.map(key => held.amounts![key.toLowerCase()] ?? 0) }] : []),
    ];
    // The ledger remains one step back. Compare only resources actually held;
    // unrelated deposit rows would push the correction editor out of view.
    const resources = balanceResources.filter(resource => (held?.amounts?.[resource.key.toLowerCase()] ?? 0) !== 0);
    const expiry = held?.expiry && /^<t:(\d+)(?::[tTdDfFR])?>$/.exec(held.expiry)?.[1];
    const permissions = operation === "add" ? addPermission : setPermission;
    const current = originalHold?.amounts && Object.fromEntries(Object.entries(originalHold.amounts).map(([key, value]) => [key.toUpperCase(), value]));
    const rawCheck = <RenderResponse key={check.runId} jsonArr={check.messages} result={check.latestResult}
        generation={check.generation} pending={check.isPending} showDialog={showDialog} commandsDisabled />;

    return <section className="min-w-0 space-y-2" aria-label={`${recipient.name} held resources`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium">{held?.amounts ? "Current hold" : check.isPending ? "Checking held resources…" : held ? "No held resources reported" : "Held resources unavailable"}</span>
            {held?.amounts && <span className="text-xs text-muted-foreground">
                {held.expiry ? <>Expires {expiry ? <TooltipProvider><Timestamp millis={Number(expiry) * 1000} compact /></TooltipProvider> : held.expiry}</> : "No expiry"}
            </span>}
            <Button variant="ghost" size="iconSm" className="ml-auto" title="Refresh held resources" aria-label="Refresh held resources"
                disabled={busy || !!operation && !finished || !allowedScope} onClick={runCheck}><RefreshCw className="size-4" /></Button>
        </div>
        {columns.length > 0 && resources.length > 0 && <ResourceBreakdownMatrix label="Deposit balance and held resources" resourceKeys={balanceResourceKeys} resources={resources} columns={columns} />}
        {!check.isPending && !held && rawCheck}
        {held && !operation && <div className="flex flex-wrap items-center gap-1">
            {addPermission.permission?.success === true && !addPermission.isFetching && <Button variant="outline" size="sm" disabled={busy} onClick={() => select("add")}>Add to hold</Button>}
            {setPermission.permission?.success === true && !setPermission.isFetching && <Button variant="outline" size="sm" disabled={busy} onClick={() => select("set")}>Edit hold</Button>}
            {!addPermission.isFetching && !setPermission.isFetching && addPermission.permission?.success !== true && setPermission.permission?.success !== true &&
                <span className="text-xs text-muted-foreground">{addPermission.error || setPermission.error || "Hold correction unavailable."}</span>}
        </div>}
        {operation && <div className="border-t border-border pt-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{operation === "add" ? "Add to hold" : "Edit hold"}</h3>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => setOperation(undefined)}>{finished ? "Back to hold" : "Back"}</Button>
            </div>
            {operation === "set" && !finished && <p className="text-xs text-muted-foreground">Unspecified resources are set to zero. Enter a zero amount to clear the hold.</p>}
            <div className={finished ? "[&_[data-command-draft]]:hidden" : undefined}><CommandDialogForm key={operation} commandPath={["escrow", operation]} initialValues={initialValues}
                filterArguments={editableFields} renderArgumentInput={renderHoldArgument} visibleOptionalArguments={visibleFields} showCommandTitle={false}
                runLabel={operation === "add" ? "Review addition" : "Review changes"}
                draftError={values => holdDraftError(operation, recipient, current, values)}
                reviewBlock={(result, values) => holdReviewBlock(operation, recipient, result, values)}
                runDisabled={finished || !allowedScope || permissions.isFetching || permissions.permission?.success !== true}
                onPendingChange={setWritePending} onReadback={readback} readbackAllResults /></div>
        </div>}
        {held && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Deposit check result</summary><div className="mt-1 text-foreground">{rawCheck}</div></details>}
    </section>;
}
