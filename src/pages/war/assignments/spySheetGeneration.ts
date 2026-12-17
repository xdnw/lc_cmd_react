import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import { isAssignmentSheet, sheetValue, type AssignmentDraft } from "./assignmentSheets";

export const SPY_GENERATE: ["spy", "sheet", "generate"] = ["spy", "sheet", "generate"];
export const SPY_OPERATIONS = [
    ["SPIES", "Spies"], ["AIRCRAFT", "Aircraft"], ["TANKS", "Tanks"],
    ["SHIPS", "Ships"], ["MISSILE", "Missiles"], ["NUKE", "Nukes"], ["SOLDIER", "Soldiers"],
] as const;
export const SPY_GENERATION_DEFAULTS = {
    allowedTypes: SPY_OPERATIONS.filter(([op]) => op !== "SOLDIER").map(([op]) => op).join(","),
    maxDef: "3",
};

// A spreadsheet document is not necessarily the tab that Locutus wrote.
function documentId(value: string): string | undefined {
    return /^(?:sheet:|https:\/\/docs\.google\.com\/spreadsheets\/d\/)([A-Za-z0-9_-]+)/.exec(value)?.[1];
}

// Google shares several URL forms; only send the stable ID and tab to Locutus.
export function normalizeSpyDestination(value: string): string {
    const text = value.trim();
    const match = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/edit|\/)?(?:[?#]|$)/.exec(text);
    if (!match) return text;
    const url = new URL(text);
    const tab = url.hash;
    // Some Google links include the selected gid in the query as well as (or
    // instead of) the fragment. Do not send any other sharing parameters.
    const gid = url.searchParams.get("gid");
    return "https://docs.google.com/spreadsheets/d/" + match[1] + "/edit" + (tab || (gid !== null ? "#gid=" + gid : ""));
}

export function spyGenerationError(draft: AssignmentDraft): string | undefined {
    if (!sheetValue(draft, "attackers").trim() || !sheetValue(draft, "defenders").trim()) return "Choose attackers and defenders.";
    if (!sheetValue(draft, "allowedTypes")) return "Choose at least one operation.";
    const maxDef = sheetValue(draft, "maxDef");
    if (maxDef && (!/^\d+$/.test(maxDef) || Number(maxDef) < 1 || Number(maxDef) > 2147483647)) return "Enter at least one operation per defender.";
    const sheet = sheetValue(draft, "sheet");
    if (sheet && !isAssignmentSheet(sheet)) return "Enter a valid destination sheet or leave it blank for the server spy sheet.";
    if (sheet.startsWith("https://") && new URL(sheet).searchParams.size) {
        // A sheet ID and optional tab are sufficient. Avoid submitting sharing
        // credentials or other query data via the command transport.
        return "Use the sheet link without query parameters (keep the tab fragment).";
    }
    return undefined;
}

export type GeneratedSpySheet = { documentUrl: string; sheet?: string; doubleOps: boolean };

/** WarCommands.SpySheet uses SpreadSheet.send: a remote document URL is
 * emitted after write; CSV-only output is not a sheet reference. Current
 * servers do not return a tab on the default destination. Reuse the exact
 * explicit input only when the returned document matches it. */
export function generatedSpySheet(result: CommandActionResult, applied: AssignmentDraft): GeneratedSpySheet | undefined {
    if (result.interruption || (result.status !== "success" && result.status !== "output")) return;
    const urls = result.messages.flatMap(message => {
        if (typeof message.content !== "string" || message.error != null || message.success === false) return [];
        // A result URL may be followed directly by a Discord mention. Do not
        // mine arbitrary text, warning messages, input echoes or CSV for links.
        const match = /^\s*<?https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)\/(?:edit)?(#(?:gid=\d+|tab=[A-Za-z0-9_-]+))?(?:>|\s|<@|$)/.exec(message.content);
        return match ? [{ id: match[1], fragment: match[2] ?? "" }] : [];
    });
    const unique = Array.from(new Map(urls.map(url => [url.id + url.fragment, url])).values());
    if (unique.length !== 1) return;
    const { id, fragment } = unique[0];
    const requested = sheetValue(applied, "sheet");
    if (requested && documentId(requested) !== id) return;
    const documentUrl = "https://docs.google.com/spreadsheets/d/" + id + "/edit";
    return {
        documentUrl,
        sheet: fragment ? documentUrl + fragment : isGeneratedTab(requested, { documentUrl, doubleOps: false }) ? requested : undefined,
        doubleOps: sheetValue(applied, "doubleOps").toLowerCase() === "true",
    };
}

export function isGeneratedTab(value: string, generated: GeneratedSpySheet): boolean {
    value = normalizeSpyDestination(value);
    return isAssignmentSheet(value) && documentId(value) === documentId(generated.documentUrl) &&
        (value.startsWith("sheet:") ? /^sheet:[A-Za-z0-9_-]+[,;:#].+$/.test(value) : /#(?:gid=\d+|tab=[A-Za-z0-9_-]+)$/.test(value));
}
