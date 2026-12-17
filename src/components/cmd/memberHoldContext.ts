import { readHeldFunds } from "@/pages/balance/HeldFunds";
import { bankResources, parseWithdrawalPaste, reviewDraft } from "@/pages/balance/withdrawal";
import { getCommandAndBehavior } from "@/utils/Command";
import { parseTimediffMs } from "@/lib/temporal";
import type { CommandActionResult } from "./useCommandExecution";
import type { MemberTransferRecipient } from "./memberTransferContext";

export type HoldOperation = "add" | "set";
type Amounts = Record<string, number>;
type Values = Record<string, string | string[]>;

// Scope comes from the actual ID-bound check. The source additionally
// identifies the account by qualified name, not by ID.
export function memberHeldFunds(result: CommandActionResult, recipient: MemberTransferRecipient) {
    if (result.interruption || !["output", "success"].includes(result.status)) return;
    const deposits = result.messages.flatMap(frame => Array.isArray(frame.embeds) ? frame.embeds : [])
        .filter(embed => typeof embed?.title === "string" && embed.title.startsWith("Deposits for: "));
    if (deposits.length !== 1 || ![`Deposits for: Nation:${recipient.name}`, `Deposits for: Nation:${recipient.id}`].includes(deposits[0].title)) return;
    const held = readHeldFunds(result, recipient.id);
    if (!held || held.unavailable || !/^\*\*(?:`#(?:DEPOSIT|TAX|LOAN\/#GRANT|EXPIRE)`\*\* worth|No balance found\*\*|Balance:\*\*|.*\/escrow withdraw)/m.test(held.description)) return;
    return held;
}

function exactAmounts(value: unknown): Amounts | undefined {
    if (typeof value !== "string" || !/^\{[^{}]+\}$/.test(value)) return;
    try { return reviewDraft(parseWithdrawalPaste(value)) ?? undefined; } catch { return; }
}

const sameAmounts = (a: Amounts, b: Amounts) =>
    bankResources.every(({ key }) => (a[key] ?? 0) === (b[key] ?? 0));

export function holdDraftError(operation: HoldOperation, recipient: MemberTransferRecipient,
    current: Amounts | undefined, values: Values): string | undefined {
    if (values.nations !== `nation:${recipient.id}` ||
        Object.keys(values).some(key => !["nations", "amountBase", "expireAfter"].includes(key))) return "Reopen the hold for the intended nation.";
    const amount = exactAmounts(values.amountBase);
    if (!amount) return "Enter exact non-negative bank resource amounts (no credits).";
    if (operation === "add" && !Object.keys(amount).length) return "Enter resources to add.";
    const expiry = values.expireAfter;
    if (operation === "set" && current && sameAmounts(amount, current) && (!expiry || !Object.keys(amount).length)) return "Change the amount or expiry.";
    if (expiry !== undefined) {
        const millis = typeof expiry === "string" ? parseTimediffMs(expiry) : null;
        if (millis === null || !Number.isSafeInteger(millis) || millis < 1000) return "Enter a positive duration, e.g. 2d.";
    }
}

export function holdReviewBlock(operation: HoldOperation, recipient: MemberTransferRecipient,
    result: CommandActionResult, values: Values): string | undefined {
    if (result.status !== "action") return;
    const commands = result.messages.flatMap(frame => Array.isArray(frame.buttons) ? frame.buttons : [])
        .filter(button => typeof button?.cmd === "string" && button.cmd.trim());
    const error = "Hold confirmation does not match this nation and amount. Review again.";
    if (commands.length !== 1) return error;
    try {
        const { command, args } = getCommandAndBehavior(commands[0].cmd);
        if (command !== `escrow ${operation}` || String(args.force).toLowerCase() !== "true" ||
            Object.keys(args).some(key => key !== "force" && !(key in values)) ||
            args.nations !== `nation:${recipient.id}` || args.expireAfter !== values.expireAfter) return error;
        const submitted = exactAmounts(values.amountBase), confirmed = exactAmounts(args.amountBase);
        if (!submitted || !confirmed || !sameAmounts(submitted, confirmed)) return error;
        const reviews = result.messages.flatMap(frame => Array.isArray(frame.embeds) ? frame.embeds : [])
            .filter(embed => typeof embed?.description === "string" &&
                (operation === "add" ? embed.title?.startsWith("Add to Escrow to ") : embed.title?.startsWith("Set escrow for ")));
        if (reviews.length !== 1) return error;
        const body = reviews[0].description as string;
        const nation = body.split("\n")[0].split(" | ")[0];
        if (!new RegExp("https?://(?:[a-z]+\\.)?politicsandwar\\.com/nation/id=" + recipient.id + "(?:[>)]|$)", "i").test(nation)) return error;
        const map = body.match(/\nTotal (?:adding to Escrow|setting Escrow to ):\n\x60(\{[^{}\n]*\})\x60 worth:/)?.[1];
        const total = map === "{}" ? {} : exactAmounts(map);
        if (!total || !sameAmounts(submitted, total)) return error;
        if (values.expireAfter ? !/\bSetting the expiry for all escrowed to <t:\d+(?::[tTdDfFR])?>/.test(body) : !/^Expiry: unchanged$/m.test(body)) return error;
    } catch { return error; }
}
