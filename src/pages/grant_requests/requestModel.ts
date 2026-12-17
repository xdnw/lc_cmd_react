import type { WebGrantRequest, WebGrantRequests } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";

export const resourceKeys = COMMANDS.options.ResourceType.options;

export function requestResourceEntries(row: Pick<WebGrantRequest, "estimatedAmount">) {
    const values = row.estimatedAmount;
    if (!Array.isArray(values) || values.length !== resourceKeys.length || values.some(v => !Number.isFinite(v) || v < 0)) return undefined;
    return resourceKeys.flatMap((key, i) => values[i] === 0 ? [] : [{ key, label: key[0] + key.slice(1).toLowerCase(), value: values[i] }]);
}

export function requestAmountLabel(row: Pick<WebGrantRequest, "amountLabel">) {
    switch (row.amountLabel) {
        case "Stockpile target": return "Stockpile target";
        case "Requested resources": return "Requested resources";
        case "Requester estimate": return "Requester estimate";
        default: return "Estimated amount";
    }
}

export function requestAmountQualifier(row: Pick<WebGrantRequest, "amountLabel">) {
    const label = requestAmountLabel(row);
    return label === "Stockpile target" ? "Target" : label === "Requested resources" ? "" : "Est.";
}

export function estimateText(row: WebGrantRequest) {
    const entries = requestResourceEntries(row);
    return entries === undefined ? "—" : entries.map(entry => entry.label + " " + formatResourceQuantity(entry.key, entry.value)).join(", ") || "—";
}

export function requestDescription(row: WebGrantRequest) {
    const goal = row.goal?.trim();
    const reason = row.reason?.trim();
    if (!goal || /^(transfer resources|resource transfer|grant|grant request|resources)$/i.test(goal)) return reason || goal || "Grant request";
    return reason && reason !== goal ? goal + " · " + reason : goal;
}

export function requestStatus(status: string) {
    switch (status) {
        case "PENDING": return "Pending";
        case "PROCESSING": return "Sending";
        case "UNCERTAIN": return "Check transfer";
        case "APPROVED": return "Approved";
        case "REJECTED": return "Rejected";
        default: return status || "Unknown";
    }
}

export function positiveRequestId(value: string | null) {
    return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
}

export function requestAge(timestamp: number, now = Date.now()) {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return "—";
    const minutes = Math.floor(Math.max(0, now - timestamp) / 60000);
    if (minutes < 1) return "Now";
    if (minutes < 60) return minutes + "m";
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + "h";
    return Math.floor(hours / 24) + "d";
}

export function requestDate(timestamp: number) {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return "—";
    const date = new Date(timestamp);
    return Number.isFinite(date.valueOf()) ? date.toLocaleString(undefined, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC" : "—";
}

export function readGrantRequests(data: WebGrantRequests): WebGrantRequests {
    if (!Array.isArray(data?.requests) || new Set(data.requests.map(row => row?.id)).size !== data.requests.length
        || data.requests.some(row => !row || !Number.isSafeInteger(row.id) || row.id <= 0 ||
            !Number.isSafeInteger(row.receiverId) || !Number.isInteger(row.receiverType) ||
            !Number.isSafeInteger(row.requesterId) || typeof row.status !== "string")) {
        throw new Error("The server returned an invalid grant-request list.");
    }
    return data;
}
