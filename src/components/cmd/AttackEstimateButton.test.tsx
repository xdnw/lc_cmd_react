import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pack } from "msgpackr";
import AttackEstimateButton from "./AttackEstimateButton";
import type { WebTarget } from "@/lib/apitypes";

vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("@/components/cmd/CommandLauncherButton", () => ({
    default: ({ children, commandPath, initialValues, onClick, disabled }: {
        children: React.ReactNode; commandPath: string[]; initialValues: Record<string, string>;
        onClick: () => void; disabled: boolean;
    }) => <button disabled={disabled} data-command={commandPath.join(" ")} data-initial-values={JSON.stringify(initialValues)} onClick={onClick}>{children}</button>,
}));

function nation(id: number, name: string): WebTarget {
    return {
        id, nation: name, alliance_id: 0, alliance: "", avg_infra: 1000, cities: 10,
        soldier: 10000, tank: 500, aircraft: 250, ship: 50, missile: 1, nuke: 1,
        spies: 10, position: 1, active_ms: 0, color_id: 0, beige_turns: 0, vm_turns: 0,
        off: 0, def: 0, score: 1000, expected: 0, actual: 0, strength: 20000,
    };
}

function framedResponse(content: object) {
    const payload = pack(content);
    const frame = new Uint8Array(payload.length + 4);
    new DataView(frame.buffer).setUint32(0, payload.length, false);
    frame.set(payload, 4);
    return {
        ok: true,
        body: {
            getReader: () => ({
                read: vi.fn().mockResolvedValueOnce({ done: false, value: frame }).mockResolvedValueOnce({ done: true }),
                cancel: async () => {},
            }),
        },
    };
}

function mount() {
    const actor = nation(57, "Alternate actor");
    const enemy = nation(82, "Selected candidate");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<AttackEstimateButton actor={actor} enemy={enemy} />, {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
}

const conventional = [
    "**GROUND**: Attacker Consumption (worth: ~$125,400):",
    "`{GASOLINE=20,MUNITIONS=25}`",
    " (soldier: 10000, tanks: 500) -> (soldier: 10000, tanks: 500)",
    "",
    "UTTER_FAILURE=12.5%",
    "Attacker losses: - SOLDIER=`[10 - 50] (avg:30 worth $18,000)`",
    "- TANK=`[2 - 8] (avg:5 worth $3,000)`",
    "Defender losses: none",
    "",
    "MODERATE_SUCCESS=87.5%",
    "Attacker losses: - SOLDIER=`[1 - 10] (avg:6 worth $600)`",
    "Defender losses: - INFRASTRUCTURE=`[60 - 200] (avg:130 worth $78,000)`",
].join("\n");

const missile = [
    "**MISSILE**: Attacker Consumption (worth: ~$0):",
    "`{}`",
    "",
    "Defender has project IRON_DOME (50% interception)",
    "Attacker losses: - MISSILE=`[1 - 1] (avg:1 worth $200,000)`",
    "Defender losses: - INFRASTRUCTURE=`[20 - 100] (avg:60 worth $300,000)`",
].join("\n");

afterEach(() => vi.unstubAllGlobals());

describe("finder attack estimates", () => {
    it("uses only supported choices and binds the chosen alternate actor, candidate, and war type on every explicit estimate", async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(framedResponse({ content: conventional, success: true }))
            .mockResolvedValueOnce(framedResponse({ content: missile, success: true }));
        vi.stubGlobal("fetch", fetchMock);
        mount();
        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: "Estimate attack on Selected candidate" }));
        const dialog = within(screen.getByRole("dialog", { name: "Estimate an attack" }));
        expect(dialog.getByText("Alternate actor attacks Selected candidate")).toBeTruthy();
        expect(dialog.getAllByRole("option").filter(option => (option as HTMLOptionElement).value === "NUCLEAR")).toHaveLength(0);
        expect((dialog.getByRole("button", { name: "Run estimate" }) as HTMLButtonElement).disabled).toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
        await user.selectOptions(dialog.getByLabelText("War type"), "ORD");
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        const failure = await dialog.findByRole("button", { name: "Utter failure: 12.5%" });
        const success = dialog.getByRole("button", { name: "Moderate success: 87.5%" });
        expect(success.getAttribute("aria-pressed")).toBe("true");
        expect(dialog.getByText("Gasoline")).toBeTruthy();
        expect(dialog.getByText("Munitions")).toBeTruthy();
        expect(dialog.getAllByText("10,000")).toHaveLength(2);
        expect(within(dialog.getByRole("region", { name: "Moderate success: 87.5%" })).getByText("$78,000")).toBeTruthy();
        await user.click(failure);
        expect(failure.getAttribute("aria-pressed")).toBe("true");
        const failureLosses = within(dialog.getByRole("region", { name: "Utter failure: 12.5%" }));
        expect(failureLosses.getByText("$18,000")).toBeTruthy();
        expect(failureLosses.getByText("$3,000")).toBeTruthy();
        expect(failureLosses.getAllByText("None")).toHaveLength(2);
        await user.click(dialog.getByRole("button", { name: "Compare all" }));
        const comparison = within(dialog.getByRole("table", { name: /Losses by outcome/ }));
        expect(comparison.getAllByRole("columnheader").map(cell => cell.textContent)).toEqual([
            "LossesAvg · range · worth", "Moderate success: 87.5%", "Utter failure: 12.5%",
        ]);
        const soldiers = within(comparison.getByRole("row", { name: /^Soldiers/ })).getAllByRole("cell");
        expect(soldiers[0].textContent).toContain("6 avg1–10worth $600");
        expect(soldiers[1].textContent).toContain("30 avg10–50worth $18,000");
        const tankCells = within(comparison.getByRole("row", { name: /^Tanks/ })).getAllByRole("cell");
        expect(tankCells[0].textContent).toContain("Not listed");
        expect(tankCells[1].textContent).toContain("$3,000");
        const infraCells = within(comparison.getByRole("row", { name: /^Infrastructure/ })).getAllByRole("cell");
        expect(infraCells[0].textContent).toContain("$78,000");
        expect(infraCells[1].textContent).toBe("None");
        await user.click(comparison.getByRole("button", { name: "Moderate success: 87.5%" }));
        expect(dialog.getByRole("button", { name: "Moderate success: 87.5%" }).getAttribute("aria-pressed")).toBe("true");
        expect(dialog.getByRole("region", { name: "Moderate success: 87.5%" })).toBeTruthy();
        expect(dialog.queryByRole("table", { name: /Losses by outcome/ })).toBeNull();
        expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Moderate success: 87.5%" }));
        await user.click(dialog.getByRole("button", { name: "Compare all" }));
        await user.click(dialog.getByRole("button", { name: "Compare all" }));
        expect(dialog.getByRole("button", { name: "Moderate success: 87.5%" }).getAttribute("aria-pressed")).toBe("true");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await user.selectOptions(dialog.getByLabelText("Attack"), "MISSILE");
        expect(dialog.queryByRole("button", { name: "Utter failure: 12.5%" })).toBeNull();
        await user.selectOptions(dialog.getByLabelText("War type"), "ATT");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        expect(await dialog.findByText("Iron Dome")).toBeTruthy();
        expect(dialog.getByText("50% interception")).toBeTruthy();
        expect(dialog.queryByRole("heading", { name: /triumph|victory|success|failure/i })).toBeNull();
        expect(dialog.getByText("$300,000")).toBeTruthy();
        const params = fetchMock.mock.calls.map(([url]) => {
            const parsed = new URL(String(url));
            expect(decodeURIComponent(parsed.pathname)).toContain("simulate casualties");
            return Object.fromEntries(parsed.searchParams);
        });
        expect(params).toEqual([
            { me: "nation:57", enemy: "nation:82", attack: "GROUND", warType: "ORD" },
            { me: "nation:57", enemy: "nation:82", attack: "MISSILE", warType: "ATT" },
        ]);
        const advanced = dialog.getByRole("button", { name: "Advanced" });
        expect(advanced.getAttribute("data-command")).toBe("simulate casualties");
        expect(JSON.parse(advanced.getAttribute("data-initial-values")!)).toEqual(params[1]);
        await user.click(advanced);
        expect(screen.queryByRole("dialog", { name: "Estimate an attack" })).toBeNull();
        expect(screen.getByRole("button", { name: "Estimate attack on Selected candidate" })).toBeTruthy();
    });

    it("aligns four returned outcomes and retains money, zero, unlisted and whole-side no loss", async () => {
        const fourOutcomes = [
            "**GROUND**: Attacker Consumption (worth: ~$20):",
            "`{MUNITIONS=2}`",
            " (soldier: 10000, tanks: 500) -> (soldier: 10000, tanks: 500)",
            "",
            "UTTER_FAILURE=0.01%",
            "Attacker losses: - SOLDIER=`[10 - 50] (avg:30 worth $18,000)`",
            "Defender losses: none",
            "",
            "PYRRHIC_VICTORY=24.99%",
            "Attacker losses: - SOLDIER=`[1 - 10] (avg:6 worth $600)`",
            "Defender losses: - SOLDIER=`[0 - 0] (avg:0 worth $0)`",
            "",
            "MODERATE_SUCCESS=50.00%",
            "Attacker losses: - TANK=`[2 - 8] (avg:5 worth $3,000)`",
            "Defender losses: - INFRASTRUCTURE=`[60 - 200] (avg:130 worth $78,000)`",
            "",
            "IMMENSE_TRIUMPH=25.00%",
            "Attacker losses: none",
            "Defender losses: - SOLDIER=`[100 - 200] (avg:150 worth $90,000)`",
            "- MONEY=`[0 - 12345678] (avg:6172839 worth $6,172,839)`",
        ].join("\n");
        const fetchMock = vi.fn().mockResolvedValue(framedResponse({ content: fourOutcomes, success: true }));
        vi.stubGlobal("fetch", fetchMock);
        mount();
        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: "Estimate attack on Selected candidate" }));
        const dialog = within(screen.getByRole("dialog", { name: "Estimate an attack" }));
        await user.selectOptions(dialog.getByLabelText("War type"), "ORD");
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        await user.click(await dialog.findByRole("button", { name: "Compare all" }));
        const matrix = within(dialog.getByRole("table", { name: /Losses by outcome/ }));
        expect(matrix.getAllByRole("columnheader").slice(1).map(header => header.textContent)).toEqual([
            "Immense triumph: 25.00%", "Moderate success: 50.00%", "Pyrrhic victory: 24.99%", "Utter failure: 0.01%",
        ]);
        const noLosses = matrix.getAllByText("None");
        expect(noLosses).toHaveLength(2);
        expect(noLosses.map(value => value.closest("td")?.rowSpan)).toEqual([2, 3]);
        const money = within(matrix.getByRole("row", { name: /^Money/ }));
        expect(money.getAllByText("$6,172,839")).toHaveLength(2);
        expect(money.getByText("$12,345,678")).toBeTruthy();
        const defenders = within(matrix.getAllByRole("row", { name: /^Soldiers/ })[1]);
        expect(defenders.getAllByText("0", { exact: true })).toHaveLength(3);
        expect(defenders.getByText("$0", { exact: true })).toBeTruthy();
        expect(defenders.getByText("Not listed")).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("shows a calculator rejection without pretending it is a possible outcome; allows correction", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framedResponse({ content: "Attacker cannot use NUKE with current units/projects.", success: false }));
        vi.stubGlobal("fetch", fetchMock);
        mount();
        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: "Estimate attack on Selected candidate" }));
        const dialog = within(screen.getByRole("dialog", { name: "Estimate an attack" }));
        await user.selectOptions(dialog.getByLabelText("Attack"), "NUKE");
        await user.selectOptions(dialog.getByLabelText("War type"), "RAID");
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        expect((await dialog.findByRole("alert")).textContent).toContain("Attacker cannot use NUKE with current units/projects.");
        await user.selectOptions(dialog.getByLabelText("Attack"), "GROUND");
        expect(dialog.queryByRole("alert")).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it("keeps a changed calculator shape readable without a partial odds or losses display", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framedResponse({ content: conventional + "\nUnrecognized condition: unavailable", success: true }));
        vi.stubGlobal("fetch", fetchMock);
        mount();
        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: "Estimate attack on Selected candidate" }));
        const dialog = within(screen.getByRole("dialog", { name: "Estimate an attack" }));
        await user.selectOptions(dialog.getByLabelText("War type"), "ORD");
        await user.click(dialog.getByRole("button", { name: "Run estimate" }));
        expect(await dialog.findByText(/Unrecognized condition: unavailable/)).toBeTruthy();
        expect(dialog.queryByRole("region", { name: "Outcome odds" })).toBeNull();
        expect(dialog.queryByRole("button", { name: "Compare all" })).toBeNull();
    });

});
