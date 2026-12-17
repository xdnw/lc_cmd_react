import { useCallback, useId, useState } from "react";
import { ExternalLink, MessageSquare } from "lucide-react";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import CommandActionButton from "@/components/cmd/CommandActionButton";
import QueryComponent from "@/components/cmd/QueryComponent";
import { Button } from "@/components/ui/button";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { formatCommandString } from "@/utils/CommandParser";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";


const LIST: ["war", "room", "list"] = ["war", "room", "list"];
const CREATE: ["war", "room", "create"] = ["war", "room", "create"];
const NOTIFICATION_DEFAULTS = { pingMembers: "False", sendMail: "False" };
const isOn = (value: unknown) => typeof value === "string" && value.toLowerCase() === "true";
type Draft = Record<string, string | string[]>;
export type RoomParticipantSeed = readonly { id: number; name: string }[];

export function nationUrl(id: number) {
    return `https://politicsandwar.com/nation/id=${id}`;
}

// Bare numeric set members can fall back to an alliance if that nation no
// longer exists in Locutus. Send only explicit nation URLs, never an alias,
// filter, coalition, selected all option, or broad default.
export function exactRoomParticipants(selection: string, enemy: number): string[] | null {
    if (!selection.trim()) return [];
    const ids = selection.split(",").map(value => {
        const match = /^(?:nation:|https:\/\/politicsandwar\.com\/nation\/id=)?(\d+)$/i.exec(value.trim());
        return match ? Number(match[1]) : NaN;
    });
    if (ids.some(id => !Number.isSafeInteger(id) || id <= 0 || id === enemy)) return null;
    return [...new Set(ids)].map(nationUrl);
}

const roomAdvanced = [
    ["excludeWeakAttackers", "Filter weaker counters"],
    ["requireDiscord", "Require Discord registration"],
    ["allowAttackersWithMaxOffensives", "Allow full offensive slots"],
    ["skipAddMembers", "Create room without adding these participants"],
    ["force", "Bypass counter suitability checks"],
] as const;

function RoomCreateFields({ enemyId, output, setOutput, initialSeed, proposal, dismissProposal, pending }: {
    enemyId: number; output: Draft; setOutput: (key: string, value: string) => void;
    initialSeed?: RoomParticipantSeed; proposal?: RoomParticipantSeed; dismissProposal: () => void; pending: boolean;
}) {
    const [selected, setSelected] = useState(() => initialSeed?.map(nation => nation.id).join(",") ?? "");
    const [pickerRevision, setPickerRevision] = useState(0);
    const change = useCallback((_key: string, value: string) => {
        setSelected(value);
        const participants = exactRoomParticipants(value, enemyId);
        setOutput("attackers", participants?.join(",") ?? "");
        setOutput("max", String(participants?.length ?? 0));
    }, [enemyId, setOutput]);
    const participants = exactRoomParticipants(selected, enemyId);
    const applyProposal = useCallback(() => {
        if (!proposal || pending) return;
        change("attackers", proposal.map(nation => nation.id).join(","));
        setPickerRevision(previous => previous + 1);
        dismissProposal();
    }, [proposal, pending, change, dismissProposal]);
    const toggle = (key: string, label: string) => <label key={key} className="flex items-center gap-1.5 text-xs pointer-coarse:min-h-9">
        <input type="checkbox" checked={isOn(output[key])}
            onChange={event => setOutput(key, event.target.checked ? "true" : "false")} /> {label}
    </label>;
    return <div className="min-w-0 space-y-2">
        <div className="space-y-1" role="group" aria-label="Participants">
            <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium">Participants</span>
                {!!participants?.length && <span className="text-xs text-muted-foreground">{participants.length} selected</span>}
            </div>
            {proposal && <div className="space-y-1 rounded border border-border bg-muted/30 p-2">
                <div className="text-xs font-medium">Selected counters: {proposal.map(nation => nation.name).join(", ")}</div>
                <div className="flex flex-wrap gap-1">
                    <Button type="button" size="sm" disabled={pending} onClick={applyProposal}>Replace participants</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={dismissProposal}>Keep room draft</Button>
                </div>
            </div>}
            <QueryComponent key={pickerRevision} element="DBNation" multi argName="attackers" initialValue={selected} setOutputValue={change}
                allowCustomOption={!!initialSeed || pickerRevision > 0} />
            {participants === null && <p role="alert" className="text-xs text-destructive">Select individual nations other than the enemy.</p>}
        </div>
        <div role="group" aria-label="Notify participants" className="flex flex-wrap gap-x-4">
            {toggle("pingMembers", "Ping on Discord")}
            {toggle("sendMail", "Send counter mail")}
        </div>
        <details>
            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground pointer-coarse:py-2">
                Room options{roomAdvanced.some(([key]) => isOn(output[key])) ? " · Customized" : ""}
            </summary>
            <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                {roomAdvanced.map(([key, label]) => toggle(key, label))}
            </div>
        </details>
    </div>;
}

function roomDraftError(values: Draft, enemyId: number) {
    if (values.enemy !== nationUrl(enemyId)) return "Opponent changed. Reopen the war room.";
    const members = typeof values.attackers === "string" ? exactRoomParticipants(values.attackers, enemyId) : null;
    if (!members?.length || values.attackers !== members.join(",") || values.max !== String(members.length)) return "Choose participants.";
    if (isOn(values.requireDiscord) && !isOn(values.excludeWeakAttackers)) return "Require Discord registration applies with weak-counter filtering.";
    if (isOn(values.sendMail) && (!isOn(values.pingMembers) || isOn(values.skipAddMembers))) return "To send counter mail, enable pings and add participants.";
    return undefined;
}

/** Lookup and management are two explicit actions on the same enemy. Keep the
 * lookup response visible during selection, but never claim it's post-write
 * membership or run another lookup automatically. */
export function WarRoomPanel({ enemyId, seed }: { enemyId: number; seed?: RoomParticipantSeed }) {
    const enemy = nationUrl(enemyId);
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const [hasLookup, setHasLookup] = useState(false);
    const [lookupStale, setLookupStale] = useState(false);
    const [lookupPending, setLookupPending] = useState(false);
    const [createPending, setCreatePending] = useState(false);
    const [edit, setEdit] = useState(!!seed);
    const [editVisited, setEditVisited] = useState(!!seed);
    const [initialSeed, setInitialSeed] = useState(seed);
    const [seenSeed, setSeenSeed] = useState(seed);
    const [proposal, setProposal] = useState<RoomParticipantSeed>();
    const dismissProposal = useCallback(() => setProposal(undefined), []);
    if (seed && seed !== seenSeed) {
        setSeenSeed(seed);
        setEdit(true);
        if (editVisited) setProposal(seed);
        else {
            setInitialSeed(seed);
            setEditVisited(true);
        }
    }
    const seedParticipants = initialSeed ? exactRoomParticipants(initialSeed.map(nation => nation.id).join(","), enemyId) : null;
    const editorId = useId();
    const markLookupStale = useCallback(() => setLookupStale(true), []);
    const toggleEditor = () => { setEditVisited(true); setEdit(previous => !previous); };

    return <div className="min-w-0 space-y-3">
        <section aria-label="Discord war rooms" className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                <CommandActionButton command={LIST} args={{ nation: enemy }} label={hasLookup ? "Refresh rooms" : "Find rooms"}
                    showResultDialog={false} inlineResultTarget={resultTarget}
                    disabled={createPending} onPendingChange={setLookupPending}
                    onStart={() => { setHasLookup(true); setLookupStale(false); }}
                    classes="pointer-coarse:min-h-9" />
                <Button type="button" variant={edit ? "secondary" : "outline"} size="sm" className="pointer-coarse:min-h-9"
                    aria-label="Create / add participants" aria-expanded={edit} aria-controls={editVisited ? editorId : undefined} disabled={createPending}
                    onClick={toggleEditor}><span className="sm:hidden">Create / add</span><span className="hidden sm:inline">Create / add participants</span></Button>
                <TooltipProvider><BlockCopyButton type="button" variant="ghost" size="iconSm" className="pointer-coarse:size-9"
                    aria-label="Copy room lookup command" getText={() => formatCommandString(LIST.join(" "), { nation: enemy })} /></TooltipProvider>
                <a href="https://discord.com/app" target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary pointer-coarse:min-h-9">
                    Discord <ExternalLink className="size-3" aria-hidden="true" />
                </a>
            </div>
            {hasLookup && lookupStale && <p className="text-xs text-muted-foreground">Previous lookup · refresh for current membership</p>}
            <div ref={setResultTarget} className="empty:hidden" />
        </section>
        {editVisited && <section id={editorId} aria-label="Create or add participants" hidden={!edit} className="min-w-0 space-y-1 border-t border-border/60 pt-2">
            <CommandDialogForm commandPath={CREATE} initialValues={{ enemy, ...NOTIFICATION_DEFAULTS, ...(seedParticipants?.length ? {
                    attackers: seedParticipants.join(","), max: String(seedParticipants.length),
                } : {}) }} showCommandTitle={false}
                runLabel="Review room update" confirmLabel="Confirm room update"
                runDisabled={lookupPending || Boolean(proposal)} onPendingChange={setCreatePending}
                onStart={markLookupStale} onReadback={markLookupStale} readbackAllResults
                draftError={values => roomDraftError(values, enemyId)}>
                {ctx => <RoomCreateFields {...ctx} enemyId={enemyId} initialSeed={initialSeed} proposal={proposal} dismissProposal={dismissProposal} pending={createPending} />}
            </CommandDialogForm>
        </section>}
    </div>;
}

export default function WarRoomContinuation({ enemyId, enemyName }: { enemyId: number; enemyName: string }) {
    const [open, setOpen] = useState(false);
    const enemy = nationUrl(enemyId);
    // Render the room workspace only after a deliberate click. Changing fight
    // remounts this owner; lookup and editor retain their results together.
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-8">
            <MessageSquare className="size-3.5" aria-hidden="true" /> War room
        </Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,620px)] max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogHeader className="pr-12 text-left space-y-0 flex-row items-center gap-2">
                <DialogTitle className="text-base">War room · {enemyName}</DialogTitle> <a href={enemy} target="_blank" rel="noreferrer" aria-label={"Open " + enemyName + " in Politics & War"} className="inline-flex align-middle text-primary"><ExternalLink className="size-3.5" aria-hidden="true" /></a>
            </DialogHeader>
            <WarRoomPanel enemyId={enemyId} />
        </DialogContent>}
    </Dialog>;
}
