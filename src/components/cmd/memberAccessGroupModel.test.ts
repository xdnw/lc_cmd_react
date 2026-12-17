import { describe, expect, it } from "vitest";
import type { WebTable } from "@/lib/apitypes";
import { decodeGroupMembers, decodeGroupNations, groupMaskValues,
    groupMemberAccessQuery, groupNationAccessQuery, groupReviewKey } from "./memberAccessGroupModel";

const a = { id: 92001, name: "Alder Reach" };
const b = { id: 92002, name: "Birch Vale" };
const c = { id: 92003, name: "Cedar" };
const userA = "900000000000000201";
const userB = "900000000000000202";
const role = "900000000000000401";
const checked = [a, b, c];
const natRow = (nation: typeof a, user: string | null) => [nation.id, nation.name, user ? "<@" + user + ">" : null];
const nationTable = (rows: unknown[][]): WebTable => ({ cells: [groupNationAccessQuery(checked).columns, ...rows] });
const forward = () => decodeGroupNations(nationTable([natRow(b, userB), natRow(a, userA), natRow(c, null)]), checked);
const memberRow = (nation: typeof a, id: string, name: string | null, hasRole: boolean) => [
    id, name ?? "Discord name", name, hasRole ? ["Access"] : [], nation.id, nation.name, hasRole,
];
const memberTable = (rows: unknown[][]): WebTable => ({ cells: [groupMemberAccessQuery(forward(), role).columns, ...rows] });
const reverse = () => decodeGroupMembers(memberTable([
    memberRow(b, userB, "Kai", true), memberRow(a, userA, "Mira", false),
]), forward(), role);

describe("exact checked group access", () => {
    it("batches nation URLs and guild mentions, then joins by identity not row order", () => {
        expect(groupNationAccessQuery(checked).selection_str).toBe(
            "https://politicsandwar.com/nation/id=92001,https://politicsandwar.com/nation/id=92002,https://politicsandwar.com/nation/id=92003");
        const mapped = forward();
        expect(mapped).toEqual([
            { ...a, userId: userA }, { ...b, userId: userB }, { ...c, userId: null, issue: "Not registered" },
        ]);
        expect(groupMemberAccessQuery(mapped).selection_str).toBe("<@" + userA + ">,<@" + userB + ">");
        const roleColumns = groupMemberAccessQuery(mapped, role).columns;
        expect(roleColumns[roleColumns.length - 1]).toBe("{hasrole(role:<@&" + role + ">)}");
        const rows = reverse();
        expect(rows.map(row => [row.id, row.member?.effectiveName, row.member?.hasRole, row.issue])).toEqual([
            [a.id, "Mira", false, undefined], [b.id, "Kai", true, undefined], [c.id, undefined, undefined, "Not registered"],
        ]);
    });

    it("never silently removes invalid recipients; emits one explicit reviewed command including a no-op", () => {
        const rows = reverse();
        expect(groupMaskValues(rows, role, true)).toBeNull();
        expect(groupMaskValues(rows.slice(0, 2), role, true)).toEqual({
            members: "<@" + userA + ">|<@" + userB + ">", role, value: "true", toggleMaskFromOthers: "false",
        });
        expect(groupMaskValues(rows.slice(0, 2), role, false)?.value).toBe("false");
        expect(groupMaskValues([rows[0], rows[0]], role, false)).toBeNull();
        expect(groupMaskValues([rows[0]], "*", true)).toBeNull();
        expect(groupMaskValues([], role, true)).toBeNull();
    });

    it("keeps unavailable, ambiguous, duplicate and non-reciprocal mappings explicit", () => {
        const shared = decodeGroupNations(nationTable([natRow(a, userA), natRow(b, userA)]), checked);
        expect(shared.map(row => row.issue)).toEqual(["Shared Discord registration", "Shared Discord registration", "Nation not found"]);
        expect(groupMemberAccessQuery(shared).selection_str).toBe("");
        expect(decodeGroupMembers(undefined, shared)).toEqual(shared);
        const duplicate = decodeGroupNations(nationTable([natRow(a, userA), natRow(a, userB), natRow(c, null)]), checked);
        expect(duplicate.map(row => row.issue)).toEqual(["Ambiguous lookup", "Nation not found", "Not registered"]);
        const missing = decodeGroupMembers(memberTable([memberRow(b, userB, null, true)]), forward(), role);
        expect(missing.map(row => row.issue)).toEqual(["Discord user not found", "Not in this server", "Not registered"]);
        const mismatch = decodeGroupMembers(memberTable([memberRow(b, userA, "Mira", false), memberRow(b, userB, "Kai", true)]), forward(), role);
        expect(mismatch[0].issue).toBe("Registration does not match");
        expect(groupMaskValues(mismatch.slice(0, 2), role, true)).toBeNull();
        const ambiguous = decodeGroupMembers(memberTable([memberRow(a, userA, "Mira", false), memberRow(a, userA, "Mira", false), memberRow(b, userB, "Kai", true)]), forward(), role);
        expect(ambiguous[0].issue).toBe("Ambiguous lookup");
    });

    it("fails closed on unexpected identities, precision loss, malformed or global-error response", () => {
        expect(() => decodeGroupNations(nationTable([natRow({ id: 99999, name: "Unexpected" }, userA)]), checked)).toThrow();
        expect(() => decodeGroupNations({ cells: [["wrong"], natRow(a, userA)] }, checked)).toThrow();
        expect(() => decodeGroupNations({ ...nationTable([natRow(a, userA)]), errors: [{ col: 0, msg: "Denied" }] }, checked)).toThrow();
        expect(() => decodeGroupMembers(memberTable([[Number(userA), ...memberRow(a, userA, "Mira", false).slice(1)]]), forward(), role)).toThrow();
        expect(() => decodeGroupMembers(memberTable([memberRow(a, userA, "Mira", false), memberRow(b, "999000000000000202", "Other", true)]), forward(), role)).toThrow();
        expect(() => groupNationAccessQuery([a, a])).toThrow();
    });

    it("keeps row-specific errors attached to the correct requested nation/member", () => {
        const failed = decodeGroupNations({ ...nationTable([natRow(b, userB), natRow(a, userA)]),
            errors: [{ col: 2, row: 0, msg: "Denied" }] }, checked);
        expect(failed.map(row => row.issue)).toEqual([undefined, "Lookup unavailable", "Nation not found"]);
        const rows = decodeGroupMembers({ ...memberTable([memberRow(b, userB, "Kai", true), memberRow(a, userA, "Mira", false)]),
            errors: [{ col: 6, row: 1, msg: "Denied" }] }, forward(), role);
        expect(rows.map(row => row.issue)).toEqual(["Lookup unavailable", undefined, "Not registered"]);
    });

    it("compares review by exact subset, checked IDs, role, requested state and current membership", () => {
        const rows = reverse().slice(0, 2);
        const key = groupReviewKey(checked, rows, role, true);
        expect(groupReviewKey([...checked].reverse(), [...rows].reverse(), role, true)).toBe(key);
        expect(groupReviewKey(checked, rows.slice(1), role, true)).not.toBe(key);
        expect(groupReviewKey(checked.slice(0, 2), rows, role, true)).not.toBe(key);
        expect(groupReviewKey(checked, rows, role, false)).not.toBe(key);
        expect(groupReviewKey(checked, rows, role + "9", true)).not.toBe(key);
        expect(groupReviewKey(checked, [{ ...rows[0], member: { ...rows[0].member!, hasRole: true } }, rows[1]], role, true)).not.toBe(key);
        expect(groupReviewKey(checked, [{ ...rows[0], issue: "Not in this server" }, rows[1]], role, true)).not.toBe(key);
    });
});
