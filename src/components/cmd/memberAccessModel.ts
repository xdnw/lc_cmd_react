import type { WebTable } from "@/lib/apitypes";
import { placeholder } from "@/lib/placeholders";
import { exactMemberId } from "@/pages/server/roles/autoroleWorkflow";

export type AccessNation = { id: number; name: string; userId: string | null };
export type AccessMember = { id: string; name: string; effectiveName: string | null; roles: string[]; nationId: number | null; nationName: string | null; hasRole?: boolean };

const nationColumns = [placeholder("DBNation", "getnation_id"), placeholder("DBNation", "getnation"), placeholder("DBNation", "getusermention")];
const userColumns = [placeholder("UserWrapper", "getuserid"), placeholder("UserWrapper", "getusername"), placeholder("UserWrapper", "geteffectivename"),
    placeholder("UserWrapper", "getroles"), "{getnation.getnation_id}", placeholder("UserWrapper", "getnation")];

export const nationAccessQuery = (id: number) => ({ type: "DBNation", selection_str: `https://politicsandwar.com/nation/id=${id}`, columns: nationColumns });
export function roleSnowflake(value: string) {
    return /^(?:<@&([1-9]\d*)>|([1-9]\d*))$/.exec(value.trim())?.slice(1).find(Boolean) ?? "";
}
export const memberAccessQuery = (id: string, role?: string | readonly string[]) => ({
    type: "UserWrapper", selection_str: `<@${id}>`,
    columns: [...userColumns, ...(typeof role === "string" ? [role] : role ?? []).map(roleId => `{hasrole(role:<@&${roleId}>)}`)],
});

function singleRow(table: WebTable | null | undefined, columns: readonly string[]) {
    if (!table || table.errors?.length || table.cells?.length !== 2 ||
        !columns.every((col, i) => table.cells[0]?.[i] === col) ||
        table.cells[0].length !== columns.length || table.cells[1]?.length !== columns.length) {
        throw new Error("Could not verify the selected identity.");
    }
    return table.cells[1];
}
function positiveNation(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();

export function decodeAccessNation(table: WebTable | null | undefined, id: number): AccessNation {
    const [actual, name, mention] = singleRow(table, nationColumns);
    const userId = mention == null ? null : exactMemberId(mention);
    if (actual !== id || !text(name) || (mention != null && !userId)) throw new Error("Could not verify nation registration.");
    return { id, name, userId };
}

export function decodeAccessMember(table: WebTable | null | undefined, id: string, role?: string): AccessMember {
    const [actual, name, effectiveName, roles, nationId, nationName, hasRole] = singleRow(table, memberAccessQuery(id, role).columns);
    if (exactMemberId(actual) !== id || !text(name) || (effectiveName != null && !text(effectiveName)) ||
        !Array.isArray(roles) || !roles.every(text) ||
        (nationId != null && !positiveNation(nationId)) ||
        (nationId == null ? nationName != null : !text(nationName)) ||
        (role && typeof hasRole !== "boolean")) throw new Error("Could not verify Discord membership and registration.");
    return { id, name, effectiveName: effectiveName ?? null, roles, nationId: nationId ?? null, nationName: nationName ?? null, hasRole };
}

export function memberMatchesNation(member: AccessMember, nation?: AccessNation) {
    return !nation || (nation.userId === member.id && nation.id === member.nationId);
}

/** Exact guild member mention: no nation predicate, wildcard or mass toggle.
 * Older servers may reject an unregistered member; never widen or retry the selector. */
export function manualMaskValues(member: AccessMember, role: string, add: boolean) {
    if (!member.effectiveName || !member.id || !role || exactMemberId(member.id) !== member.id || roleSnowflake(role) !== role) return null;
    return { members: `<@${member.id}>`, role, value: String(add), toggleMaskFromOthers: "false" };
}

/** getroles returns names, not role IDs. Only a unique name in the complete
 * current guild directory can be displayed as an identity; duplicates stay text. */
export function accessRoleIdentities(names: readonly string[], directory: Record<string, string>, guild: string) {
    const idsByName = new Map<string, string[]>();
    for (const [id, name] of Object.entries(directory)) {
        if (id === guild || roleSnowflake(id) !== id) continue;
        const ids = idsByName.get(name) ?? [];
        ids.push(id);
        idsByName.set(name, ids);
    }
    return [...new Set(names)].map(name => {
        const ids = idsByName.get(name);
        return { name, id: ids?.length === 1 ? ids[0] : undefined };
    });
}

export function accessRoleOptions(directory: Record<string, string>, guild: string) {
    const entries = Object.entries(directory).filter(([id]) => id !== guild && roleSnowflake(id) === id);
    const counts = new Map<string, number>();
    for (const [, name] of entries) counts.set(name, (counts.get(name) ?? 0) + 1);
    return entries.sort((a, b) => a[1].localeCompare(b[1])).map(([value, name]) => ({
        value, label: counts.get(name)! > 1 ? `${name} · ${value}` : name,
    }));
}

/** One exact member projection for a bounded collection of role IDs. */
export function decodeMemberRoleStates(table: WebTable | null | undefined, id: string, roleIds: readonly string[]) {
    const row = singleRow(table, memberAccessQuery(id, roleIds).columns);
    if (exactMemberId(row[0]) !== id || !text(row[2])) throw new Error("Could not verify your membership in this server.");
    const flags = row.slice(userColumns.length);
    if (flags.some(value => typeof value !== "boolean")) throw new Error("Could not verify role membership.");
    return new Map(roleIds.map((role, i) => [role, flags[i] as boolean]));
}
