import { validateNumberInput } from "@/components/cmd/field/argValidation";
import { parseMapStringDetailed } from "@/utils/MapParser";
import { decimalResourceAmount } from "@/components/ui/resourceQuantity";
import { bankResources, type WithdrawalDraft } from "./withdrawal";

const bankKeys = new Set(bankResources.map(resource => resource.key));

// Deposit has the command's non-negative double law, not the withdrawal
// endpoint's two-decimal input law. Keep uncommitted text in the bank editor.
export function readDepositAmount(text: string): number | null {
    if (!text.trim()) return 0;
    const parsed = validateNumberInput(text, { isFloat: true, min: 0 });
    return parsed.isValid && parsed.normalizedValue ? Number(parsed.normalizedValue) : null;
}

export function formatDepositDraftAmount(text: string): string {
    const amount = readDepositAmount(text);
    if (!text.trim() || amount === null) return text;
    const [integer, fraction] = decimalResourceAmount(amount).split(".");
    return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}

export function depositAmountMap(draft: WithdrawalDraft): string | null {
    const entries: string[] = [];
    for (const [key, text] of Object.entries(draft)) {
        if (!bankKeys.has(key)) return null;
        const amount = readDepositAmount(text);
        if (amount === null) return null;
        if (amount > 0) entries.push(`${key}=${decimalResourceAmount(amount)}`);
    }
    return entries.length ? `{${entries.join(",")}}` : "";
}

// Use the established command map parser, but replace the bank draft only
// after every resource/value is valid. Never discard unknown/duplicate keys.
export function parseDepositPaste(text: string): WithdrawalDraft {
    const parsed = parseMapStringDetailed(text);
    if (!parsed.entries) throw new Error(parsed.error || "Invalid resource amounts.");
    const draft: WithdrawalDraft = {};
    for (const entry of parsed.entries) {
        const [rawKey, value] = Object.entries(entry)[0];
        const key = rawKey.toUpperCase();
        if (!bankKeys.has(key)) throw new Error(`Cannot deposit ${rawKey}.`);
        if (Object.prototype.hasOwnProperty.call(draft, key)) throw new Error(`Duplicate resource: ${rawKey}.`);
        if (!value.trim() || readDepositAmount(value) === null) throw new Error(`Invalid quantity for ${rawKey}.`);
        draft[key] = formatDepositDraftAmount(value);
    }
    return draft;
}
