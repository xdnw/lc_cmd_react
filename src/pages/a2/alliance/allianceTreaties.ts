import type { WebCurrentTreaties, WebTable, WebSession } from "@/lib/apitypes";
import { placeholderColumns } from "@/lib/placeholders";

export const TREATY_IDENTITY_COLUMNS = placeholderColumns("DBAlliance", ["getid", "getname", "getacronym", "getflag"]);

export type TreatyPartner = { id: number; name: string; acronym?: string; flag?: string };
export type ActiveTreaty = {
    fromId: number; toId: number; type: string; turns: number;
};
export type PartnerRelation = { partnerId: number; treaties: ActiveTreaty[] };

const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function readAllianceTreaties(data: WebCurrentTreaties | null | undefined, allianceId: number) {
    if (!Array.isArray(data?.current_treaties)) throw new Error("Unexpected treaty response");
    const byPartner = new Map<number, ActiveTreaty[]>();
    let omitted = 0;
    for (const row of data.current_treaties) {
        if (!row || (row.from_alliance_id !== allianceId && row.to_alliance_id !== allianceId)) continue;
        const { from_alliance_id: fromId, to_alliance_id: toId, treaty_type: type, turns_remaining: turns } = row;
        if (!validId(fromId) || !validId(toId) || fromId === toId || typeof type !== "string" || !type.trim() ||
            !Number.isSafeInteger(turns) || turns < -1) {
            omitted++;
            continue;
        }
        const partnerId = fromId === allianceId ? toId : fromId;
        let matches = byPartner.get(partnerId);
        if (!matches) byPartner.set(partnerId, matches = []);
        if (!matches.some(existing => existing.fromId === fromId && existing.toId === toId && existing.type === type && existing.turns === turns)) {
            matches.push({ fromId, toId, type, turns });
        }
    }
    const partners: PartnerRelation[] = [...byPartner.entries()].sort(([a], [b]) => a - b)
        .map(([partnerId, treaties]) => ({ partnerId, treaties }));
    return { partners, omitted };
}

export function treatyIdentityArgs(partners: readonly PartnerRelation[]) {
    return {
        type: "DBAlliance",
        selection_str: partners.map(({ partnerId }) => `AA:${partnerId}`).join(","),
        columns: TREATY_IDENTITY_COLUMNS,
    };
}

export function readTreatyPartners(data: WebTable | null | undefined, ids: ReadonlySet<number>) {
    const header = data?.cells?.[0];
    if (!Array.isArray(header) || header.length !== TREATY_IDENTITY_COLUMNS.length ||
        !TREATY_IDENTITY_COLUMNS.every((column, i) => header[i] === column)) throw new Error("Unexpected alliance table");
    const partners = new Map<number, TreatyPartner>();
    for (const row of data!.cells.slice(1)) {
        if (!Array.isArray(row)) continue;
        const [id, name, acronym, flag] = row;
        if (!validId(id) || !ids.has(id) || typeof name !== "string" || !name.trim()) continue;
        partners.set(id, { id, name, acronym: typeof acronym === "string" && acronym.trim() ? acronym : undefined,
            flag: typeof flag === "string" && /^https?:\/\//i.test(flag) ? flag : undefined });
    }
    return partners;
}

export function treatyDuration(turns: number) {
    if (turns === -1) return "Permanent";
    const days = Math.floor(turns / 12), hours = (turns % 12) * 2;
    if (days && hours) return `${days}d ${hours}h`;
    if (days) return `${days}d`;
    return `${hours}h`;
}

export function treatyActors(session: WebSession | null): TreatyPartner[] {
    if (!session?.guild || !session.user_valid) return [];
    const actors = new Map<number, TreatyPartner>();
    session.guild_alliances?.forEach((id, index) => {
        if (!validId(id) || actors.has(id)) return;
        actors.set(id, { id, name: session.guild_alliances_names?.[index] ||
            (session.alliance === id ? session.alliance_name : undefined) || `Alliance #${id}` });
    });
    return [...actors.values()];
}

export function treatyActor(actors: readonly TreatyPartner[], inspectedId: number, accountAllianceId?: number, selectedId?: number) {
    return actors.find(actor => actor.id === selectedId) ??
        actors.find(actor => actor.id === inspectedId) ??
        actors.find(actor => actor.id === accountAllianceId) ??
        (actors.length === 1 ? actors[0] : null);
}

export function cancelCounterparty(actorId: number, allianceId: number, partnerId: number): number | null {
    return actorId === allianceId ? partnerId : actorId === partnerId ? allianceId : null;
}


/** Deliberate list read. This command cannot distinguish a live empty list from cache fallback. */
export const pendingTreatyArgs = (actorId: number) => ({ alliances: `AA:${actorId}`, treatyFilter: "#ispending" });

export type PendingTreaty = { from: TreatyPartner; to: TreatyPartner; type: string; expires?: string };

// FACommands.treaties emits these exact linked, direction-bearing lines in an embed.
// Never infer an offer from active treaties, names, graph pixels or unexpected output.
const pendingLine = /^\[PENDING\] \[([^\]\r\n]+)\]\(<https:\/\/(?:www\.|test\.)?politicsandwar\.com\/alliance\/id=(\d+)>\) \| ([A-Za-z][A-Za-z0-9_ ]*) -> \[([^\]\r\n]+)\]\(<https:\/\/(?:www\.|test\.)?politicsandwar\.com\/alliance\/id=(\d+)>\)(?: \(([^()\r\n]+)\))?$/;

export function readPendingTreatyResult(result: import("@/components/cmd/useCommandExecution").CommandActionResult, actorId: number):
    { kind: "offers"; offers: PendingTreaty[] } | { kind: "inconclusive" } | { kind: "output" } {
    if (result.status !== "output" && result.status !== "success" || result.interruption) return { kind: "output" };
    if (result.messages.length === 1 && result.messages[0].content === "No treaties") return { kind: "inconclusive" };
    const embeds = result.messages.flatMap(message => Array.isArray(message.embeds) ? message.embeds : []);
    if (embeds.length !== 1) return { kind: "output" };
    const { title, description } = embeds[0] ?? {};
    if (typeof title !== "string" || typeof description !== "string") return { kind: "output" };
    const count = /^(\d+) treaties$/.exec(title);
    const lines = description.trim().split(/\r?\n/);
    if (!count || Number(count[1]) !== lines.length) return { kind: "output" };
    const offers: PendingTreaty[] = [];
    for (const line of lines) {
        const match = pendingLine.exec(line);
        if (!match) return { kind: "output" };
        const [, fromName, fromRaw, type, toName, toRaw, expires] = match;
        const fromId = Number(fromRaw), toId = Number(toRaw);
        if (!validId(fromId) || !validId(toId) || fromId === toId || (fromId !== actorId && toId !== actorId)) return { kind: "output" };
        offers.push({ from: { id: fromId, name: fromName }, to: { id: toId, name: toName }, type, expires });
    }
    return { kind: "offers", offers };
}
