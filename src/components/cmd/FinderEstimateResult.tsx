import { useCallback, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import type { MilitaryUnitName } from "@/lib/militaryUnits";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { getCommandResponseStatus, getCommandResponseSummary, RenderResponse, type CommandActionResult, type CommandMessage } from "@/components/cmd/useCommandExecution";
import type { ShowDialogFn } from "@/lib/dialog";
import { readEstimate, estimatePercent, OUTCOMES, UNIT_LABELS, type EstimateDisplay, type LossUnit, type Outcome } from "./estimateDisplay";

type OutcomeDisplay = EstimateDisplay["outcomes"][number];
type Loss = OutcomeDisplay["attacker"][number];

function Unit({ unit }: { unit: LossUnit }) {
    return <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-0">
        {unit !== "MONEY" && unit !== "INFRASTRUCTURE" && <MilitaryUnitIcon unit={unit as MilitaryUnitName} />}
        {unit === "INFRASTRUCTURE" ? <><span className="sm:hidden" aria-hidden="true">Infra</span><span className="sr-only sm:not-sr-only">Infrastructure</span></> : <span>{UNIT_LABELS[unit]}</span>}
    </span>;
}

function Amount({ unit, value }: { unit: LossUnit; value: number }) {
    return unit === "MONEY" ? <span className="tabular-nums">{formatResourceQuantity("MONEY", value)}</span>
        : <MilitaryQuantity value={value} />;
}

function LossAmount({ loss, empty, compact = false }: { loss?: Loss; empty: boolean; compact?: boolean }) {
    if (!loss) return <span className="text-xs text-muted-foreground" title={empty ? undefined : "Not listed"}>{empty ? "None" : <><span aria-hidden="true">—</span><span className="sr-only">Not listed</span></>}</span>;
    return <div className="min-w-0 tabular-nums leading-tight">
        <div className="font-semibold text-foreground"><Amount unit={loss.unit} value={loss.avg} /> <span className={compact ? "sr-only" : "text-xs font-normal text-muted-foreground"}>avg</span></div>
        <div className="text-xs text-muted-foreground wrap-anywhere"><Amount unit={loss.unit} value={Number(loss.min)} />–<Amount unit={loss.unit} value={Number(loss.max)} /></div>
        <div className="text-xs font-medium wrap-anywhere"><span className={compact ? "sr-only" : "text-muted-foreground font-normal"}>worth </span><span>{loss.worth}</span></div>
    </div>;
}

function LossTable({ outcome, ownWar }: { outcome: OutcomeDisplay; ownWar: boolean }) {
    const units = Object.keys(UNIT_LABELS).filter(unit => [...outcome.attacker, ...outcome.defender].some(loss => loss.unit === unit)) as LossUnit[];
    return <table className="w-full table-fixed border-collapse text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
                <th scope="col" className="w-[30%] px-2 py-1 text-left font-medium">Losses</th>
                <th scope="col" className="w-[35%] px-2 py-1 text-right font-medium">{ownWar ? "Your losses" : "Attacker"}</th>
                <th scope="col" className="w-[35%] px-2 py-1 text-right font-medium">{ownWar ? "Opponent losses" : "Defender"}</th>
            </tr>
        </thead>
        <tbody>
            {units.length === 0 ? <tr className="border-t border-border"><td className="px-2 py-1.5 text-xs text-muted-foreground">All units</td><td className="px-2 py-1.5 text-right">None</td><td className="px-2 py-1.5 text-right">None</td></tr> :
                units.map(unit => <tr key={unit} className="border-t border-border/60 align-top">
                    <th scope="row" className="px-2 py-1.5 text-left text-xs font-medium wrap-anywhere"><Unit unit={unit} /></th>
                    <td className="px-2 py-1.5 text-right"><LossAmount loss={outcome.attacker.find(loss => loss.unit === unit)} empty={!outcome.attacker.length} /></td>
                    <td className="px-2 py-1.5 text-right"><LossAmount loss={outcome.defender.find(loss => loss.unit === unit)} empty={!outcome.defender.length} /></td>
                </tr>)}
        </tbody>
    </table>;
}

function OddsBar({ outcome }: { outcome: OutcomeDisplay }) {
    if (!outcome.outcome || outcome.percent === undefined) return null;
    return <span aria-hidden="true" className="block h-1 w-full overflow-hidden rounded-full bg-muted">
        <span className={"block h-full rounded-full " + OUTCOMES[outcome.outcome].bar} style={{ width: estimatePercent(outcome.percent) + "%" }} />
    </span>;
}

function outcomeHeading(outcome: OutcomeDisplay) {
    return outcome.outcome ? OUTCOMES[outcome.outcome].label + ": " + outcome.percent + "%" : "Estimated losses";
}

function ScenarioAmounts({ estimate, ownWar }: { estimate: EstimateDisplay; ownWar: boolean }) {
    return <div className={"grid gap-2 border-b border-border/70 pb-2 " + (estimate.forces.length ? "sm:grid-cols-2" : "")}>
        {estimate.forces.length > 0 && <table className="w-full table-fixed text-xs">
            <thead className="text-muted-foreground">
                <tr><th scope="col" className="w-[36%] text-left font-medium">Forces</th><th scope="col" className="text-right font-medium">{ownWar ? "You" : "Attacker"}</th><th scope="col" className="text-right font-medium">{ownWar ? "Opponent" : "Defender"}</th></tr>
            </thead>
            <tbody>{estimate.forces.map(force => <tr key={force.unit}>
                <th scope="row" className="py-0.5 text-left font-medium"><Unit unit={force.unit} /></th>
                <td className="text-right text-sm font-semibold"><MilitaryQuantity value={force.attacker} /></td>
                <td className="text-right text-sm font-semibold"><MilitaryQuantity value={force.defender} /></td>
            </tr>)}</tbody>
        </table>}
        <div className={"min-w-0 " + (estimate.forces.length ? "sm:border-l sm:border-border/70 sm:pl-2" : "")}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="text-xs text-muted-foreground">{ownWar ? "Your consumption" : "Attacker consumption"}</span>
                <span className="text-sm font-semibold tabular-nums">{estimate.consumptionWorth}</span>
            </div>
            {estimate.consumption.length > 0 ?
                <ResourceBreakdownPanel title="Consumption resources" entries={estimate.consumption} layout="strip" showEntryCount={false} compact className="mt-1" /> :
                <span className="text-xs text-muted-foreground">No resources</span>}
        </div>
    </div>;
}

// In compare mode the odds themselves are column headings, not another
// duplicated set of outcome cards. Each column can also be opened in detail.
function OutcomeButton({ item, active, onChoose, buttonRef, column = false }: {
    item: OutcomeDisplay; active: boolean; onChoose: (outcome: Outcome) => void;
    buttonRef?: Ref<HTMLButtonElement>; column?: boolean;
}) {
    const choose = useCallback(() => { if (item.outcome) onChoose(item.outcome); }, [item.outcome, onChoose]);
    if (!item.outcome) return null;
    const outcome = item.outcome;
    return <Button ref={buttonRef} type="button" variant="filter" size="sm" aria-pressed={active}
        aria-label={outcomeHeading(item)} onClick={choose}
        className="h-auto w-full items-end justify-start whitespace-normal rounded-sm px-1.5 py-1 text-left leading-tight [&>span]:w-full pointer-coarse:min-h-9">
        <span className="block w-full">
            <span className={"block font-semibold tabular-nums " + OUTCOMES[outcome].tone}>
                {column ? <><span className="block">{OUTCOMES[outcome].label}: </span><span className="block text-right">{item.percent}%</span></> : outcomeHeading(item)}
            </span>
            <span className="mt-1 block"><OddsBar outcome={item} /></span>
        </span>
    </Button>;
}

function OutcomeComparison({ outcomes, ownWar, onChoose, scrollRef, onScroll }: {
    outcomes: OutcomeDisplay[]; ownWar: boolean; onChoose: (outcome: Outcome) => void;
    scrollRef: Ref<HTMLDivElement>; onScroll: () => void;
}) {
    const sides = [
        { key: "attacker", label: ownWar ? "You" : "Attacker" },
        { key: "defender", label: ownWar ? "Opponent" : "Defender" },
    ] as const;
    const rowHeader = "sticky left-0 z-10 border-r border-border/70 bg-popover";
    return <div ref={scrollRef} onScroll={onScroll} className="overflow-x-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        role="region" aria-label="Compare outcome losses" tabIndex={0}>
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm"
            style={{ minWidth: `${6.5 + outcomes.length * 7.25}rem` }}>
            <caption className="sr-only">Losses by outcome, with reported average, range and worth</caption>
            <colgroup><col className="w-[6.5rem]" />{outcomes.map(item => <col key={item.outcome} />)}</colgroup>
            <thead className="bg-muted/40">
                <tr>
                    <th scope="col" className={rowHeader + " px-2 py-1 text-left text-xs font-medium"}>
                        Losses
                        <span className="block text-[11px] font-normal leading-tight text-muted-foreground">Avg · range · worth</span>
                    </th>
                    {outcomes.map(item => <th key={item.outcome} scope="col" className="border-l border-border/50 p-0.5 align-bottom first:border-l-0">
                        <OutcomeButton item={item} active={false} onChoose={onChoose} column />
                    </th>)}
                </tr>
            </thead>
            {sides.map(({ key, label }) => {
                const units = (Object.keys(UNIT_LABELS) as LossUnit[]).filter(unit =>
                    outcomes.some(item => item[key].some(loss => loss.unit === unit)));
                return <tbody key={key}>
                    <tr className="bg-muted/50">
                        <th scope="rowgroup" className={rowHeader + " border-t border-border px-2 py-1 text-left text-xs font-semibold"}>{label}</th>
                        <td colSpan={outcomes.length} className="border-t border-border" />
                    </tr>
                    {units.length === 0 ? <tr>
                        <th scope="row" className={rowHeader + " px-2 py-1.5 text-left text-xs font-medium"}>All units</th>
                        {outcomes.map(item => <td key={item.outcome} className="border-l border-border/50 px-2 py-1.5 text-right"><LossAmount empty /></td>)}
                    </tr> : units.map((unit, rowIndex) => <tr key={unit} className="align-top">
                        <th scope="row" className={rowHeader + " border-t border-border/50 px-2 py-1 text-left text-xs font-medium wrap-anywhere"}><Unit unit={unit} /></th>
                        {outcomes.map(item => {
                            const empty = !item[key].length;
                            // Explicit no-loss results apply to the whole side,
                            // not merely to one of its possible affected units.
                            if (empty && rowIndex > 0) return null;
                            return <td key={item.outcome} rowSpan={empty ? units.length : undefined} className="border-l border-t border-border/50 px-2 py-1 text-right">
                                <LossAmount loss={item[key].find(loss => loss.unit === unit)} empty={empty} compact />
                            </td>;
                        })}
                    </tr>)}
                </tbody>;
            })}
        </table>
    </div>;
}

function EstimateReadout({ estimate, ownWar }: { estimate: EstimateDisplay; ownWar: boolean }) {
    // Pick a displayed outcome, not a prediction or recomputed probability.
    const [selected, setSelected] = useState<Outcome | undefined>(() => estimate.outcomes.reduce((best, item) =>
        estimatePercent(item.percent ?? "0") > estimatePercent(best.percent ?? "0") ? item : best).outcome);
    const [compareAll, setCompareAll] = useState(false);
    const selectedButton = useRef<HTMLButtonElement | null>(null);
    const restoreOutcomeFocus = useRef(false);
    const comparisonScroll = useRef<HTMLDivElement | null>(null);
    const [overflow, setOverflow] = useState({ left: false, right: false });
    const updateOverflow = useCallback(() => {
        const node = comparisonScroll.current;
        if (!node) return;
        const left = node.scrollLeft > 1, right = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
        setOverflow(previous => previous.left === left && previous.right === right ? previous : { left, right });
    }, []);
    useLayoutEffect(() => {
        const node = comparisonScroll.current;
        if (!compareAll || !node) return;
        updateOverflow();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(updateOverflow);
        observer.observe(node);
        return () => observer.disconnect();
    }, [compareAll, updateOverflow]);
    const moveColumn = useCallback((direction: number) => {
        const node = comparisonScroll.current;
        if (!node) return;
        const width = node.querySelector<HTMLElement>("thead th:nth-child(2)")?.offsetWidth ?? node.clientWidth;
        node.scrollBy({ left: width * direction });
    }, []);
    const previousColumn = useCallback(() => moveColumn(-1), [moveColumn]);
    const nextColumn = useCallback(() => moveColumn(1), [moveColumn]);
    const toggleCompareAll = useCallback(() => setCompareAll(value => !value), []);
    const chooseOutcome = useCallback((outcome: Outcome) => {
        setSelected(outcome);
        if (compareAll) {
            restoreOutcomeFocus.current = true;
            setCompareAll(false);
        }
    }, [compareAll]);
    useLayoutEffect(() => {
        if (!compareAll && restoreOutcomeFocus.current) {
            restoreOutcomeFocus.current = false;
            selectedButton.current?.focus({ preventScroll: true });
        }
    }, [compareAll]);
    const multiple = estimate.outcomes.length > 1;
    const displayed = estimate.outcomes.find(item => item.outcome === selected) ?? estimate.outcomes[0];
    return <div className="space-y-2">
        <ScenarioAmounts estimate={estimate} ownWar={ownWar} />
        {estimate.interception && <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-sm">
            <span className="font-medium">{estimate.interception.project}</span>
            <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">{estimate.interception.percent}% interception</span>
        </div>}
        {estimate.outcomes[0].outcome && <section aria-label="Outcome odds" className="space-y-1">
            {multiple ? <>
                <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-medium text-muted-foreground">Outcome odds</h3>
                    <div className="flex items-center gap-1">
                        {compareAll && (overflow.left || overflow.right) && <>
                            <Button variant="outline" size="iconSm" className="pointer-coarse:size-9" aria-label="Previous outcome column" disabled={!overflow.left} onClick={previousColumn}><ChevronLeft aria-hidden="true" className="size-4" /></Button>
                            <Button variant="outline" size="iconSm" className="pointer-coarse:size-9" aria-label="Next outcome column" disabled={!overflow.right} onClick={nextColumn}><ChevronRight aria-hidden="true" className="size-4" /></Button>
                        </>}
                        <Button variant="filter" size="sm" className="border border-border aria-pressed:border-primary/60 aria-pressed:bg-primary/10" aria-pressed={compareAll} onClick={toggleCompareAll}>Compare all</Button>
                    </div>
                </div>
                {!compareAll && <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-muted/20 p-0.5 sm:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]">
                    {estimate.outcomes.map(item => <OutcomeButton key={item.outcome} item={item} active={selected === item.outcome}
                        onChoose={chooseOutcome} buttonRef={selected === item.outcome ? selectedButton : undefined} />)}
                </div>}
                {compareAll && <OutcomeComparison outcomes={estimate.outcomes} ownWar={ownWar} onChoose={chooseOutcome} scrollRef={comparisonScroll} onScroll={updateOverflow} />}
            </> : <div>
                <h3 className={"mb-1 text-base font-semibold tabular-nums " + OUTCOMES[estimate.outcomes[0].outcome].tone}>{outcomeHeading(estimate.outcomes[0])}</h3>
                <OddsBar outcome={estimate.outcomes[0]} />
            </div>}
        </section>}
        {(!multiple || !compareAll) && <section aria-label={outcomeHeading(displayed)} className="overflow-hidden rounded-md border border-border">
            <LossTable outcome={displayed} ownWar={ownWar} />
        </section>}
    </div>;
}

export default function FinderEstimateResult({ messages, pending, result, showDialog, formatContent, ownWar = false, expectedAttack }: {
    messages: CommandMessage[];
    pending: boolean;
    result?: CommandActionResult;
    showDialog: ShowDialogFn;
    formatContent: (text: string) => string;
    ownWar?: boolean;
    expectedAttack: string;
}) {
    return <div className="space-y-2">
        {messages.map((message, i) => {
            const status = getCommandResponseStatus(message);
            // A calculator must never execute a returned redirect or command action.
            // Rich read-only output is still useful; disable embedded commands.
            if (message.action != null) return <p key={i} role="alert" className="rounded border border-destructive/30 p-2 text-sm">{getCommandResponseSummary(message) ?? "Could not calculate this estimate."}</p>;
            if (status === "error" && !message.embed && !message.embeds && !message.buttons && !message.files) return <p key={i} role="alert" className="rounded border border-destructive/30 p-2 text-sm">{getCommandResponseSummary(message) ?? "Could not calculate this estimate."}</p>;
            if (message.content === "Please wait..." && message.success == null) return null;
            const estimate = status !== "error" && status !== "action" && typeof message.content === "string" && Object.keys(message).every(key => ["id", "timestamp", "content", "success"].includes(key))
                ? readEstimate(message.content) : undefined;
            if (estimate?.attack === expectedAttack) return <EstimateReadout key={i} estimate={estimate} ownWar={ownWar} />;
            return <RenderResponse key={i} jsonArr={[{ ...message, content: typeof message.content === "string" ? formatContent(message.content) : message.content }]} showDialog={showDialog} commandsDisabled />;
        })}
        {pending && <p role="status" className="text-xs text-muted-foreground">Calculating…</p>}
        {!pending && result?.status === "unknown" && <p role="alert" className="text-sm">Estimate response incomplete. Run the estimate again.</p>}
    </div>;
}
