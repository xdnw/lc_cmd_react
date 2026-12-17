import { useCallback, useMemo, useRef, useState } from "react";
import { ExternalLink, MessageSquare, Crosshair, ChevronDown } from "lucide-react";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import PlaceholderExpressionInput from "@/components/cmd/PlaceholderExpressionInput";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownActionButton } from "@/components/ui/dropdown-action-button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { nationUrl, WarRoomPanel, type RoomParticipantSeed } from "@/pages/guild_member/WarRoomContinuation";
import { CM } from "@/utils/Command";
import { SPY_OPERATIONS } from "@/pages/war/assignments/spySheetGeneration";
import { MilitaryUnitIcon } from "@/components/ui/military-presentation";
import { useScopeGeneration } from "@/lib/sessionScope";
import { CounterResultContext } from "./counterResultContext";
import { parseCounterResult } from "./counterResult";
import { parseSpyCounterResult, SPY_OPERATION_UNITS } from "./spyCounterResult";

const WAR_COUNTER: ["war", "counter", "nation"] = ["war", "counter", "nation"];
const SPY_COUNTER: ["spy", "counter"] = ["spy", "counter"];
const warPopulation = CM.get(WAR_COUNTER).getArguments().find(arg => arg.name === "counterWith")!;
const spyPopulation = CM.get(SPY_COUNTER).getArguments().find(arg => arg.name === "counterWith")!;
// Counterspy skips INTEL (no damage unit). The shared sabotage vocabulary
// matches sheet generation, but the counter's default is all seven operations.
const allOperations = SPY_OPERATIONS.map(([op]) => op).join(",");
const supported = new Set<string>(SPY_OPERATIONS.map(([op]) => op));

type Draft = Record<string, string | string[]>;
type Fields = { output: Draft; setOutput: (key: string, value: string) => void };
const valueOf = (output: Draft, key: string) => typeof output[key] === "string" ? output[key] : "";
const checked = (output: Draft, key: string) => valueOf(output, key).toLowerCase() === "true";

export function spyCounterDraftError(values: Draft, enemyId: number) {
    if (values.enemy !== nationUrl(enemyId)) return "Opponent changed. Reopen counters.";
    if (typeof values.operations !== "string" || !values.operations.split(",").every(op => supported.has(op)))
        return "Choose at least one operation.";
    const minimum = values.minSuccess;
    if (minimum !== undefined && minimum !== "" &&
        (typeof minimum !== "string" || !/^\d+$/.test(minimum) || Number(minimum) > 100))
        return "Enter a success rate from 0 to 100%.";
    return undefined;
}

function CounterPopulation({ output, setOutput, spy }: Fields & { spy?: boolean }) {
    return <div className="min-w-0 space-y-1">
        <span className="block text-xs font-medium">Countering nations</span>
        <PlaceholderExpressionInput argName="counterWith" breakdown={(spy ? spyPopulation : warPopulation).getTypeBreakdown()}
            initialValue={valueOf(output, "counterWith")} setOutputValue={setOutput} statusSlotMode="auto"
            inputProps={{ placeholder: "Registered alliance nations", "aria-label": "Countering nations" }} />
    </div>;
}

const warFilters = [
    ["filterWeak", "Hide weaker nations"],
    ["onlyOnline", "Online now"],
    ["requireDiscord", "Discord-linked nations"],
] as const;
const warAdvanced = [
    ["allowMaxOffensives", "Include nations with no free offensive slots"],
    ["allowSameAlliance", "Include enemy alliance"],
    ["includeInactive", "Include inactive nations"],
    ["includeNonMembers", "Include applicants / non-members"],
    ["ping", "Show Discord mentions in results"],
] as const;

function WarFilter({ field, label, output, setOutput }: Fields & { field: string; label: string }) {
    return <label className="flex items-center gap-1.5 text-xs pointer-coarse:min-h-9">
        <input type="checkbox" checked={checked(output, field)}
            onChange={event => setOutput(field, event.target.checked ? "true" : "")} /> {label}
    </label>;
}

function WarCounterFields(ctx: Fields) {
    return <div className="space-y-2">
        <CounterPopulation {...ctx} />
        <div aria-label="Counter criteria" role="group" className="flex flex-wrap gap-x-4 gap-y-0.5">
            {warFilters.map(([field, label]) => <WarFilter key={field} field={field} label={label} {...ctx} />)}
        </div>
        <details>
            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground pointer-coarse:py-2">
                More criteria{warAdvanced.some(([field]) => checked(ctx.output, field)) ? " · Customized" : ""}
            </summary>
            <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                {warAdvanced.map(([field, label]) => <WarFilter key={field} field={field} label={label} {...ctx} />)}
            </div>
        </details>
    </div>;
}

function SpyCounterFields({ output, setOutput, compact }: Fields & { compact: boolean }) {
    const selected = new Set(valueOf(output, "operations").split(",").filter(op => supported.has(op)));
    const targetLabel = selected.size === SPY_OPERATIONS.length ? "All targets" : selected.size === 0 ? "Choose targets" :
        SPY_OPERATIONS.filter(([op]) => selected.has(op)).map(([, label]) => label).join(", ");
    return <div className="space-y-1.5">
        <details open={!compact}>
            <summary className="cursor-pointer text-xs font-medium pointer-coarse:min-h-8 py-0.5">
                Sabotage targets · <span className="font-normal text-muted-foreground">{targetLabel}</span>
            </summary>
        <div className="space-y-0.5" role="group" aria-label="Operations">
            <div className="flex items-center justify-end">
                <Button type="button" size="sm" variant="ghost" className="text-primary pointer-coarse:min-h-9"
                    onClick={() => setOutput("operations", selected.size === SPY_OPERATIONS.length ? "" : allOperations)}>
                    {selected.size === SPY_OPERATIONS.length ? "Clear all" : "Select all"}
                </Button>
            </div>
            <div className="flex flex-wrap gap-1">
                {SPY_OPERATIONS.map(([op, label]) => <Button key={op} type="button" size="sm" variant="filter"
                    aria-pressed={selected.has(op)} onClick={() => {
                        const next = new Set(selected);
                        if (next.has(op)) next.delete(op); else next.add(op);
                        setOutput("operations", SPY_OPERATIONS.filter(([candidate]) => next.has(candidate)).map(([candidate]) => candidate).join(","));
                    }}><MilitaryUnitIcon unit={SPY_OPERATION_UNITS[op].icon} />{label}</Button>)}
            </div>
        </div>
        </details>
        <div className="grid items-end gap-2 grid-cols-[minmax(0,1fr)_5.5rem] sm:grid-cols-[minmax(0,1fr)_8rem]">
            <CounterPopulation output={output} setOutput={setOutput} spy />
            <label className="block min-w-0 space-y-1 text-xs font-medium">
                <span>Success above</span>
                <div className="flex items-center gap-1">
                    <Input inputMode="numeric" value={valueOf(output, "minSuccess")} onChange={event => setOutput("minSuccess", event.target.value)}
                        placeholder="Any" aria-label="Success threshold (%)" />
                    <span className="text-muted-foreground">%</span>
                </div>
            </label>
        </div>
    </div>;
}

type Action = "war" | "spy" | "room";

/** A compact row action, with one retained enemy and independent command drafts.
 * Visiting a tab never executes a command or looks up room/spy state. */
type EnemyWarActionProps = { id: number; name: string; directWar?: boolean };

export default function EnemyWarActions(props: EnemyWarActionProps) {
    const generation = useScopeGeneration();
    return <EnemyWarActionsWorkspace key={generation + ":" + props.id} {...props} />;
}

function EnemyWarActionsWorkspace({ id, name, directWar = false }: EnemyWarActionProps) {
    const [action, setAction] = useState<Action | null>(null);
    const [visited, setVisited] = useState<ReadonlySet<Action>>(() => new Set());
    const trigger = useRef<HTMLDivElement>(null);
    const [wideComparison, setWideComparison] = useState(false);
    const [spyComparison, setSpyComparison] = useState(false);
    const [roomSeed, setRoomSeed] = useState<RoomParticipantSeed>();
    const open = useCallback((next: Action) => {
        setVisited(previous => new Set([...previous, next]));
        setAction(next);
    }, []);
    const openRoom = useCallback((participants: RoomParticipantSeed) => {
        setRoomSeed(participants);
        open("room");
    }, [open]);
    const sizeForCounterResult = useCallback((result: CommandActionResult) => {
        if (!result.interruption && (result.status === "output" || result.status === "success") && parseCounterResult(result.messages, id)?.candidates.length) setWideComparison(true);
    }, [id]);
    const sizeForSpyResult = useCallback((result: CommandActionResult) => {
        setSpyComparison(!result.interruption && (result.status === "output" || result.status === "success") && !!parseSpyCounterResult(result.messages, id));
    }, [id]);
    const counterContext = useMemo(() => ({ enemyId: id, openRoom }), [id, openRoom]);
    const close = () => { setAction(null); setVisited(new Set()); setRoomSeed(undefined); setWideComparison(false); setSpyComparison(false); };
    const target = "nation:" + id;
    const enemy = nationUrl(id);
    return <div ref={trigger} className="inline-flex min-w-0 max-w-full">
        {directWar ? <Button type="button" variant="ghost" size="sm" className="px-1 text-primary pointer-coarse:min-h-8" aria-label={"Find counters for " + name}
            onClick={() => open("war")}>Counter</Button> : <><DropdownActionButton label={<><span aria-hidden="true">Counter</span><span className="sr-only">Find counters for {name}</span></>}
            dropdownLabel={"More actions for " + name} variant="ghost" size="sm" align="end"
            className="hidden sm:inline-flex text-primary whitespace-nowrap pointer-coarse:[&_button]:h-9 [&>button]:px-0.5"
            onDefaultAction={() => open("war")}>
            <DropdownMenuItem onSelect={() => open("spy")}><Crosshair className="mr-1.5 size-3.5" aria-hidden="true" />Spy counters</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("room")}><MessageSquare className="mr-1.5 size-3.5" aria-hidden="true" />War room</DropdownMenuItem>
        </DropdownActionButton>
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="sm" aria-label={"Actions for " + name}
                    className="sm:hidden -ml-1 h-7 pointer-coarse:h-9 px-0.5 gap-0.5 text-primary">
                    Counter <ChevronDown className="size-3" aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => open("war")}>War counters</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => open("spy")}><Crosshair className="mr-1.5 size-3.5" aria-hidden="true" />Spy counters</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => open("room")}><MessageSquare className="mr-1.5 size-3.5" aria-hidden="true" />War room</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu></>}
        <Dialog open={action !== null} onOpenChange={next => { if (!next) close(); }}>
            {action && <DialogContent aria-describedby={undefined}
                onCloseAutoFocus={event => { event.preventDefault(); Array.from(trigger.current?.querySelectorAll("button") ?? []).find(button => button.getClientRects().length > 0)?.focus(); }}
                className={action === "war" && wideComparison ? "flex max-h-[88dvh] flex-col overflow-hidden gap-2 p-3 sm:max-w-[min(96vw,1120px)]" : action === "spy" && spyComparison ? "flex max-h-[88dvh] flex-col overflow-hidden gap-2 p-3 sm:max-w-[min(96vw,950px)]" : "flex max-h-[88dvh] flex-col overflow-hidden gap-2 p-3 sm:max-w-[640px]"}>
                <DialogHeader className="shrink-0 pr-12 text-left space-y-0 flex-row items-center gap-2">
                    <DialogTitle className="text-base">Coordinate · {name}</DialogTitle> <a href={enemy} target="_blank" rel="noreferrer" aria-label={"Open " + name + " in Politics & War"} className="inline-flex align-middle text-primary"><ExternalLink className="size-3.5" aria-hidden="true" /></a>
                </DialogHeader>
                <Tabs value={action} onValueChange={value => open(value as Action)} className="flex min-h-0 flex-col">
                    <TabsList aria-label="Enemy actions" className="shrink-0">
                        <TabsTrigger value="war">War counters</TabsTrigger>
                        <TabsTrigger value="spy">Spy counters</TabsTrigger>
                        <TabsTrigger value="room">War room</TabsTrigger>
                    </TabsList>
                    {visited.has("war") && <TabsContent value="war" forceMount className="min-h-0 overflow-y-auto">
                        <CounterResultContext.Provider value={counterContext}><CommandDialogForm commandPath={WAR_COUNTER} initialValues={{ target }}
                            showCommandTitle={false} runLabel="Find war counters"
                            onReadback={sizeForCounterResult}
                            draftError={values => values.target !== target ? "Opponent changed. Reopen counters." : undefined}>
                            {ctx => <WarCounterFields {...ctx} />}
                        </CommandDialogForm></CounterResultContext.Provider>
                    </TabsContent>}
                    {visited.has("spy") && <TabsContent value="spy" forceMount className="min-h-0 overflow-y-auto">
                        <CounterResultContext.Provider value={counterContext}><CommandDialogForm commandPath={SPY_COUNTER} initialValues={{ enemy, operations: allOperations }}
                            showCommandTitle={false} runLabel="Find spy counters" readbackAllResults onReadback={sizeForSpyResult} draftError={values => spyCounterDraftError(values, id)}>
                            {ctx => <SpyCounterFields {...ctx} compact={spyComparison} />}
                        </CommandDialogForm></CounterResultContext.Provider>
                    </TabsContent>}
                    {visited.has("room") && <TabsContent value="room" forceMount className="min-h-0 overflow-y-auto"><WarRoomPanel enemyId={id} seed={roomSeed} /></TabsContent>}
                </Tabs>
            </DialogContent>}
        </Dialog>
    </div>;
}
