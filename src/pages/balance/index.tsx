import { useCallback, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, History, RefreshCw } from "lucide-react";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { formatResourceMapText } from "@/components/ui/resourceMap";
import { useQuery, useQueryClient, useMutation, useIsMutating } from "@tanstack/react-query";
import { BALANCE, RECORDS, WITHDRAW } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint, BackendError } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import Loading from "@/components/ui/loading";
import type { WebBalance, WebTransferResult } from "@/lib/apitypes";
import { bankResources, reviewDraft, formatBankQuantity, type WithdrawalDraft } from "./withdrawal";
import { ResourceEditor, TransferResult } from "./BankDetails";
import useDepositAction from "./DepositAction";
import { useHeldFunds } from "./HeldFunds";
import BankAlertsButton from "@/components/cmd/BankAlertsButton";
import BankBlockerActions from "@/components/cmd/BankBlockerActions";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { bankMessageMarkup, bankRemedies } from "@/components/cmd/bankResolution";

const ledgerLink = `${process.env.BASE_PATH}records`;
const uncertainStatuses = new Set(["OTHER", "TURN_CHANGE", "SENT_TO_ALLIANCE_BANK"]);
const directions = [{ value: "withdraw", label: "Withdraw" }, { value: "deposit", label: "Deposit" }] as const;

type WithdrawalHandoff = { nationId: number; guild: string; generation: number; draft: WithdrawalDraft };

export default function BalancePage({ withdrawalHandoff }: { withdrawalHandoff?: WithdrawalHandoff } = {}) {
    const { session, isLoading, scopeVersion, scopePending, scopeUnavailable } = useSession();
    const scopeGeneration = useScopeGeneration();
    if (withdrawalHandoff && (scopePending || scopeUnavailable || session?.nation !== withdrawalHandoff.nationId || session?.guild !== withdrawalHandoff.guild || session.nation_valid === false || scopeGeneration !== withdrawalHandoff.generation)) {
        return <p role="alert" className="p-3">Account or server changed. Reopen the withdrawal from your quotation.</p>;
    }
    if (isLoading) return <Loading variant="ripple" />;
    if (scopeUnavailable || !session?.nation || !session.guild) {
        return <p role="alert" className="p-3">Confirm your linked nation and select a server to view your bank.</p>;
    }
    return <PersonalBank
        key={`${scopeVersion}:${session.guild}:${session.nation}`}
        initialDraft={withdrawalHandoff?.draft}
        nationId={session.nation}
        guildId={session.guild}
        nationName={session.nation_name || `Nation #${session.nation}`}
        allianceName={session.alliance_name || (session.alliance ? `Alliance #${session.alliance}` : "Your alliance")}
    />;
}

function PersonalBank({ nationId, nationName, guildId, allianceName, initialDraft }: { nationId: number; nationName: string; guildId: string; allianceName: string; initialDraft?: WithdrawalDraft }) {
    const query = useQuery({ ...bulkQueryOptions(BALANCE.endpoint, {}), staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false });
    if (!query.data?.data && query.isPending) return <Loading variant="ripple" />;
    const balance = query.data?.data ?? undefined;
    if (balance && (balance.id !== nationId || balance.is_aa)) return <div className="space-y-2 p-3">
        <p role="alert">Unable to load your deposit balance.</p>
        <Button onClick={() => void query.refetch()} variant="outline">Refresh balance</Button>
    </div>;
    return <BankWorkspace initialDraft={initialDraft} balance={balance} nationId={nationId} nationName={nationName} guildId={guildId} allianceName={allianceName}
        isFetching={query.isFetching} refreshError={query.isError ? query.error.message : null}
        refresh={() => query.refetch()} />;
}

type Notice = { kind: "result"; result: WebTransferResult } | { kind: "error"; message: string; uncertain: boolean };

function BankWorkspace({ balance, nationId, nationName, guildId, allianceName, isFetching, refreshError, refresh, initialDraft }: {
    initialDraft?: WithdrawalDraft;
    balance?: WebBalance;
    nationId: number;
    allianceName: string;
    nationName: string;
    guildId: string;
    isFetching: boolean;
    refreshError: string | null;
    refresh: () => Promise<unknown>;
}) {
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const [draft, setDraft] = useState<WithdrawalDraft>(() => initialDraft ?? {});
    const [depositActive, setDepositActive] = useState(false);
    const [depositVisited, setDepositVisited] = useState(false);
    const [reserveBalanceOpen, setReserveBalanceOpen] = useState(false);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const fence = useRef(false);
    const reviewRef = useRef<HTMLDivElement>(null);
    // Shared mutation state also fences a pending transfer if this route is remounted.
    const mutationKey = ["personal-withdrawal", guildId, nationId];
    const pending = useIsMutating({ mutationKey, exact: true }) > 0;
    const mutation = useMutation({
        mutationKey,
        networkMode: "always",
        retry: false,
        mutationFn: async ({ request, issuedGeneration }: { request: { receiver: string; amount: string; note: string }; issuedGeneration: number }) => {
            try {
                return await submitEndpoint(WITHDRAW.endpoint, request, issuedGeneration);
            } finally {
                if (issuedGeneration === getScopeGeneration() && !isScopeTransitioning()) {
                    // Only these self-account reads depend on the withdrawal. Even an error
                    // may reflect a partial transfer, so invalidate both.
                    await Promise.allSettled([BALANCE, RECORDS].map(async endpoint => {
                        const filter = { queryKey: [endpoint.endpoint.name, {}], exact: true };
                        // Let an overlapping read finish before invalidating so a fresh
                        // read cannot join an older in-flight bulk request.
                        if (client.isFetching(filter)) await client.refetchQueries(filter, { cancelRefetch: false });
                        if (issuedGeneration === getScopeGeneration() && !isScopeTransitioning()) await client.invalidateQueries(filter);
                    }));
                }
            }
        },
    });
    const canWithdraw = !!balance && Object.keys(balance.access ?? {}).length > 0 && !balance.no_access_msg;
    const held = useHeldFunds(nationId, busy || pending || depositActive);
    const deposit = useDepositAction({ nationId, active: depositActive, disabled: busy || pending || held.pending });
    const depositReviewRef = useRef<HTMLDivElement>(null);
    const directionLocked = busy || pending || deposit.pending || held.pending;
    const selectDirection = useCallback((direction: "withdraw" | "deposit") => {
        if (directionLocked) return;
        if (direction === "deposit") setDepositVisited(true);
        setDepositActive(direction === "deposit");
    }, [directionLocked]);
    const reserveActive = depositActive && deposit.mode === "reserve";
    const focusReview = useCallback(() => {
        const target = depositActive ? depositReviewRef.current : reviewRef.current;
        target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: "start", behavior: "auto" });
    }, [depositActive]);
    const amounts = reviewDraft(draft);
    const selected = bankResources.filter(resource => (amounts?.[resource.key] ?? 0) > 0);
    const exceeds = !!balance && selected.some(resource => (amounts![resource.key] ?? 0) > balance.total[resource.index]);
    const invalid = amounts === null;
    const hasReview = invalid || selected.length > 0;
    const locked = busy || pending || deposit.pending || held.pending || uncertain || !canWithdraw;
    const ready = !locked && !isFetching && !refreshError && !invalid && selected.length > 0;

    async function submit() {
        if (depositActive || !ready || fence.current || client.isMutating({ mutationKey, exact: true }) > 0 || !amounts || generation !== getScopeGeneration() || isScopeTransitioning()) return;
        const request = { receiver: `nation:${nationId}`, amount: JSON.stringify(amounts), note: "DEPOSIT" };
        fence.current = true;
        setBusy(true);
        setNotice(null);
        try {
            const response = await mutation.mutateAsync({ request, issuedGeneration: generation });
            if (generation !== getScopeGeneration() || isScopeTransitioning()) {
                // The request may already have transferred funds. If the
                // same authority survives verification, prevent a duplicate.
                setUncertain(true);
                setNotice({ kind: "error", message: "Withdrawal not confirmed", uncertain: true });
                return;
            }
            const result = response.data;
            if (!result || result.receiver_id !== nationId || result.receiver_is_aa || typeof result.status_success !== "boolean") {
                throw new Error("The server returned an unexpected withdrawal result.");
            }
            setNotice({ kind: "result", result });
            if (result.status_success) setDraft({});
            if (uncertainStatuses.has(result.status)) setUncertain(true);
        } catch (error) {
            if (generation !== getScopeGeneration() || isScopeTransitioning()) {
                setUncertain(true);
                setNotice({ kind: "error", message: "Withdrawal not confirmed", uncertain: true });
                return;
            }
            const unknown = !(error instanceof BackendError);
            setNotice({ kind: "error", message: error instanceof Error ? error.message : String(error), uncertain: unknown });
            if (unknown) setUncertain(true);
        } finally {
            fence.current = false;
            setBusy(false);
        }
    }

    const recovery = uncertain && <div className="border-t border-border pt-2 space-y-1" role="status">
        <p>Check transactions before another withdrawal.</p>
        <div className="flex flex-wrap items-center gap-1">
            <Button asChild size="sm" variant="outline" className="max-sm:h-9"><Link to={ledgerLink} target="_blank" rel="noreferrer">Check transactions</Link></Button>
            <Button type="button" variant="ghost" size="sm" className="max-sm:h-9" disabled={busy || isFetching || !!refreshError} onClick={() => setUncertain(false)}>I checked the records</Button>
        </div>
    </div>;

    return <section data-bank-workspace className="min-w-0 px-2 py-2 sm:px-3 space-y-2">
        <header className="flex flex-wrap items-center justify-between gap-x-4 max-sm:gap-x-1 gap-y-1">
            <h1 className={initialDraft ? "text-sm font-semibold" : "text-xl font-bold"}>My Bank</h1>
            <div className="flex flex-wrap items-center justify-end gap-1 max-sm:gap-0.5">
                {!depositActive && held.button}
                <BankAlertsButton subject={{ kind: "nation", id: nationId }} start="list" compactOnNarrow />
                <Button size="sm" variant="ghost" className="max-sm:h-9 max-sm:w-9 max-sm:px-0" asChild><Link to={ledgerLink} aria-label="Transaction records" title="Transactions"><History size={15} aria-hidden /><span className="max-sm:sr-only">Transactions</span></Link></Button>
                <Button size="icon" variant="ghost" className="max-sm:h-9 max-sm:w-9" aria-label="Refresh balance" title="Refresh balance" disabled={isFetching || directionLocked} onClick={() => void refresh()}><RefreshCw size={15} aria-hidden className={isFetching ? "animate-spin" : ""}/></Button>
            </div>
        </header>
        <div className="flex flex-wrap items-center gap-x-3 max-sm:gap-x-1 gap-y-1 border-b border-border pb-2">
            <fieldset disabled={directionLocked} className="min-w-0 disabled:opacity-60">
                <CompactSegmentedControl ariaLabel="Transfer direction" value={depositActive ? "deposit" : "withdraw"}
                    options={directions} onChange={selectDirection} optionClassName="text-xs h-6 px-3 max-sm:px-1.5 max-sm:h-8" />
            </fieldset>
            {depositActive && deposit.top}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm min-w-0">
                {depositActive ? <><span><a className="font-medium hover:underline" href={`https://politicsandwar.com/nation/id=${nationId}`} target="_blank" rel="noreferrer">{nationName}</a> <span className="text-muted-foreground">stockpile</span></span>
                    <ArrowRight size={15} className="text-muted-foreground shrink-0" aria-hidden /><span className="font-medium">{allianceName} <span className="font-normal text-muted-foreground">bank</span></span></>
                    : <><span className="text-muted-foreground">Deposit balance</span><ArrowRight size={15} className="text-muted-foreground shrink-0" aria-hidden />
                        <a className="font-medium hover:underline" href={`https://politicsandwar.com/nation/id=${nationId}`} target="_blank" rel="noreferrer">{nationName}</a></>}
            </div>
        </div>
        {refreshError && <div className="border-l-2 border-destructive pl-2 text-sm space-y-1">
            {bankRemedies([refreshError], guildId).length ? <><div role="alert"><MarkupRenderer content={bankMessageMarkup(refreshError)} /></div><BankBlockerActions messages={[refreshError]} knownNation={{ id: nationId, name: nationName }} /></> :
                <p role="alert">{balance ? "Could not refresh balance. Try refreshing before withdrawing." : "Your deposit balance could not be loaded."}</p>}
        </div>}
        {!depositActive && balance && !canWithdraw && <div className="border-l-2 border-border pl-2 space-y-1 text-sm"><div role="alert"><MarkupRenderer content={bankMessageMarkup(balance.no_access_msg || "Withdrawals unavailable.")} /></div>
            {balance.no_access_msg && <BankBlockerActions messages={[balance.no_access_msg]} knownNation={{ id: nationId, name: nationName }} />}</div>}
        <div className={"grid gap-x-4 gap-y-2 items-start" + (initialDraft ? "" : " lg:grid-cols-[minmax(0,36rem)_minmax(0,26rem)]")}>
            <div className={reserveActive ? "min-w-0 order-last" + (initialDraft ? "" : " lg:order-0 lg:col-start-2 lg:row-start-1") : "min-w-0"}>
                {reserveActive && balance && <Button type="button" size="sm" variant="ghost" className="h-7 max-sm:h-9 gap-1 px-1 mb-1"
                    aria-expanded={reserveBalanceOpen} onClick={() => setReserveBalanceOpen(open => !open)}>
                    <ChevronDown size={15} className={reserveBalanceOpen ? "rotate-180" : ""} aria-hidden /> Deposit balance
                </Button>}
                <div hidden={reserveActive && !reserveBalanceOpen} className={reserveActive && !reserveBalanceOpen ? "hidden" : ""}>
                    {(balance || depositActive && deposit.mode === "amount") && <ResourceEditor balance={balance}
                        direction={depositActive ? "deposit" : "withdraw"} showAmounts={!depositActive || deposit.mode === "amount"}
                        draft={depositActive ? deposit.amountDraft : draft} setDraft={depositActive ? deposit.setAmountDraft : setDraft}
                        canWithdraw={canWithdraw} locked={depositActive ? deposit.locked : locked}
                        reviewCount={depositActive ? deposit.reviewCount : selected.length}
                        hasReview={depositActive ? deposit.hasReview : hasReview} onReview={focusReview} focusResources={initialDraft ? Object.keys(initialDraft) : undefined} />}
                </div>
            </div>
            <aside className={reserveActive && !initialDraft ? "min-w-0 lg:col-start-1 lg:row-start-1" : "min-w-0"}>
                <div hidden={!depositActive} ref={depositReviewRef} tabIndex={-1} className={depositActive ? "min-w-0 scroll-mt-3 focus:outline-none" : "hidden"}>
                    {depositVisited && deposit.panel}
                </div>
                <div hidden={depositActive} className={!depositActive ? "space-y-2" : "hidden"}>
                {canWithdraw && hasReview && <div ref={reviewRef} tabIndex={-1} className="border border-border rounded-md bg-card p-2.5 space-y-2 scroll-mt-3 focus:outline-none">
                    <div className="flex items-start justify-between gap-2">
                        <h2 className="text-sm font-semibold min-w-0 break-words">Withdraw to {nationName}</h2>
                        {amounts && selected.length > 0 && <TooltipProvider><BlockCopyButton getText={() => formatResourceMapText(amounts)} variant="ghost" className="max-sm:h-9 max-sm:w-9 shrink-0" aria-label="Copy requested amounts" title="Copy requested amounts" /></TooltipProvider>}
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Note</span><span>#deposit</span></div>
                    {selected.length > 0 && <div className="border-t border-border pt-1.5">
                        <ul aria-label="Requested resources" className="text-sm divide-y divide-border/50 tabular-nums">
                            {selected.map(({ key, label }) => <li key={key} className="flex justify-between gap-2 py-1"><span>{label}</span><strong>{formatBankQuantity(key, amounts![key])}</strong></li>)}
                        </ul>
                    </div>}
                    {invalid && <p role="alert" className="text-sm text-destructive">Enter positive amounts with up to 2 decimal places.</p>}
                    {exceeds && <p className="text-xs text-amber-600 dark:text-amber-400">Above deposit balance.</p>}
                    <div className="flex justify-end"><Button type="button" onClick={() => void submit()} className="max-sm:h-10" disabled={!ready}>{busy || pending ? "Withdrawing…" : "Withdraw"}</Button></div>
                </div>}
                {notice && <div className="space-y-2">
                    {hasReview && <p className="text-xs font-medium text-muted-foreground">Previous withdrawal</p>}
                    {notice.kind === "result" ? <TransferResult result={notice.result}>
                        {!uncertain && !notice.result.status_success && <BankBlockerActions messages={[notice.result.status_msg, ...(notice.result.messages ?? [])]} knownNation={{ id: nationId, name: nationName }} />}
                        {recovery}
                    </TransferResult> : <div role="alert" className="rounded-lg border border-destructive p-3 text-sm space-y-2">
                        <h3 className="font-semibold"><MarkupRenderer content={bankMessageMarkup(notice.uncertain ? "Withdrawal not confirmed" : notice.message)} /></h3>
                        {!uncertain && <BankBlockerActions messages={[notice.message]} knownNation={{ id: nationId, name: nationName }} />}
                        {recovery}
                    </div>}

                </div>}
                {held.panel}
                </div>
            </aside>
        </div>
    </section>;
}
