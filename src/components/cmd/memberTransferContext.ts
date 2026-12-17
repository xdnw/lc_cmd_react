import type { CommandActionResult } from "./useCommandExecution";
import { CM, getCommandAndBehavior } from "@/utils/Command";
import { nationActionInitialValues } from "./contextualNationActions";

export type MemberTransferRecipient = { id: number; name: string };

export function memberTransferInitialValues(recipient: MemberTransferRecipient): Record<string, string> | null {
    const values = nationActionInitialValues(CM.get(["transfer", "resources"]), { kind: "nation", ...recipient });
    return values?.receiver === `nation:${recipient.id}` ? values : null;
}
export const memberTransferSourceFields = ["nation_account", "offshore_account"] as const;
export const memberTransferHiddenFields = new Set(["receiver", "force", "calling_command"]);

export function memberTransferDraftError(values: Record<string, string | string[]>, recipient: MemberTransferRecipient): string | undefined {
    const value = (key: string) => typeof values[key] === "string" ? values[key].trim() : "";
    if (value("receiver") !== `nation:${recipient.id}` || value("force") || value("calling_command")) return "Reopen this transfer from the intended recipient.";
    if (!value("transfer") || !value("bank_note")) return "Choose resources and a bank note.";
    if (!value("nation_account") && !value("offshore_account")) return "Choose a nation account or offshore account.";
    // A non-IGNORE note with no nation_account can debit receiver deposits.
    // Never silently make that choice.
    if (!value("nation_account") && !/^#?ignore$/i.test(value("bank_note"))) return "Choose the nation account to debit, or use IGNORE for alliance funding.";
    return undefined;
}

// A precondition warning from BankCommands.transfer sets BOTH force and
// bypass_checks; clicking it otherwise skips the detailed transfer review.
export function memberTransferReviewBlock(result: CommandActionResult, values: Record<string, string | string[]>): string | undefined {
    if (result.status !== "action" || String(values.bypass_checks).toLowerCase() === "true") return undefined;
    const escalates = result.messages.some(frame => Array.isArray(frame.buttons) && frame.buttons.some(button => {
        if (typeof button?.cmd !== "string" || !button.cmd.trim()) return false;
        try { const parsed = getCommandAndBehavior(button.cmd); return parsed.command === "transfer resources" && String(parsed.args.bypass_checks).toLowerCase() === "true"; }
        catch { return false; }
    }));
    return escalates ? "To proceed despite this warning, choose Bypass checks and review the transfer again." : undefined;
}
