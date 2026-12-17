import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactMemberId, hasPlan, useAutoroleWorkflow } from "./autoroleWorkflow";
import type { AutoRoleBulkResult, AutoRoleResult } from "@/lib/apitypes";
import { beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";

const submit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queries", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/queries")>(), submitEndpoint: submit }));

const member = "900000000000000201";
const other = "900000000000000202";
const result = (id = member, applied = false, changed = true): AutoRoleResult => ({
    role_names: { "123": "Members" }, create_roles: [], rename_roles: {}, created_roles: [], renamed_roles: {}, execution_issues: [],
    result: { user_id: id as unknown as number, username: "Mira", display_name: "Mira",
        create_roles: [], add_roles: changed ? [123] : [], remove_roles: [], nickname: changed ? "Mira of Copper" : undefined,
        clear_nickname: false, issues: [], added_roles: applied ? [123] : [], removed_roles: [], cleared_nickname: false,
        execution_issues: applied ? [{ type: "SET_NICKNAME_FAILED", detail: "Hierarchy" }] : [] },
});
const bulk = (): AutoRoleBulkResult => {
    const { result: row, ...common } = result();
    return { ...common, results: [row], masked_non_members: [] };
};

describe("autorole review and application", () => {
    beforeEach(() => submit.mockReset());

    it("accepts exact snowflakes without numeric conversion", () => {
        expect(exactMemberId("<@!900000000000000201>")).toBe(member);
        expect(exactMemberId(Number(member))).toBe("");
        expect(exactMemberId("Mira")).toBe("");
        expect(hasPlan(result(member, false, false))).toBe(false);
    });

    it("requires a fresh matching preview and sends exactly one member write, then allows readback", async () => {
        const refresh = vi.fn();
        const { result: hook } = renderHook(() => useAutoroleWorkflow(true, true, refresh));
        await act(async () => hook.current.run("member", member, true));
        expect(submit).not.toHaveBeenCalled();
        submit.mockResolvedValueOnce({ data: result() });
        await act(async () => hook.current.run("member", member));
        expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({name:"autorole"}), {member}, expect.any(Number));
        await act(async () => hook.current.run("member", other, true));
        expect(submit).toHaveBeenCalledTimes(1);
        submit.mockResolvedValueOnce({ data: result(member, true) });
        await act(async () => { await Promise.all([hook.current.run("member", member, true), hook.current.run("member", member, true)]); });
        expect(submit).toHaveBeenCalledTimes(2);
        expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({name:"autorole"}), {member, force:"true"}, expect.any(Number));
        expect(hook.current.single?.applied?.result.added_roles).toEqual([123]);
        expect(hook.current.single?.applied?.result.execution_issues[0].detail).toBe("Hierarchy");
        expect(hook.current.single?.preview).toBeUndefined();
        expect(refresh).toHaveBeenCalledTimes(1);
        submit.mockResolvedValueOnce({ data: result(member, false, false) });
        await act(async () => hook.current.run("member", member));
        expect(hook.current.single?.preview?.result.add_roles).toEqual([]);
        expect(hook.current.single?.applied?.result.added_roles).toEqual([123]);
    });

    it("whole-guild force never sends a selected member and invalidates the earlier member review", async () => {
        const { result: hook } = renderHook(() => useAutoroleWorkflow(true, true, vi.fn()));
        submit.mockResolvedValueOnce({data:result()}).mockResolvedValueOnce({data:bulk()}).mockResolvedValueOnce({data:bulk()});
        await act(async () => hook.current.run("member", member));
        await act(async () => hook.current.run("guild", member));
        await act(async () => hook.current.run("guild", other, true));
        expect(submit.mock.calls[1][1]).toEqual({});
        expect(submit.mock.calls[2][0]).toMatchObject({name:"autoroleall"});
        expect(submit.mock.calls[2][1]).toEqual({force:"true"});
        expect(hook.current.single?.preview).toBeUndefined();
    });

    it("blocks a wrong-identity preview and uncertain failure cannot be directly retried", async () => {
        const { result: hook } = renderHook(() => useAutoroleWorkflow(true, true, vi.fn()));
        submit.mockResolvedValueOnce({data:result(other)}).mockResolvedValueOnce({data:result()}).mockRejectedValueOnce(new Error("Connection closed"));
        await act(async () => hook.current.run("member", member));
        expect(hook.current.single?.error).toMatch(/selected member/);
        await act(async () => hook.current.run("member", member));
        await act(async () => hook.current.run("member", member, true));
        expect(hook.current.single?.uncertain).toBe(true);
        await act(async () => hook.current.run("member", member, true));
        expect(submit).toHaveBeenCalledTimes(3);
    });

    it("never submits on denied permission or after a generation transition", async () => {
        const { result: denied } = renderHook(() => useAutoroleWorkflow(false, false, vi.fn()));
        await act(async () => denied.current.run("member", member));
        expect(submit).not.toHaveBeenCalled();
        const { result: hook } = renderHook(() => useAutoroleWorkflow(true, true, vi.fn()));
        submit.mockResolvedValueOnce({data:result()});
        await act(async () => hook.current.run("member", member));
        const previous = hook.current.run;
        act(() => { const g = beginScopeTransition(); finishScopeTransition(g); });
        await act(async () => previous("member", member, true));
        expect(submit).toHaveBeenCalledTimes(1);
        expect(hook.current.single).toBeUndefined();
    });
});
