import { Fragment, useRef, useState, type Dispatch, type SetStateAction, type ReactNode } from "react";
import { ArrowRight, ChevronDown, Table2, ClipboardPaste, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { bankMessageMarkup, lockedNationAccount } from "@/components/cmd/bankResolution";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import type { WebBalance, WebTransferResult } from "@/lib/apitypes";
import { ResourceBreakdownMatrix, ResourceBreakdownPanel, type ResourceBreakdownColumn } from "@/components/ui/ResourceBreakdownPanel";
import { readDepositAmount, formatDepositDraftAmount, parseDepositPaste } from "./depositAmounts";
import { ResourceVectorCopyButton } from "@/components/ui/resourceMap";
import { bankResources, balanceResources, balanceResourceKeys, parseWithdrawalPaste, formatBankQuantity, formatDraftAmount, amountFromBalance, readAmount, type WithdrawalDraft } from "./withdrawal";

// Keep thousands groups intact if a particularly large balance must wrap on a phone.
function BankAmountText({ value }: { value: string }) {
    const groups = value.split(",");
    return <>{groups.map((group, index) => <Fragment key={index}>{index ? <wbr /> : null}{group}{index < groups.length - 1 ? "," : ""}</Fragment>)}</>;
}

function balanceColumns(balance: WebBalance): ResourceBreakdownColumn[] {
    return [
        { key: "total", label: "Balance", values: balance.total, total: true },
        ...Object.entries(balance.breakdown).map(([category, values]) => ({
            key: category, label: category[0].toUpperCase() + category.slice(1).toLowerCase(),
            values, excluded: category.toUpperCase() === "GRANT" && !balance.include_grants,
        })).sort((left, right) => Number(left.excluded) - Number(right.excluded) || left.label.localeCompare(right.label)),
    ];
}

function ResourceBreakdown({ columns, resource }: { columns: readonly ResourceBreakdownColumn[]; resource: typeof bankResources[number] }) {
    const balance = columns[0].values[resource.index];
    return <ResourceBreakdownPanel title={`${resource.label} breakdown`} compact layout="strip" showEntryCount={false}
        className="bg-muted/25 pl-5 pr-2 py-1.5"
        headerActions={<ResourceVectorCopyButton values={[balance]} resourceKeys={[resource.key]} label={`Copy ${resource.label.toLowerCase()} balance`} />}
        entries={columns.slice(1).map(column => ({
            key: column.key, label: column.label, excluded: column.excluded,
            value: column.values[resource.index], displayValue: formatBankQuantity(resource.key, column.values[resource.index] ?? undefined),
        }))} />;
}

export function ResourceEditor({ balance, draft, setDraft, canWithdraw, locked, reviewCount, hasReview, onReview, direction = "withdraw", showAmounts = true, focusResources }: {
    focusResources?: readonly string[];
    balance?: WebBalance;
    direction?: "withdraw" | "deposit";
    showAmounts?: boolean;
    draft: WithdrawalDraft;
    setDraft: Dispatch<SetStateAction<WithdrawalDraft>>;
    canWithdraw: boolean;
    locked: boolean;
    reviewCount: number;
    hasReview: boolean;
    onReview: () => void;
}) {
    const [paste, setPaste] = useState("");
    const [pasteError, setPasteError] = useState("");
    const [pasteOpen, setPasteOpen] = useState(false);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [showAll, setShowAll] = useState(false);
    const pasteOrigin = useRef<HTMLInputElement | null>(null);
    const depositing = direction === "deposit";
    const focused = !depositing && !!focusResources?.length;
    const visibleResources = focused && !showAll ? bankResources.filter(resource => focusResources.includes(resource.key) || !!draft[resource.key]?.trim()) : bankResources;
    const canEdit = showAmounts && (depositing || canWithdraw);
    const actionLabel = depositing ? "Deposit" : "Withdraw";
    const readQuantity = depositing ? readDepositAmount : readAmount;
    const formatQuantity = depositing ? formatDepositDraftAmount : formatDraftAmount;
    const showBreakdown = !!balance && Object.keys(balance.breakdown).length > 0;
    const columns = balance ? balanceColumns(balance) : [];
    const comparisonResources = balanceResources.filter(resource => resource.key !== "CREDITS" || columns.some(column => column.values[resource.index] !== 0));

    function toggleBreakdown(key: string) { setExpanded(previous => previous === key ? null : key); }
    function applyPaste() {
        if (locked) return;
        try {
            setDraft(depositing ? parseDepositPaste(paste) : Object.fromEntries(Object.entries(parseWithdrawalPaste(paste)).map(([key, value]) => [key, formatDraftAmount(value)])));
            setPasteError("");
            setPaste("");
            setPasteOpen(false);
        } catch (error) { setPasteError(error instanceof Error ? error.message : String(error)); }
    }

    return <div className="min-w-0">
        <div className="rounded-md border border-border bg-card overflow-hidden">
            <table className="w-full text-sm tabular-nums table-fixed">
                <thead className="text-xs text-muted-foreground bg-muted/30">
                    <tr>
                        <th scope="col" className="text-left font-medium pl-2 pr-1 py-px w-[30%] sm:w-[29%]">
                            {showBreakdown ? <Dialog>
                                <DialogTrigger asChild>
                                    <Button type="button" size="sm" variant="ghost" className="max-sm:h-8 px-1 gap-1 text-xs"
                                        aria-label="Compare balance breakdown" title="Compare all balance categories">
                                        <Table2 size={14} aria-hidden />Breakdown
                                    </Button>
                                </DialogTrigger>
                                <DialogContent aria-describedby={undefined} className="sm:w-max sm:max-w-[min(56rem,calc(100%-2rem))] min-w-0">
                                    <DialogTitle className="pr-8">Balance breakdown</DialogTitle>
                                    <ResourceBreakdownMatrix label="Balance by resource and category" resources={comparisonResources} resourceKeys={balanceResourceKeys} columns={columns} />
                                </DialogContent>
                            </Dialog> : <span className="px-1">Resource</span>}
                        </th>
                        {balance && <th scope="col" className="text-right font-medium px-1 py-px">
                            <div className="flex items-center justify-end gap-0.5 leading-tight"><span>Deposit balance</span><ResourceVectorCopyButton values={balance.total} resourceKeys={balanceResourceKeys} label="Copy balance amounts" className="h-6 w-6 max-sm:h-8" /></div>
                        </th>}
                        {canEdit && <th scope="col" className="font-medium px-1 sm:px-2 py-px w-[37%] sm:w-[38%]">
                            <div className="flex items-center justify-end gap-0 sm:gap-1 leading-none max-[360px]:flex-wrap">
                                <span>{actionLabel}</span>
                                <Dialog open={pasteOpen} onOpenChange={open => { setPasteOpen(open); if (!open) setPasteError(""); }}>
                                    <DialogTrigger asChild>
                                        <Button type="button" variant="ghost" size="icon" className="max-sm:h-9 w-6 sm:w-6 text-muted-foreground hover:text-foreground"
                                            aria-label={depositing ? "Paste deposit amounts" : "Paste amounts"} title="Paste resource amounts" disabled={locked}
                                            onClick={() => { pasteOrigin.current = null; }}>
                                            <ClipboardPaste size={15} aria-hidden />
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent aria-describedby={undefined}
                                        className="sm:max-w-sm"
                                        onCloseAutoFocus={event => {
                                            if (pasteOrigin.current) {
                                                event.preventDefault();
                                                pasteOrigin.current.focus();
                                                pasteOrigin.current = null;
                                            }
                                        }}>
                                        <DialogTitle className="pr-8">Paste {depositing ? "deposit" : "withdrawal"} amounts</DialogTitle>
                                        <Textarea aria-label="Resource amounts to paste" autoFocus
                                            value={paste} onChange={event => { setPaste(event.target.value); setPasteError(""); }}
                                            className="rounded-md font-mono min-h-24"
                                            placeholder="{money=1000,food=20}" disabled={locked} />
                                        {pasteError && <p role="alert" className="text-sm text-destructive">{pasteError}</p>}
                                        <DialogFooter>
                                            <Button type="button" size="lg" disabled={locked || !paste.trim()} onClick={applyPaste}>Replace amounts</Button>
                                        </DialogFooter>
                                    </DialogContent>
                                </Dialog>
                                <Button type="button" size="icon" variant="ghost" className="h-9 w-7 sm:h-7 sm:w-7 text-muted-foreground hover:text-foreground"
                                    aria-label={`Clear ${depositing ? "deposit" : "withdrawal"} amounts`} title={`Clear ${depositing ? "deposit" : "withdrawal"} amounts`} disabled={locked || !Object.values(draft).some(value => value.trim())}
                                    onClick={() => setDraft({})}><RotateCcw size={14} aria-hidden /></Button>
                            </div>
                        </th>}
                    </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                    {visibleResources.map(({ key, index, label }) => {
                        const quantity = balance?.total[index];
                        const value = canEdit ? draft[key] ?? "" : "";
                        const amount = readQuantity(value);
                        const bad = amount === null;
                        const over = !depositing && quantity !== undefined && amount !== null && amount > 0 && amount > quantity;
                        const open = expanded === key;
                        const detailId = `bank-breakdown-${balance?.id}-${key}`;
                        const fullBalance = quantity === undefined ? "" : amountFromBalance(quantity);
                        return <Fragment key={key}>
                            <tr className={amount && amount > 0 ? "bg-primary/5" : ""}>
                                <th scope="row" className="text-left font-medium pl-2 pr-1 py-px break-words">
                                    {showBreakdown ? <button type="button" onClick={() => toggleBreakdown(key)}
                                        className="flex items-center gap-1 min-h-9 sm:min-h-7 w-full rounded-sm text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        aria-label={`${label} balance breakdown`} aria-controls={detailId} aria-expanded={open}
                                        title={`${label} balance breakdown`}>
                                        <ChevronDown size={14} className={`shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
                                        <span className="min-w-0 break-words">{label}</span>
                                    </button> : <span className="px-1">{label}</span>}
                                </th>
                                {balance && <td className={`text-right px-1 sm:px-2 py-px text-xs sm:text-sm wrap-anywhere ${quantity !== undefined && quantity < 0 ? "text-destructive" : ""}`}>
                                    {!depositing && canWithdraw && fullBalance && Number(fullBalance) > 0 ? <button type="button" disabled={locked}
                                        className="flex w-full min-h-9 sm:min-h-7 items-center justify-end gap-0.5 rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                                        aria-label={`Use ${label} balance (${formatBankQuantity(key, quantity)})`} title={`Use ${formatBankQuantity(key, Number(fullBalance))}`}
                                        onClick={() => setDraft(previous => ({ ...previous, [key]: formatDraftAmount(fullBalance) }))}>
                                        <span className="min-w-0 wrap-anywhere underline decoration-dotted underline-offset-4"><BankAmountText value={formatBankQuantity(key, quantity)} /></span>
                                        <ArrowRight size={12} aria-hidden className="shrink-0 text-muted-foreground" />
                                    </button> : <BankAmountText value={formatBankQuantity(key, quantity)} />}
                                </td>}
                                {canEdit && <td className="px-1 sm:px-2 py-px">
                                    <Input aria-label={`${actionLabel} ${label}`} aria-invalid={bad || undefined}
                                        disabled={locked} inputMode="decimal" type="text" autoComplete="off"
                                        value={value} placeholder="0"
                                        className={`min-w-0 max-sm:h-9 text-right tabular-nums ${bad ? "border-destructive" : over ? "border-amber-500" : ""}`}
                                        onBlur={() => setDraft(previous => {
                                            if (previous[key] === undefined) return previous;
                                            const formatted = formatQuantity(previous[key]);
                                            return formatted === previous[key] ? previous : { ...previous, [key]: formatted };
                                        })}
                                        onChange={event => { const value = event.currentTarget.value; setDraft(previous => ({ ...previous, [key]: value })); }}
                                        onPaste={event => {
                                            const text = event.clipboardData.getData("text");
                                            // A copied map is a vector, not a quantity for this field.
                                            if (!locked && (text.includes("=") || text.trim().startsWith("{") || depositing && /^[A-Za-z]+\s*:/.test(text.trim()))) {
                                                event.preventDefault();
                                                pasteOrigin.current = event.currentTarget;
                                                setPaste(text);
                                                setPasteError("");
                                                setPasteOpen(true);
                                            }
                                        }} />
                                </td>}
                            </tr>
                            {open && showBreakdown && <tr id={detailId}><td colSpan={1 + Number(!!balance) + Number(canEdit)}>
                                <ResourceBreakdown columns={columns} resource={{ key, index, label }} />
                            </td></tr>}
                        </Fragment>;
                    })}
                </tbody>
            </table>
        </div>
        {focused && visibleResources.length !== bankResources.length && <Button size="sm" variant="ghost" className="mt-1" onClick={() => setShowAll(true)}>All resources</Button>}
        {canEdit && hasReview && <div className="sticky bottom-2 z-10 mt-2 lg:hidden flex justify-end pointer-events-none">
            <Button type="button" variant="secondary" size="touch" className="pointer-events-auto shadow-md" onClick={onReview}>{reviewCount ? `Review (${reviewCount})` : "Review amounts"}<ChevronDown size={16} aria-hidden /></Button>
        </div>}
    </div>;
}

const MessageList = ({ values }: { values: readonly string[] }) => values.length > 0 &&
        <ul className="list-disc pl-4 space-y-1">{values.map((message, index) => <li key={index} className="whitespace-pre-wrap break-words"><MarkupRenderer content={bankMessageMarkup(message)} /></li>)}</ul>;

export function TransferResult({ result, children }: { result: WebTransferResult; children?: ReactNode }) {
    const incomplete = result.status === "SENT_TO_ALLIANCE_BANK";
    const fallback = result.status_success
        ? result.status === "ESCROWED" ? "Funds placed in escrow"
            : "Withdrawal successful"
        : "Withdrawal not completed";
    const messages = (result.messages ?? []).filter(message => message.trim() && message.trim() !== result.status_msg?.trim());
    // Condense only the source-defined authorization lock and incomplete-route
    // outcome; preserve their full responses for inspection.
    const lock = !result.status_success && result.status === "AUTHORIZATION" &&
        result.status_msg === "You are not authorized to make that request"
        ? lockedNationAccount(messages.map(message => message.trim())) : undefined;
    const ordinaryMessages = lock ? messages.filter(message => !lock.messages.includes(message.trim())) : messages;
    const lockedAccount = lock?.target === `nation:${result.receiver_id}` && result.receiver_name
        ? `${result.receiver_name}’s account` : "this account";
    return <div role="alert" className={`rounded-lg border p-3 space-y-2 text-sm ${result.status === "SUCCESS" && result.status_success ? "border-green-500/60" : incomplete || result.status_success ? "border-amber-500/60" : "border-destructive"}`}>
        <h3 className="font-semibold whitespace-pre-wrap break-words">{incomplete ? "Transfer incomplete" : lock ? "Transfers locked" : result.status_msg || fallback}</h3>
        {lock && <p>A server admin must unlock {lockedAccount} after a transfer error.</p>}
        {incomplete && <p>Some funds moved, but delivery to {result.receiver_name || "the recipient"} is not confirmed.</p>}
        {(incomplete || result.status_success) && <div className="space-y-1">
            <h4 className="text-xs font-medium text-muted-foreground">{incomplete ? "Requested amount" : result.status === "ESCROWED" ? "Held amount" : "Transferred amount"}</h4>
            <dl className="space-y-1 tabular-nums">
                {bankResources.filter(resource => result.amount?.[resource.index] > 0).map(({ key, index, label }) =>
                    <div key={key} className="flex justify-between gap-2"><dt>{label}</dt><dd className="min-w-0 text-right wrap-anywhere"><BankAmountText value={formatBankQuantity(key, result.amount[index])} /></dd></div>)}
            </dl>
        </div>}
        {!incomplete && <MessageList values={ordinaryMessages} />}
        {children}
        {(lock || incomplete) && <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1">Server response</summary>
            <div className="mt-1 space-y-1"><p className="whitespace-pre-wrap break-words">{result.status_msg}</p><MessageList values={messages} /></div>
        </details>}
    </div>;
}
