import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ExportTable } from "./TableWithExports";
import type { DataTableStateSnapshot, TableRowSelection } from "./DataTable";
import { createInMemoryTableProvider } from "./grid/providers/inMemoryProvider";

const queryState: DataTableStateSnapshot["queryState"] = {
    sort: { key: "score", dir: "desc" },
    filters: { score: ">100" },
    pageIndex: 0, pageSize: 10, viewport: { start: 0, end: 1 },
    visibleColumnKeys: ["score", "name"],
    columnOrderKeys: ["score", "name"],
    expandedRowIds: [], selectedRowIds: [1, 2],
};

function setupSnapshot() {
    const provider = createInMemoryTableProvider({
        rows: [
            { id: 1, name: "Hidden", score: 10 },
            { id: 2, name: 'North, "Coast"', score: 150 },
            { id: 3, name: "=2+2", score: 200 },
        ],
        getRowId: row => row.id,
        columns: [
            { key: "name", title: "Nation", filterable: true, sortable: "text",
                getCell: row => ({ view: { kind: "text", text: row.name }, exportText: row.name }) },
            { key: "score", title: "Score", filterable: true, sortable: "number",
                getCell: row => ({ view: { kind: "number", text: "rounded", value: row.score },
                    sortValue: row.score, exportText: String(row.score) }) },
        ],
    });
    return { provider, queryState, filteredRowIds: [3, 2] };
}

const selection: TableRowSelection = {
    selectedIds: new Set([1, 2]),
    onSelectedIdsChange: vi.fn(),
    copySelection: { label: "Copy selected nations", serialize: ids => [...ids].join(",") },
};

describe("shared table export", () => {
    it("copies all applied rows, not just checked or viewport rows, and only reports success after clipboard resolves", async () => {
        const user = userEvent.setup();
        let resolve!: () => void;
        const write = vi.spyOn(navigator.clipboard, "writeText").mockImplementation(() => new Promise<void>(done => { resolve = done; }));
        const snapshot = setupSnapshot();
        const exported = vi.spyOn(snapshot.provider, "exportRows");
        render(<ExportTable exportState={snapshot} rowSelection={selection} />);
        await user.click(screen.getByRole("button", { name: "Export" }));
        await user.click(await screen.findByRole("menuitem", { name: "Copy CSV" }));
        await waitFor(() => expect(write).toHaveBeenCalledWith("Score,Nation\r\n200,'=2+2\r\n150,\"North, \"\"Coast\"\"\""));
        expect(exported).toHaveBeenCalledWith(queryState);
        expect(screen.queryByText("Copied CSV")).toBeNull();
        await act(async () => resolve());
        expect(await screen.findByText("Copied CSV")).toBeTruthy();
        expect(screen.queryByRole("dialog")).toBeNull();
        write.mockRestore();
    });

    it("copies checked identities and the source expression exactly, without exporting rows", async () => {
        const user = userEvent.setup();
        const write = vi.spyOn(navigator.clipboard, "writeText");
        const snapshot = setupSnapshot();
        const exported = vi.spyOn(snapshot.provider, "exportRows");
        const source = '{"selection":"AA:91001, #name=North, Coast","modifier":"a, b"}';
        render(<ExportTable exportState={snapshot} rowSelection={selection} sourceSelection={{ value: source }} />);
        await user.click(screen.getByRole("button", { name: "Export" }));
        await user.click(await screen.findByRole("menuitem", { name: "Copy selected nations" }));
        expect(write).toHaveBeenLastCalledWith("1,2");
        await screen.findByText("Copied selection");
        await user.click(screen.getByRole("button", { name: "Export" }));
        await user.click(await screen.findByRole("menuitem", { name: "Copy source selection" }));
        expect(write).toHaveBeenLastCalledWith(source);
        expect(exported).not.toHaveBeenCalled();
        write.mockRestore();
    });

    it("exports exact selected data including filtered rows, with committed column order", async () => {
        const user = userEvent.setup();
        const write = vi.spyOn(navigator.clipboard, "writeText");
        const snapshot = setupSnapshot();
        render(<ExportTable exportState={{ ...snapshot, queryState: { ...queryState, matchingRowIds: [3, 2] } }} rowSelection={selection} />);
        await user.click(screen.getByRole("button", { name: "Export" }));
        await user.click(await screen.findByRole("menuitem", { name: "Copy selected CSV" }));
        await waitFor(() => expect(write).toHaveBeenCalledWith('Score,Nation\r\n150,"North, ""Coast"""\r\n10,Hidden'));
        expect(await screen.findByText("Copied CSV")).toBeTruthy();
        write.mockRestore();
    });

    it("rejects unavailable checked records rather than copying a partial export", async () => {
        const user = userEvent.setup();
        const write = vi.spyOn(navigator.clipboard, "writeText");
        render(<ExportTable exportState={setupSnapshot()} rowSelection={{ ...selection, selectedIds: new Set([1, 99]) }} />);
        await user.click(screen.getByRole("button", { name: "Export" }));
        await user.click(await screen.findByRole("menuitem", { name: "Copy selected CSV" }));
        expect(await screen.findByText(/Some selected records are unavailable/)).toBeTruthy();
        expect(write).not.toHaveBeenCalled();
        write.mockRestore();
    });

    it("reports a rejected clipboard write without success and allows retry", async () => {
        const user = userEvent.setup();
        const write = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("Denied"));
        render(<ExportTable exportState={setupSnapshot()} />);
        const trigger = screen.getByRole("button", { name: "Export" });
        await user.click(trigger);
        await user.click(await screen.findByRole("menuitem", { name: "Copy TSV" }));
        expect(await screen.findByText("Could not copy table. Try Download.")).toBeTruthy();
        expect(screen.queryByText("Copied TSV")).toBeNull();
        await user.click(trigger);
        await user.click(await screen.findByRole("menuitem", { name: "Copy TSV" }));
        expect(await screen.findByText("Copied TSV")).toBeTruthy();
        write.mockRestore();
    });

    it("does not offer table data before a result exists, and disables empty checked selection", async () => {
        const user = userEvent.setup();
        render(<ExportTable rowSelection={{ ...selection, selectedIds: new Set() }} />);
        await user.click(screen.getByRole("button", { name: "Export" }));
        expect(screen.queryByRole("menuitem", { name: "Copy CSV" })).toBeNull();
        expect((await screen.findByRole("menuitem", { name: "Copy selected nations" })).getAttribute("aria-disabled")).toBe("true");
    });
});
