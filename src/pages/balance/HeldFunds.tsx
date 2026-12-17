import { useCallback, useEffect, useRef, useState } from "react";
import { LockKeyhole, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import CommandActionButton from "@/components/cmd/CommandActionButton";
import { useCommandExecution, type CommandActionResult } from "@/components/cmd/useCommandExecution";
import { getCommandAndBehavior } from "@/utils/Command";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import Timestamp from "@/components/ui/timestamp";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BALANCE, RECORDS } from "@/lib/endpoints";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { bankResources, formatBankQuantity } from "./withdrawal";

type Held = { description: string; amounts?: Record<string, number>; amount?: string; expiry?: string; canClaim: boolean; unavailable?: boolean };

// deposits check(showCategories:true) emits a fenced escrow vector and, for
// authorized users, a modal.create button bound to this nation. WebIO cannot
// send Discord modals. Adapt only that exact self action; never infer a hold
// from a blockade or use an amount from the deposit ledger.
export function readHeldFunds(result: CommandActionResult, nationId: number): Held | undefined {
    if (result.status === "error" || result.status === "unknown") return;
    for (const frame of [...result.messages].reverse()) {
        if (!Array.isArray(frame.embeds)) continue;
        for (const embed of frame.embeds) {
            if (typeof embed?.title !== "string" || !embed.title.startsWith("Deposits for: ") || typeof embed.description !== "string") continue;
            const description: string = embed.description;
            const hold = /^\*\*(?:\[\/escrow withdraw\]\([^\r\n)]*\)|<\/escrow withdraw:\d+>|\/escrow withdraw):\*\* worth: [^\r\n]+\r?\n```([^\r\n`]+)```/im.exec(description);
            if (!hold) {
                return { description, canClaim: false, unavailable: /escrow withdraw/i.test(description) };
            }
            const amount = formatResourceMapText(hold[1]);
            const amounts = parseResourceMap(hold[1]);
            const keys = new Set(bankResources.map(resource => resource.key.toLowerCase()));
            if (amount === "—" || !Object.keys(amounts).length ||
                Object.entries(amounts).some(([key, value]) => !keys.has(key) || value <= 0)) {
                return { description, canClaim: false, unavailable: true };
            }
            // The returned modal also establishes that the check offered a
            // self withdrawal. The claim command independently checks current
            // membership, role, policy, escrow amount and transfer status.
            const canClaim = Array.isArray(frame.buttons) && frame.buttons.some(button => {
                if (typeof button?.cmd !== "string" || String(button.label).toLowerCase() !== "withdraw escrow") return false;
                try {
                    const { command, args } = getCommandAndBehavior(button.cmd);
                    const defaults = JSON.parse(args.defaults || "{}");
                    return command === "modal create" && args.command === "escrow withdraw" &&
                        args.arguments === "amount" && defaults.receiver === `nation:${nationId}` &&
                        Object.keys(defaults).length === 1;
                } catch { return false; }
            });
            const expiry = / expires: (.+)\r?\n/i.exec(hold[0])?.[1];
            return { description, amounts, amount, expiry, canClaim };
        }
    }
}

export function useHeldFunds(nationId: number, disabled: boolean) {
    const generation = useScopeGeneration();
    const client = useQueryClient();
    const [opened, setOpened] = useState(false);
    const [checkedGeneration, setCheckedGeneration] = useState(generation);
    const [claimPending, setClaimPending] = useState(false);
    const [claimDone, setClaimDone] = useState(false);
    const [requiresCheck, setRequiresCheck] = useState(false);
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const issuing = useRef({ generation, reviewed: false, confirming: false });
    const check = useCommandExecution({ command: "deposits check",
        values: { nationOrAllianceOrGuild: `nation:${nationId}`, showCategories: "true" } });
    const held = checkedGeneration === generation && check.latestResult ? readHeldFunds(check.latestResult, nationId) : undefined;
    const runCheck = check.run;
    const pending = check.isPending || claimPending;
    const expirySeconds = held?.expiry && /^<t:(\d+)(?::[tTdDfFR])?>$/.exec(held.expiry)?.[1];

    const checkFunds = useCallback(() => {
        if (pending || disabled || requiresCheck) return;
        setOpened(true);
        setCheckedGeneration(generation);
        setClaimDone(false);
        runCheck();
    }, [pending, disabled, requiresCheck, runCheck, generation]);

    // Scope verification can retire the shared command without delivering a
    // result. Keep the duplicate fence for an already-sent confirmation.
    useEffect(() => {
        if (issuing.current.generation === generation) return;
        if (issuing.current.confirming) setRequiresCheck(true);
        setClaimPending(false);
        setClaimDone(true);
        issuing.current = { generation, reviewed: false, confirming: false };
    }, [generation]);
    const mustCheck = requiresCheck;

    const readback = useCallback((result: CommandActionResult) => {
        if (!issuing.current.confirming || issuing.current.generation !== getScopeGeneration() || isScopeTransitioning()) return;
        setClaimDone(true);
        const requestGeneration = issuing.current.generation;
        issuing.current.confirming = false;
        // Even a textual failure can follow an escrow debit. Require a fresh
        // check before another claim; uncertain outcomes additionally require
        // the user to check transactions before enabling that read.
        setRequiresCheck(result.status === "unknown" || result.status === "error" || !!result.interruption);
        void Promise.allSettled([BALANCE, RECORDS].map(async endpoint => {
            const filter = { queryKey: [endpoint.endpoint.name, {}], exact: true };
            if (client.isFetching(filter)) await client.refetchQueries(filter, { cancelRefetch: false });
            if (requestGeneration === getScopeGeneration() && !isScopeTransitioning()) await client.invalidateQueries(filter);
        }));
    }, [client]);
    const toggleOpen = useCallback(() => { if (opened) setOpened(false); else checkFunds(); }, [opened, checkFunds]);
    const startClaim = useCallback(() => { issuing.current = { generation, reviewed: false, confirming: false }; }, [generation]);
    const completeClaim = useCallback((result?: CommandActionResult) => { if (result?.status === "action") issuing.current.reviewed = true; else setClaimDone(true); }, []);
    const pendingChange = useCallback((next: boolean) => {
        if (next && issuing.current.reviewed) issuing.current.confirming = true;
        setClaimPending(next);
    }, []);
    const acknowledge = useCallback(() => {
        issuing.current = { generation, reviewed: false, confirming: false };
        setRequiresCheck(false);
        setClaimDone(true);
    }, [generation]);

    const button = <Button type="button" size="sm" className="h-9 sm:h-7 max-[360px]:w-9 max-[360px]:px-0" variant="ghost" disabled={pending || disabled || mustCheck} aria-expanded={opened} aria-label={opened ? "Held funds" : "Check held funds"} title={opened ? "Held funds" : "Check held funds"} onClick={toggleOpen}>
        <LockKeyhole size={15} aria-hidden /><span className="hidden sm:inline">{opened ? "Held funds" : "Check held funds"}</span><span className="hidden min-[361px]:inline sm:hidden" aria-hidden>Held funds</span>
    </Button>;
    const panel = opened && <section className="rounded-lg border border-border bg-card p-3 space-y-2 min-w-0">
        <div className="flex items-center justify-between">
            <h2 className="font-semibold">Held funds</h2>
            <Button variant="ghost" size="icon" className="h-8 w-8" title="Refresh held funds" aria-label="Refresh held funds" disabled={pending || disabled || mustCheck} onClick={checkFunds}><RefreshCw size={14} aria-hidden /></Button>
        </div>
        {check.isPending ? <p className="text-sm text-muted-foreground" role="status">Checking…</p> : held ? <>
            {held.amounts ? <>
                {!claimDone && <dl className="text-sm tabular-nums divide-y divide-border/60">
                    {bankResources.filter(resource => held.amounts![resource.key.toLowerCase()] !== undefined).map(({ key, label }) =>
                        <div key={key} className="flex justify-between py-1 gap-2"><dt>{label}</dt><dd className="font-semibold">{formatBankQuantity(key, held.amounts![key.toLowerCase()])}</dd></div>)}
                </dl>}
                {!claimDone && held.expiry && <div className="text-xs text-muted-foreground">Expires {expirySeconds ? <TooltipProvider><Timestamp millis={Number(expirySeconds) * 1000} compact /></TooltipProvider> : <MarkupRenderer content={held.expiry} />}</div>}
                {!held.canClaim && <p className="text-sm text-muted-foreground">Ask alliance Econ to release these funds.</p>}
                {held.canClaim && held.amount && <CommandActionButton key={check.runId} command={["escrow", "withdraw"]}
                    args={{ receiver: `nation:${nationId}`, amount: held.amount }} label="Review claim"
                    classes={claimDone ? "hidden" : "w-full"} disabled={disabled || pending || claimDone || mustCheck}
                    showResultDialog={false} inlineResultTarget={resultTarget}
                    onStart={startClaim}
                    onComplete={completeClaim}
                    onPendingChange={pendingChange}
                    onReadback={readback}
                    onError={readback} />}
            </> : <p className="text-sm text-muted-foreground">{held.unavailable ? "Could not identify the held amount." : "No held funds reported."}</p>}
            <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{claimDone ? "Previous deposit check" : "Deposit check result"}</summary><div className="mt-2"><MarkupRenderer content={held.description}/></div></details>
        </> : check.latestResult && <p role="alert" className="text-sm text-destructive">{check.latestResult.message || "Could not check held funds."}</p>}
        <div ref={setResultTarget} />
        {mustCheck && <div className="text-sm space-y-2" role="status">
            <p>Claim not confirmed. Check transactions before repeating.</p>
            <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" asChild><Link to={`${process.env.BASE_PATH}records`} target="_blank" rel="noreferrer">Transactions</Link></Button>
                <Button variant="ghost" size="sm" onClick={acknowledge}>I checked the records</Button>
            </div>
        </div>}
    </section>;
    return { button, panel, pending };
}
