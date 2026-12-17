import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { WebSpyTarget, WebTarget } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import SpyFinderResults, { adaptSpyRows } from "./SpyFinderResults";

vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: { nation: 1 } }) }));
vi.mock("@/pages/war_finder/FinderNationInspect", () => ({ default: ({ id, nation }: { id: number; nation: string }) => <button aria-label={"Inspect " + nation} data-subject={id}>{nation}</button> }));

const op = (name: string) => COMMANDS.options.Operation.options.indexOf(name);
function spy(id: number, nation: string, patch: Partial<WebSpyTarget> = {}): WebSpyTarget {
    return { id, nation, alliance_id: 0, alliance: "", spies: 8, score: 1234, active_ms: Date.now() - 60000, color_id: 1,
        operation: op("SPIES"), safety: 2, enemy_spies: 8, attacker_spies: 20, odds: 93.625, kills: 4.72, damage: 500000.17, ...patch };
}
const actor: WebTarget = { id: 1, nation: "Actor", alliance_id: 1, alliance: "Alliance", avg_infra: 1200, cities: 10, soldier: 1000, tank: 10, aircraft: 50, ship: 5, missile: 0, nuke: 0, spies: 20, position: 3, active_ms: Date.now(), color_id: 1, beige_turns: 0, vm_turns: 0, off: 0, def: 0, score: 1200, expected: 0, actual: 0, strength: 0 };
function cell(adapted: ReturnType<typeof adaptSpyRows>, key: string, i = 0) {
    const column = adapted.columns.find(c => c.key === key)!;
    const row = adapted.rows[i];
    return column.cell!(row[column.index], { row, rowIdx: i, rowId: Number(row[0]), column, columnKey: key });
}
describe("spy materialized comparison", () => {
    it("preserves source ranking, exact quantities and unknowns, with safety ordinal labels", () => {
        const model = adaptSpyRows([spy(2, "First"), spy(3, "Second", { safety: 0, damage: -2100, enemy_spies: -1, odds: NaN, kills: 0 })], true, Date.now());
        expect(model.rows.map(row => row[0])).toEqual([2, 3]);
        expect(cell(model, "rank", 0).sortValue).toBe(1);
        expect(cell(model, "success")).toMatchObject({ view: { kind: "number", value: 93.625 }, exportText: "93.625%" });
        expect(cell(model, "damage-value")).toMatchObject({ view: { kind: "money", value: 500000.17 }, exportText: "500000.17" });
        expect(cell(model, "damage-value", 1)).toMatchObject({ view: { kind: "money", value: -2100 } });
        expect(cell(model, "safety")).toMatchObject({ view: { text: "Covert" } });
        expect(cell(model, "safety", 1)).toMatchObject({ view: { text: "Quick" } });
        expect(cell(model, "enemy-spies", 1)).toMatchObject({ view: { kind: "empty" }, sortValue: null });
        expect(cell(model, "success", 1)).toMatchObject({ view: { kind: "empty" }, sortValue: null });
        expect(cell(model, "kills", 1).sortValue).toBe(0);
    });
    it("orders columns by applied objective without changing server rank or equating mixed unit counts", () => {
        const targets = [spy(2, "First"), spy(3, "Second")];
        const single = adaptSpyRows(targets, true, Date.now(), 1, {operations: "SPIES"});
        expect(single.columns.slice(0, 3).map(c => c.key)).toEqual(["nation", "kills", "success"]);
        expect(single.columns[0].pinIdentity).toBe(true);
        const mixed = adaptSpyRows([targets[0], {...targets[1], operation: op("TANKS")}], true, Date.now(), 1, {operations: "*"});
        expect(mixed.columns.slice(0, 3).map(c => c.key)).toEqual(["nation", "damage-value", "success"]);
        expect(mixed.columns[1].title).toBe("Est. net dmg");
        expect(mixed.rows.map(row => row[1])).toEqual([1, 2]);
        const gross = adaptSpyRows(targets, true, Date.now(), 1, {operations: "*", prioritizeKills: "true"});
        expect(gross.columns[1].title).toBe("Est. gross dmg");
        expect(gross.columns[1].align).toBe("end");
        expect(cell(gross, "damage-value").sortValue).toBe(targets[0].damage);
    });
    it("does not treat intel priority as money or the DTO's zero placeholders as estimates", () => {
        const model = adaptSpyRows([spy(2, "Intel", { operation: op("INTEL"), safety: 0, odds: 0, kills: 0, enemy_spies: 0, attacker_spies: 0, damage: 12345678.9 })], true, Date.now());
        expect(model.intel).toBe(true);
        for (const key of ["success", "kills", "safety", "enemy-spies"]) expect(model.columns.map(c => c.key)).not.toContain(key);
        expect(cell(model, "intel-priority")).toMatchObject({ view: { kind: "number", value: 12345678.9 }, exportText: "12345678.9" });
    });
    it("sorts and filters in the real grid, keeps the correct target and does not apply raid blocking to spy targets", async () => {
        const targets = [spy(2, "First"), spy(3, "Second", { odds: 51.1, alliance: "Example Alliance", alliance_id: 4 })];
        render(<MemoryRouter><SpyFinderResults output={{ self: actor, targets, message: "" }} /></MemoryRouter>);
        const firstRow = () => within(screen.getAllByRole("row")[1]);
        await screen.findByRole("button", { name: "Inspect First" });
        expect(firstRow().getByRole("button", { name: "Inspect First" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: /^Success$/ }));
        fireEvent.click(await screen.findByRole("button", { name: /Success.*↓/ }));
        await waitFor(() => expect(firstRow().getByRole("button", { name: "Inspect Second" })).toBeTruthy());
        expect(firstRow().getByRole("link", { name: "Open espionage on Second in P&W" }).getAttribute("href")).toBe("https://politicsandwar.com/nation/espionage/eid=3");
        fireEvent.change(screen.getByRole("textbox", { name: "Filter returned targets" }), { target: { value: "example alliance" } });
        await waitFor(() => expect(screen.queryByRole("button", { name: "Inspect First" })).toBeNull());
        expect((await screen.findByRole("button", { name: "Inspect Second" })).getAttribute("data-subject")).toBe("3");
    });
    it("keeps the returned filter clearable when a refresh leaves one nonmatching target", async () => {
        const first = spy(2, "First");
        const second = spy(3, "Second");
        const view = (targets: WebSpyTarget[]) => <MemoryRouter><SpyFinderResults output={{self:actor, targets, message:""}} /></MemoryRouter>;
        const { rerender } = render(view([first, second]));
        await screen.findByRole("button", { name:"Inspect First" });
        fireEvent.change(screen.getByRole("textbox", {name:"Filter returned targets"}),{target:{value:"Second"}});
        await waitFor(() => expect(screen.queryByRole("button", {name:"Inspect First"})).toBeNull());
        rerender(view([first]));
        await waitFor(() => expect(screen.queryByRole("button",{name:"Inspect Second"})).toBeNull());
        const filter = screen.getByRole("textbox",{name:"Filter returned targets"});
        expect((filter as HTMLInputElement).value).toBe("Second");
        fireEvent.change(filter,{target:{value:""}});
        expect(await screen.findByRole("button",{name:"Inspect First"})).toBeTruthy();
    });
    it("withholds own-game actions for alternate actors and fences a mismatched numeric response", async () => {
        const output = { self: { ...actor, id: 9, nation: "Alternate" }, targets: [spy(2, "Target")], message: "" };
        const { unmount } = render(<MemoryRouter initialEntries={["/spy?nation=9"]}><SpyFinderResults output={output} /></MemoryRouter>);
        expect(await screen.findByRole("button", { name: "Inspect Target" })).toBeTruthy();
        expect(screen.queryByRole("link", { name: /open espionage/i })).toBeNull();
        expect(screen.getByRole("img", {name: "Alternate spies"})).toBeTruthy();
        unmount();
        render(<MemoryRouter initialEntries={["/spy?nation=8"]}><SpyFinderResults output={output} /></MemoryRouter>);
        expect(screen.getByRole("alert").textContent).toContain("Wrong acting nation returned");
        expect(screen.queryByRole("button", { name: "Inspect Target" })).toBeNull();
    });
});
