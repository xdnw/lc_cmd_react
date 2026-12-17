import { fundingCost, shortfallWithdrawal } from "./growthFundingModel";
import type { ResourceAmounts } from "./personalEconomyResults";
import type { CommandActionResult } from "./useCommandExecution";

// Transfer quantities use hundredths. Preserve the exact displayed draft:
// round positive sub-cent need up, and never request unsupported credits.
export function requestedAmounts(amounts: ResourceAmounts): ResourceAmounts | undefined {
    const cost = fundingCost(amounts);
    const draft = cost && shortfallWithdrawal(cost);
    return draft && Object.fromEntries(Object.entries(draft).map(([key, value]) => [key.toLowerCase(), Number(value)]));
}

export function fundingRequestReason(goal: string, missing: boolean, note: string) {
    return [goal.trim(), missing ? "Stockpile shortfall" : "", note.trim()].filter(Boolean).join(" · ");
}

export function submittedRequestId(result?: CommandActionResult): number | undefined {
    if (!result || result.interruption || (result.status !== "success" && result.status !== "output")) return undefined;
    for (const frame of result.messages) {
        if (typeof frame.content !== "string") continue;
        const match = /(?:^|\n)Grant request #(\d+) submitted\.(?:\s|$)/i.exec(frame.content);
        if (match && Number.isSafeInteger(Number(match[1])) && Number(match[1]) > 0) return Number(match[1]);
    }
}

