import type {
    PlaceholderCommandArgs,
    PlaceholderCommandName,
    PlaceholderTypeName,
} from "@/lib/layouts/types";

/**
 * Build a single placeholder column string (e.g. `{getunitcap(unit:soldier)}`)
 * with type checking against `COMMANDS.placeholders[type].commands`.
 *
 * Emits arguments without a space after the colon to match the format the
 * backend `TABLE` / `WARSINVOLVING` / `WARSBETWEEN` endpoints accept verbatim
 * for column placeholders.
 */
export function placeholder<T extends PlaceholderTypeName, C extends PlaceholderCommandName<T>>(
    _type: T,
    cmd: C,
    args?: PlaceholderCommandArgs<T, C>,
): string {
    const commandName = String(cmd);
    if (!args) return `{${commandName}}`;
    const entries = Object.entries(args).filter(([, value]) => value != null && value !== "");
    if (entries.length === 0) return `{${commandName}}`;
    return `{${commandName}(${entries.map(([k, v]) => `${k}:${String(v)}`).join(" ")})}`;
}

/**
 * Build a list of placeholder column strings with command names type checked
 * against the given placeholder type. Use this instead of raw `string[]`
 * placeholder arrays so renaming or removing a command surfaces a TS error.
 */
export function placeholderColumns<T extends PlaceholderTypeName>(
    type: T,
    entries: ReadonlyArray<
        | PlaceholderCommandName<T>
        | { cmd: PlaceholderCommandName<T>; args?: Record<string, string> }
    >,
): string[] {
    return entries.map((entry) => {
        if (typeof entry === "string") {
            return placeholder(type, entry as PlaceholderCommandName<T>);
        }
        return placeholder(type, entry.cmd, entry.args as never);
    });
}
