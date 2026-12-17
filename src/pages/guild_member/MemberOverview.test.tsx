import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebBalance, WebMyWars, WebTarget, WebMyWar } from "@/lib/apitypes";
import GuildMember from "./index";
import { balanceResourceKeys } from "../balance/withdrawal";
import { formatCompleteResourceVector } from "@/components/ui/resourceMap";

const mocks = vi.hoisted(() => ({
    session: { nation: 1, nation_name: "My Nation", nation_valid: true, guild: "guild", alliance_name: "Alliance" } as { nation?: number; nation_name?: string; nation_valid?: boolean; guild?: string; alliance_name?: string },
    fetchBulk: vi.fn(),
}));
vi.mock("@/components/api/SessionContext", () => ({
    useSession: () => ({ session: mocks.session, scopeVersion: 1, scopePending: false, scopeUnavailable: false, isLoading: false }),
}));
vi.mock("@/lib/BulkQuery", async importOriginal => ({
    ...await importOriginal<typeof import("@/lib/BulkQuery")>(),
    fetchBulk: mocks.fetchBulk,
}));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("@/components/cmd/CommandLauncherButton", () => ({
    default: ({ children, commandPath, initialValues }: { children: React.ReactNode; commandPath: string[]; initialValues?: unknown }) =>
        <button data-path={commandPath.join(" ")} data-values={JSON.stringify(initialValues)}>{children}</button>,
}));
const me: WebTarget = {
    id: 1, nation: "My Nation", alliance_id: 5, alliance: "Alliance", cities: 12, avg_infra: 1200, score: 1500,
    soldier: 12000, tank: 400, aircraft: 200, ship: 30, spies: 20, missile: 0, nuke: 0,
    position: 1, active_ms: 0, color_id: 0, beige_turns: 0, vm_turns: 0, off: 0, def: 0, expected: 0, actual: 0, strength: 20000,
};
const quiet: WebMyWars = {
    me, offensives: [], defensives: [], isFightingActives: false, soldier_cap: 150000, tank_cap: 1000, aircraft_cap: 500, ship_cap: 80, spy_cap: 60,
};
const war: WebMyWar = {
    id: 42, target: {...me, id: 2, nation: "Enemy"}, beigeReasons: {}, peace: 0,
    blockade: -1, ac: 0, gc: 0, ground_str: 15000, att_res: 70, def_res: 55, att_map: 8, def_map: 5,
    iron_dome: false, vds: false, att_fortified: false, def_fortified: false,
};
const balance: WebBalance = { id: 1, is_aa: false, total: [1234567, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110], include_grants: false, access: {"5": 1}, breakdown: {} };

function respond(overrides: Record<string, unknown> = {}) {
    const data: Record<string, unknown> = {
        my_wars: quiet, my_audits: { values: [] }, balance,
        announcement_titles: { values: [{ id: 3, title: "Warchest notice", active: true }] },
        ...overrides,
    };
    mocks.fetchBulk.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
        if (!(endpoint in data)) throw new Error("Unexpected request: " + endpoint);
        const value = data[endpoint];
        if (value instanceof Error) return { error: value.message };
        return { data: value };
    });
}
function mount() {
    // The endpoint owns retry eligibility; remove the real backoff from this fixture
    // so a denial settles before Testing Library\u0027s wait timeout.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    return render(<QueryClientProvider client={client}><MemoryRouter><GuildMember /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
    mocks.fetchBulk.mockReset();
    mocks.session = { nation: 1, nation_name: "My Nation", nation_valid: true, guild: "guild", alliance_name: "Alliance" };
    respond();
});
describe("member activity", () => {
    it("provides useful quiet nation and deposit facts, reachable actions and a deliberately opened military workspace", async () => {
        mount();
        const user = userEvent.setup();
        expect(await screen.findByText("12", { exact: true })).toBeTruthy();
        expect(await screen.findByText("$1,234,567")).toBeTruthy();
        expect(await screen.findByText("1 unread message")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Warchest notice" }).getAttribute("href")).toMatch(/announcement\/3$/);
        expect(await screen.findByText("No audit issues reported")).toBeTruthy();
        expect(screen.queryByRole("region", { name: "Your wars" })).toBeNull();
        expect(screen.getByRole("link", { name: "Find raid targets" }).getAttribute("href")).toMatch(/raid$/);
        expect(screen.getByRole("link", { name: "My bank" }).getAttribute("href")).toMatch(/balance\/self$/);
        expect(screen.getByRole("link", { name: "Announcements" }).getAttribute("href")).toMatch(/announcements\?unread=1$/);
        const stockpile = screen.getByRole("button", { name: "My stockpile" });
        expect(stockpile.getAttribute("data-path")).toBe("nation stockpile");
        expect(stockpile.getAttribute("data-values")).toBe(JSON.stringify({ nationOrAlliance: "nation:1" }));
        expect(screen.getByRole("button", { name: "Upgrade costs" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "My city builds" }).getAttribute("data-values")).toBe(JSON.stringify({ nation: "nation:1" }));
        expect(screen.queryByText(/No grants are available/)).toBeNull();
        await user.click(screen.getByRole("button", { name: "My military & wars" }));
        expect(within(screen.getByRole("region", { name: "Your wars" })).getByRole("button", { name: "Est. daily buys" })).toBeTruthy();
        expect(mocks.fetchBulk.mock.calls.map(([arg]) => arg.endpoint).sort()).toEqual(["announcement_titles", "balance", "my_audits", "my_wars"]);
        expect(mocks.fetchBulk.mock.calls.map(([arg]) => arg.query)).toEqual(expect.arrayContaining([{}, { read: "true" }]));
    });

    it("retains exact military and complete resource amounts behind compact inspection and copies the supplied values", async () => {
        const user = userEvent.setup();
        const amounts = balanceResourceKeys.map(key => key === "MONEY" ? 1234567 : key === "CREDITS" ? 0 : key === "STEEL" ? -1234.56789 : 2);
        respond({ my_wars: { ...quiet, me: { ...me, soldier: 1234567 }, soldier_cap: 1500000 }, balance: { ...balance, total: amounts } });
        mount();
        const soldiers = await screen.findByRole("button", { name: "Soldiers: 1,234,567 of 1,500,000 capacity, inspect" });
        expect(within(soldiers).getByText("1.23M")).toBeTruthy();
        fireEvent.focus(soldiers);
        expect((await screen.findByRole("tooltip")).textContent).toContain("1,234,567 / 1,500,000 capacity");
        await user.click(soldiers);
        const military = await screen.findByRole("dialog", { hidden: true });
        expect(within(military).getByText("1,234,567")).toBeTruthy();
        // Popper has no layout in JSDOM; the real member walk checks the pointer path.
        fireEvent.click(within(military).getByLabelText("Copy soldiers count"));
        await waitFor(async () => expect(await navigator.clipboard.readText()).toBe("1234567"));
        await user.keyboard("{Escape}");
        const all = screen.getByRole("button", { name: "All resources" });
        await user.click(all);
        const detail = await screen.findByRole("dialog", { hidden: true });
        expect(within(detail).getByText("-1,234.56789")).toBeTruthy();
        fireEvent.click(within(detail).getByLabelText("Copy deposit balance amounts"));
        await waitFor(async () => expect(await navigator.clipboard.readText()).toBe(formatCompleteResourceVector(amounts, balanceResourceKeys)));
        expect(mocks.fetchBulk.mock.calls.map(([arg]) => arg.endpoint).sort()).toEqual(["announcement_titles", "balance", "my_audits", "my_wars"]);
    });

    it("preserves the full deposit inspection during active wars and does not copy an incomplete vector", async () => {
        const total = balance.total.slice(0, -1);
        respond({ my_wars: { ...quiet, defensives: [war] }, balance: { ...balance, total } });
        mount();
        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: "All resources" }));
        const detail = await screen.findByRole("dialog", { hidden: true });
        expect(within(detail).getByText("—")).toBeTruthy();
        expect(within(detail).getByLabelText("Copy deposit balance amounts")).toHaveProperty("disabled", true);
        expect(screen.getByRole("region", { name: "Selected fight with Enemy" })).toBeTruthy();
    });

    it("prioritizes the blockaded defensive fight and independent requirement, with the existing remedies", async () => {
        respond({
            my_wars: { ...quiet, defensives: [war] },
            my_audits: { values: [{ audit: "BUY_SPIES", severity: 1, value: "20", description: "Purchase spies every day." }] },
            balance: { ...balance, access: {}, no_access_msg: "Withdrawals restricted" },
        });
        mount();
        expect(await screen.findByText("by Enemy")).toBeTruthy();
        const fight = screen.getByRole("region", { name: "Selected fight with Enemy" });
        expect(within(fight).getByRole("link", { name: "Ground" })).toBeTruthy();
        expect(within(fight).getByLabelText("You are blockaded")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Select war with Enemy" })).toBeNull();
        expect(screen.getByRole("button", { name: "Request blockade help" })).toBeTruthy();
        expect(await screen.findByText("Buy spies")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Buy spies in P&W" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/military/spies/");
        expect(await screen.findByText("Withdrawals restricted")).toBeTruthy();
    });

    it("shows a fight when the player is not blockaded without offering a blockade request", async () => {
        respond({ my_wars: { ...quiet, offensives: [{ ...war, blockade: 1 }] } });
        mount();
        const selected = await screen.findByRole("region", { name: "Selected fight with Enemy" });
        expect(within(selected).getByLabelText("Opponent blockaded")).toBeTruthy();
        expect(within(selected).getByRole("link", { name: "Naval" }).getAttribute("href")).toContain("navalbattle/war=42");
        expect(screen.queryByRole("button", { name: "Request blockade help" })).toBeNull();
        expect(screen.getByRole("button", { name: "Cancel blockade request" })).toBeTruthy();
        expect(await screen.findByRole("region", { name: "Nation economy" })).toBeTruthy();
    });

    it("rejects misbound own facts and distinguishes unavailable reads from quiet state", async () => {
        respond({ my_wars: {...quiet, me: { ...me, id: 99, nation: "Other nation" }}, balance: {...balance, id: 99},
            my_audits: new Error("Not a member"), announcement_titles: new Error("Denied") });
        mount();
        expect(await screen.findByText("Unable to load your wars")).toBeTruthy();
        expect(await screen.findByText("Deposit balance unavailable")).toBeTruthy();
        expect(await screen.findByText("Requirements unavailable")).toBeTruthy();
        expect(await screen.findByText("Messages unavailable")).toBeTruthy();
        expect(screen.queryByText("Other nation")).toBeNull();
        expect(screen.queryByText("$1,234,567")).toBeNull();
        expect(screen.queryByText("You currently have no wars")).toBeNull();
        expect(screen.queryByText("No audit issues reported")).toBeNull();
    });

    it("does not initiate member reads without a linked nation and server", () => {
        mocks.session = { nation: 1 };
        mount();
        expect(screen.getByRole("alert")).toBeTruthy();
        expect(mocks.fetchBulk).not.toHaveBeenCalled();
    });
});
