// The import command targets JSON keys, irrespective of the tab in the pasted URL.
// Use the same type spelling as Locutus PlaceholdersMap.getClassName.
import { toLegacySelection } from "./tableCore";

export function sheetRecipeType(type: string): string {
    return type.replace(/DB/g, "").replace(/Wrapper/g, "").replace(/[0-9]/g, "").toLowerCase();
}

export function parseSheetDestination(value: string): { sheet: string; url: string } | undefined {
    const text = value.trim();
    const id = /^sheet:([\w-]+)(?:[,;:#].*)?$/.exec(text)?.[1]
        ?? /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]{30,})(?:[/?#].*)?$/.exec(text)?.[1]
        ?? (/^[\w-]{30,}$/.test(text) ? text : undefined);
    if (!id) return undefined;
    return { sheet: "sheet:" + id, url: "https://docs.google.com/spreadsheets/d/" + id + "/edit" };
}

export function buildSheetRecipe(type: string, selection: Record<string, string>, columns: readonly string[], label: string) {
    const selectionTab = toLegacySelection(sheetRecipeType(type), selection);
    const hasModifiers = Object.keys(selection).some(key => key !== "");
    const prefix = label.trim();
    // The backend's named-prefix branch only accepts an unmodified type.
    // Also reject names that would be parsed as an alias/type instead of a label.
    const tab = prefix ? prefix + " | " + selectionTab : selectionTab;
    let error: string | undefined;
    if (!type || !selection[""]?.trim() || columns.length === 0) error = "Choose a selection and columns.";
    else if (hasModifiers) error = "Sheets import cannot preserve this table's selection modifiers. Copy the recipe or export the displayed rows instead.";
    else if (prefix && /[:|\r\n]/.test(prefix)) error = "Tab label cannot contain : or |.";
    else if (tab.length > 100) error = "Tab name exceeds 100 characters. Use a shorter selection or export the rows.";
    else if (/[\r\n]/.test(tab)) error = "Tab name must be on one line.";
    return { tab, selectionTab, json: JSON.stringify({ [tab]: columns }), error };
}

/** Only a link explicitly supplied by import_json for the issued spreadsheet. */
export function returnedSheetLink(messages: readonly { content?: unknown }[], issuedSheet: string): string | undefined {
    for (const message of messages) {
        if (typeof message.content !== "string") continue;
        const match = /^Url:\s*<(https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/edit)>\s*$/im.exec(message.content);
        if (match && parseSheetDestination(match[1])?.sheet === issuedSheet) return match[1];
    }
    return undefined;
}
