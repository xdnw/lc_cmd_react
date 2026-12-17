// Presentation adapter for AttackCommands.casualties' literal plain-text result.
 // A match permits layout only. Command execution/status and all combat maths
 // remain in Locutus. Unrecognized fields or extra text fall back as one frame.
import { formatResourceMapText } from "@/components/ui/resourceMap";
import type { ResourceBreakdownEntry } from "@/components/ui/ResourceBreakdownPanel";
import type { MilitaryUnitName } from "@/lib/militaryUnits";

export const OUTCOMES = {
    IMMENSE_TRIUMPH: { label: "Immense triumph", tone: "text-emerald-600 dark:text-emerald-300", bar: "bg-emerald-500" },
    MODERATE_SUCCESS: { label: "Moderate success", tone: "text-sky-700 dark:text-sky-300", bar: "bg-sky-500" },
    PYRRHIC_VICTORY: { label: "Pyrrhic victory", tone: "text-amber-700 dark:text-amber-300", bar: "bg-amber-500" },
    UTTER_FAILURE: { label: "Utter failure", tone: "text-red-600 dark:text-red-300", bar: "bg-red-500" },
} as const;
export type Outcome = keyof typeof OUTCOMES;
export const UNIT_LABELS = {
    SOLDIER: "Soldiers", TANK: "Tanks", AIRCRAFT: "Aircraft", SHIP: "Ships",
    MISSILE: "Missiles", NUKE: "Nukes", INFRASTRUCTURE: "Infrastructure", MONEY: "Money",
} as const;
export type LossUnit = keyof typeof UNIT_LABELS;
type Loss = { unit: LossUnit; min: string; max: string; avg: number; worth: string };
type SideLosses = Loss[];
type Force = { unit: MilitaryUnitName; attacker: number; defender: number };
type EstimateOutcome = { outcome?: Outcome; percent?: string; attacker: SideLosses; defender: SideLosses };
export type EstimateDisplay = {
    attack: string; consumptionWorth: string; consumption: ResourceBreakdownEntry[];
    forces: Force[]; interception?: { project: string; percent: string }; outcomes: EstimateOutcome[];
};

const decimal = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
const number = (text: string) => Number(text.replace(/,/g, ""));
const safeCount = (text: string) => /^\d+$/.test(text) && Number.isSafeInteger(Number(text));
const percent = (text: string) => decimal.test(text) && number(text) >= 0 && number(text) <= 100;
const own = <T extends object>(object: T, key: PropertyKey): key is keyof T => Object.prototype.hasOwnProperty.call(object, key);

function resources(text: string): ResourceBreakdownEntry[] | undefined {
    if (!/^\{[^{}]*\}$/.test(text) || formatResourceMapText(text) === "—") return;
    const body = text.slice(1, -1).trim();
    if (!body) return [];
    const rows: ResourceBreakdownEntry[] = [];
    for (const entry of body.split(/,(?=\s*[A-Z]+\s*=)/)) {
        const match = /^\s*([A-Z]+)\s*=\s*(.+?)\s*$/.exec(entry);
        if (!match || !decimal.test(match[2])) return;
        const key = match[1].toLowerCase();
        const value = number(match[2]);
        if (!Number.isFinite(value)) return;
        rows.push({ key, label: key[0].toUpperCase() + key.slice(1), value,
            displayValue: key === "money" ? (match[2].startsWith("-") ? "-$" + match[2].slice(1) : "$" + match[2]) : match[2] });
    }
    return rows;
}

function losses(text: string): SideLosses | undefined {
    if (text === "none") return [];
    const result: SideLosses = [];
    for (const line of text.split("\n")) {
        const match = /^- ([A-Z_]+)=`\[(\d+) - (\d+)\] \(avg:(\d+) worth \$([^)`]+)\)`$/.exec(line);
        if (!match || !own(UNIT_LABELS, match[1]) || !match.slice(2, 5).every(safeCount) || !decimal.test(match[5]) ||
            result.some(item => item.unit === match[1])) return;
        result.push({ unit: match[1], min: match[2], max: match[3], avg: Number(match[4]), worth: "$" + match[5] });
    }
    return result;
}

function splitLosses(text: string): Pick<EstimateOutcome, "attacker" | "defender"> | undefined {
    const match = /^Attacker losses: ([\s\S]+)\nDefender losses: ([\s\S]+)$/.exec(text.trim());
    if (!match) return;
    const attacker = losses(match[1]);
    const defender = losses(match[2]);
    if (attacker && defender) return { attacker, defender };
}

function readForces(attack: string, line: string): Force[] | undefined {
    if (attack === "GROUND") {
        const match = /^\(soldier: (\d+), tanks: (\d+)\) -> \(soldier: (\d+), tanks: (\d+)\)$/.exec(line);
        if (match && match.slice(1).every(safeCount)) return [
            { unit: "SOLDIER", attacker: Number(match[1]), defender: Number(match[3]) },
            { unit: "TANK", attacker: Number(match[2]), defender: Number(match[4]) },
        ];
        return;
    }
    const unit = /^AIRSTRIKE_(?:AIRCRAFT|SOLDIER|TANK|SHIP|INFRA|MONEY)$/.test(attack) ? "AIRCRAFT"
        : /^(?:NAVAL|NAVAL_INFRA|NAVAL_AIR|NAVAL_GROUND)$/.test(attack) ? "SHIP" : undefined;
    const match = /^(\d+) -> (\d+)$/.exec(line);
    if (unit && match && match.slice(1).every(safeCount)) return [{ unit, attacker: Number(match[1]), defender: Number(match[2]) }];
}

export function readEstimate(content: string): EstimateDisplay | undefined {
    const text = content.replace(/\r\n/g, "\n").trim();
    const header = /^\*\*([A-Z_]+)\*\*: Attacker Consumption \(worth: ~\$([^\n)]+)\):\n`([^\n`]+)`\n([\s\S]+)$/.exec(text);
    if (!header || !decimal.test(header[2])) return;
    const [, attack, cost, resourceText, rest] = header;
    const consumption = resources(resourceText);
    if (!consumption) return;
    const base = { attack, consumptionWorth: "~$" + cost, consumption };
    if (attack === "MISSILE" || attack === "NUKE") {
        let body = rest.trim();
        let interception: EstimateDisplay["interception"];
        const defense = /^Defender has project (IRON_DOME|VITAL_DEFENSE_SYSTEM) \(([^\n]+)% interception\)\n/.exec(body);
        if (defense) {
            if (!percent(defense[2]) || defense[1] !== (attack === "MISSILE" ? "IRON_DOME" : "VITAL_DEFENSE_SYSTEM")) return;
            interception = { project: defense[1] === "IRON_DOME" ? "Iron Dome" : "Vital Defense System", percent: defense[2] };
            body = body.slice(defense[0].length);
        }
        const loss = splitLosses(body);
        if (loss) return { ...base, forces: [], interception, outcomes: [loss] };
        return;
    }
    const firstLine = rest.indexOf("\n");
    if (firstLine < 0) return;
    const forces = readForces(attack, rest.slice(0, firstLine).trim());
    if (!forces) return;
    const blocks = rest.slice(firstLine + 1).trim().split(/\n\s*\n/);
    const outcomes: EstimateOutcome[] = [];
    for (const block of blocks) {
        const match = /^([A-Z_]+)=([^\n]+)%\n([\s\S]+)$/.exec(block);
        if (!match || !own(OUTCOMES, match[1]) || !percent(match[2]) || outcomes.some(item => item.outcome === match[1])) return;
        const loss = splitLosses(match[3]);
        if (!loss) return;
        outcomes.push({ outcome: match[1], percent: match[2], ...loss });
    }
    if (!outcomes.length) return;
    const order = Object.keys(OUTCOMES);
    outcomes.sort((a, b) => order.indexOf(a.outcome!) - order.indexOf(b.outcome!));
    return { ...base, forces, outcomes };
}

export function estimatePercent(text: string): number {
    return number(text);
}

