/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ColumnEditor from "./ColumnEditor";
import { TableColumnCustomizationDialog, TableColumnEditDialog } from "./TableColumnCustomizationDialog";
import type { TableColumnCustomizationItem } from "./TableToolbar";
import type { OrderIdx } from "./DataTable";

vi.mock("../../lib/layouts", () => ({ DEFAULT_TABS: {} }));

// The shared expression input has its own parser and suggestion tests. This
// suite covers the editor's real form, paste, ordered map and sort mutations.
vi.mock("@/components/cmd/PlaceholderExpressionInput", () => ({
    default: ({ initialValue, setOutputValue, inputProps }: {
        initialValue: string;
        setOutputValue: (name: string, value: string) => void;
        inputProps: React.InputHTMLAttributes<HTMLInputElement>;
    }) => <input {...inputProps} value={initialValue} onChange={event => setOutputValue("", event.target.value)} />,
}));

vi.mock("@/components/cmd/PlaceholderCommandPickerDialog", () => ({
    default: ({ open, onOpenChange, onInsert }: {
        open: boolean;
        onOpenChange: (open: boolean) => void;
        onInsert: (value: string) => void;
    }) => open && <div role="dialog" aria-label="Choose placeholder">
        <button type="button" onClick={() => { onInsert("{getleader}"); onOpenChange(false); }}>getleader</button>
    </div>,
}));

const initialColumns = () => new Map<string, string | null>([
    ["{getnation}", "Nation"], ["{getcities}", "Cities"], ["{getscore}", "Score"],
]);
type Sort = OrderIdx | OrderIdx[] | undefined;

function Subject({ compact = false }: { compact?: boolean } = {}) {
    const [columns, setColumns] = useState(initialColumns);
    const [sort, setSort] = useState<Sort>({ idx: 0, dir: "asc" });
    return <>
        <ColumnEditor compact={compact} type="DBNation" columns={columns} sort={sort} onSortChange={setSort}
            onColumnsChange={(next, nextSort) => { setColumns(next); setSort(nextSort); }} />
        <output data-testid="query">{JSON.stringify({ columns: Array.from(columns), sort })}</output>
    </>;
}
const query = () => JSON.parse(screen.getByTestId("query").textContent!);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const edit = (label: string) => click(`Edit column ${label}`);
const panel = () => within(screen.getByRole("form", { name: "Edit column" }));

describe("ColumnEditor", () => {
    it("keeps direct column editing and picking in reach with expert controls collapsed", () => {
        render(<Subject compact />);
        expect(screen.getByLabelText("Add column expression").closest("[hidden]")).not.toBeNull();
        click("Edit column Cities");
        expect(panel().getByLabelText("Expression")).toHaveProperty("value", "{getcities}");
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "City count" } });
        click("Save column");
        expect(query().columns[1]).toEqual(["{getcities}", "City count"]);
        click("+ Column");
        click("getleader");
        expect(query().columns[3]).toEqual(["{getleader}", null]);
        click(/^Columns 4$/);
        const input = screen.getByLabelText("Add column expression");
        expect(input.closest("[hidden]")).toBeNull();
        fireEvent.change(input, { target: { value: "{getactive_m};Activity" } });
        click(/^Columns 4$/);
        expect(input.closest("[hidden]")).toBeNull(); // unsubmitted literal input is not hidden
        click("Add");
        expect(query().columns[4]).toEqual(["{getactive_m}", "Activity"]);
        click(/^Columns 5$/);
        expect(input.closest("[hidden]")).not.toBeNull();
    });
    it("supports normal keyboard focus and form submission without a Tab trap", async () => {
        const user = userEvent.setup();
        render(<Subject />);
        const add = screen.getByLabelText("Add column expression");
        await user.click(add);
        await user.type(add, "getleader;Leader");
        await user.tab();
        expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Add$/ }));
        await user.keyboard("{Enter}");
        expect(query().columns[3]).toEqual(["{getleader}", "Leader"]);
        const chip = screen.getByRole("button", { name: "Edit column Leader" });
        chip.focus();
        await user.keyboard("{Enter}");
        expect(document.activeElement).toBe(screen.getByRole("form", { name: "Edit column" }));
        const heading = panel().getByLabelText("Column heading (alias)");
        await user.clear(heading);
        await user.type(heading, "Ruler");
        await user.keyboard("{Enter}");
        expect(query().columns[3]).toEqual(["{getleader}", "Ruler"]);
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit column Ruler" }));
    });
    it("adds a browsed placeholder directly, without replacing a typed expression", () => {
        render(<Subject />);
        const input = screen.getByLabelText("Add column expression");
        fireEvent.change(input, { target: { value: "{getactive_m};Inactive" } });
        click("+ Column");
        click("getleader");
        expect(query().columns[3]).toEqual(["{getleader}", null]);
        expect(input).toHaveProperty("value", "{getactive_m};Inactive");
        click("Add");
        expect(query().columns[4]).toEqual(["{getactive_m}", "Inactive"]);
        click("+ Column");
        click("getleader");
        expect(query().columns).toHaveLength(5);
        expect(screen.getByText(/Already added:/)).toBeTruthy();
    });

    it("chooses a replacement expression without changing the draft column until save", () => {
        render(<Subject />);
        edit("Nation");
        click("Choose measure");
        click("getleader");
        expect(panel().getByLabelText("Expression")).toHaveProperty("value", "{getleader}");
        expect(query().columns[0]).toEqual(["{getnation}", "Nation"]);
        click("Save column");
        expect(query().columns[0]).toEqual(["{getleader}", "Nation"]);
        expect(query().sort).toEqual({ idx: 0, dir: "asc" });
    });

    it("adds primary and secondary sorts without special-casing column zero; cycles independently", () => {
        render(<Subject />);
        click(/^Sort Score:/);
        expect(query().sort).toEqual([{ idx: 0, dir: "asc" }, { idx: 2, dir: "asc" }]);
        click(/^Sort Nation:/);
        expect(query().sort).toEqual([{ idx: 0, dir: "desc" }, { idx: 2, dir: "asc" }]);
        click(/^Sort Nation:/);
        expect(query().sort).toEqual({ idx: 2, dir: "asc" });
        click("Clear sorting");
        expect(query().sort).toBeUndefined();
    });

    it("replaces the expression in its position, sets or clears alias and preserves sort; rejects duplicates", () => {
        render(<Subject />);
        edit("Nation");
        const expression = panel().getByLabelText("Expression");
        fireEvent.change(expression, { target: { value: "getcities" } });
        click("Save column");
        expect(screen.getByRole("alert").textContent).toMatch(/already a column/);
        expect(query().columns).toEqual(Array.from(initialColumns()));
        fireEvent.change(expression, { target: { value: "{getleader}" } });
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "Leader" } });
        click("Save column");
        expect(query().columns[0]).toEqual(["{getleader}", "Leader"]);
        expect(query().sort).toEqual({ idx: 0, dir: "asc" });
        expect(screen.getByRole("button", { name: "Edit column Leader" })).toBe(document.activeElement);
        edit("Leader");
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "" } });
        click("Save column");
        expect(query().columns[0]).toEqual(["{getleader}", null]);
    });

    it("moves and removes columns while keeping sorts associated with their expressions", () => {
        render(<Subject />);
        click(/^Sort Score:/);
        edit("Score");
        click("← Earlier");
        expect(query().columns.map(([key]: string[]) => key)).toEqual(["{getnation}", "{getscore}", "{getcities}"]);
        expect(query().sort).toEqual([{ idx: 0, dir: "asc" }, { idx: 1, dir: "asc" }]);
        click("← Earlier");
        expect(query().sort).toEqual([{ idx: 1, dir: "asc" }, { idx: 0, dir: "asc" }]);
        expect(screen.getByRole("button", { name: "← Earlier" })).toHaveProperty("disabled", true);
        click("Remove column Score");
        expect(query().sort).toEqual([{ idx: 0, dir: "asc" }]);
        expect(query().columns).toEqual(Array.from(initialColumns()).slice(0, 2));
        click("Clear columns");
        expect(query()).toEqual({ columns: [] });
    });

    it("drags a column to a new slot, keeping its sort and the open heading draft", () => {
        render(<Subject />);
        click(/^Sort Score:/);
        edit("Cities");
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "City count" } });
        const source = screen.getByRole("button", { name: "Edit column Score" }).parentElement!;
        const target = screen.getByRole("button", { name: "Edit column Nation" }).parentElement!;
        const dataTransfer = { setData: vi.fn(), effectAllowed: "", dropEffect: "" };
        fireEvent.dragStart(source, { dataTransfer });
        fireEvent.dragOver(target, { dataTransfer });
        fireEvent.drop(target, { dataTransfer });
        expect(query().columns.map(([key]: string[]) => key)).toEqual(["{getscore}", "{getnation}", "{getcities}"]);
        expect(query().sort).toEqual([{ idx: 1, dir: "asc" }, { idx: 0, dir: "asc" }]);
        click("Remove column Nation");
        expect(panel().getByLabelText("Column heading (alias)")).toHaveProperty("value", "City count");
        click("Save column");
        expect(query().columns).toEqual([["{getscore}", "Score"], ["{getcities}", "City count"]]);
    });

    it("pastes multiple advanced expressions and aliases, handles explicit bulk headings without erasing bare duplicate headings", () => {
        render(<Subject />);
        const input = screen.getByLabelText("Add column expression");
        fireEvent.paste(input, { clipboardData: { getData: () => "{getactive_m};Inactive\r\n{getscore}/{getcities};Score per city\n{getnation}" } });
        click("Add");
        expect(query().columns).toEqual([...initialColumns(), ["{getactive_m}", "Inactive"], ["{getscore}/{getcities}", "Score per city"]]);
        expect(screen.getByText(/Already added:/).textContent).toContain("{getnation}");
        expect(query().sort).toEqual({ idx: 0, dir: "asc" });
        fireEvent.change(input, { target: { value: "{getnation};Country" } });
        click("Add");
        expect(query().columns[0]).toEqual(["{getnation}", "Country"]);
        edit("Inactive");
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "Draft" } });
        edit("Score");
        expect(panel().getByLabelText("Column heading (alias)")).toHaveProperty("value", "Draft");
        expect(screen.getByText(/Save or cancel the current edit/)).toBeTruthy();
        click("Cancel");
        expect(query().columns[3]).toEqual(["{getactive_m}", "Inactive"]);
    });
});

describe("table column composer", () => {
    const fixed: TableColumnCustomizationItem = { id: "nation", source: "placeholder", value: "{getnation}", title: "Nation", valueEditable: false, titleEditable: false, removable: false };
    const score: TableColumnCustomizationItem = { id: "score", source: "placeholder", value: "{getscore}", title: "Score", valueEditable: true, titleEditable: true, removable: true };
    const native: TableColumnCustomizationItem = { id: "client:status", source: "client", title: "Status", value: "status", valueEditable: false, titleEditable: true, removable: true };
    const hidden: TableColumnCustomizationItem = { id: "client:age", source: "client", title: "Age", titleEditable: true, removable: true };

    it("directly edits an actual placeholder through one confirmation", () => {
        const apply = vi.fn(), close = vi.fn();
        render(<TableColumnEditDialog columnId="score" onClose={close} customization={{
            items: [fixed, score, native], availableItems: [fixed, score, native, hidden],
            composer: { placeholderType: "DBNation" }, onApply: apply,
        }} />);
        expect(panel().getByLabelText("Expression")).toHaveProperty("value", "{getscore}");
        fireEvent.change(panel().getByLabelText("Expression"), { target: { value: "{getleader}" } });
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "Ruler" } });
        expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
        click("Save column");
        expect(apply).toHaveBeenCalledWith([fixed, {...score, value:"{getleader}", rawTitle:"Ruler", title:"leader"}, native]);
        expect(close).toHaveBeenCalledOnce();
    });

    it("finite report columns are visibility choices, not a rename editor", () => {
        const apply = vi.fn();
        function Subject() {
            const [items,setItems] = useState([native]);
            return <TableColumnCustomizationDialog open onOpenChange={vi.fn()} customization={{
                items, availableItems: [native, hidden], onApply: next => { apply(next); setItems(next); },
            }} />;
        }
        render(<Subject />);
        expect(screen.queryByRole("button", { name: "+ Column" })).toBeNull();
        expect(screen.queryByLabelText("Column heading (alias)")).toBeNull();
        expect(screen.getByRole("checkbox",{name:"Status"})).toHaveProperty("disabled", true);
        fireEvent.click(screen.getByRole("checkbox",{name:"Age"}));
        expect(apply).toHaveBeenLastCalledWith([native, hidden]);
        fireEvent.click(screen.getByRole("checkbox",{name:"Status"}));
        expect(apply).toHaveBeenLastCalledWith([hidden]);
    });

    it("stages a changed expression and alias without a second confirmation, then applies both edits together", () => {
        const apply = vi.fn();
        render(<TableColumnCustomizationDialog open onOpenChange={vi.fn()} customization={{
            items: [fixed, score], composer: { placeholderType: "DBNation" }, onApply: apply,
        }} />);
        edit("Score");
        fireEvent.change(panel().getByLabelText("Expression"), { target: { value: "{getcities}" } });
        fireEvent.change(panel().getByLabelText("Column heading (alias)"), { target: { value: "Cities" } });
        expect(screen.queryByRole("button",{name:"Save column"})).toBeNull();
        fireEvent.change(screen.getByLabelText("Add column expression"), { target: { value: "{getleader};Leader" } });
        click("Add");
        expect(apply).not.toHaveBeenCalled();
        click("Apply");
        expect(apply).toHaveBeenCalledOnce();
        expect(apply.mock.calls[0][0].map((item: TableColumnCustomizationItem) => item.value)).toEqual(["{getnation}","{getcities}","{getleader}"]);
    });

    it("adds a literal placeholder in the shared columns view without a second Save", () => {
        const apply = vi.fn(), close = vi.fn();
        render(<TableColumnCustomizationDialog open onOpenChange={close} customization={{
            items: [fixed, score], composer: { placeholderType: "DBNation" }, onApply: apply,
        }} />);
        fireEvent.change(screen.getByLabelText("Add column expression"), { target: { value: "{getscore}/{getcities};Score per city" } });
        click("Add");
        expect(apply).not.toHaveBeenCalled();
        click("Apply");
        expect(apply).toHaveBeenCalledOnce();
        expect(apply.mock.calls[0][0].at(-1)).toMatchObject({value:"{getscore}/{getcities}",rawTitle:"Score per city"});
        expect(close).toHaveBeenCalledWith(false);
    });
});
