import { useEffect, useRef, useState } from "react";
import { Bell, ExternalLink, RefreshCw } from "lucide-react";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { RenderResponse, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { confirmedBeigeRemoval, listedBeigeReminders, type BeigeReminder } from "./beigeReminderResult";

const LIST = "alerts beige beigereminders";
const REMOVE = "alerts beige removebeigereminder";
const NO_ARGS = {};

function ReminderList({ ownId, close }: { ownId: number; close: () => void }) {
    const { showDialog } = useDialog();
    const [review, setReview] = useState<number>();
    const [submitted, setSubmitted] = useState<BeigeReminder>();
    const list = useCommandExecution({ command: LIST, values: NO_ARGS });
    const removal = useCommandExecution({ command: REMOVE, values: NO_ARGS, onComplete: () => {
        setReview(undefined);
        // Refresh even on a refusal or unconfirmed outcome; the command
        // response and readback are separate, never an optimistic deletion.
        list.run();
    } });
    const initialRead = useRef(false);
    useEffect(() => {
        if (initialRead.current) return;
        initialRead.current = true;
        list.run();
    }, [list.run]);
    const reminders = listedBeigeReminders(list.latestResult, ownId);
    const busy = list.isPending || removal.isPending;
    const reload = () => { setReview(undefined); list.run(); };
    return <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between gap-1">
            <span role="status" className="text-xs text-muted-foreground">{reminders && !busy ? `${reminders.length} reminder${reminders.length === 1 ? "" : "s"}` : list.isPending ? "Loading reminders…" : removal.isPending ? "Removing…" : ""}</span>
            <Button variant="ghost" size="sm" className="[@media(pointer:coarse)]:min-h-8" disabled={busy} onClick={reload}><RefreshCw className={`size-3.5 ${list.isPending ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh</Button>
        </div>
        {reminders && !list.isPending ? reminders.length ? <ul className="divide-y rounded-md border">
            {reminders.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1.5">
                <div className="min-w-0 flex-1">
                    <a href={row.url} target="_blank" rel="noreferrer" className="break-words text-sm font-medium hover:underline">{row.name} <ExternalLink className="inline size-3 text-muted-foreground" aria-hidden="true" /></a>
                    <div className="break-words text-xs text-muted-foreground">{row.details.replace(/^AA:0(?=\s|$)/, "No alliance").replace(/ beige:/, " · Beige ").replace(/ vm=/, " · VM ") || `Nation #${row.id}`}</div>
                </div>
                {review === row.id ? <div className="flex flex-wrap items-center gap-1">
                    <Button size="sm" variant="destructive" className="[@media(pointer:coarse)]:min-h-8" disabled={busy} aria-label={`Confirm removal of ${row.name} reminder`}
                        onClick={() => { setSubmitted(row); removal.runRequest({ command: REMOVE, values: { nationsToRemove: row.url } }); }}>Confirm remove</Button>
                    <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-8" disabled={busy} onClick={() => setReview(undefined)}>Cancel</Button>
                </div> : <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-8" disabled={busy || review !== undefined} aria-label={`Remove ${row.name} reminder`}
                    onClick={() => { removal.clear(); setReview(row.id); }}>Remove</Button>}
            </li>)}
        </ul> : <p className="text-sm text-muted-foreground">No beige reminders set.</p> : null}
        {reminders === undefined && !list.isPending && list.latestResult && <RenderResponse key={list.runId} jsonArr={list.messages}
            result={list.latestResult} generation={list.generation} commandsDisabled showDialog={showDialog} />}
        {reminders && reminders.length > 0 && <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Full reminder details</summary>
            <RenderResponse key={list.runId} jsonArr={list.messages} result={list.latestResult} generation={list.generation} showDialog={showDialog} />
        </details>}
        {(removal.isPending || removal.latestResult) && <div aria-label="Removal result" className="border-t pt-1">
            {submitted && confirmedBeigeRemoval(removal.latestResult, submitted) ? <p role="status" className="text-sm">Removed reminder for <a href={submitted.url} target="_blank" rel="noreferrer" className="hover:underline">{submitted.name}</a>.</p> :
                <RenderResponse key={removal.runId} jsonArr={removal.messages} result={removal.latestResult} generation={removal.generation}
                    pending={removal.isPending} commandsDisabled showDialog={showDialog} />}
        </div>}
        <details className="border-t pt-1">
            <summary className="cursor-pointer text-sm font-medium">Automatic beige alerts</summary>
            <div className="mt-1 flex flex-wrap gap-1">
                <CommandLauncherButton commandPath={["alerts", "beige", "test_auto"]} onClick={close} disabled={busy} size="sm" variant="outline">Test alerts</CommandLauncherButton>
                <CommandLauncherButton commandPath={["alerts", "beige", "beigealertrequiredloot"]} onClick={close} disabled={busy} size="sm" variant="ghost">Loot threshold</CommandLauncherButton>
                <CommandLauncherButton commandPath={["alerts", "beige", "beigealertrequiredstatus"]} onClick={close} disabled={busy} size="sm" variant="ghost">Discord status</CommandLauncherButton>
                <CommandLauncherButton commandPath={["alerts", "beige", "setbeigealertscoreleeway"]} onClick={close} disabled={busy} size="sm" variant="ghost">Score leeway</CommandLauncherButton>
                <CommandLauncherButton commandPath={["alerts", "beige", "beigealertmode"]} onClick={close} disabled={busy} size="sm" variant="ghost">Alert mode</CommandLauncherButton>
            </div>
            <p className="text-xs text-muted-foreground">No alerts clears all saved beige reminders. Enabling alerts can clear opt-outs in other Discord servers.</p>
        </details>
    </div>;
}

export default function BeigeReminderManagement({ ownId }: { ownId: number }) {
    const [open, setOpen] = useState(false);
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-8">
            <Bell className="size-3.5" aria-hidden="true" /> Beige reminders
        </Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,550px)] max-h-[88dvh] overflow-y-auto gap-1 p-3">
            <DialogHeader className="pr-10 text-left"><DialogTitle className="text-base">My beige reminders</DialogTitle></DialogHeader>
            <ReminderList ownId={ownId} close={() => setOpen(false)} />
        </DialogContent>}
    </Dialog>;
}
