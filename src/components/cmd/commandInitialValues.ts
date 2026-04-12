import { CM, type AnyCommandPath } from "@/utils/Command";

export type CommandInitialValuesInput = Record<string, string | string[] | null | undefined>;
export type CommandInitialValueAliases = Partial<Record<string, string>>;

export function toCommandInitialValues(data?: CommandInitialValuesInput): Record<string, string> {
    if (!data) {
        return {};
    }

    const normalized: Array<[string, string]> = [];
    for (const [key, value] of Object.entries(data)) {
        if (value == null) {
            continue;
        }

        if (Array.isArray(value)) {
            normalized.push([key, value.join(",")]);
            continue;
        }

        normalized.push([key, value]);
    }

    return Object.fromEntries(normalized);
}

export function resolveKnownCommandInitialValues(
    commandPath: AnyCommandPath,
    data?: CommandInitialValuesInput,
    aliases?: CommandInitialValueAliases,
): Record<string, string> {
    if (!data) {
        return {};
    }

    const knownArgs = new Set(CM.get(commandPath).getArguments().map((arg) => arg.name));
    const remapped: CommandInitialValuesInput = {};

    Object.entries(data).forEach(([rawKey, value]) => {
        if (value == null) {
            return;
        }

        const key = aliases?.[rawKey] ?? rawKey;
        if (!knownArgs.has(key)) {
            return;
        }

        remapped[key] = value;
    });

    return toCommandInitialValues(remapped);
}