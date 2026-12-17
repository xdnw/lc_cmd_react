import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import BlockadeFinderResult from "./BlockadeFinderResult";
import BlockadeFinderForm from "./BlockadeFinderForm";

const state = vi.hoisted(() => ({
    session: { nation: 92002, nation_name: "Northglass", guild: "123" },
    allowed: true,
    command: vi.fn(),
    permission: vi.fn(),
}));
vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: state.session }) }));
vi.mock("@/utils/PermUtil", () => ({ usePermission: (path: string[], options: unknown) => {
    state.permission(path, options);
    return { permission: { success: state.allowed } };
} }));
vi.mock("@tanstack/react-query", async importOriginal => ({
    ...await importOriginal<typeof import("@tanstack/react-query")>(),
    useQuery: () => ({ data: { data: { cells: [["id","name","allianceId","alliance"], [92001,"Alder Reach",91001,"Copper Coast"],[92007,"Iron Shoals",91002,"Harbor Council"]] } } }),
}));
vi.mock("./FinderNationInspect", () => ({ default: ({ nation }: { nation: string }) => <span>{nation}</span> }));
vi.mock("@/components/cmd/PlaceholderExpressionInput", () => ({ default: () => <input aria-label="Countering nations" /> }));
vi.mock("@/components/cmd/ArgInput", () => ({ default: () => null }));
vi.mock("@/components/cmd/CommandDialogForm", () => ({ default: (props: {
    commandPath: string[]; runLabel: string; initialValues?: Record<string, string>;
    draftError?: (values: Record<string, string>) => string | undefined;
    children?: (ctx: {output: Record<string, string>; setOutput: () => void}) => React.ReactNode;
}) => {
    state.command(props.commandPath, props.initialValues, props.draftError);
    return <>{props.children?.({ output: props.initialValues ?? {}, setOutput: () => undefined })}<button>{props.runLabel}</button></>;
} }));

const military = "``` 1200 ns | 10 🏙 |  20000 💂 |  1200 ⚙ |   500 ✈ |  100 ⛵ | 1 🗡 | 2 🛡``` ";
const raw = { content: "**ALLY **<https://politicsandwar.com/nation/id=92001> | Copper Coast\n" + military + "------\n" +
    "**Enemy**: <https://politicsandwar.com/nation/war/declare/id=92007> | <https://politicsandwar.com/alliance/id=91002>\n" +
    military + "- Another attacker has 65% to break blockade\n- You have 89.5% to break blockade\n`note: 3.4x ships`", success: true };
const result: CommandActionResult = {status: "success", raw, messages: [raw]};
const renderResult = (draftChanged = false) => <BlockadeFinderResult result={result} values={{ myShips: "250" }} draftChanged={draftChanged}>Raw response</BlockadeFinderResult>;

describe("blockade helper and counter continuity", () => {
    it("identifies the signed-in helper in criteria, with no actor override", () => {
        render(<BlockadeFinderForm initialValues={{}} />);
        expect(screen.getByText("Northglass", {exact: true})).toBeTruthy();
        expect(screen.getByLabelText("Ships to use")).toHaveProperty("placeholder", "Current");
        expect(state.command.mock.lastCall?.[0]).toEqual(["war","blockade","find"]);
    });

    it("uses an anonymous fleet estimate and the existing exact enemy counter criteria", () => {
        state.allowed = true;
        render(renderResult());
        expect(screen.getByText("Northglass", {exact: true})).toBeTruthy();
        expect(screen.getByText(/250 ships assumed/)).toBeTruthy();
        expect(screen.getByText("89.5%", {exact: true})).toBeTruthy();
        expect(screen.getByText("65% max fleet")).toHaveProperty("title", expect.stringContaining("largest fleet"));
        expect(state.permission).toHaveBeenCalledWith(["war","counter","nation"], {enabled:true});
        fireEvent.click(screen.getByRole("button", {name:"Find counters for Iron Shoals"}));
        const dialog = screen.getByRole("dialog", {name:"Coordinate · Iron Shoals"});
        expect(within(dialog).getByLabelText("Hide weaker nations")).toBeTruthy();
        expect(within(dialog).getByRole("button", {name:"Find war counters"})).toBeTruthy();
        const call = state.command.mock.lastCall!;
        expect(call[0]).toEqual(["war","counter","nation"]);
        expect(call[1]).toEqual({target:"nation:92007"});
        expect(call[2]({target:"nation:92001"})).toMatch(/Opponent changed/);
        fireEvent.click(within(dialog).getByRole("button", {name:"Close"}));
        expect(screen.getByRole("button", {name:"Find counters for Iron Shoals"})).toBeTruthy();
    });

    it("retains the applied comparison while hiding unauthorized or stale continuations", () => {
        state.allowed = false;
        const { rerender } = render(renderResult());
        expect(screen.queryByRole("button", {name:/Find counters for/})).toBeNull();
        expect(screen.getByRole("link", {name:"Declare on Iron Shoals in P&W"})).toHaveProperty("href", "https://politicsandwar.com/nation/war/declare/id=92007");
        state.allowed = true;
        rerender(renderResult(true));
        expect(screen.getByText(/250 ships assumed/)).toBeTruthy();
        expect(screen.queryByRole("button", {name:/Find counters for/})).toBeNull();
        expect(screen.queryByRole("link", {name:/Declare on/})).toBeNull();
    });
});
