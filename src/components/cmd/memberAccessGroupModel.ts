import type { WebTable } from "@/lib/apitypes";
import { exactMemberId } from "@/pages/server/roles/autoroleWorkflow";
import { decodeAccessMember, decodeAccessNation, manualMaskValues, memberAccessQuery,
    memberMatchesNation, nationAccessQuery, roleSnowflake, type AccessMember } from "./memberAccessModel";

export type CheckedAccessNation = { id: number; name: string };
export type GroupNationMapping = CheckedAccessNation & { userId: string | null; issue?: string };
export type GroupAccessRow = GroupNationMapping & { member?: AccessMember };

function uniqueChecked(checked: readonly CheckedAccessNation[]) {
    const ids = new Set<number>();
    for (const { id } of checked) {
        if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) throw new Error("Invalid checked nation selection.");
        ids.add(id);
    }
    return ids;
}

export function groupNationAccessQuery(checked: readonly CheckedAccessNation[]) {
    uniqueChecked(checked);
    return {
        ...nationAccessQuery(0),
        selection_str: checked.map(({ id }) => nationAccessQuery(id).selection_str).join(","),
    };
}

function mappedIds(mappings: readonly GroupNationMapping[]) {
    return mappings.flatMap(mapping => mapping.userId && !mapping.issue ? [mapping.userId] : []);
}

export function groupMemberAccessQuery(mappings: readonly GroupNationMapping[], role?: string) {
    const ids = mappedIds(mappings);
    const roleId = role || undefined;
    if (ids.some(id => exactMemberId(id) !== id) || new Set(ids).size !== ids.length ||
        (roleId && roleSnowflake(roleId) !== roleId)) throw new Error("Invalid Discord member or role selection.");
    return {
        ...memberAccessQuery("", roleId),
        selection_str: ids.map(id => memberAccessQuery(id).selection_str).join(","),
    };
}

type ProjectedRow = { cells?: unknown[]; issue?: string };

/** WebTable errors have zero-based data-row indices, excluding the header.
 * Global errors or unexpected identities invalidate the projection. Individual
 * missing/bad/duplicate requested rows remain visible for review. */
function indexProjection<K>(
    table: WebTable | null | undefined, columns: readonly string[], expected: ReadonlySet<K>,
    key: (value: unknown) => K | undefined,
) {
    if (!table || !Array.isArray(table.cells) || !Array.isArray(table.cells[0]) ||
        table.cells[0].length !== columns.length || columns.some((col, i) => table.cells[0][i] !== col)) {
        throw new Error("Could not verify all checked identities.");
    }
    const badRows = new Set<number>();
    for (const error of table.errors ?? []) {
        if (!Number.isSafeInteger(error.row) || error.row! < 0 || error.row! >= table.cells.length - 1) {
            throw new Error("Could not verify all checked identities.");
        }
        badRows.add(error.row!);
    }
    const indexed = new Map<K, ProjectedRow>();
    for (let i = 1; i < table.cells.length; i++) {
        const cells = table.cells[i];
        const id = Array.isArray(cells) ? key(cells[0]) : undefined;
        if (id === undefined || !expected.has(id)) {
            throw new Error("The lookup returned an unexpected identity. Refresh the selection.");
        }
        if (indexed.has(id)) {
            indexed.set(id, { issue: "Ambiguous lookup" });
        } else if (badRows.has(i - 1) || cells.length !== columns.length) {
            indexed.set(id, { issue: "Lookup unavailable" });
        } else {
            indexed.set(id, { cells });
        }
    }
    return indexed;
}

export function decodeGroupNations(table: WebTable | null | undefined, checked: readonly CheckedAccessNation[]): GroupNationMapping[] {
    const expected = uniqueChecked(checked);
    if (!expected.size) return [];
    const columns = groupNationAccessQuery(checked).columns;
    const indexed = indexProjection(table, columns, expected, value =>
        typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined);
    const mappings: GroupNationMapping[] = checked.map(nation => {
        const row = indexed.get(nation.id);
        if (!row?.cells) return { ...nation, userId: null, issue: row?.issue ?? "Nation not found" };
        try {
            const mention = row.cells[2];
            if (mention != null && (typeof mention !== "string" || !/^<@!?[1-9]\d*>$/.test(mention))) {
                throw new Error("Invalid registered Discord mention.");
            }
            const mapping = decodeAccessNation({ cells: [columns, row.cells] }, nation.id);
            return mapping.userId ? mapping : { ...mapping, issue: "Not registered" };
        } catch {
            return { ...nation, userId: null, issue: "Registration unavailable" };
        }
    });
    const counts = new Map<string, number>();
    for (const mapping of mappings) {
        if (mapping.userId) counts.set(mapping.userId, (counts.get(mapping.userId) ?? 0) + 1);
    }
    return mappings.map(mapping => mapping.userId && counts.get(mapping.userId)! > 1 ?
        { ...mapping, issue: "Shared Discord registration" } : mapping);
}

export function decodeGroupMembers(
    table: WebTable | null | undefined, mappings: readonly GroupNationMapping[], role?: string,
): GroupAccessRow[] {
    const ids = mappedIds(mappings);
    if (!ids.length) return [...mappings];
    const { columns } = groupMemberAccessQuery(mappings, role);
    const indexed = indexProjection(table, columns, new Set(ids), value =>
        (typeof value === "string" || typeof value === "bigint" || typeof value === "number") ?
            exactMemberId(value) || undefined : undefined);
    return mappings.map(mapping => {
        if (mapping.issue || !mapping.userId) return mapping;
        const row = indexed.get(mapping.userId);
        if (!row?.cells) return { ...mapping, issue: row?.issue ?? "Discord user not found" };
        try {
            const member = decodeAccessMember({ cells: [columns, row.cells] }, mapping.userId, role || undefined);
            if (!memberMatchesNation(member, mapping)) return { ...mapping, member, issue: "Registration does not match" };
            if (!member.effectiveName) return { ...mapping, member, issue: "Not in this server" };
            return { ...mapping, member };
        } catch {
            return { ...mapping, issue: "Member lookup unavailable" };
        }
    });
}

/** Accept exactly the explicitly reviewed subset, never silently filter failures.
 * The backend skips members already in the requested state. */
export function groupMaskValues(rows: readonly GroupAccessRow[], role: string, add: boolean) {
    if (!rows.length || !role || roleSnowflake(role) !== role) return null;
    const seenNations = new Set<number>();
    const seenMembers = new Set<string>();
    const members: string[] = [];
    for (const row of rows) {
        if (row.issue || !row.member || !row.userId || !memberMatchesNation(row.member, row) ||
            typeof row.member.hasRole !== "boolean" || seenMembers.has(row.userId) || seenNations.has(row.id)) return null;
        const values = manualMaskValues(row.member, role, add);
        if (!values) return null;
        seenMembers.add(row.userId);
        seenNations.add(row.id);
        members.push(values.members);
    }
    return { members: members.join("|"), role, value: String(add), toggleMaskFromOthers: "false" };
}

/** Compare the same reviewed subset against fresh projections; names/ordering
 * are not identity. The caller fences the server/account scope separately. */
export function groupReviewKey(
    checked: readonly CheckedAccessNation[], rows: readonly GroupAccessRow[], role: string, add: boolean,
) {
    return JSON.stringify([
        [...uniqueChecked(checked)].sort((a, b) => a - b), role, add,
        [...rows].sort((a, b) => a.id - b.id).map(row => [
            row.id, row.userId, row.issue ?? null,
            row.member?.id ?? null, row.member?.nationId ?? null,
            Boolean(row.member?.effectiveName), row.member?.hasRole ?? null,
        ]),
    ]);
}

