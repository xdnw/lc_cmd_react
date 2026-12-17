import { COMMANDS } from "@/lib/commands";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";

export const balanceResourceKeys = COMMANDS.options.ResourceType.options;
export const balanceResources = balanceResourceKeys
    .map((key, index) => ({ key, index, label: key[0] + key.slice(1).toLowerCase() }));
export const bankResources = balanceResources.filter(resource => resource.key !== "CREDITS");

export type WithdrawalDraft = Record<string, string>;
export type WithdrawalAmounts = Record<string, number>;

const resourceKeys = new Set(bankResources.map(resource => resource.key));

export function readAmount(text: string): number | null {
    const value = text.trim();
    if (!value) return 0;
    if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
    const amount = Number(value.replace(/,/g, ""));
    return Number.isFinite(amount) && Number.isSafeInteger(Math.round(amount * 100)) ? amount : null;
}

export function reviewDraft(draft: WithdrawalDraft): WithdrawalAmounts | null {
    const amounts: WithdrawalAmounts = {};
    for (const [key, text] of Object.entries(draft)) {
        if (!resourceKeys.has(key)) return null;
        const amount = readAmount(text);
        if (amount === null) return null;
        if (amount > 0) amounts[key] = amount;
    }
    return amounts;
}

// A paste replaces the draft only if the entire vector is understood.
export function parseWithdrawalPaste(text: string): WithdrawalDraft {
    const input = text.trim();
    if (!input) throw new Error("Paste a resource vector first.");
    let entries: [string, unknown][];
    try {
        const braced = input.startsWith("{");
        if (braced !== input.endsWith("}")) throw new Error();
        const body = braced ? input.slice(1, -1).trim() : input;
        if (braced && body.startsWith('"')) {
            // Parse pairs before converting to an object so duplicates cannot silently win.
            const pairs = body.split(",");
            if (pairs.some(pair => !/^\s*"[^"]+"\s*:\s*(?:\d+(?:\.\d+)?|"[^"]*")\s*$/.test(pair))) throw new Error();
            entries = pairs.map(pair => {
                const index = pair.indexOf(":");
                return [JSON.parse(pair.slice(0, index)), JSON.parse(pair.slice(index + 1))];
            });
        } else {
            entries = body.split(/[;\n]|,(?=\s*[A-Za-z]+\s*=)/).map(pair => {
                const match = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/.exec(pair);
                if (!match) throw new Error();
                return [match[1], match[2]];
            });
        }
    } catch {
        throw new Error('Use MONEY=1000, FOOD=20 or a JSON resource map.');
    }
    const result: WithdrawalDraft = {};
    for (const [name, value] of entries) {
        const key = name.toUpperCase();
        if (!resourceKeys.has(key)) throw new Error(`Cannot withdraw ${name}.`);
        if (key in result) throw new Error(`Duplicate resource: ${name}.`);
        const amount = readAmount(String(value));
        if (amount === null || String(value).trim() === "") throw new Error(`Invalid quantity for ${name}.`);
        result[key] = String(amount);
    }
    return result;
}

const quantityFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatDraftAmount(value: string): string {
    const amount = readAmount(value);
    return value.trim() && amount !== null ? quantityFormat.format(amount) : value;
}

export function formatBankQuantity(key: string, value: number | undefined): string {
    return formatResourceQuantity(key, value);
}

export function amountFromBalance(value: number): string {
    if (!Number.isFinite(value) || value <= 0 || value >= Number.MAX_SAFE_INTEGER / 100) return "";
    const cents = value * 100;
    return String(Math.floor(cents + Number.EPSILON * Math.max(1, cents)) / 100);
}
