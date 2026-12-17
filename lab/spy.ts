import type { WebSpyTarget, WebSpyTargets } from "../src/lib/apitypes";
import { nations, target, type LabNation } from "./nations";

// Source-shaped example recommendations, not a simulation of spy odds or eligibility.
const activeIds = [92007, 92015, 92016, 92017, 92018];
const intelIds = [92006, 92004, 92008, 92013, 92009];
const operations = ["INTEL", "NUKE", "MISSILE", "SHIPS", "AIRCRAFT", "TANKS", "SPIES", "SOLDIER"];
function identity(n: LabNation) {
    const {id, nation, alliance_id, alliance, spies, score, active_ms, color_id} = n;
    return {id, nation, alliance_id, alliance, spies, score, active_ms, color_id};
}
export function spyFixture(actor: LabNation, mode: "spyops" | "intel", args: {
    targets?: string; operations?: string; success: number; limit: number; prioritizeKills: boolean;
}): WebSpyTargets {
    const self = target(actor);
    if (args.limit < 1 || args.limit > 25 || args.success < 0 || args.success > 100) throw new Error("Lab fixture: invalid spy search limits");
    if (mode === "intel") {
        // Dedicated intel DTO: no operation recommendation, zero placeholder fields,
        // score in damage and source ranking (missing intel before stale).
        return {self, message: null!, targets: intelIds.map((id, index): WebSpyTarget => ({
            ...identity(nations.find(n => n.id === id)!), operation: 0, safety: 0,
            odds: 0, kills: 0, attacker_spies: 0, enemy_spies: 0,
            damage: [182030000, 121390000, 89650000, 193600000, 137200000][index],
        })).slice(0, args.limit)};
    }
    const selector = args.targets ?? "*";
    const supportedScope = selector === "*" || /^(?:~enemies|\*),#active_m<(?:1440|2880)$/.test(selector) || selector === "~enemies";
    if (!supportedScope) throw new Error("Lab fixture: only seeded enemy and all-nation spy scopes");
    const allowed = args.operations === "*" || !args.operations ? operations.slice(1) : args.operations.split(",").map(s => s.trim().toUpperCase());
    if (allowed.some(op => !operations.includes(op))) throw new Error("Lab fixture: unknown operation");
    const available = allowed.filter(op => !["INTEL", "NUKE", "MISSILE"].includes(op)); // no strategic weapons in seed
    const rows = activeIds.flatMap((id, index): WebSpyTarget[] => {
        const n = nations.find(n => n.id === id)!;
        const op = available[index % available.length];
        if (!op || n.id === actor.id || (op === "SHIPS" && !n.ship)) return [];
        const odds = [91.25, 63.4, 97.75, 78.5, 100][index];
        if (odds <= (args.success || 50)) return [];
        const use = op === "SPIES" ? actor.spies : Math.min(actor.spies, [8, 12, 15, 9, 17][index]);
        const unitKills = op === "SPIES" ? [8.2, 4.7, 7.15, 2.8, 5.3][index] : [34.6, 12.1, 24.35, 8.9, 21.3][index];
        return [{ ...identity(n), operation: operations.indexOf(op), safety: [1, 2, 0, 2, 1][index],
            odds, attacker_spies: use, enemy_spies: n.spies, kills: unitKills,
            damage: (args.prioritizeKills ? [450120, 371000, 290900, 170000, 12000] : [401320, 310000, 243900, 87000, -2100])[index], }];
    });
    return {self, message: rows.length ? null! : "No nations found (2)", targets: rows.slice(0, args.limit)};
}
