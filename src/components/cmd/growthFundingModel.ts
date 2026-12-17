import { COMMANDS } from "@/lib/commands";
import { projectName } from "./growthProjectModel";
import { researchName } from "./growthResearchModel";
import { grantTemplateAccess, type GrantTemplateRow, type ResourceAmounts } from "./personalEconomyResults";
import { readAmount, type WithdrawalDraft } from "@/pages/balance/withdrawal";

export type GrowthFundingGoal =
    | { kind: "city"; from: number; target: number }
    | { kind: "infra" | "land"; target: number; cityId?: number }
    | { kind: "project"; project: string }
    | { kind: "research"; entries: readonly { kind: string; from: number; to: number }[] };

export type GrowthFundingQuote = { goal: GrowthFundingGoal; cost: ResourceAmounts; label: string };

// Never interpret an abbreviated/converted value as a cash quantity.
export function quotedCash(value: string): number | undefined {
    if (!/^\$(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) return undefined;
    return readAmount(value.slice(1)) ?? undefined;
}

export function fundingCost(cost: ResourceAmounts): ResourceAmounts | undefined {
    const result: ResourceAmounts = {};
    for (const [key, value] of Object.entries(cost)) {
        const name = key.toLowerCase();
        if (!COMMANDS.options.ResourceType.options.some(type => type.toLowerCase() === name) ||
            !Number.isFinite(value) || value < 0 || name in result) return undefined;
        if (value > 0) result[name] = value;
    }
    return result;
}

export function fundingShortfall(cost: ResourceAmounts, stockpile: ResourceAmounts): ResourceAmounts {
    return Object.fromEntries(Object.entries(cost).map(([key, value]) => {
        const held = stockpile[key] ?? 0;
        const requiredCents = Math.round(value * 100), heldCents = Math.round(held * 100);
        // Subtract exact hundredths as integers when both quantities have
        // that precision; otherwise preserve the source quantities.
        const exactCents = Number.isSafeInteger(requiredCents) && Number.isSafeInteger(heldCents) &&
            requiredCents / 100 === value && heldCents / 100 === held;
        return [key, Math.max(0, exactCents ? (requiredCents - heldCents) / 100 : value - held)];
    }));
}

// The bank accepts hundredths. Round a positive fractional shortfall up,
// not down, so the editable withdrawal draft can cover the quoted need.
export function shortfallWithdrawal(shortfall: ResourceAmounts): WithdrawalDraft | undefined {
    const draft: WithdrawalDraft = {};
    for (const [key, amount] of Object.entries(shortfall)) {
        if (amount <= 0) continue;
        if (key === "credits" || !Number.isFinite(amount) || !Number.isSafeInteger(Math.ceil(amount * 100))) return undefined;
        const cents = amount * 100;
        const value = String(Math.ceil(cents - Number.EPSILON * Math.max(1, cents)) / 100);
        if (readAmount(value) === null) return undefined;
        draft[key.toUpperCase()] = value;
    }
    return Object.keys(draft).length ? draft : undefined;
}

const terms = (row: GrantTemplateRow) => row.terms.split("|").map(part => part.trim());
const researchTerm = (parts: string[]) => parts.find(part => /^\{[^{}]+\}(?: \(from zero\))?$/.test(part));
function researchTargets(raw: string) {
    const entries = raw.slice(1, raw.indexOf("}")).split(",").map(part => /^\s*([A-Z_]+)\s*=\s*(\d+)\s*$/.exec(part));
    if (entries.some(entry => !entry)) return undefined;
    const configured = new Map(entries.map(entry => [entry![1], Number(entry![2])]));
    return configured.size === entries.length ? configured : undefined;
}

/** Human-readable fixed target; never use this display string as command input. */
export function fixedGrantLabel(row: GrantTemplateRow, returnedGoal?: string): string | undefined {
    const parts = returnedGoal ? [returnedGoal] : terms(row);
    if (row.type === "PROJECT") {
        const id = parts.find(part => COMMANDS.options.Project.options.some(project => project === part));
        return id ? projectName(id) : undefined;
    }
    if (row.type === "RESEARCH") {
        const raw = researchTerm(parts);
        const targets = raw && researchTargets(raw);
        return targets ? Array.from(targets, ([kind, level]) => `${researchName(kind)} ${level}`).join(" · ") : undefined;
    }
}

export function grantScopeLabel(row: GrantTemplateRow, fixedGoal?: string): string | undefined {
    const parts = terms(row);
    if (row.type === "LAND" || (row.type === "INFRA" && parts.includes("new_cities=true"))) return "Recent cities only";
    if (row.type === "RESEARCH" && (fixedGoal ?? researchTerm(parts))?.endsWith(" (from zero)")) return "From zero";
}
export function growthGrantValue(row: GrantTemplateRow, goal: GrowthFundingGoal): string | undefined {
    if (!grantTemplateAccess(row, true) || row.type !== goal.kind.toUpperCase()) return undefined;
    const parts = terms(row);
    switch (goal.kind) {
        case "city": {
            const range = parts.map(part => /^c(\d+)-(\d+)$/.exec(part)).find(Boolean);
            const count = goal.target - goal.from;
            if (!range || !Number.isInteger(count) || count < 1 || count > (goal.from < 10 ? 10 - goal.from : 1)
                || goal.from < Number(range[1]) || goal.target > Number(range[2])) return undefined;
            return String(count);
        }
        case "infra":
        case "land": {
            // These templates cannot target a single selected city.
            if (goal.cityId !== undefined || !Number.isInteger(goal.target)) return undefined;
            const limit = parts.map(part => /^@([\d,]+(?:\.\d+)?)$/.exec(part)).find(Boolean);
            return limit && goal.target > 10 && goal.target <= Number(limit[1].replace(/,/g, "")) ? String(goal.target) : undefined;
        }
        case "project":
            return parts.includes(goal.project) ? "" : undefined;
        case "research": {
            const raw = researchTerm(parts);
            const configured = raw && researchTargets(raw);
            return configured && configured.size === goal.entries.length && goal.entries.every(entry => configured.get(entry.kind) === entry.to) ? "" : undefined;
        }
    }
}

/** Check the returned fixed goal again before enabling review or confirmation. */
export function fixedGrantGoalMatches(row: GrantTemplateRow, goal: GrowthFundingGoal, fixedGoal?: string): boolean {
    if (goal.kind !== "project" && goal.kind !== "research") return true;
    return fixedGoal !== undefined && growthGrantValue({ ...row, terms: fixedGoal }, goal) !== undefined;
}
