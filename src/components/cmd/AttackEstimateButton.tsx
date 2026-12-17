import { useCallback, useMemo, useState } from "react";
import FinderEstimateResult from "./FinderEstimateResult";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { TABLE } from "@/lib/endpoints";
import { placeholderColumns } from "@/lib/placeholders";
import { bulkQueryOptions } from "@/lib/queries";
import type { WebMyWar, WebTable, WebTarget } from "@/lib/apitypes";

const CASUALTIES: ["simulate", "casualties"] = ["simulate", "casualties"];
const WAR_TYPE_COLUMNS = placeholderColumns("DBWar", ["getwarid", "getwartype"]);
const WAR_TYPES = ["RAID", "ORD", "ATT"] as const;
const WAR_TYPE_LABELS = ["Raid", "Ordinary", "Attrition"];
const FINDER_WAR_TYPE_LABELS = ["Raid · loot", "Ordinary · balanced", "Attrition · damage"];
const ATTACK_GROUPS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
    ["Ground", [["GROUND", "Ground battle"]]],
    ["Airstrikes", [
        ["AIRSTRIKE_AIRCRAFT", "Airstrike · aircraft"],
        ["AIRSTRIKE_SOLDIER", "Airstrike · soldiers"],
        ["AIRSTRIKE_TANK", "Airstrike · tanks"],
        ["AIRSTRIKE_SHIP", "Airstrike · ships"],
        ["AIRSTRIKE_INFRA", "Airstrike · infrastructure"],
        ["AIRSTRIKE_MONEY", "Airstrike · money"],
    ]],
    ["Naval", [
        ["NAVAL", "Naval battle"],
        ["NAVAL_INFRA", "Naval · infrastructure"],
        ["NAVAL_AIR", "Naval · aircraft"],
        ["NAVAL_GROUND", "Naval · ground forces"],
    ]],
    ["Strategic", [["MISSILE", "Missile"], ["NUKE", "Nuclear attack"]]],
];
const ATTACKS = ATTACK_GROUPS.flatMap(([, options]) => options);

const OUTCOME_LABELS: Record<string, string> = {
    UTTER_FAILURE: "Utter failure",
    PYRRHIC_VICTORY: "Pyrrhic victory",
    MODERATE_SUCCESS: "Moderate success",
    IMMENSE_TRIUMPH: "Immense triumph",
};

// Normalize only the calculator's literal enum headings for display. Its loss,
// consumption and probability values remain exactly as returned; no parsed model.
function readableEstimate(content: string, ownWar = false): string {
    const readable = content.replace(/^(UTTER_FAILURE|PYRRHIC_VICTORY|MODERATE_SUCCESS|IMMENSE_TRIUMPH)=/gm, (_, outcome: string) => OUTCOME_LABELS[outcome] + ": ")
        .replace(/^\*\*([A-Z_]+)\*\*:/m, (heading, attack: string) => {
            const label = ATTACKS.find(([name]) => name === attack)?.[1];
            return label ? "**" + label + "**:" : heading;
        });
    if (!ownWar) return readable;
    // The quick own-war scenario has fixed attacker/defender roles. Emphasize
    // the result labels, retaining every number and the command's loss ranges.
    return readable
        .replace(/^(Utter failure|Pyrrhic victory|Moderate success|Immense triumph): ([^\r\n]+)$/gm, "**$1: $2**")
        .replace(/Attacker Consumption/g, "Your consumption")
        .replace(/^Attacker losses:/gm, "**Your losses:**")
        .replace(/^Defender losses:/gm, "**Opponent losses:**");
}

type WarContext = { war: WebMyWar; offensive: boolean };
type EstimateContext = { actor: WebTarget; enemy: WebTarget; currentWar?: WarContext };

/** War flags describe the selected actor attacking, not the original declarer. */
export function attackEstimateValues(actorId: number, enemyId: number, attack: string, warType: string, currentWar?: WarContext): Record<string, string> {
    const values: Record<string, string> = { me: `nation:${actorId}`, enemy: `nation:${enemyId}`, attack };
    if (warType) values.warType = warType;
    if (currentWar) {
        const { war, offensive } = currentWar;
        values.defFortified = String(offensive ? war.def_fortified : war.att_fortified);
        values.attAirControl = String(war.ac === 1);
        values.defAirControl = String(war.ac === -1);
        // The calculator rejects ground control for non-ground attacks.
        if (attack === "GROUND") values.att_ground_control = String(war.gc === 1);
    }
    return values;
}

export function readWarType(table: WebTable | null | undefined, id: number): string {
    if (!table || table.cells.length !== 2 || Number(table.cells[1]?.[0]) !== id) return "";
    const ordinal = table.cells[1]?.[1];
    return typeof ordinal === "number" && Number.isInteger(ordinal) ? WAR_TYPES[ordinal] ?? "" : "";
}

export default function AttackEstimateButton({ actor, enemy, currentWar }: EstimateContext) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    if (actor.id === enemy.id) return null;
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm" aria-label={`Estimate attack on ${enemy.nation}`}>Estimate attack</Button>
            </DialogTrigger>
            {open && <AttackEstimateDialog key={`${actor.id}:${enemy.id}:${currentWar?.war.id ?? "planned"}`} actor={actor} enemy={enemy} currentWar={currentWar} close={close} />}
        </Dialog>
    );
}

function AttackEstimateDialog({ actor, enemy, currentWar, close }: EstimateContext & { close: () => void }) {
    const [attack, setAttack] = useState<string>("GROUND");
    const [typeOverride, setTypeOverride] = useState("");
    const warId = currentWar?.war.id;
    const typeQuery = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, { type: "DBWar", selection_str: String(warId ?? ""), columns: WAR_TYPE_COLUMNS }, undefined, 60_000),
        enabled: warId != null,
        retry: false,
    });
    const knownWarType = warId == null ? "" : readWarType(typeQuery.data?.data, warId);
    const warType = typeOverride || knownWarType;
    const values = useMemo(() => attackEstimateValues(actor.id, enemy.id, attack, warType, currentWar), [actor.id, enemy.id, attack, warType, currentWar]);
    const { showDialog } = useDialog();
    const { run, clear, isPending, messages, latestResult, runId } = useCommandExecution({ command: CASUALTIES.join(" "), values });
    const changeAttack = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
        clear();
        setAttack(event.target.value);
    }, [clear]);
    const changeWarType = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
        clear();
        setTypeOverride(event.target.value);
    }, [clear]);
    const handleRun = useCallback(() => run(), [run]);
    const finder = currentWar == null;
    const formatContent = useCallback((text: string) => readableEstimate(text, !finder), [finder]);
    const labelClass = "grid min-w-0 gap-0.5 text-xs font-medium";
    const selectClass = "h-8 min-w-0 rounded-md border bg-background px-2 text-sm text-foreground [@media(pointer:coarse)]:h-10";
    const attackControl = <label className={labelClass}>
        Attack
        <select className={selectClass} aria-label="Attack" value={attack} onChange={changeAttack} disabled={isPending}>
            {ATTACK_GROUPS.map(([group, options]) => (
                <optgroup key={group} label={group}>
                    {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </optgroup>
            ))}
        </select>
    </label>;
    const typeControl = <label className={labelClass}>
        War type
        <select className={selectClass} aria-label="War type" value={warType} onChange={changeWarType} disabled={isPending}>
            <option value="" disabled>{warId && typeQuery.isFetching ? "Looking up war type…" : "Choose war type"}</option>
            {WAR_TYPES.map((value, i) => <option key={value} value={value}>{(finder ? FINDER_WAR_TYPE_LABELS : WAR_TYPE_LABELS)[i]}</option>)}
        </select>
    </label>;
    const runButton = <Button className="h-8 [@media(pointer:coarse)]:h-10" onClick={handleRun} disabled={!warType || isPending}>{isPending ? "Estimating…" : "Run estimate"}</Button>;
    const advancedButton = <CommandLauncherButton commandPath={CASUALTIES} initialValues={values} onClick={close}
        variant="ghost" className="h-8 [@media(pointer:coarse)]:h-10" disabled={isPending}>Advanced</CommandLauncherButton>;

    const assumptions = finder ? ["No military control or fortification", ...(attack === "GROUND" ? ["Soldiers armed"] : [])] : [
        ...(values.defFortified === "true" ? ["Opponent fortified"] : []),
        ...(values.attAirControl === "true" ? ["Your air control"] : values.defAirControl === "true" ? ["Opponent air control"] : []),
        ...(values.att_ground_control === "true" ? ["Your ground control"] : []),
        ...(attack === "GROUND" ? ["Soldiers armed"] : []),
    ];
    return (
        <DialogContent className="sm:max-w-2xl flex flex-col gap-2">
            <div className="min-w-0 shrink-0 pr-7">
                <DialogTitle>Estimate an attack</DialogTitle>
                <DialogDescription className="mt-0.5 font-medium text-foreground/85">{actor.nation} attacks {enemy.nation}</DialogDescription>
            </div>
            <div className="grid shrink-0 grid-cols-2 items-end gap-x-2 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                {attackControl}
                {typeControl}
                <div className="col-span-2 flex items-center justify-end gap-1 sm:col-span-1">{advancedButton}{runButton}</div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {assumptions.length > 0 && <span>{assumptions.join(" · ")}</span>}
                {warId != null && <a className="ml-auto text-primary underline-offset-2 hover:underline focus-visible:underline" href={`https://politicsandwar.com/nation/war/timeline/war=${warId}`} target="_blank" rel="noreferrer">Open war in P&amp;W</a>}
            </div>
            {(messages.length > 0 || isPending || latestResult?.status === "unknown") &&
                <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-t pt-2" aria-live="polite" aria-busy={isPending}>
                    <FinderEstimateResult key={runId} messages={messages} pending={isPending} result={latestResult} showDialog={showDialog} formatContent={formatContent} ownWar={!finder} expectedAttack={attack} />
                </div>}
        </DialogContent>
    );
}
