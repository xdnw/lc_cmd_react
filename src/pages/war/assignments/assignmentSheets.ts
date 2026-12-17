import { defenderMailReviewError } from "@/components/cmd/assignmentMailReview";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import { REGEX_PATTERN } from "@/lib/regex-patterns";

export type AssignmentDraft = Record<string, string | string[]>;
const sheetPattern = new RegExp(REGEX_PATTERN.SPREADSHEET);
export function sheetValue(draft: AssignmentDraft, key: string): string {
    const value = draft[key];
    return typeof value === "string" ? value : "";
}
export function isAssignmentSheet(value: string): boolean {
    return Boolean(value && sheetPattern.test(value));
}

/** An ID or tab selector is all the server exposes, not the file's title.
 * Google can open a numeric gid exactly; Locutus named tabs need a document link. */
export function sheetIdentity(value: string): { id: string; tab?: string; href: string; exactTab: boolean } | undefined {
    if (!isAssignmentSheet(value)) return;
    const shorthand = /^sheet:([A-Za-z0-9_-]+)(?:[,;:#](.+))?$/.exec(value);
    const url = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)\/edit(?:\?[^#]*)?(?:#(gid|tab)=([^#]+))?$/.exec(value);
    const id = shorthand?.[1] ?? url?.[1];
    if (!id) return;
    const selector = shorthand?.[2] ?? url?.[3];
    const exactTab = Boolean(selector && /^\d+$/.test(selector) && url?.[2] !== "tab");
    return { id, ...(selector ? { tab: exactTab ? "Tab " + selector : selector } : {}),
        href: "https://docs.google.com/spreadsheets/d/" + id + "/edit" + (exactTab ? "#gid=" + selector : ""), exactTab };
}

export function assignmentMailError(draft: AssignmentDraft): string | undefined {
    const war = sheetValue(draft, "blitzSheet");
    const spy = sheetValue(draft, "spySheet");
    if (draft.apiKey || draft.force) return "Start a fresh mail review without credentials or force.";
    if (!war && !spy) return "Select a war or spy sheet.";
    if ((war && !isAssignmentSheet(war)) || (spy && !isAssignmentSheet(spy))) return "Enter a valid sheet link or sheet reference.";
    if ([war, spy].some(value => value.startsWith("https://") && new URL(value).searchParams.size)) return "Use sheet links without query parameters.";
    if (spy && sheetValue(draft, "useLeader").toLowerCase() === "true") return "Use nation names in the spy sheet before distributing.";
    return undefined;
}

export function assignmentReviewBlock(result: CommandActionResult, draft: AssignmentDraft): string | undefined {
    return defenderMailReviewError(result.messages, draft);
}
