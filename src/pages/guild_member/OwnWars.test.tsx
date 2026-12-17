import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OwnWarsResult } from "./OwnWars";
import type { WebMyWar, WebMyWars, WebTarget } from "@/lib/apitypes";

vi.mock("@/components/api/SessionContext", () => ({
    useSession: () => ({ session: { nation: 1, guild: "guild" }, scopeVersion: 1, scopePending: false, scopeUnavailable: false }),
}));
vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: { guild: "42" }, scopeVersion: 1 }) }));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("@/components/cmd/CommandLauncherButton", () => ({
    default: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
afterEach(() => vi.unstubAllGlobals());

function target(id: number, overrides: Partial<WebTarget> = {}): WebTarget {
    return {
        id, nation: `Nation ${id}`, alliance_id: 90, alliance: "North Coast", avg_infra: 1500, cities: 12,
        soldier: 123456, tank: 1000, aircraft: 120, ship: 15, missile: 0, nuke: 0, spies: 7, position: 1,
        active_ms: Date.now() - 3 * 60 * 60 * 1000, color_id: 0, beige_turns: 0, vm_turns: 0, off: 2, def: 1,
        score: 1234, expected: 0, actual: 0, strength: 0, ...overrides,
    };
}

function war(id: number, opponent: WebTarget, overrides: Partial<WebMyWar> = {}): WebMyWar {
    return {
        id, target: opponent, beigeReasons: {}, peace: 0, blockade: 0, ac: 0, gc: 0, ground_str: 0,
        att_res: 80, def_res: 45, att_map: 9, def_map: 3,
        iron_dome: false, vds: false, att_fortified: false, def_fortified: false, ...overrides,
    };
}

function manyWars(): WebMyWars {
    return {
        me: target(1, { nation: "Me", soldier: 90000, off: 3, def: 2 }),
        offensives: [
            war(100, target(2, { nation: "Harbor", cities: 17, off: 4, def: 3, ship: 0, missile: 3 }), { blockade: 1 }),
            war(101, target(3, { nation: "Unaffiliated", alliance_id: 0, alliance: "", soldier: 0, active_ms: 0 }), { peace: -1 }),
            war(102, target(4, { nation: "Island Republic", aircraft: 1500, nuke: 2, alliance: "Highland Confederation" })),
        ],
        defensives: [
            war(103, target(5, { nation: "Shoals", tank: 18000 }), { blockade: -1, ac: -1, gc: 1, att_fortified: true, peace: 1 }),
            war(104, target(6, { nation: "Sands", soldier: 68765, ship: 75 }), { att_map: 2, def_map: 7, gc: -1 }),
        ],
        isFightingActives: true,
        soldier_cap: 150000, tank_cap: 12500, aircraft_cap: 750, ship_cap: 150, spy_cap: 50,
    };
}

describe("comparative own-war scan", () => {
    it("compares five enemies by actual counts, nation context and paired war position without extra reads", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const wars = manyWars();
        const user = userEvent.setup();
        const { rerender } = render(<OwnWarsResult nationId={1} wars={wars} />, {
            wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
        });
        const select = (name: string) => screen.getByRole("button", { name: `Select war with ${name}` });
        expect(screen.getAllByRole("button", { name: /Select war with/ })).toHaveLength(5);
        const harbor = within(select("Harbor"));
        expect(harbor.getByText("North Coast")).toBeTruthy();
        expect(harbor.getByText("17 cities")).toBeTruthy();
        expect(harbor.getByLabelText("4 offensive and 3 defensive active wars")).toBeTruthy();
        expect(harbor.getByLabelText("Opponent soldiers: 123,456").textContent).toBe("123.46k");
        expect(harbor.getByLabelText("Opponent ships: 0").textContent).toBe("0");
        expect(harbor.getByLabelText("Opponent missiles: 3")).toBeTruthy();
        expect(harbor.getByLabelText("Opponent blockaded")).toBeTruthy();
        expect(within(select("Unaffiliated")).getByText("No alliance")).toBeTruthy();
        expect(within(select("Unaffiliated")).queryByLabelText(/Last active/)).toBeNull();
        expect(within(select("Island Republic")).getByLabelText("Opponent aircraft: 1,500")).toBeTruthy();
        expect(within(select("Island Republic")).getByLabelText("Opponent nukes: 2")).toBeTruthy();
        const shoals = within(select("Shoals"));
        expect(shoals.getByLabelText("You are blockaded")).toBeTruthy();
        expect(shoals.getByLabelText("You resistance 45")).toBeTruthy();
        expect(shoals.getByLabelText("Opponent resistance 80")).toBeTruthy();
        expect(shoals.getByLabelText("Opponent offered peace")).toBeTruthy();
        expect(select("Shoals").getAttribute("aria-pressed")).toBe("true");
        expect(screen.getAllByLabelText("Your soldiers: 90,000")).toHaveLength(1);
        expect(screen.getByRole("link", { name: "Open war with Sands in P&W" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/timeline/war=104");
        expect(screen.getByRole("link", { name: "Open war with Sands in P&W" }).closest("button")).toBeNull();

        // Keyboard selection changes only the focused action/comparison and not the scan.
        select("Sands").focus();
        await user.keyboard("{Enter}");
        expect(select("Sands").getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByRole("button", { name: "Estimate attack on Sands" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "Ground" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/groundbattle/war=104");
        expect(within(screen.getByRole("region", { name: "Your military" })).getByText("68,765")).toBeTruthy();
        expect(screen.getAllByRole("region", { name: "Your military" })).toHaveLength(1);
        await user.click(screen.getByRole("button", { name: "Back to fights" }));
        expect(document.activeElement).toBe(select("Sands"));
        expect(fetchMock).not.toHaveBeenCalled();

        // Refresh/response replacement retains a selected fight, and falls back to a
        // real remaining blockading fight when the selection concludes.
        rerender(<OwnWarsResult nationId={1} wars={{ ...wars, offensives: wars.offensives.slice().reverse() }} />);
        expect(select("Sands").getAttribute("aria-pressed")).toBe("true");
        rerender(<OwnWarsResult nationId={1} wars={{ ...wars, defensives: wars.defensives.slice(0, 1) }} />);
        expect(screen.queryByRole("button", { name: "Select war with Sands" })).toBeNull();
        expect(select("Shoals").getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByRole("link", { name: "Ground" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/groundbattle/war=103");
    });
});
