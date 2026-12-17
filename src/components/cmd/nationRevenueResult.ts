import { COMMANDS } from "@/lib/commands";
import { parseNationId } from "@/pages/a2/nation/nationModel";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";
import type { ResourceAmounts } from "./personalEconomyResults";
import type { CommandMessage } from "./useCommandExecution";

export const revenueResourceKeys = COMMANDS.options.ResourceType.options;
const knownResources = new Set(revenueResourceKeys.map(key => key.toLowerCase()));
function returnedMap(text: string): ResourceAmounts | undefined {
    if (formatResourceMapText(text) === "—") return undefined;
    const amounts = parseResourceMap(text);
    return Object.keys(amounts).every(key => knownResources.has(key)) ? amounts : undefined;
}
function returnedNumber(text: string): number | undefined {
    if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(text)) return undefined;
    const value = Number(text.replace(/,/g, ""));
    return Number.isFinite(value) ? value : undefined;
}
export type NationRevenue = {
    cities: ResourceAmounts; cityConverted: number; military: ResourceAmounts;
    trade: ResourceAmounts; war?: ResourceAmounts; combined: ResourceAmounts;
    combinedConverted: number; equilibrium?: number; warnings: string[];
    originalMatches: boolean;
};

/** UnsortedCommands.revenue emits rounded signed maps and two converted totals. Do not reconstruct its totals. */
export function returnedNationRevenue(messages: readonly CommandMessage[]): NationRevenue | undefined {
    const pattern = /^Daily city revenue:```(\{[^{}\n]*\})```Converted total: \$([^\n]+)\nMilitary upkeep:```(\{[^{}\n]*\})```\nTrade bonus: ```([^`\n]+)```(?:\nWar cost: ```(\{[^{}\n]*\})```)?\nCombined Total:```(\{[^{}\n]*\})```Converted total: \$([^\n]+)\n(?:Equilibrium taxrate: `([^`\n]+)%`|`warn: (Revenue is not sustainable)`)(?:\n`warn: (\d+ untaxable nations removed\. Use 'includeUntaxable: True' to include them\.)`)?$/;
    for (const message of messages) {
        if (typeof message.content !== "string") continue;
        const match = pattern.exec(message.content.replace(/\r\n/g, "\n").trim());
        if (!match) continue;
        const cities = returnedMap(match[1]), cityConverted = returnedNumber(match[2]);
        const military = returnedMap(match[3]), trade = returnedNumber(match[4]);
        const war = match[5] === undefined ? undefined : returnedMap(match[5]);
        const combined = returnedMap(match[6]), combinedConverted = returnedNumber(match[7]);
        const equilibrium = match[8] === undefined ? undefined : returnedNumber(match[8]);
        if (!cities || cityConverted === undefined || !military || trade === undefined ||
            (match[5] !== undefined && !war) || !combined || combinedConverted === undefined ||
            (match[8] !== undefined && equilibrium === undefined)) continue;
        const originalMatches = messages.length === 1 && !["buttons", "embeds", "embed", "files", "images", "tables", "action", "error"].some(key => {
            const value = message[key];
            return value != null && (typeof value !== "object" ? Boolean(value) : Object.keys(value).length > 0);
        });
        return { cities, cityConverted, military, trade: { money: trade }, war, combined, combinedConverted,
            equilibrium, warnings: [match[9], match[10]].filter((v): v is string => !!v), originalMatches };
    }
}

export function revenueNationId(values: Record<string, string | string[]>): number | null {
    const selector = values.nations;
    const single = Array.isArray(selector) ? selector.length === 1 ? selector[0] : undefined : selector;
    return parseNationId(single);
}
export function ownCurrentRevenueNation(values: Record<string, string | string[]>, ownNation: number): boolean {
    return Number.isSafeInteger(ownNation) && ownNation > 0 && revenueNationId(values) === ownNation && !values.snapshotDate;
}
export function revenueDeficit(combined: ResourceAmounts): ResourceAmounts {
    return Object.fromEntries(Object.entries(combined).filter(([, value]) => value < 0).map(([key, value]) => [key, -value]));
}
/** Current holdings divided by estimated daily shortfall, not a forecast of purchases. */
export function deficitCoverage(deficit: ResourceAmounts, stockpile: ResourceAmounts) {
    return Object.entries(deficit).map(([key, daily]) => ({ key, daily, available: stockpile[key] ?? 0, days: (stockpile[key] ?? 0) / daily }))
        .sort((a,b) => a.days - b.days);
}
