import type { WebSession, WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { getPwUrl } from "@/lib/pwutil";
import { placeholder, placeholderColumns } from "@/lib/placeholders";

const nationColumn = (attacker: boolean, field: "getnation" | "getalliance_id" | "getalliancename") =>
    placeholder("DBWar", "getnation", { attacker: String(attacker) }).slice(0, -1) + "." + field + "}";

export const ALLIANCE_WAR_COLUMNS = [
    ...placeholderColumns("DBWar", ["getwarid", "getattacker_id", "getdefender_id", "getattacker_aa",
        "getdefender_aa", "getstatus", "getwartype", "getdate"]),
    nationColumn(true, "getnation"), nationColumn(false, "getnation"),
    nationColumn(true, "getalliance_id"), nationColumn(false, "getalliance_id"),
    nationColumn(true, "getalliancename"), nationColumn(false, "getalliancename"),
];

const CURRENT_STATUSES = ["ACTIVE", "DEFENDER_OFFERED_PEACE", "ATTACKER_OFFERED_PEACE"] as const;
type WarStatus = typeof COMMANDS.options.WarStatus.options[number];
export type WarPeriod = { from: string; to: string };

function utcDay(value: string): number | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const time = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

export function warPeriodBounds(period: WarPeriod): { startTime: string; endTime: string } | null {
    const from = utcDay(period.from), to = utcDay(period.to);
    if (from === null || to === null || from > to) return null;
    return { startTime: String(from), endTime: String(to + 86_400_000 - 1) };
}

/** Normalize recognized war links before passing an exact ID to the server. */
export function parseWarId(input: string): number | null {
    const value = input.trim();
    let digits = /^\d+$/.test(value) ? value : /^war=(\d+)$/.exec(value)?.[1];
    if (!digits) {
        try {
            const url = new URL(value);
            const gameHost = new URL(getPwUrl("")).hostname;
            const knownHost = url.hostname === gameHost || (gameHost === "politicsandwar.com" && url.hostname === "www.politicsandwar.com");
            if (!["https:", "http:"].includes(url.protocol) || !knownHost || url.username || url.password || url.port || url.search || url.hash) return null;
            digits = /^\/(?:nation\/war\/timeline\/war=|war\/id=)(\d+)\/?$/.exec(url.pathname)?.[1];
        } catch { return null; }
    }
    const id = Number(digits);
    return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

export function exactWarArgs(id: number) {
    if (parseWarId(String(id)) !== id) throw new Error("Invalid war ID.");
    return { type: "DBWar", selection_str: String(id), columns: ALLIANCE_WAR_COLUMNS };
}
export type WarDirection = "Offensive" | "Defensive" | "Internal";

export function allianceWarArgs(allianceId: number, nationIds?: readonly number[], period?: WarPeriod) {
    if (!Number.isSafeInteger(allianceId) || allianceId <= 0) throw new Error("Choose an alliance.");
    if (nationIds && (!nationIds.length || nationIds.some(id => !Number.isSafeInteger(id) || id <= 0))) throw new Error("Choose at least one nation.");
    const bounds = period && warPeriodBounds(period);
    if (period && !bounds) throw new Error("Choose a valid declaration date range.");
    return {
        coalition1: nationIds ? [...new Set(nationIds)].sort((a, b) => a - b).map(id => `nation:${id}`).join(",") : "AA:" + String(allianceId).padStart(2, "0"),
        columns: ALLIANCE_WAR_COLUMNS,
        includeInactiveWars: period ? "true" : "false",
        ...(bounds ? bounds : { allowedWarStatuses: CURRENT_STATUSES.join(",") }),
        onlyOffensiveWars: "false",
        onlyDefensiveWars: "false",
    };
}

export type WarParticipant = {
    id: number;
    name: string;
    warAllianceId: number;
    currentAllianceId: number | null;
    currentAllianceName: string | null;
    warAllianceName: string;
};

export type AllianceWar = {
    id: number;
    side: WarParticipant;
    opponent: WarParticipant;
    direction: WarDirection;
    status: WarStatus;
    type: string | null;
    started: number | null;
};

function integer(value: unknown, min: number): number | null {
    if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return null;
    const result = Number(value);
    return Number.isSafeInteger(result) && result >= min ? result : null;
}

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function enumName(value: unknown, options: readonly string[]): string | null {
    const ordinal = integer(value, 0);
    if (ordinal !== null) return options[ordinal] ?? null;
    const label = text(value).toUpperCase().replace(/ /g, "_");
    return options.includes(label) ? label : null;
}

const WAR_TYPE_LABELS: Record<string, string> = { RAID: "Raid", ORD: "Ordinary", ATT: "Attrition", NUCLEAR: "Nuclear" };

function participant(id: number, warAllianceId: number, name: unknown, currentId: unknown, currentName: unknown): WarParticipant {
    const currentAllianceId = integer(currentId, 0);
    // A nation's current alliance can differ from its alliance in the war.
    const warAllianceName = warAllianceId === 0 ? "No alliance" :
        (currentAllianceId === warAllianceId ? text(currentName) : "") || "Alliance #" + warAllianceId;
    return { id, name: text(name) || "Nation #" + id, warAllianceId, currentAllianceId,
        currentAllianceName: currentAllianceId === null ? null : currentAllianceId === 0 ? "No alliance" : text(currentName) || "Alliance #" + currentAllianceId,
        warAllianceName };
}

export type WarRecord = Omit<AllianceWar, "side" | "opponent" | "direction"> & {
    attacker: WarParticipant;
    defender: WarParticipant;
};

function decodeWarRecords(table: WebTable): { records: WarRecord[]; omitted: number } {
    if (!Array.isArray(table.cells) || !Array.isArray(table.cells[0]) || (table.cells[0].length !== ALLIANCE_WAR_COLUMNS.length || table.cells[0].some((cell, index) => cell !== ALLIANCE_WAR_COLUMNS[index])))
        throw new Error("War data is unavailable.");
    const records: WarRecord[] = [];
    const seen = new Set<number>();
    let omitted = 0;
    for (const row of table.cells.slice(1)) {
        const [id, attacker, defender, attackerAA, defenderAA] = [0, 1, 2, 3, 4].map(i => integer(row?.[i], i >= 3 ? 0 : 1));
        const status = enumName(row?.[5], COMMANDS.options.WarStatus.options);
        if (id === null || attacker === null || defender === null || attacker === defender ||
            attackerAA === null || defenderAA === null || status === null || seen.has(id)) {
            omitted++;
            continue;
        }
        seen.add(id);
        const warType = enumName(row[6], COMMANDS.options.WarType.options);
        const date = integer(row[7], 1);
        records.push({
            id, attacker: participant(attacker, attackerAA, row[8], row[10], row[12]),
            defender: participant(defender, defenderAA, row[9], row[11], row[13]),
            status: status as WarStatus, type: warType ? WAR_TYPE_LABELS[warType] ?? warType : null,
            started: date !== null && Number.isFinite(new Date(date).getTime()) ? date : null,
        });
    }
    return { records, omitted };
}

export function readExactWar(table: WebTable, id: number): WarRecord | null {
    const { records, omitted } = decodeWarRecords(table);
    if ((!records.length && table.errors?.length) || omitted || records.length > 1 || (records.length && records[0].id !== id))
        throw new Error("Could not resolve this war.");
    return records[0] ?? null;
}

export function orientWar(record: WarRecord, matches: (participant: WarParticipant) => boolean): AllianceWar | null {
    const { attacker, defender, ...war } = record;
    const att = matches(attacker), def = matches(defender);
    if (!att && !def) return null;
    return { ...war, side: att ? attacker : defender, opponent: att ? defender : attacker,
        direction: att ? def ? "Internal" : "Offensive" : "Defensive" };
}

/** Prefer explicit member, then selected population, then known affiliation.
 * Current affiliation can orient an individual inspection, never rewrite the
 * original war alliance or the scope of a historical comparison.
 */
export function orientExactWar(record: WarRecord, context: {
    allianceId?: number; selected?: ReadonlySet<number>; member?: number; ownNation?: number; guildAlliances?: readonly number[];
}): AllianceWar | null {
    const { allianceId, selected, member, ownNation, guildAlliances = [] } = context;
    if (member) return orientWar(record, participant => participant.id === member);
    const selectedWar = selected && orientWar(record, participant => selected.has(participant.id));
    if (selectedWar) return selectedWar;
    if (allianceId) return orientWar(record, participant => participant.warAllianceId === allianceId)
        || orientWar(record, participant => participant.currentAllianceId === allianceId);
    return (ownNation ? orientWar(record, participant => participant.id === ownNation) : null)
        || orientWar(record, participant => guildAlliances.includes(participant.warAllianceId))
        || orientWar(record, participant => participant.currentAllianceId !== null && guildAlliances.includes(participant.currentAllianceId));
}

export function isCurrentWar(war: Pick<AllianceWar, "status">): boolean {
    return (CURRENT_STATUSES as readonly string[]).includes(war.status);
}

/** Recorded alliance affiliation or exact selected nation IDs. */
export function adaptAllianceWars(table: WebTable, allianceId: number, nationIds?: readonly number[], period?: WarPeriod): { wars: AllianceWar[]; omitted: number; partial: boolean } {
    const decoded = decodeWarRecords(table);
    const selected = nationIds ? new Set(nationIds) : null;
    const wars: AllianceWar[] = [];
    let omitted = decoded.omitted;
    for (const record of decoded.records) {
        const war = orientWar(record, participant => selected ? selected.has(participant.id) : participant.warAllianceId === allianceId);
        if (!war || (!period && !isCurrentWar(war))) { omitted++; continue; }
        wars.push(war);
    }
    return { wars, omitted, partial: omitted > 0 || !!table.errors?.length };
}

export function warStatusLabel(war: AllianceWar): string {
    if (war.status === "ACTIVE") return "Active";
    if (war.status === "ATTACKER_OFFERED_PEACE" || war.status === "DEFENDER_OFFERED_PEACE") {
        if (war.direction === "Internal") return war.status === "ATTACKER_OFFERED_PEACE" ? "Attacker offered peace" : "Defender offered peace";
        const sideOffered = (war.status === "ATTACKER_OFFERED_PEACE") === (war.direction === "Offensive");
        return sideOffered ? "Nation offered peace" : "Opponent offered peace";
    }
    if (war.status === "ATTACKER_VICTORY" || war.status === "DEFENDER_VICTORY") {
        if (war.direction === "Internal") return war.status === "ATTACKER_VICTORY" ? "Attacker victory" : "Defender victory";
        return (war.status === "ATTACKER_VICTORY") === (war.direction === "Offensive") ? "Nation won" : "Opponent won";
    }
    return war.status.charAt(0) + war.status.slice(1).toLowerCase().replace(/_/g, " ");
}

/**
 * Only offer guild-contextual recommendations for a war involving a registered
 * side whose participants are still on opposite sides of that registration.
 * This is a context check, not MILCOM authorization or a treaty/enemy test.
 * The explicit-target command never derives a target from guild allies.
 */
export function counterTarget(war: AllianceWar, allianceId: number, session: WebSession | null, selected?: ReadonlySet<number>): number | null {
    const guildAlliances = session?.guild_alliances ?? [];
    if (!isCurrentWar(war) || !session?.guild || !guildAlliances.includes(allianceId) || war.direction === "Internal" ||
        (selected ? !selected.has(war.side.id) || selected.has(war.opponent.id) || war.side.currentAllianceId !== allianceId
            : war.side.warAllianceId !== allianceId || guildAlliances.includes(war.opponent.warAllianceId)) ||
        war.side.currentAllianceId === null || !guildAlliances.includes(war.side.currentAllianceId) ||
        war.opponent.currentAllianceId === null || guildAlliances.includes(war.opponent.currentAllianceId)) return null;
    return war.opponent.id;
}
