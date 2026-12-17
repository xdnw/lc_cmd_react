import { bankResources, readAmount, type WithdrawalDraft } from "@/pages/balance/withdrawal";
import { serializeDelimited } from "@/utils/delimitedExport";
import { REGEX_PATTERN } from "@/lib/regex-patterns";

export type BulkTransferNation = { id: number; name: string };

export const BULK_TRANSFER_PATH: ["transfer", "bulk"] = ["transfer", "bulk"];
export const isBulkTransfer = (path: string) => path === "transfer bulk";
export const isBulkTransferReviewArgument = (name: string) => !["force", "key"].includes(name.toLowerCase());

export function bulkTransferInitialValues(values: Record<string, string>): Record<string, string> {
    return Object.fromEntries(Object.entries(values).filter(([name]) => isBulkTransferReviewArgument(name)));
}

export function bulkTransferDraftError(values: Record<string, string | string[]>): string | undefined {
    if (Object.keys(values).some(name => !isBulkTransferReviewArgument(name))) return "Request a new transfer review.";
    if (typeof values.sheet !== "string" || !values.sheet.trim()) return "Enter the Google transfer sheet.";
    if (!new RegExp(REGEX_PATTERN.SPREADSHEET).test(values.sheet.trim())) return "Enter a Google Sheets link or sheet:ID.";
}

export function prepareBulkTransfer(nations: readonly BulkTransferNation[], draft: WithdrawalDraft, note: string) {
    const seen = new Set<number>();
    if (!nations.length) return null;
    for (const { id } of nations) {
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return null;
        seen.add(id);
    }
    const amounts: { key: string; label: string; amount: number }[] = [];
    for (const resource of bankResources) {
        const amount = readAmount(draft[resource.key] ?? "");
        if (amount === null) return null;
        if (amount > 0) amounts.push({ key: resource.key, label: resource.label, amount });
    }
    if (!amounts.length || amounts.some(({ amount }) => !Number.isSafeInteger(Math.round(amount * 100) * nations.length))) return null;
    // Recipient IDs must survive a rename, ambiguous name or leader change.
    // TransferSheet reads column 0 as a nation URL and named resources as numbers.
    const rows = [
        ["nation", ...amounts.map(({ key }) => key.toLowerCase()), ...(note.trim() ? ["note"] : [])],
        ...nations.map(({ id }) => [
            `https://politicsandwar.com/nation/id=${id}`, ...amounts.map(({ amount }) => amount), ...(note.trim() ? [note.trim()] : []),
        ]),
    ];
    return { rows, amounts, tsv: serializeDelimited(rows, "\t") };
}
