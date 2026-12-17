import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { parseResourceMap, ResourceMapCopyButton, ResourceMapText } from "@/components/ui/resourceMap";
import { getCommandAndBehavior } from "@/utils/Command";
import { grantBulkDecision } from "./grantSetContext";
import type { CommandMessage } from "./useCommandExecution";

// The command carries the exact tab; the human-oriented description may
// link only to the spreadsheet. Leave local CSV/unknown responses untouched.
export function renderGrantBulkReview(frame: CommandMessage) {
    const review = grantBulkDecision(frame);
    if (!review || !Array.isArray(frame.buttons)) return undefined;
    const buttons = frame.buttons.filter(button => typeof button?.cmd === "string" && button.cmd.trim());
    if (buttons.length !== 1) return undefined;
    try {
        const { command, args } = getCommandAndBehavior(buttons[0].cmd);
        if (command !== "transfer bulk" || !/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+(?:\/edit)?(?:[?#].*)?$/.test(args.sheet ?? "")) return undefined;
        const funding = [
            args.nation_account && `Nation account ${args.nation_account}`,
            args.offshore_account && `Alliance account ${args.offshore_account}`,
            args.tax_account && `Tax account ${args.tax_account}`,
            args.use_receiver_tax_account?.toLowerCase() === "true" && "Recipients’ tax accounts",
        ].filter(Boolean).join(" · ");
        const onlyMoney = Object.keys(parseResourceMap(review.total)).every(key => key.toLowerCase() === "money");
        const warning = /^\*\*Warnings\*\*: `([^`]+)`/m.exec(review.description)?.[1];
        const warningParts = warning?.replace(/^\{|\}$/g, "").split(",").map(part => /=(\d+)\s*$/.exec(part)?.[1]);
        const warningCount = warningParts?.every(part => part !== undefined) ? warningParts.reduce((sum, part) => sum + Number(part), 0) : undefined;
        return <div className="space-y-1 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="font-medium">Transfer to {review.count} {review.count === 1 ? "nation" : "nations"}</span>
                {!onlyMoney && <span className="font-semibold tabular-nums">~${review.value} value</span>}
            </div>
            <ResourceMapCopyButton value={review.total} label={<ResourceMapText value={review.total} className="!whitespace-normal break-words" />} />
            <div className="text-xs text-muted-foreground space-y-0.5">
                <div>{funding || "Default funding account"}{args.ingame_bank && ` · Bank ${args.ingame_bank}`}</div>
                <div>{review.note}{args.escrow_mode && ` · Escrow: ${args.escrow_mode}`}{args.expire && ` · Expires: ${args.expire}`}{args.decay && ` · Decay: ${args.decay}`}</div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a className="text-primary underline text-sm" href={args.sheet} target="_blank" rel="noreferrer">Review recipient amounts</a>
                {warning && <span className="text-xs text-amber-600 dark:text-amber-400">{warningCount !== undefined ? `${warningCount} ${warningCount === 1 ? "warning" : "warnings"}` : `Warnings: ${warning}`}</span>}
            </div>
            <details><summary className="cursor-pointer text-xs text-muted-foreground">Original review</summary>
                <MarkupRenderer content={review.description} />
            </details>
        </div>;
    } catch { return undefined; }
}
