import type { WebSession } from "@/lib/apitypes";

export type BankAccountChoice = { id: string; label: string };
// WebBankAccess: ECON=0, SELF=1. A guild snowflake is not a DBAlliance.
export function econAllianceAccounts(access: Record<string, number> | undefined, session: Pick<WebSession, "guild_alliances" | "guild_alliances_names"> | null): BankAccountChoice[] {
    if (!access || !session?.guild_alliances) return [];
    return session.guild_alliances.flatMap((id, index) => Number.isSafeInteger(id) && id > 0 && access[String(id)] === 0
        ? [{ id: String(id), label: session.guild_alliances_names?.[index] || `Alliance #${id}` }] : []);
}

export type BankRemedy =
    | { kind: "setting"; key: string; label: string }
    | { kind: "offshore" }
    | { kind: "roles" }
    | { kind: "unlock"; target: string }
    | { kind: "convert"; nation: string }
    | { kind: "limit"; nation: string };

const nationUrl = /https:\/\/politicsandwar\.com\/nation\/id=(\d+)(?!\d)/i;
const targetId = /^[1-9]\d{0,9}$/;
// Locutus emits some setting keys without code ticks; preserve their underscores
// through the common Discord markup renderer.
export const bankMessageMarkup = (message: string) => message.replace(/^([A-Z]+(?:_[A-Z]+)+)(?=\s)/gm, "`$1`");

const setting = (key: string, label: string): BankRemedy => ({ kind: "setting", key, label });

// The source emits these two messages together. Keep the exact matched text
// so a structured result can present the blocker without losing server detail.
export function lockedNationAccount(lines: readonly string[]) {
    const reason = lines.find(line => line === "Transfers are temporarily disabled for this account due to an error.");
    if (!reason) return;
    for (const instruction of lines) {
        const match = /^Have a server admin use `\/bank unlocktransfers nationorallianceorguild: (\d+)` in Guild:.*\(id=(\d+)\)$/i.exec(instruction);
        if (match && targetId.test(match[1])) return { target: `nation:${match[1]}`, messages: [reason, instruction] };
    }
}

// Match the source-defined blocker, not arbitrary words in a bank note,
// Discord mention, or receiver. Use the explicitly named account.
export function bankRemedies(messages: readonly string[], guild?: string): BankRemedy[] {
    const lines = messages.flatMap(message => message.split("\n").map(line => line.trim().replace(/^\*\*Response:\*\*\s*/, "")));
    const remedies: BankRemedy[] = [];
    if (lines.some(line => /^No offshore is (?:setup|set)\./i.test(line))) remedies.push({ kind: "offshore" });
    if (lines.some(line => /^You must have the (?:member|withdraw) role to withdraw resources: /.test(line) || /^You need the econ role to withdraw to other nations/.test(line) || /^You are not authorized to withdraw resources\. Do you have the econ role for the alliance\?/.test(line))) remedies.push({ kind: "roles" });
    if (lines.some(line => /^MEMBER_CAN_WITHDRAW is disabled\./.test(line))) remedies.push(setting("MEMBER_CAN_WITHDRAW", "Member withdrawals"));
    if (lines.some(line => /^You cannot withdraw during wartime\. `MEMBER_CAN_WITHDRAW_WARTIME` is false/.test(line))) remedies.push(setting("MEMBER_CAN_WITHDRAW_WARTIME", "Wartime withdrawals"));
    if (lines.some(line => /^ROUTE_ALLIANCE_BANK is enabled, but this server is not registered to an alliance\./.test(line))) remedies.push(setting("ROUTE_ALLIANCE_BANK", "Bank routing"));
    if (lines.some(line => /^Members do not have permission to convert resources to cash\./.test(line))) remedies.push(setting("RESOURCE_CONVERSION", "Resource conversion"));
    if (lines.some(line => /^ALLOW_NEGATIVE_RESOURCES is disabled \(see /.test(line))) {
        remedies.push(setting("ALLOW_NEGATIVE_RESOURCES", "Negative resource balances"));
        const missing = lines.find(line => /^\[.+\]\(<?https:\/\/politicsandwar\.com\/nation\/id=\d+>?\) is missing `.+`\. \(see /.test(line));
        const id = missing?.match(nationUrl)?.[1];
        if (id && targetId.test(id)) remedies.push({ kind: "convert", nation: id });
    }
    const nationLock = lockedNationAccount(lines);
    // Source unlockTransfers removes the nation from the current configured
    // offshore's disabledNations even from the associated alliance server.
    if (nationLock) remedies.push({ kind: "unlock", target: nationLock.target });
    const guildLock = lines.map(line => /^There was an error transferring funds \(failed to fetch bank stockpile\)\. Please have an admin use `\/offshore unlocktransfers nationorallianceorguild: (\d+)` in the offshore server \(Guild:.*\(id=(\d+)\)\)$/i.exec(line)).find(Boolean);
    // Non-nation unlock in the wrong server removes frozen escrow instead.
    if (guildLock && guildLock[2] === guild) remedies.push({ kind: "unlock", target: `guild:${guildLock[1]}` });
    const limit = lines.find(line => /^You \(.+\) have hit your transfer limit: /.test(line));
    const banker = limit?.match(nationUrl)?.[1];
    if (banker && targetId.test(banker)) remedies.push({ kind: "limit", nation: banker });
    if (limit) remedies.push(setting("BANKER_WITHDRAW_LIMIT", "Banker transfer limit"), setting("BANKER_WITHDRAW_LIMIT_INTERVAL", "Limit interval"));
    return remedies.filter((remedy, index) => remedies.findIndex(other => JSON.stringify(other) === JSON.stringify(remedy)) === index);
}
