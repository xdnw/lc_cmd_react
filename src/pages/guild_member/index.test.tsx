import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pack } from "msgpackr";

import { OwnWarsResult, readRemainingBuys } from "./OwnWars";
import AttackEstimateButton, { attackEstimateValues, readWarType } from "@/components/cmd/AttackEstimateButton";

vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

vi.mock("@/components/cmd/CommandLauncherButton", () => ({ default: ({ children, commandPath }: { children: React.ReactNode; commandPath: string[] }) => <button data-command={commandPath.join(" ")}>{children}</button> }));

function renderWithQuery(node: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
    return render(node, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}
import type { WebMyWar, WebMyWars, WebTarget } from "@/lib/apitypes";

function createTarget(overrides: Partial<WebTarget> = {}): WebTarget {
    return {
        id: 1,
        nation: "Me",
        alliance_id: 2,
        alliance: "Alliance",
        avg_infra: 1000,
        cities: 10,
        soldier: 10000,
        tank: 500,
        aircraft: 250,
        ship: 50,
        missile: 1,
        nuke: 0,
        spies: 10,
        position: 1,
        active_ms: Date.now(),
        color_id: 0,
        beige_turns: 0,
        vm_turns: 0,
        off: 4,
        def: 3,
        score: 1000,
        expected: 0,
        actual: 0,
        strength: 20000,
        ...overrides,
    };
}

function createWar(): WebMyWar {
    return {
        id: 42,
        target: createTarget({ id: 3, nation: "Enemy" }),
        beigeReasons: {},
        peace: 0,
        blockade: 0,
        ac: 0,
        gc: 0,
        ground_str: 15000,
        att_res: 70,
        def_res: 55,
        att_map: 8,
        def_map: 5,
        iron_dome: false,
        vds: false,
        att_fortified: false,
        def_fortified: false,
    };
}

describe("attack and recruitment bindings", () => {
    const war = { ...createWar(), ac: -1, gc: 1, att_fortified: true };
    it("treats the player as the attacking actor even in a defensive war", () => {
        expect(attackEstimateValues(1, 3, "GROUND", "ATT", { war, offensive: false })).toEqual({
            me: "nation:1", enemy: "nation:3", attack: "GROUND", warType: "ATT",
            defFortified: "true", attAirControl: "false", defAirControl: "true", att_ground_control: "true",
        });
        const air = attackEstimateValues(1, 3, "AIRSTRIKE_AIRCRAFT", "ATT", { war, offensive: false });
        expect(air.att_ground_control).toBeUndefined();
        expect(air.defFortified).toBe("true");
        expect(attackEstimateValues(5, 9, "GROUND", "RAID")).toEqual({ me: "nation:5", enemy: "nation:9", attack: "GROUND", warType: "RAID" });
    });

    it("runs a chosen finder scenario via the real framed command transport and returns to its context", async () => {
        const payload = pack({ content: "IMMENSE_TRIUMPH=100%", success: true });
        const frame = new Uint8Array(4 + payload.length);
        new DataView(frame.buffer).setUint32(0, payload.length, false);
        frame.set(payload, 4);
        const read = vi.fn().mockResolvedValueOnce({ done: false, value: frame }).mockResolvedValueOnce({ done: true });
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, body: { getReader: () => ({ read, cancel: async () => {} }) } });
        vi.stubGlobal("fetch", fetchMock);
        const user = userEvent.setup();
        renderWithQuery(<AttackEstimateButton actor={createTarget({ id: 5, nation: "Acting nation" })} enemy={createTarget({ id: 9, nation: "Selected target" })} />);
        await user.click(screen.getByRole("button", { name: "Estimate attack on Selected target" }));
        const dialog = within(screen.getByRole("dialog", { name: "Estimate an attack" }));
        expect(dialog.getByText(/Acting nation attacks Selected target/)).toBeTruthy();
        expect((dialog.getByRole("button", { name: "Run estimate" }) as HTMLButtonElement).disabled).toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
        await user.selectOptions(dialog.getByLabelText("War type"), "RAID");
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        expect(await dialog.findByText(/Immense triumph: 100%/)).toBeTruthy();
        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(decodeURIComponent(url.pathname)).toContain("simulate casualties");
        expect(Object.fromEntries(url.searchParams)).toEqual({ me: "nation:5", enemy: "nation:9", attack: "GROUND", warType: "RAID" });
        await user.selectOptions(dialog.getByLabelText("Attack"), "AIRSTRIKE_AIRCRAFT");
        expect(dialog.queryByText(/Immense triumph: 100%/)).toBeNull();
        await user.click(dialog.getByRole("button", { name: "Close" }));
        expect(screen.getByRole("button", { name: "Estimate attack on Selected target" })).toBeTruthy();
    });

    it("does not accept the wrong war or reinterpret absent/unsupported type", () => {
        expect(readWarType({ cells: [[], [42, 0]] }, 42)).toBe("RAID");
        expect(readWarType({ cells: [[], [42, 2]] }, 42)).toBe("ATT");
        expect(readWarType({ cells: [[], [43, 2]] }, 42)).toBe("");
        expect(readWarType({ cells: [[], [42, null]] }, 42)).toBe("");
        expect(readWarType({ cells: [[], [42, 3]] }, 42)).toBe("");
    });

    it("retains known zero purchases, never turns missing data into zero or another nation's estimate", () => {
        expect(readRemainingBuys({ cells: [[], [1, 0, 10, null, -1, 2]] }, 1)).toEqual([0, 10, null, null, 2, null, null]);
        expect(readRemainingBuys({ cells: [[], [2, 0, 10, null, -1, 2]] }, 1)).toBeNull();
        expect(readRemainingBuys({ cells: [[], [1, 0], [1, 99]] }, 1)).toBeNull();
    });
});

describe("OwnWarsResult", () => {
    const quiet: WebMyWars = {
        me: createTarget({ id: 1, off: 0, def: 0 }),
        offensives: [], defensives: [], isFightingActives: false,
        soldier_cap: 150000, tank_cap: 12500, aircraft_cap: 750, ship_cap: 150, spy_cap: 50,
    };

    it("does not render another nation's wars or mistake a mismatched quiet result for no wars", () => {
        const { rerender } = render(<OwnWarsResult nationId={2} wars={{ ...quiet, offensives: [createWar()] }} />);
        expect(screen.getByText(/Unable to load your wars/i)).toBeTruthy();
        expect(screen.queryByText(/Active Wars/i)).toBeNull();
        expect(screen.queryByRole("button", { name: "Show Wars" })).toBeNull();
        expect(screen.getByRole("link", { name: /View your wars in-game/i }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/");
        rerender(<OwnWarsResult nationId={2} wars={quiet} />);
        expect(screen.getByText(/Unable to load your wars/i)).toBeTruthy();
        expect(screen.queryByText(/You currently have no wars/i)).toBeNull();
    });

    it("scans all fights, selects the blockaded fight and keeps only its military comparison and actions", async () => {
        const defensive = { ...createWar(), blockade: -1, peace: 1, att_fortified: true, ac: -1, gc: 1 };
        const offensive = { ...createWar(), id: 43, target: createTarget({ id: 4, nation: "Other", soldier: 32100 }) };
        renderWithQuery(<OwnWarsResult nationId={1} wars={{ ...quiet, defensives: [defensive], offensives: [offensive] }} />);
        const user = userEvent.setup();
        const row = within(screen.getByRole("button", { name: "Select war with Enemy" }));
        expect(row.getByLabelText("You are blockaded")).toBeTruthy();
        expect(row.getByLabelText("Opponent fortified")).toBeTruthy();
        expect(row.getByLabelText("Opponent offered peace")).toBeTruthy();
        expect(row.getByLabelText("Opponent air control")).toBeTruthy();
        expect(row.getByLabelText("Your ground control")).toBeTruthy();
        expect(row.getByLabelText("You resistance 55")).toBeTruthy();
        expect(row.getByLabelText("Opponent resistance 70")).toBeTruthy();
        expect(row.getByText("5")).toBeTruthy();
        expect(row.getByText("8")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Select war with Enemy" }).getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByRole("link", { name: "Open war in P&W" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/timeline/war=42");
        expect(screen.getByRole("button", { name: "Estimate attack on Enemy" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "Ground" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/groundbattle/war=42");
        expect(screen.getByRole("link", { name: "Airstrike" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/airstrike/war=42");
        expect(screen.getByRole("link", { name: "Nuke" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/nuke/war=42");
        expect(screen.getByRole("button", { name: "Request blockade help" }).getAttribute("data-command")).toBe("war blockade request");
        await user.click(screen.getByRole("button", { name: "Select war with Other" }));
        expect(screen.getByRole("button", { name: "Estimate attack on Other" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Estimate attack on Enemy" })).toBeNull();
        expect(screen.getByRole("link", { name: "Open war in P&W" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/timeline/war=43");
        expect(screen.getByRole("link", { name: "Ground" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/groundbattle/war=43");
        expect(screen.getByRole("link", { name: "Missile" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/missile/war=43");
        expect(within(screen.getByRole("region", { name: "Your military" })).getByText("32,100")).toBeTruthy();
        expect(screen.getAllByRole("region", { name: "Your military" })).toHaveLength(1);
    });

    it("estimates a chosen own defensive war using its type and relative flags", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const columns = ["{getwarid}", "{getwartype}"];
        client.setQueryData(["table", { type: "DBWar", selection_str: "42", columns }], { data: { cells: [columns, [42, 2]] } });
        const payload = pack({ content: "MODERATE_SUCCESS=60%", success: true });
        const frame = new Uint8Array(4 + payload.length);
        new DataView(frame.buffer).setUint32(0, payload.length, false);
        frame.set(payload, 4);
        const read = vi.fn().mockResolvedValueOnce({ done: false, value: frame }).mockResolvedValueOnce({ done: true });
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, body: { getReader: () => ({ read, cancel: async () => {} }) } });
        vi.stubGlobal("fetch", fetchMock);
        const user = userEvent.setup();
        renderWithQuery(<OwnWarsResult nationId={1} wars={{ ...quiet, defensives: [{ ...createWar(), ac: -1, gc: 1, att_fortified: true }] }} />, client);
        await user.click(screen.getByRole("button", { name: "Estimate attack on Enemy" }));
        const dialog = within(screen.getByRole("dialog", { name: "Estimate an attack" }));
        expect((dialog.getByLabelText("War type") as HTMLSelectElement).value).toBe("ATT");
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        expect(await dialog.findByText(/Moderate success: 60%/)).toBeTruthy();
        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(Object.fromEntries(url.searchParams)).toEqual({
            me: "nation:1", enemy: "nation:3", attack: "GROUND", warType: "ATT",
            defFortified: "true", attAirControl: "false", defAirControl: "true", att_ground_control: "true",
        });
        await user.click(dialog.getByRole("button", { name: "Close" }));
        expect(within(screen.getByRole("region", { name: "Selected fight with Enemy" })).getByRole("link", { name: "Open war in P&W" }).getAttribute("href")).toContain("war=42");
    });

    it("reveals exact-nation recruitment estimates beside real caps, including zero and unavailable", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const columns = ["{getid}", ...["SOLDIER","TANK","AIRCRAFT","SHIP","SPIES","MISSILE","NUKE"].map(unit => `{getremainingunitbuy(unit:${unit})}`)];
        client.setQueryData(["table", { type: "DBNation", selection_str: "1", columns }], {
            data: { cells: [columns, [1, 400, 0, null, 20, 2, 0, 0]] },
        });
        const user = userEvent.setup();
        renderWithQuery(<OwnWarsResult nationId={1} wars={quiet} />, client);
        const military = within(screen.getByRole("region", { name: "Your military" }));
        expect(military.getByText(/150,000/)).toBeTruthy();
        expect(military.queryByText("Est. buys left")).toBeNull();
        expect(military.getByRole("link", { name: "Recruit soldiers in P&W" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/military/soldiers/");
        await user.click(military.getByRole("button", { name: "Est. daily buys" }));
        expect(await military.findByText("400")).toBeTruthy();
        expect(military.getByRole("link", { name: "Recruit soldiers in P&W, 400 estimated buys left" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/military/soldiers/");
        expect(within(military.getByRole("row", { name: /Aircraft/ })).getByLabelText("Estimate unavailable")).toBeTruthy();
        expect(within(military.getByRole("row", { name: /Nukes/ })).getAllByText("0")).toHaveLength(2);
    });

    it("shows the empty state only for the matching authenticated nation", () => {
        renderWithQuery(<OwnWarsResult nationId={1} wars={quiet} />);
        expect(screen.getByText("You currently have no wars")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Est. daily buys" })).toBeTruthy();
    });
});
