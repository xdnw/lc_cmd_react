import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type SyntheticEvent } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import ArgInput from "@/components/cmd/ArgInput";
import { validateNumberInput } from "@/components/cmd/field/argValidation";
import CommandActionButton from "@/components/cmd/CommandActionButton";
import { shouldReadback, type CommandActionResult } from "@/components/cmd/useCommandExecution";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { BALANCE, RECORDS } from "@/lib/endpoints";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { CM, type TypeBreakdown, type CommandArguments } from "@/utils/Command";
import { COMMANDS } from "@/lib/commands";
import { parseMapStringDetailed } from "@/utils/MapParser";
import { Link } from "react-router-dom";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { bankResources, formatBankQuantity, type WithdrawalDraft } from "./withdrawal";
import { bankResourceMapBreakdown } from "@/components/cmd/bankResourceArguments";
import { depositAmountMap, readDepositAmount } from "./depositAmounts";

const path: ["bank", "deposit"] = ["bank", "deposit"];
type DepositArgs = CommandArguments<typeof COMMANDS.commands, typeof path>;
type Field = keyof DepositArgs;
type Mode = "amount" | "reserve";
const methods = [{ value: "amount", label: "Exact amounts" }, { value: "reserve", label: "Keep a reserve" }] as const;
const deliveries = [{ value: "game", label: "In P&W" }, { value: "api", label: "Via API" }] as const;
type Draft = Partial<Record<Field, string>>;
const metadata = new Map(CM.get(path).getArguments().map(arg => [arg.name, arg]));
// P&W bank mutations have no credits field. Restrict the existing keyed
// editor's metadata for this activity without changing the shared resource type.
function bankBreakdown(name: Field): TypeBreakdown {
    return bankResourceMapBreakdown(metadata.get(name)!.getTypeBreakdown());
}
const reserveMaps = [
    ["keepTotal", "Total reserve"],
    ["keepPerCity", "Reserve per city"],
    ["raws_days_by_resource", "Consumption days by resource"],
    ["unitResources", "Unit purchases"],
] as const;
type ReserveMap = typeof reserveMaps[number][0];
const bankFields = new Map<Field, TypeBreakdown>(["amount", ...reserveMaps.map(([name]) => name), "note"].map(name => [name as Field, bankBreakdown(name as Field)]));

function mapAmounts(name: Field, value: string | undefined): number[] | null {
    if (!value) return [];
    const breakdown = bankFields.get(name)!;
    const parsed = parseMapStringDetailed(value, breakdown.child![0], breakdown.child![1]);
    if (!parsed.entries) return null;
    const allowed = new Set(breakdown.child![0].getOptionData().options);
    const seen = new Set<string>();
    const values: number[] = [];
    for (const entry of parsed.entries) {
        const [key, text] = Object.entries(entry)[0];
        if (!allowed.has(key) || seen.has(key) || !text.trim()) return null;
        seen.add(key);
        const amount = Number(text);
        if (!Number.isFinite(amount) || amount < 0 ||
            (name === "raws_days_by_resource" && amount < 1 / 12) ||
            (name === "unitResources" && (!Number.isInteger(amount) || amount > 2147483647))) return null;
        values.push(amount);
    }
    return values;
}

function normalizedWarchestFactor(value: string): string | null {
    const validation = validateNumberInput(value, { isFloat: true, min: Number.MIN_VALUE });
    return validation.isValid && validation.normalizedValue ? validation.normalizedValue : null;
}

// Only these explicitly self-service arguments can reach the command. A
// sheet may introduce other nations in the backend; force is server review only.
export function selfDepositArgs(nationId: number, mode: Mode, draft: Draft): DepositArgs | null {
    if (!Number.isSafeInteger(nationId) || nationId <= 0) return null;
    const args: DepositArgs = { nations: `nation:${nationId}` };
    if (mode === "amount") {
        if (!mapAmounts("amount", draft.amount)?.some(n => n > 0)) return null;
        args.amount = draft.amount;
    } else {
        let hasRule = false;
        if (draft.keepWarchestFactor !== undefined) {
            const factor = normalizedWarchestFactor(draft.keepWarchestFactor);
            if (factor === null) return null;
            args.keepWarchestFactor = factor;
            hasRule = true;
        }
        if (draft.rawsDays?.trim()) {
            const days = Number(draft.rawsDays);
            if (!Number.isFinite(days) || days < 1 / 12) return null;
            args.rawsDays = draft.rawsDays;
            hasRule = true;
        }
        for (const [key] of reserveMaps) {
            if (!draft[key]) continue;
            const amounts = mapAmounts(key, draft[key]);
            if (!amounts) return null;
            args[key] = draft[key];
            hasRule ||= amounts.some(n => n > 0);
        }
        if (!hasRule) return null;
        if (args.rawsDays || args.raws_days_by_resource) {
            // These are Locutus's two mutually exclusive consumption cash options.
            if (draft.rawsNoCash === "true") args.rawsNoCash = "true";
            else if (draft.rawsNoDailyCash === "true") args.rawsNoDailyCash = "true";
        }
        if (args.unitResources && draft.units_no_cash === "true") args.units_no_cash = "true";
    }
    if (draft.note) args.note = draft.note;
    for (const key of ["useApi", "mailResults", "dm"] as const) {
        if (draft[key] === "true") args[key] = "true";
    }
    if ((args.dm || args.mailResults) && draft.customMessage?.trim()) args.customMessage = draft.customMessage;
    return args;
}

// Extract only the bank URL actually returned by the single-nation command.
// Do not infer a transfer, reconstruct amounts or navigate automatically.
export function returnedDepositLink(result: CommandActionResult): string | undefined {
    if (result.status !== "success" && result.status !== "output") return undefined;
    for (const frame of result.messages) {
        if (typeof frame.content !== "string") continue;
        const match = /\*\*deposit url\*\*:\s*<(https:\/\/[^<>\r\n]+)>/i.exec(frame.content);
        if (!match) continue;
        try {
            // The Java command inserts the legacy note directly into the path. Encode that
            // returned value, otherwise # begins a URL fragment and loses the quantities.
            const href = match[1].replace(/(&d_note=)([^&]*)(?=&d_[a-z]+=|$)/i, (_, key, note) => key + (/[#\s]/.test(note) ? encodeURIComponent(note) : note));
            const url = new URL(href);
            if (url.protocol === "https:" && !url.username && !url.password &&
                ["politicsandwar.com", "test.politicsandwar.com"].includes(url.hostname) &&
                !url.port && /^\/alliance\/id=\d+&display=bank(?:&|$)/.test(url.pathname + url.search)) return href;
        } catch { /* An unrecognized link remains in the normal command result. */ }
    }
}

type Receipt = { href?: string; amounts?: Record<string, number>; apiMessage?: string };

function depositReceipt(result: CommandActionResult, api: boolean): Receipt | undefined {
    if (result.status !== "success" && result.status !== "output") return undefined;
    const href = api ? undefined : returnedDepositLink(result);
    for (const frame of result.messages) {
        if (typeof frame.content !== "string") continue;
        if (api) {
            const line = /^- \*\*api\*\*:\s*(.+)$/im.exec(frame.content)?.[1];
            if (line) return { apiMessage: line };
        } else if (href) {
            const amounts = /\*\*deposit amount\*\*:\s*`([^`]+)`/i.exec(frame.content)?.[1];
            if (amounts && formatResourceMapText(amounts) !== "—") {
                const parsed = parseResourceMap(amounts);
                const known = new Set(bankResources.map(resource => resource.key.toLowerCase()));
                if (Object.keys(parsed).length && Object.keys(parsed).every(key => known.has(key))) return { href, amounts: parsed };
            }
        }
    }
    return href ? { href } : undefined;
}

function TypedField({ name, value, change }: { name: Field; value: string; change: (name: string, value: string) => void }) {
    const arg = metadata.get(name)!;
    return <div className="[&_[data-map-key]_input]:text-right [&_[data-map-key]_input]:tabular-nums [&_[data-map-key]_input::placeholder]:text-transparent"><ArgInput argName={name} breakdown={bankFields.get(name) ?? arg.getTypeBreakdown()} initialValue={value}
        setOutputValue={change} min={arg.arg.min} max={arg.arg.max} isOptional={arg.arg.optional} displayMode="focus-pane" /></div>;
}

function Toggle({ label, field, checked, change }: { label: string; field: Field; checked: boolean; change: (field: Field, checked: boolean) => void }) {
    const onChange = useCallback((event: ChangeEvent<HTMLInputElement>) => change(field, event.target.checked), [field, change]);
    return <label className="flex min-h-7 max-sm:min-h-9 cursor-pointer items-center gap-1.5 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={onChange} />
        <span>{label}</span>
    </label>;
}

export default function useDepositAction({ nationId, active: depositActive, disabled = false }: {
    nationId: number;
    active: boolean;
    disabled?: boolean;
}) {
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const [amountDraft, setAmountDraft] = useState<WithdrawalDraft>({});
    const [mode, setMode] = useState<Mode>("amount");
    const [draft, setDraft] = useState<Draft>({});
    const [pending, setPending] = useState(false);
    const [reviewing, setReviewing] = useState(false);
    const [runKey, setRunKey] = useState(0);
    const [requiresCheck, setRequiresCheck] = useState(false);
    const [receipt, setReceipt] = useState<Receipt>();
    const [showRaw, setShowRaw] = useState(false);
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const [openMaps, setOpenMaps] = useState<ReserveMap[]>([]);
    const fieldsRef = useRef<HTMLFieldSetElement>(null);
    const issued = useRef({ generation, api: false, reviewed: false, confirming: false, message: false });
    const previousGeneration = useRef(generation);
    const pendingRef = useRef(false);
    const amount = depositAmountMap(amountDraft);
    const args = selfDepositArgs(nationId, mode, { ...draft, amount: amount ?? undefined });
    const setField = useCallback((key: string, value: string | undefined) => {
        setDraft(previous => ({ ...previous, [key]: value }));
        setReceipt(undefined);
    }, []);
    const toggle = useCallback((key: Field, checked: boolean) =>
        setField(key, key === "keepWarchestFactor" ? checked ? "1" : undefined : checked ? "true" : ""), [setField]);
    const warchestEnabled = draft.keepWarchestFactor !== undefined;
    const warchestInvalid = warchestEnabled && normalizedWarchestFactor(draft.keepWarchestFactor!) === null;
    const active = (key: Field) => draft[key] === "true";
    const api = active("useApi");
    const consumption = Boolean(draft.rawsDays || draft.raws_days_by_resource);
    const compactReceipt = Boolean(receipt?.apiMessage || (receipt?.href && receipt.amounts));

    // Same-authority verification can interrupt an API confirmation after it
    // reached Locutus. Do not let a fresh epoch silently invite another deposit.
    useEffect(() => {
        if (previousGeneration.current === generation) return;
        previousGeneration.current = generation;
        if (pendingRef.current && issued.current.api && issued.current.confirming) setRequiresCheck(true);
        pendingRef.current = false;
        setPending(false);
        setReceipt(undefined);
        setReviewing(false);
        setRunKey(key => key + 1);
    }, [generation]);

    const onPendingChange = useCallback((next: boolean) => {
        if (next && issued.current.reviewed) issued.current.confirming = true;
        if (!next && pendingRef.current && issued.current.api && issued.current.confirming && issued.current.generation !== getScopeGeneration()) {
            setRequiresCheck(true);
        }
        pendingRef.current = next;
        setPending(next);
    }, []);

    const readback = useCallback((result: CommandActionResult) => {
        const requestGeneration = issued.current.generation;
        if (requestGeneration !== getScopeGeneration() || isScopeTransitioning()) return;
        if (!issued.current.api) {
            setReceipt(depositReceipt(result, false));
            setShowRaw(issued.current.message);
            return;
        }
        if (!issued.current.confirming) return; // Initial review cannot deposit via API.
        // The response can include a link and an API error at the same time.
        // Keep the verbatim result rather than interpreting success:true as settlement.
        setReceipt(depositReceipt(result, true));
        setShowRaw(issued.current.message);
        setRequiresCheck(true);
        void Promise.allSettled([BALANCE, RECORDS].map(async endpoint => {
            const filter = { queryKey: [endpoint.endpoint.name, {}], exact: true };
            if (client.isFetching(filter)) await client.refetchQueries(filter, { cancelRefetch: false });
            if (requestGeneration === getScopeGeneration() && !isScopeTransitioning()) await client.invalidateQueries(filter);
        }));
    }, [client]);

    const edit = useCallback(() => { setReviewing(false); setRunKey(key => key + 1); setReceipt(undefined); }, []);
    const acknowledge = useCallback(() => setRequiresCheck(false), []);
    const changeMode = useCallback((next: Mode) => {
        if (pending || disabled || reviewing) return;
        setMode(next);
        setReceipt(undefined);
    }, [pending, disabled, reviewing]);
    const changeDelivery = useCallback((next: "game" | "api") => {
        if (!pending && !disabled && !reviewing) toggle("useApi", next === "api");
    }, [toggle, pending, disabled, reviewing]);
    const changeWarchestFactor = useCallback((event: ChangeEvent<HTMLInputElement>) => setField("keepWarchestFactor", event.target.value), [setField]);
    const changeDays = useCallback((event: ChangeEvent<HTMLInputElement>) => setField("rawsDays", event.target.value), [setField]);
    const changeMessage = useCallback((event: ChangeEvent<HTMLInputElement>) => setField("customMessage", event.target.value), [setField]);
    const changeMap = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const key = reserveMaps.find(([name]) => name === event.currentTarget.dataset.reserve)?.[0];
        if (!key) return;
        // The shared numeric editor only emits valid values. Keep an invalid
        // draft visible rather than unmounting it and silently using the last value.
        if (openMaps.includes(key)) {
            const invalid = event.currentTarget.parentElement?.querySelector<HTMLElement>("input.border-destructive, [aria-invalid=true]");
            if (invalid) { invalid.focus(); return; }
        }
        setOpenMaps(previous => previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key]);
    }, [openMaps]);
    const changeCash = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
        const value = event.target.value;
        setDraft(previous => ({
            ...previous, rawsNoCash: value === "cap" ? "true" : "", rawsNoDailyCash: value === "login" ? "true" : "",
        }));
    }, []);
    const toggleRaw = useCallback((event: SyntheticEvent<HTMLDetailsElement>) => {
        if (compactReceipt) setShowRaw(event.currentTarget.open);
    }, [compactReceipt]);
    const canSubmit = useCallback(() => {
        if (!depositActive || !args || requiresCheck || disabled || generation !== getScopeGeneration() || isScopeTransitioning()) return false;
        const invalid = Array.from(fieldsRef.current?.querySelectorAll<HTMLElement>("input.border-destructive, [aria-invalid=true]") ?? [])
            .find(element => !element.closest("[data-deposit-mode][hidden]"));
        if (!invalid) return true;
        const details = invalid.closest("details");
        if (details) details.open = true;
        invalid.focus();
        return false;
    }, [args, requiresCheck, disabled, generation, depositActive]);
    const onStart = useCallback(() => {
        issued.current = { generation, api, reviewed: false, confirming: false, message: Boolean(draft.mailResults || draft.dm) };
        setReceipt(undefined);
        setShowRaw(false);
        setReviewing(true);
    }, [api, generation, draft.mailResults, draft.dm]);
    const restoreDesktopContext = useCallback(() => {
        if (!window.matchMedia("(min-width: 1024px)").matches) return;
        requestAnimationFrame(() => {
            const workspace = resultTarget?.closest<HTMLElement>("[data-bank-workspace]");
            if (workspace && workspace.getBoundingClientRect().height < window.innerHeight) workspace.scrollIntoView({ block: "nearest" });
        });
    }, [resultTarget]);
    const onComplete = useCallback((result?: CommandActionResult) => {
        if (result?.status === "action") issued.current.reviewed = true;
        restoreDesktopContext();
    }, [restoreDesktopContext]);
    useEffect(() => { if (receipt) restoreDesktopContext(); }, [receipt, restoreDesktopContext]);
    const onError = useCallback((result: CommandActionResult) => {
        if (issued.current.api && issued.current.confirming && !shouldReadback(result)) readback(result);
    }, [readback]);

    const top = <fieldset disabled={pending || disabled || reviewing} className="min-w-0 disabled:opacity-60">
        <CompactSegmentedControl ariaLabel="Deposit method" value={mode} options={methods} onChange={changeMode}
            optionClassName="h-6 text-xs px-2 max-sm:px-1.5 max-sm:h-8" />
    </fieldset>;
    const panel = <div className="min-w-0 rounded-md border border-border bg-card p-2.5 space-y-2">
            <div className="min-w-0 space-y-2">
                <fieldset ref={fieldsRef} disabled={pending || disabled} hidden={reviewing} className={`min-w-0 space-y-2 ${reviewing ? "hidden" : ""}`}>
                    {mode === "amount" && amount === null && <p role="alert" className="text-xs text-destructive">Check the highlighted deposit amounts.</p>}
                    <div data-deposit-mode="reserve" hidden={mode !== "reserve"} className="space-y-1">
                        <h2 className="text-sm font-semibold">Stockpile reserve</h2>
                        <div className="flex items-center justify-between gap-2">
                            <Toggle label="Keep alliance warchest" field="keepWarchestFactor" checked={warchestEnabled} change={toggle} />
                            <div className="flex shrink-0 items-center gap-1">
                                <Input aria-label="Warchest multiplier" aria-invalid={warchestInvalid || undefined}
                                    className="w-20 max-sm:h-9 text-right tabular-nums" inputMode="decimal" disabled={!warchestEnabled}
                                    value={draft.keepWarchestFactor ?? "1"} onChange={changeWarchestFactor} />
                                <span aria-hidden className="text-sm text-muted-foreground">×</span>
                            </div>
                        </div>
                        {warchestInvalid && <p role="alert" className="text-xs text-destructive">Enter a valid multiplier greater than zero.</p>}
                        <label className="flex items-center justify-between gap-2 text-sm">
                            <span>Days of city consumption to keep</span>
                            <Input className="w-24 max-sm:h-9 text-right tabular-nums" inputMode="decimal" placeholder="e.g. 5" value={draft.rawsDays ?? ""}
                                onChange={changeDays} />
                        </label>
                        {draft.rawsDays && (!Number.isFinite(Number(draft.rawsDays)) || Number(draft.rawsDays) < 1 / 12) &&
                            <p role="alert" className="text-xs text-destructive">Enter at least one turn (1/12 day).</p>}
                        <div className="divide-y divide-border/60 border-y border-border/60">
                            {reserveMaps.map(([key, label]) => {
                                const expanded = openMaps.includes(key);
                                return <div key={key} className="py-px">
                                    <button type="button" aria-expanded={expanded} className="flex w-full items-center justify-between gap-2 min-h-7 max-sm:min-h-9 rounded-sm text-sm text-left hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        data-reserve={key} onClick={changeMap}>
                                        <span>{label}</span><span className="inline-flex items-center gap-1 text-xs text-muted-foreground">{draft[key] ? mapAmounts(key, draft[key]) === null ? "Check" : `${mapAmounts(key, draft[key])?.length} set` : ""}<ChevronDown size={14} className={expanded ? "rotate-180" : ""} aria-hidden /></span>
                                    </button>
                                    {expanded && <div role="group" aria-label={label} className="pb-2 pt-1">
                                        <TypedField name={key} value={draft[key] ?? ""} change={setField} />
                                        {draft[key] && mapAmounts(key, draft[key]) === null && <p role="alert" className="text-xs text-destructive">Check the resource quantities for this rule.</p>}
                                        {key === "unitResources" && draft[key] && <Toggle label="Exclude money for unit purchases" field="units_no_cash" checked={active("units_no_cash")} change={toggle} />}
                                    </div>}
                                </div>;
                            })}
                        </div>
                        {consumption && <label className="flex items-center justify-between gap-2 text-sm">
                            <span>Consumption cash</span>
                            <select className="max-w-[55%] h-7 max-sm:h-9 rounded-md border border-input bg-background px-1.5 text-xs" value={active("rawsNoCash") ? "cap" : active("rawsNoDailyCash") ? "login" : ""}
                                onChange={changeCash}>
                                <option value="">Default</option>
                                <option value="login">Exclude daily bonus</option>
                                <option value="cap">No consumption cash</option>
                            </select>
                        </label>}
                        <p className="text-xs text-muted-foreground">When rules overlap, keep the largest amount per resource.</p>
                    </div>
                    <div className={`space-y-1.5 ${mode === "reserve" ? "border-t border-border pt-2" : ""}`}>
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <span className="text-sm font-medium">Deposit via</span>
                            <CompactSegmentedControl ariaLabel="Deposit delivery" value={api ? "api" : "game"} options={deliveries}
                                onChange={changeDelivery} optionClassName="h-6 text-xs px-2.5 max-sm:h-8" />
                        </div>
                        <div role="group" aria-label="Deposit note" className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm text-muted-foreground">Note <span className="text-xs">(#deposit)</span></span>
                            <div className="flex-1 min-w-32"><TypedField name="note" value={draft.note ?? ""} change={setField} /></div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3">
                            <span className="text-xs text-muted-foreground">Send link</span>
                            <Toggle label="Mail" field="mailResults" checked={active("mailResults")} change={toggle} />
                            <Toggle label="DM" field="dm" checked={active("dm")} change={toggle} />
                        </div>
                        {(active("mailResults") || active("dm")) && <label className="block text-xs font-medium">
                            Message
                            <Input className="mt-1" value={draft.customMessage ?? ""} onChange={changeMessage} />
                        </label>}
                    </div>
                </fieldset>
                {receipt?.amounts && <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium text-muted-foreground">Deposit amount</h3><TooltipProvider><BlockCopyButton getText={() => formatResourceMapText(receipt.amounts)} aria-label="Copy deposit amounts" title="Copy deposit amounts" variant="ghost" className="h-7 w-7" /></TooltipProvider></div>
                    <dl className="divide-y divide-border/60 text-sm tabular-nums">
                        {bankResources.filter(resource => receipt.amounts![resource.key.toLowerCase()] !== undefined).map(({key, label}) =>
                            <div key={key} className="flex justify-between gap-2 py-1"><dt>{label}</dt><dd className="font-semibold">{formatBankQuantity(key, receipt.amounts![key.toLowerCase()])}</dd></div>)}
                    </dl>
                </div>}
                {receipt?.href && <Button variant="default" className="max-sm:h-10" asChild>
                    <a href={receipt.href} target="_blank" rel="noopener noreferrer">Open deposit in P&amp;W <ExternalLink size={14} aria-hidden /></a>
                </Button>}
                {receipt?.apiMessage && <div className="space-y-1 border-b border-border pb-2">
                    <h3 className="text-sm font-semibold">API result</h3>
                    <MarkupRenderer content={receipt.apiMessage} />
                </div>}
                <details open={!compactReceipt || showRaw} onToggle={toggleRaw}
                    className={compactReceipt ? "border-t border-border pt-2" : "contents"}>
                    <summary className={compactReceipt ? "cursor-pointer text-xs text-muted-foreground" : "hidden"}>Full command result</summary>
                    <div ref={setResultTarget} className="empty:hidden" />
                </details>
                {requiresCheck && <div role="status" className="border-t border-border pt-2 space-y-2 text-sm">
                    <p>Check transactions before repeating an API deposit.</p>
                    <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm" variant="outline"><Link to={`${process.env.BASE_PATH}records`} target="_blank" rel="noreferrer">Transactions</Link></Button>
                        <Button size="sm" variant="ghost" disabled={pending} onClick={acknowledge}>I checked the records</Button>
                    </div>
                </div>}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-border pt-2">
                {reviewing && <Button size="sm" variant="outline" disabled={pending || requiresCheck} onClick={edit}>Edit deposit</Button>}
                <CommandActionButton key={runKey} command={path} args={args ?? { nations: `nation:${nationId}` }} label="Review deposit"
                    classes={reviewing ? "hidden" : "max-sm:h-10"} disabled={!depositActive || !args || requiresCheck || disabled} showResultDialog={false} inlineResultTarget={resultTarget}
                    canSubmit={canSubmit} onStart={onStart} onPendingChange={onPendingChange}
                    onReadback={readback} onComplete={onComplete} onError={onError} />
            </div>
        </div>;
    return { top, panel, mode, amountDraft, setAmountDraft, pending, reviewing,
        locked: pending || reviewing || requiresCheck || disabled,
        hasReview: mode === "amount" && !!amount && !reviewing && !requiresCheck,
        reviewCount: Object.values(amountDraft).filter(value => (readDepositAmount(value) ?? 0) > 0).length };
}
