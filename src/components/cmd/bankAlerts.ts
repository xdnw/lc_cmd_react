import { parseTimediffMs } from "@/lib/temporal";
import { validateNumberInput } from "./field/argValidation";

export type BankAlertKind = "nation" | "alliance" | "all";
export type BankAlertSubject = { kind: Exclude<BankAlertKind, "all">; id: number };
export type BankAlertDirection = "send" | "receive";
export const bankAlertSubscribe: ["alerts", "bank", "subscribe"] = ["alerts", "bank", "subscribe"];

export function bankSubjectValue(subject: BankAlertSubject) {
    return (subject.kind === "nation" ? "nation:" : "AA:") + subject.id;
}

// These values come from the single-kind typed picker, not arbitrary selectors.
// Never let a bare numeric ID reach the ambiguous NationOrAlliance binding.
export function exactBankSubjects(kind: BankAlertKind, selection: string): string | null {
    if (kind === "all") return "*";
    const values = selection.split(",").map(value => value.trim());
    const ids = new Set<number>();
    for (const value of values) {
        const match = kind === "nation"
            ? /^(?:nation:)?(\d+)$/i.exec(value)
            : /^(?:(?:AA|alliance):)?(\d+)$/i.exec(value);
        const id = match ? Number(match[1]) : 0;
        if (!Number.isInteger(id) || id <= 0 || id > 2147483647) return null;
        ids.add(id);
    }
    if (!ids.size || ids.size > 15) return null;
    return [...ids].map(id => bankSubjectValue({ kind, id })).join(",");
}

export function bankAlertDraft(kind: BankAlertKind, selection: string, direction: BankAlertDirection, threshold: string, duration: string) {
    const subjects = exactBankSubjects(kind, selection);
    const amount = validateNumberInput(threshold, { isFloat: false, min: 0, max: Number.MAX_SAFE_INTEGER });
    const millis = parseTimediffMs(duration);
    if (!subjects || !threshold.trim() || !amount.isValid || !Number.isSafeInteger(Number(amount.normalizedValue))
        || millis == null || !Number.isSafeInteger(millis) || millis <= 0) return null;
    return { nation_or_alliances: subjects, send_or_receive: kind === "all" ? "send" : direction,
        amount: amount.normalizedValue, duration: "timediff:" + millis };
}

// The bank list's server-issued wildcard button is account-wide, not a
// single-row deletion. Recognize the exact command (not its human label).
export function bankRemovalScope(command: string, args: Record<string, unknown>): "all" | "subject" | null {
    if (command.trim().toLowerCase() !== "alerts bank unsubscribe" || typeof args.nation_or_alliances !== "string") return null;
    return args.nation_or_alliances === "*" ? "all" : "subject";
}
