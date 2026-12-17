type Draft = Record<string, string | string[]>;
type Frame = Record<string, unknown>;

const valuesFor = (draft: Draft, name: string) => Object.entries(draft)
    .filter(([key]) => key.toLowerCase() === name.toLowerCase()).flatMap(([, value]) => value);
const nonempty = (draft: Draft, name: string) => valuesFor(draft, name).some(value => value.trim() !== "");
const enabled = (draft: Draft, name: string) => valuesFor(draft, name).some(value =>
    !["", "false", "0"].includes(value.trim().toLowerCase()));

export function defenderMailReviewError(frames: readonly Frame[], draft: Draft): string | undefined {
    if (!nonempty(draft, "allowedEnemies")) return undefined;
    // The updated server reports distinct defenders from the composed mail
    // payload. Earlier servers filtered attackers, not defenders. Fail closed
    // on any recipient review from those servers that requests that filter.
    const corrected = frames.some(message => {
        const embeds = [message.embed, ...(Array.isArray(message.embeds) ? message.embeds : [])];
        return embeds.some(embed => {
            const description = (embed as { description?: unknown } | undefined)?.description;
            return typeof description === "string" &&
                /^\*\*subject:\*\* [^\n]+\n\n\*\*Defenders included:\*\* \d+\n\n/.test(description);
        });
    });
    return corrected ? undefined : "This server cannot review defender-filtered delivery yet. Use a sheet containing only the intended targets, or update Locutus.";
}

/** Shared guard for the dedicated assignment activity and ordinary command entry. */
export function assignmentMailDispatchError(command: string, draft: Draft, review?: Frame): string | undefined {
    if (command.replace(/\//g, " ").trim().replace(/\s+/g, " ").toLowerCase() !== "mail targets") return undefined;
    if (nonempty(draft, "spySheet") && enabled(draft, "useLeader"))
        return "Use nation names in the spy sheet before distributing.";
    if (!enabled(draft, "force")) return undefined;
    if (!review) return "Review recipients before sending assignments.";
    return defenderMailReviewError([review], draft);
}
