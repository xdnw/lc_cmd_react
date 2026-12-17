import type { CommandActionResult } from "@/components/cmd/useCommandExecution";

export type BeigeReminder = { id: number; url: string; name: string; details: string };

// The list is a String from WarCommands.beigeReminders, not a typed API.
// Accept the complete DBNation.toMarkdown report shape, including the caller
// header; do not treat incidental links, refusals or partial output as rows.
const header = /^<(https:\/\/(?:test\.)?politicsandwar\.com\/nation\/id=(\d+))> \| +(.+?) \| +(.*)$/;
const stats = /^```[^\r\n]*```$/;
function returnedBody(result: CommandActionResult | undefined): string | undefined {
    if (!result || result.interruption || !["success", "output"].includes(result.status)) return undefined;
    const bodies = [...new Set(result.messages.flatMap(message => typeof message.content === "string" &&
        message.content !== "Please wait..." ? [message.content.trim()] : []))];
    return bodies.length === 1 ? bodies[0] : undefined;
}

export function confirmedBeigeRemoval(result: CommandActionResult | undefined, target: BeigeReminder): boolean {
    return returnedBody(result) === `Removed reminder for <${target.url}>`;
}

export function listedBeigeReminders(result: CommandActionResult | undefined, ownId: number): BeigeReminder[] | undefined {
    const body = returnedBody(result);
    if (body === undefined) return undefined;
    if (body === "You have no beige reminders set.") return [];
    const lines = body.split(/\r?\n/);
    const first = /^\*\*.*?\*\*(<https:\/\/.*)$/.exec(lines[0]);
    const self = first && header.exec(first[1]);
    if (!self || Number(self[2]) !== ownId || !stats.test(lines[1] ?? "") || lines[2] !== "**Reminders**" ||
        lines.length < 5 || (lines.length - 3) % 2 !== 0) return undefined;
    const rows: BeigeReminder[] = [];
    const ids = new Set<number>();
    for (let i = 3; i < lines.length; i += 2) {
        const match = header.exec(lines[i]);
        if (!match || !stats.test(lines[i + 1])) return undefined;
        const id = Number(match[2]);
        const name = match[3].trim();
        if (!Number.isSafeInteger(id) || id <= 0 || id === ownId || ids.has(id) || !name) return undefined;
        ids.add(id);
        rows.push({ id, url: match[1], name, details: match[4].trim() });
    }
    return rows;
}
