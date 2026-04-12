import { resolveKnownCommandInitialValues } from "@/components/cmd/commandInitialValues";
import type { AnyCommandPath, CommandArguments } from "@/utils/Command";
import type { COMMANDS } from "@/lib/commands";

type TypedCommandArgs<P extends AnyCommandPath> = Partial<CommandArguments<typeof COMMANDS.commands, P>>;

export function withKnownCommandArgs<P extends AnyCommandPath>(
    commandPath: P,
    base: TypedCommandArgs<P>,
    prefillCandidates: Partial<Record<keyof TypedCommandArgs<P>, string | undefined | null>>,
): TypedCommandArgs<P> {
    const args: Record<string, string> = { ...(base as Record<string, string>) };

    Object.assign(
        args,
        resolveKnownCommandInitialValues(commandPath, prefillCandidates as Record<string, string | undefined | null>),
    );

    return args as TypedCommandArgs<P>;
}
