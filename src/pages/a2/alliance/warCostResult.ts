import type { CommandMessage } from "@/components/cmd/useCommandExecution";
import type { WebSession } from "@/lib/apitypes";
import { getCommandAndBehavior } from "@/utils/Command";
import type { WarRecord } from "./allianceWars";

export type ReturnedWarLoss = {
    name: string; units: string; infra: string; consumption: string;
    loot: string; buildings: string; total: string; converted: string;
};

// AttackCost.toString emits adjacent fenced values (no separator newline).
// Interpret only the complete two-sided full-cost report; otherwise retain raw output.
export function returnedWarLosses(content: unknown): [ReturnedWarLoss, ReturnedWarLoss] | null {
    if (typeof content !== "string") return null;
    const side = /\*\*(.+?) losses:\*\* \(\d+ nations\)\s*Units: ```([\s\S]*?)```\s*Infra: `(\$[^`\n]+)`\s*Consumption: ```([\s\S]*?)```\s*Loot: ```([\s\S]*?)```\s*Buildings: ```([\s\S]*?)```\s*Total: ```([\s\S]*?)```\s*Converted Total: `(\$[^`\n]+)`/g;
    const matches = [...content.matchAll(side)];
    if (matches.length !== 2 || content.slice(0, matches[0].index).trim() ||
        content.slice(matches[0].index! + matches[0][0].length, matches[1].index).trim() ||
        content.slice(matches[1].index! + matches[1][0].length).trim()) return null;
    const convert = (m: RegExpMatchArray): ReturnedWarLoss => ({
        name: m[1], units: m[2], infra: m[3], consumption: m[4], loot: m[5],
        buildings: m[6], total: m[7], converted: m[8],
    });
    return [convert(matches[0]), convert(matches[1])];
}

// Locutus chooses the registered recorded attacker alliance first, then defender.
// This identifies the ledger recipient, never whether a war qualifies for a credit.
export function reimbursementRecipient(record: WarRecord, session: WebSession | null) {
    if (!session?.guild) return null;
    const alliances = session.guild_alliances ?? [];
    return [record.attacker, record.defender].find(p => p.warAllianceId > 0 && alliances.includes(p.warAllianceId)) ?? null;
}

export function isExactReimbursement(cmd: unknown, warId: number): boolean {
    if (typeof cmd !== "string") return false;
    try {
        const { command, behavior, args } = getCommandAndBehavior(cmd);
        return behavior === "DELETE_MESSAGE" && command.toLowerCase() === "stats_war warcost" &&
            Object.keys(args).length === 2 && args.war === String(warId) && args.reimburse === "true";
    } catch { return false; }
}

export function returnedReimbursementPrompt(frame: CommandMessage) {
    const embed = (Array.isArray(frame.embeds) ? frame.embeds[0] : frame.embed) as { title?: string; description?: string } | undefined;
    if (typeof embed?.title !== "string" || !embed.title.startsWith("Reimburse: ~$") || typeof embed.description !== "string") return null;
    const details = /^Type: (.+)\nAmt: ([\s\S]+)$/.exec(embed.description);
    return details ? { title: embed.title, type: details[1], amount: details[2] } : null;
}

// War Info is redundant with the exact-war detail already open. Neither it
// nor arbitrary commands in an unexpected frame may consume the credit offer.
export function warCostActionFrames(messages: readonly CommandMessage[], warId: number, canIdentifyRecipient: boolean) {
    let offered = false;
    return messages.map(frame => {
        if (!Array.isArray(frame.buttons)) return frame;
        const buttons = frame.buttons.filter(button => {
            if (!canIdentifyRecipient || offered || !returnedReimbursementPrompt(frame) || !isExactReimbursement(button?.cmd, warId)) return false;
            offered = true;
            return true;
        });
        return { ...frame, buttons };
    });
}

export function isAlreadyReimbursed(frame: CommandMessage): boolean {
    return typeof frame.content === "string" && frame.content.startsWith("Already reimbursed:");
}
