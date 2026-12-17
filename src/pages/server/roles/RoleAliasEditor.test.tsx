import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoleAliasEditor, RoleAliasRow } from "./RoleAliasEditor";
import { buildRoleAliasEntries } from "./rolesDomain";
import { beginScopeTransition, finishScopeTransition, getScopeGeneration } from "@/lib/sessionScope";

const fixtures = vi.hoisted(() => ({
    query: vi.fn(),
    permission: vi.fn(),
    run: vi.fn(),
    submit: vi.fn(),
    refetch: vi.fn(),
    hide: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: fixtures.query }));
vi.mock("@/lib/queries", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/queries")>(), submitEndpoint: fixtures.submit }));
vi.mock("@/components/api/SessionContext", () => ({
    useSession: () => ({ session: { guild: "fixture", guild_alliances: [123, 456] } }),
}));
vi.mock("@/utils/PermUtil", () => ({ usePermission: fixtures.permission }));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ hideDialog: fixtures.hide }) }));
vi.mock("@/components/cmd/ArgInput", () => ({
    default: ({ setOutputValue }: { setOutputValue: (key: string, value: string) => void }) => (
        <select aria-label="Discord role" onChange={event => setOutputValue("discordRole", event.target.value)}>
            <option value="">Choose</option>
            <option value="900000000000001003">Staff</option>
            <option value="900000000000001099">Unknown</option>
        </select>
    ),
}));
vi.mock("@/components/cmd/CommandActionButton", () => ({
    default: ({ args, disabled, label, canSubmit, onReadback }: {
        args: unknown; disabled: boolean; label: string; canSubmit: () => boolean; onReadback: () => void;
    }) => <button disabled={disabled} onClick={() => {
        if (canSubmit()) { fixtures.run(args); onReadback(); }
    }}>{label}</button>,
}));

const names = { "900000000000001001": "Members", "900000000000001002": "Copper", "900000000000001003": "Staff" };
const dir = {
    mappings: { "1": { "0": "900000000000001001", "123": "900000000000001002" } },
    invalid_role_ordinals: [],
    allows_alliance: [1],
    requiresSettings: {},
    discord_role_names: names,
};
const entry = () => buildRoleAliasEntries(dir as never).find(row => row.ordinal === 1)!;
const alliances = { "123": "Copper Coast", "456": "Harbor Council" };
const generation = () => getScopeGeneration();
function editor(mappingIndex?: number) {
    const e = entry();
    return <RoleAliasEditor target={{entry:e,mapping:mappingIndex == null ? undefined : e.mappings[mappingIndex]}}
        generation={generation()} allianceNames={alliances}/>;
}
const isDisabled = (name: string) => (screen.getByRole("button", {name}) as HTMLButtonElement).disabled;

describe("role alias activity", () => {
    beforeEach(() => {
        fixtures.query.mockReturnValue({ data: { data: dir }, isFetching: false, refetch: fixtures.refetch });
        fixtures.permission.mockReturnValue({ permission: {success:true} });
        fixtures.run.mockClear(); fixtures.refetch.mockClear();
        fixtures.submit.mockReset().mockResolvedValue({ data: { success: true, message: "Role alias mapping removed." } });
    });

    it("opens actual mappings from the compact row, and offers only the unused scope", () => {
        const onOpen = vi.fn();
        render(<RoleAliasRow entry={entry()} allianceNames={alliances} registeredAlliances={[123,456]} canEdit onOpenAliasDialog={onOpen}/>);
        fireEvent.click(screen.getByRole("button",{name:"Edit MEMBER · Copper Coast · Copper"}));
        expect(onOpen.mock.calls[0][0].mapping).toMatchObject({allianceId:123, roleId:"900000000000001002"});
        fireEvent.click(screen.getByRole("button",{name:"Add scope"}));
        expect(onOpen.mock.calls[1][0].mapping).toBeUndefined();
    });

    it("binds a replacement to the existing alliance and submits only a known Discord role", () => {
        render(editor(1));
        expect(isDisabled("Replace mapping")).toBe(true);
        fireEvent.change(screen.getByLabelText("Discord role"),{target:{value:"900000000000001099"}});
        expect(isDisabled("Replace mapping")).toBe(true);
        fireEvent.change(screen.getByLabelText("Discord role"),{target:{value:"900000000000001003"}});
        fireEvent.click(screen.getByRole("button",{name:"Replace mapping"}));
        expect(fixtures.run).toHaveBeenCalledWith({ locutusRole:"MEMBER", alliance:"123", discordRole:"900000000000001003" });
        expect(fixtures.refetch).toHaveBeenCalledOnce();
    });

    it("removes only the explicitly reviewed global or alliance mapping", async () => {
        const view = render(editor(0));
        fireEvent.click(screen.getByRole("button",{name:"Remove…"}));
        expect(fixtures.submit).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button",{name:"Confirm removal"}));
        await screen.findByText("Role alias mapping removed.");
        expect(fixtures.submit).toHaveBeenCalledWith(expect.objectContaining({name:"remove_role_alias"}),
            {locutusRole:"MEMBER",scope:"0",expectedRoleId:"900000000000001001"},generation());
        expect(fixtures.refetch).toHaveBeenCalledOnce();
        view.unmount();
        render(editor(1));
        fireEvent.click(screen.getByRole("button",{name:"Remove…"}));
        fireEvent.click(screen.getByRole("button",{name:"Confirm removal"}));
        await screen.findByText("Role alias mapping removed.");
        expect(fixtures.submit).toHaveBeenLastCalledWith(expect.objectContaining({name:"remove_role_alias"}),
            {locutusRole:"MEMBER",scope:"123",expectedRoleId:"900000000000001002"},generation());
        expect(fixtures.run).not.toHaveBeenCalled();
    });

    it("can remove a deleted role using its raw ID and reads back a stale rejection without retrying", async () => {
        const missing = { ...dir, mappings: { "1": { "123": "900000000000001099" } }, invalid_role_ordinals: [1] };
        const e = buildRoleAliasEntries(missing as never).find(row => row.ordinal === 1)!;
        fixtures.query.mockReturnValue({ data: { data: missing }, isFetching: false, refetch: fixtures.refetch });
        fixtures.submit.mockRejectedValueOnce(new Error("The mapping changed or no longer exists."));
        render(<RoleAliasEditor target={{entry:e,mapping:e.mappings[0]}} generation={generation()} allianceNames={alliances}/>);
        fireEvent.click(screen.getByRole("button",{name:"Remove…"}));
        const button=screen.getByRole("button",{name:"Confirm removal"});
        fireEvent.click(button);
        fireEvent.click(button);
        await screen.findByText("The mapping changed or no longer exists.");
        expect(fixtures.submit).toHaveBeenCalledOnce();
        expect(fixtures.submit).toHaveBeenCalledWith(expect.objectContaining({name:"remove_role_alias"}),
            {locutusRole:"MEMBER",scope:"123",expectedRoleId:"900000000000001099"},generation());
        await waitFor(() => expect(fixtures.refetch).toHaveBeenCalledOnce());
    });

    it("uses only the remaining alliance for adding a mapping and keeps the global role untouched", () => {
        render(editor());
        expect(screen.getByText("Harbor Council")).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Discord role"),{target:{value:"900000000000001003"}});
        fireEvent.click(screen.getByRole("button",{name:"Map role"}));
        expect(fixtures.run).toHaveBeenCalledWith({locutusRole:"MEMBER",alliance:"456",discordRole:"900000000000001003"});
    });

    it("requires an explicit scope when global and an alliance are both available", () => {
        const sparse = { ...dir, mappings: { "1": { "123": "900000000000001002" } } };
        fixtures.query.mockReturnValue({ data: { data: sparse }, isFetching: false, refetch: fixtures.refetch });
        const e = buildRoleAliasEntries(sparse as never).find(row => row.ordinal === 1)!;
        render(<RoleAliasEditor target={{entry:e}} generation={generation()} allianceNames={alliances}/>);
        expect((screen.getByLabelText("Scope") as HTMLSelectElement).value).toBe("");
        expect(isDisabled("Map role")).toBe(true);
        fireEvent.change(screen.getByLabelText("Scope"),{target:{value:"456"}});
        fireEvent.change(screen.getByLabelText("Discord role"),{target:{value:"900000000000001003"}});
        fireEvent.click(screen.getByRole("button",{name:"Map role"}));
        expect(fixtures.run).toHaveBeenCalledWith({locutusRole:"MEMBER",alliance:"456",discordRole:"900000000000001003"});
    });

    it("blocks removal when the refreshed mapping differs from the one originally reviewed", () => {
        const e = entry();
        const el = <RoleAliasEditor target={{entry:e,mapping:e.mappings[1]}} generation={generation()} allianceNames={alliances}/>;
        const view = render(el);
        fireEvent.click(screen.getByRole("button",{name:"Remove…"}));
        const newer = { ...dir, mappings: { "1": { "0": "900000000000001001", "123": "900000000000001003" } } };
        fixtures.query.mockReturnValue({ data: { data: newer }, isFetching: false, refetch: fixtures.refetch });
        view.rerender(<RoleAliasEditor target={{entry:e,mapping:e.mappings[1]}} generation={generation()} allianceNames={alliances}/>);
        expect(screen.getByText("The mapping changed. Reopen it before editing.")).toBeTruthy();
        expect(isDisabled("Confirm removal")).toBe(true);
        expect(fixtures.submit).not.toHaveBeenCalled();
    });

    it("keeps denied and stale-session mappings inspectable without a write action", () => {
        fixtures.permission.mockReturnValue({permission:{success:false}});
        const view=render(editor(1));
        expect(screen.getByText("Copper Coast")).toBeTruthy();
        expect(screen.queryByRole("button",{name:"Replace mapping"})).toBeNull();
        const e=entry();
        const oldGeneration=generation();
        act(() => { const transition=beginScopeTransition(); finishScopeTransition(transition); });
        view.rerender(<RoleAliasEditor target={{entry:e,mapping:e.mappings[1]}} generation={oldGeneration} allianceNames={alliances}/>);
        expect(screen.getByText("Server changed. Reopen this mapping.")).toBeTruthy();
        expect(fixtures.run).not.toHaveBeenCalled();
    });
});
