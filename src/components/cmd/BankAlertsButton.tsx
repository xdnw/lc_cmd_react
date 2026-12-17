import { useEffect, useState } from "react";
import { parseTimediffMs } from "@/lib/temporal";
import { validateNumberInput } from "./field/argValidation";
import { Bell, RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import QueryComponent from "./QueryComponent";
import CommandActionButton from "./CommandActionButton";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";
import { bankAlertDraft, bankAlertSubscribe, bankSubjectValue, exactBankSubjects, type BankAlertDirection, type BankAlertKind, type BankAlertSubject } from "./bankAlerts";

const kinds = [{ value: "nation", label: "Nations" }, { value: "alliance", label: "Alliances" }, { value: "all", label: "All transfers" }] as const;
const directions = [{ value: "send", label: "Sends" }, { value: "receive", label: "Receives" }] as const;
const noArgs = {};

function SubscriptionEditor({ subject, initialDirection, onBusy }: { subject?: BankAlertSubject; initialDirection: BankAlertDirection; onBusy: (busy: boolean) => void }) {
    const [kind, setKind] = useState<BankAlertKind>(subject?.kind ?? "nation");
    const [selections, setSelections] = useState({ nation: subject?.kind === "nation" ? bankSubjectValue(subject) : "",
        alliance: subject?.kind === "alliance" ? bankSubjectValue(subject) : "" });
    const [direction, setDirection] = useState(initialDirection);
    const [threshold, setThreshold] = useState("");
    const [duration, setDuration] = useState("7d");
    const [busy, setBusy] = useState(false);
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const selection = kind === "all" ? "*" : selections[kind];
    const args = bankAlertDraft(kind, selection, direction, threshold, duration);
    const invalidSubjects = Boolean(selection) && !exactBankSubjects(kind, selection);
    const invalidAmount = !!threshold.trim() && !validateNumberInput(threshold, { isFloat: false, min: 0, max: Number.MAX_SAFE_INTEGER }).isValid;
    const durationMs = parseTimediffMs(duration);
    const invalidDuration = !!duration.trim() && (durationMs == null || !Number.isSafeInteger(durationMs) || durationMs <= 0);
    return <div className="space-y-3">
        <fieldset disabled={busy} className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">Watch</span>
                <CompactSegmentedControl ariaLabel="Transfer subjects" options={kinds} value={kind} onChange={setKind} />
            </div>
            {kind !== "all" && <div role="group" aria-label={kind === "nation" ? "Nations to watch" : "Alliances to watch"} className="min-w-0">
                <QueryComponent key={kind} element={kind === "nation" ? "DBNation" : "DBAlliance"} multi argName="nation_or_alliances"
                    initialValue={selection} setOutputValue={(_, value) => setSelections(old => ({ ...old, [kind]: value }))} />
                {invalidSubjects && <p role="alert" className="text-xs text-destructive">Choose up to 15 individual {kind === "nation" ? "nations" : "alliances"}.</p>}
            </div>}
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">When</span>
                {kind === "all" ? <span className="text-sm">Either direction</span> :
                    <CompactSegmentedControl ariaLabel="Transfer direction" options={directions} value={direction} onChange={setDirection} />}
            </div>
            <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 space-y-1 text-sm font-medium">Value over ($)
                    <Input value={threshold} inputMode="decimal" placeholder="e.g. 100m" onChange={event => setThreshold(event.target.value)}
                        aria-invalid={invalidAmount || undefined} className="w-full pointer-coarse:min-h-10" />
                    {invalidAmount && <span className="block text-xs text-destructive">Enter a nonnegative whole amount.</span>}
                </label>
                <label className="min-w-0 space-y-1 text-sm font-medium">Duration
                    <Input value={duration} placeholder="e.g. 7d, 12h" onChange={event => setDuration(event.target.value)}
                        aria-invalid={invalidDuration || undefined} className="w-full pointer-coarse:min-h-10" />
                    {invalidDuration && <span className="block text-xs text-destructive">Enter a positive duration (e.g. 7d).</span>}
                </label>
            </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
            <CommandActionButton command={bankAlertSubscribe} args={args ?? {}} label="Set bank alert"
                disabled={!args || busy} showResultDialog={false} inlineResultTarget={resultTarget} onPendingChange={pending => { setBusy(pending); onBusy(pending); }} />
        </div>
        <div ref={setResultTarget} className="empty:hidden" />
        <p className="text-xs text-muted-foreground">Setting an alert replaces any existing alert for the same subject.</p>
    </div>;
}

function Subscriptions({ onBusy }: { onBusy: (busy: boolean) => void }) {
    const { showDialog } = useDialog();
    const { run, runId, isPending, messages, latestResult, generation } = useCommandExecution({ command: "alerts bank list", values: noArgs });
    const [removal, setRemoval] = useState<CommandActionResult>();
    const [removing, setRemoving] = useState(false);
    // A fresh list is read when the view is opened, never inferred from local drafts.
    useEffect(() => { run(); }, [run]);
    return <div className="space-y-2">
        <div className="flex justify-end items-center gap-2">
            <Button variant="ghost" size="sm" className="pointer-coarse:min-h-10" disabled={isPending || removing} onClick={run}><RefreshCw size={14} /> Refresh</Button>
        </div>
        {removal && <RenderResponse jsonArr={removal.messages} result={removal} generation={generation} showDialog={showDialog} commandsDisabled />}
        <RenderResponse key={runId} jsonArr={messages} result={latestResult} pending={isPending} generation={generation}
            showDialog={showDialog} onPendingChange={pending => { setRemoving(pending); onBusy(pending); }} onComplete={result => { setRemoval(result); run(); }} />
    </div>;
}

function BankAlertsDialog({ subject, initialDirection, start }: { subject?: BankAlertSubject; initialDirection: BankAlertDirection; start: "subscribe" | "list" }) {
    const [tab, setTab] = useState<string>(start);
    const [visitedEditor, setVisitedEditor] = useState(start === "subscribe");
    const [working, setWorking] = useState(false);
    const changeTab = (value: string) => { if (working) return; if (value === "subscribe") setVisitedEditor(true); setTab(value); };
    return <Tabs value={tab} onValueChange={changeTab} preloadStrategy="none">
        <TabsList aria-label="Bank alerts" className="mb-3">
            <TabsTrigger value="subscribe" disabled={working && tab !== "subscribe"}>Set alert</TabsTrigger>
            <TabsTrigger value="list" disabled={working && tab !== "list"}>My subscriptions</TabsTrigger>
        </TabsList>
        <TabsContent value="subscribe" forceMount={visitedEditor}><SubscriptionEditor subject={subject} initialDirection={initialDirection} onBusy={setWorking} /></TabsContent>
        <TabsContent value="list"><Subscriptions onBusy={setWorking} /></TabsContent>
    </Tabs>;
}

export default function BankAlertsButton({ subject, initialDirection = "send", start = "subscribe", label = "Bank alerts", compactOnNarrow = false, open, onOpenChange, hideTrigger = false }: {
    subject?: BankAlertSubject; initialDirection?: BankAlertDirection; start?: "subscribe" | "list"; label?: string; compactOnNarrow?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void; hideTrigger?: boolean;
}) {
    const { session, scopeVersion, scopePending, scopeUnavailable } = useSession();
    if (!session?.user_valid || !session.guild || scopePending || scopeUnavailable) return null;
    return <Dialog key={scopeVersion + ":" + session.user + ":" + session.guild} open={open} onOpenChange={onOpenChange}>
        {!hideTrigger && <DialogTrigger asChild>
            <Button variant="ghost" size="sm" className={compactOnNarrow ? "pointer-coarse:min-h-9 max-sm:h-9 max-sm:w-9 max-sm:px-0" : "pointer-coarse:min-h-9"} aria-label={label} title={label}><Bell size={15} aria-hidden /><span className={compactOnNarrow ? "max-sm:sr-only" : undefined}>{label}</span></Button>
        </DialogTrigger>}
        <DialogContent aria-describedby={undefined} className="sm:max-w-lg max-h-[85dvh] overflow-y-auto">
            <DialogTitle>Bank alerts</DialogTitle>
            <BankAlertsDialog subject={subject} initialDirection={initialDirection} start={start} />
        </DialogContent>
    </Dialog>;
}
