import type { ComponentType, HTMLAttributes, Key, ReactNode, TableHTMLAttributes } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { WebSession, WebTable } from "@/lib/apitypes";
import { RECORDS, TABLE } from "@/lib/endpoints";
import Records, { RecordsView } from "./index";
import { defaultFilters, exportRows, filterRecords, readRecords, recordsRoute, counterpart, partyLookupRequests, resolvePartyNames } from "./recordsModel";
import { serializeDelimited } from "@/utils/delimitedExport";
import { createInMemoryDataTableModel } from "@/pages/custom_table/inMemoryTableModel";
import type { TableQueryState } from "@/pages/custom_table/grid/types";
import { defaultRecordGridColumns, getRecordGridId, projectRecordGridRows, recordGridColumns, recordResourceCell } from "./recordsGrid";

const { useSession, bulkQueryOptions } = vi.hoisted(() => ({ useSession: vi.fn(), bulkQueryOptions: vi.fn() }));
vi.mock("@/components/api/SessionContext", () => ({ useSession }));
vi.mock("@/lib/queries", () => ({ bulkQueryOptions }));

vi.mock("react-virtuoso", () => ({
    TableVirtuoso: ({ totalCount, fixedHeaderContent, itemContent, components, computeItemKey }: {
        totalCount: number; fixedHeaderContent: () => ReactNode; itemContent: (index: number) => ReactNode;
        computeItemKey?: (index: number) => Key;
        components?: {
            Table?: ComponentType<TableHTMLAttributes<HTMLTableElement>>;
            TableRow?: ComponentType<HTMLAttributes<HTMLTableRowElement>>;
        };
    }) => {
        const Table = components?.Table ?? "table";
        const Row = components?.TableRow ?? "tr";
        return <Table><thead>{fixedHeaderContent()}</thead><tbody>
            {Array.from({ length: totalCount }, (_, index) => <Row key={computeItemKey?.(index) ?? index} data-index={index}>{itemContent(index)}</Row>)}
        </tbody></Table>;
    },
}));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));

const session: WebSession = { nation: 32, nation_name: "Mira Bay", alliance: 21, alliance_name: "Copper Coast", guild: "987654321987654321", guild_name: "Home", guild_alliances: [21], guild_alliances_names: ["Copper Coast"], expires: 0, delegates_to: 0, fa_server: 0, ma_server: 0 };
const header = ["id", "type", "date", "sender_id", "sender_type", "receiver_id", "receiver_type", "banker", "note", "FOOD", "MONEY", "STEEL"];
const rows = [
    [99, "BANK", "2026-12-15 09:43:12", "21", 2, "32", 1, 81, new Uint8Array([3,0]), 23, 1200000.25, 0],
    [-1, "INTERNAL", "2026-12-13 10:00:00", "987654321987654321", 3, "32", 1, 0, "#grant City funds, \"phase 2\"\nNext line", 0, -1000.5, 0],
    [-1, "INTERNAL", "2026-10-01 00:00:00", "32", 1, "42", 4, 32, "#tax", 0, 0, 17],
];
const table: WebTable = { cells: [header, ...rows] };

function renderView(view: ReactNode) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(view, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}

describe("records data", () => {
    it("resolves schema by actual header, preserves exact entity IDs, signs, raw and decoded notes and nonunique internal IDs", () => {
        const model = readRecords(table, session);
        expect(model.rows.map(r => r.id)).toEqual(["99", "-1", "-1"]);
        expect(model.rows[0].note.text).toBe("#deposit");
        expect(model.rows[0].sender.label).toBe("Copper Coast");
        expect(model.rows[1].sender.id).toBe("987654321987654321");
        expect(model.rows[1].sender.url).toBeUndefined();
        expect(model.rows[1].resources[1].value).toBe(-1000.5);
        expect(model.rows[2].receiver.label).toBe("Tax bracket #42");
        expect(model.rows[1].key).not.toBe(model.rows[2].key);
        expect(readRecords({ cells: [header, rows[1], rows[1]] }, session).rows.map(r => r.key)).toHaveLength(2);
        expect(new Set(readRecords({ cells: [header, rows[1], rows[1]] }, session).rows.map(r => r.key)).size).toBe(2);
        expect(() => readRecords({ cells: [header, [1]] }, session)).toThrow(/incomplete/);
    });

    it("filters the returned rows by decoded note, party, period, type and resource, and exports the entire matching set", () => {
        const model = readRecords(table, session);
        const now = Date.parse("2026-12-16T00:00:00Z");
        const matches = (update: Partial<typeof defaultFilters>) => filterRecords(model.rows, { ...defaultFilters, ...update }, now);
        expect(matches({ search: "COPPER #deposit", period: "7", resource: "FOOD" }).map(r => r.id)).toEqual(["99"]);
        expect(matches({ resource: "STEEL", period: "30" })).toEqual([]);
        expect(matches({ type: "INTERNAL" }).map(r => r.date)).toEqual(["2026-12-13 10:00:00", "2026-10-01 00:00:00"]);
        const cells = exportRows(model, matches({ type: "INTERNAL" }));
        expect(cells[0]).toEqual([...header, "note_bytes"]);
        expect(cells[1][3]).toBe("987654321987654321");
        expect(cells[1][8]).toBe(rows[1][8]);
        expect(cells[1][10]).toBe("-1000.5");
        expect(serializeDelimited(cells, ",")).toContain('"#grant City funds, ""phase 2""\nNext line"');
        expect(exportRows(model, matches({ search: "#deposit" }))[1][header.length]).toBe("[3,0]");
        expect(serializeDelimited([["=1+1", "-1000.5"]], ",")).toBe(" '=1+1,-1000.5".trim());
    });

    it("filters exact note tags independent of transfer origin and relative to the inspected nation", () => {
        const city = [100, "BANK", "2026-12-15 10:00:00", "21", 2, "42", 1, 81, "#city=17", 0, 1200, 0];
        const manual = [101, ...city.slice(1, 8), "#city=16 #grant", ...city.slice(9)];
        const different = [102, ...city.slice(1, 8), "#cityfund", ...city.slice(9)];
        const outgoing = [103, "BANK", city[2], "42", 1, "21", 2, 81, "#city", 0, 1200, 0];
        const model = readRecords({ cells: [header, city, manual, different, outgoing] }, session, "42");
        expect(filterRecords(model.rows, { ...defaultFilters, note: "city", direction: "incoming" }, Date.now(), model.subjectNationId).map(row => row.id)).toEqual(["100", "101"]);
        expect(counterpart(model.rows[0], model.subjectNationId).direction).toBe("From");
        expect(recordsRoute(new URLSearchParams("nation=42&note=%23CITY&direction=incoming"), 32)?.filters.note).toBe("city");
        expect(recordsRoute(new URLSearchParams("nation=foo"), 32)).toBeUndefined();
        expect(recordsRoute(new URLSearchParams("nation=42&nation=32"), 32)).toBeUndefined();
    });
});

function detailToggle(rowId: string, open = false) {
    return screen.getByRole("button", { name: `${open ? "Hide" : "Show"} details for ${rowId}` });
}

describe("records comparison provider", () => {
    it("keeps stable duplicate occurrences and sorts finite signed resource amounts numerically with unknowns last", async () => {
        const fixtures = [
            [100, ...rows[0].slice(1, 11), 100],
            [101, ...rows[0].slice(1, 11), -20],
            [102, ...rows[0].slice(1, 11), 0],
            [103, ...rows[0].slice(1, 11), null],
            [104, ...rows[0].slice(1, 11), "unknown"],
            [100, ...rows[0].slice(1, 11), 100],
        ];
        const model = readRecords({ cells: [header, ...fixtures] }, session);
        const cols = recordGridColumns(model.resourceKeys, model.subjectNationId, new Map(model.rows.map(row => [row.key, row])));
        const data = projectRecordGridRows(model.rows);
        const { provider } = createInMemoryDataTableModel({ data, columnsInfo: cols, getRowId: getRecordGridId });
        const boot = await provider.bootstrap();
        const state: TableQueryState = {
            sort: { key: "resource:STEEL", dir: "desc" }, filters: {}, pageIndex: 0, pageSize: "all",
            visibleColumnKeys: boot.defaultVisibleColumnKeys, columnOrderKeys: boot.defaultVisibleColumnKeys,
            expandedRowIds: [], selectedRowIds: [],
        };
        const result = await provider.query(state);
        const ordered = result.rows.map(row => row.cells["resource:STEEL"].exportText);
        expect(ordered).toEqual(["100", "100", "0", "-20", "", "unknown"]);
        expect(new Set(result.rows.map(row => row.id)).size).toBe(6);
        expect((await provider.query({ ...state, sort: { key: "resource:STEEL", dir: "asc" } })).rows.map(row => row.cells["resource:STEEL"].exportText))
            .toEqual(["-20", "0", "100", "100", "", "unknown"]);
        expect((await provider.query({ ...state, viewport: { start: 1, end: 2 } })).filteredRowIds).toEqual(result.filteredRowIds);
        expect(defaultRecordGridColumns(cols).map(col => col.columnId)).toContain("resource:STEEL");
    });
});

describe("compact transaction values", () => {
    it("uses abbreviated narrow display only, retaining exact signed typed values", () => {
        const cell = recordResourceCell("MONEY", -12345678.125);
        expect(cell.view).toMatchObject({ kind: "money", text: "-$12,345,678.125", narrowText: "-$12.35M", value: -12345678.125 });
        expect(cell.sortValue).toBe(-12345678.125);
        expect(cell.exportText).toBe("-12345678.125");
        expect(cell.inspectText).toBe("-$12,345,678.125");
        expect(recordResourceCell("MUNITIONS", null).view).toEqual({kind: "empty"});
    });
});

describe("records activity", () => {
    it("uses shared columns for the sought resource and retains exact selected-record inspection", async () => {
        const user = userEvent.setup();
        const multi: WebTable = { cells: [[...header, "GASOLINE", "MUNITIONS"], [99, "BANK", "2026-12-15 09:43:12", "21", 2, "32", 1, 81, new Uint8Array([3, 0]), 23, 1200000.25, 17, 444, 555]] };
        renderView(<RecordsView table={multi} session={session} />);
        await screen.findByRole("columnheader", { name: "Steel" });
        expect(screen.queryByRole("columnheader", { name: "Munitions" })).toBeNull();
        expect(screen.getByText("↙ From")).toBeTruthy();
        expect(screen.getByText("Copper Coast")).toBeTruthy();
        await user.selectOptions(screen.getByRole("combobox", { name: "Resource" }), "MUNITIONS");
        expect(await screen.findByRole("columnheader", { name: "Munitions" })).toBeTruthy();
        const headers = screen.getAllByRole("columnheader");
        expect(headers.indexOf(screen.getByRole("columnheader", {name: "Munitions"}))).toBeLessThan(headers.indexOf(screen.getByRole("columnheader", {name: "Money"})));
        await user.selectOptions(screen.getByRole("combobox", { name: "Resource" }), "STEEL");
        await waitFor(() => {
            const ordered = screen.getAllByRole("columnheader");
            expect(ordered.indexOf(screen.getByRole("columnheader", {name: "Steel"}))).toBeLessThan(ordered.indexOf(screen.getByRole("columnheader", {name: "Munitions"})));
        });
        await user.selectOptions(screen.getByRole("combobox", { name: "Resource" }), "MUNITIONS");
        expect(await screen.findByText("555")).toBeTruthy();
        const record = readRecords(multi, session).rows[0];
        await user.click(detailToggle(record.key));
        expect(screen.getAllByText("$1,200,000.25").length).toBeGreaterThan(1);
        expect(screen.getByTitle("Record ID").textContent).toBe("#99");
        expect(screen.getByRole("link", { name: "Copper Coast" }).getAttribute("href")).toBe("https://politicsandwar.com/alliance/id=21");
        expect(screen.getByRole("button", { name: "Copy raw record" })).toBeTruthy();
    });

    it("uses the shared expansion, retains full note bytes and copies the raw record", async () => {
        const user = userEvent.setup();
        renderView(<RecordsView table={table} session={session} />);
        await screen.findAllByText("↙ From");
        const record = readRecords(table, session).rows[0];
        const trigger = detailToggle(record.key);
        trigger.focus();
        await user.keyboard("{Enter}");
        expect(detailToggle(record.key, true)).toBe(document.activeElement);
        expect(screen.getByText("09:43:12 UTC")).toBeTruthy();
        expect(screen.getByText("Alliance #21")).toBeTruthy();
        expect(screen.queryByText("Steel", { exact: true, selector: "dt" })).toBeNull();
        await user.click(screen.getByRole("button", { name: "All amounts" }));
        expect(screen.getByText("Steel", { selector: "dt" }).parentElement?.textContent).toBe("Steel0");
        await user.click(screen.getByRole("button", { name: /^Copy note$/ }));
        expect(await navigator.clipboard.readText()).toBe("#deposit");
        await user.click(screen.getByRole("button", { name: /^Note bytes$/ }));
        expect(screen.getByText("[3,0]")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Copy note bytes" }));
        expect(await navigator.clipboard.readText()).toBe("[3,0]");
        await user.click(screen.getByRole("button", { name: "Copy raw record" }));
        expect(JSON.parse(await navigator.clipboard.readText())[8]).toEqual([3,0]);
        await user.click(detailToggle(record.key, true));
        expect(screen.queryByRole("button", { name: "Copy raw record" })).toBeNull();
    });

    it("looks up distinct unknown game parties and keeps legitimate duplicate records searchable", async () => {
        const user = userEvent.setup();
        const other = [100, "BANK", "2026-12-14 10:00:00", "555", 2, "32", 1, 81, null, 3, 0, 0];
        const model = readRecords({ cells: [header, other, [...other]] }, session);
        const requests = partyLookupRequests(model);
        expect(requests).toHaveLength(1);
        expect(requests[0].args).toEqual({ type: "DBAlliance", selection_str: "AA:555", columns: ["{getid}", "{getname}"] });
        const lookup: WebTable = { cells: [["id", "name"], [555, "Offshore Haven"], [999, "Unexpected"]] };
        expect(resolvePartyNames(model, [{ request: requests[0], table: lookup }]).rows[0].sender.label).toBe("Offshore Haven");
        bulkQueryOptions.mockImplementation((endpoint, args) => ({ queryKey: [endpoint.name, args], queryFn: async () => ({ data: lookup }) }));
        renderView(<RecordsView table={{ cells: [header, other, [...other]] }} session={session} />);
        expect(await screen.findAllByText("Offshore Haven")).toHaveLength(2);
        await user.type(screen.getByRole("searchbox"), "Offshore Haven");
        await waitFor(() => expect(screen.getAllByRole("button", { name: /^Show details for / })).toHaveLength(2));
        expect(bulkQueryOptions).toHaveBeenCalledWith(TABLE.endpoint, requests[0].args);
        expect(counterpart(model.rows[0], model.subjectNationId).direction).toBe("From");
    });

    it("preserves exact selected record and search context across a refresh; exports current filtered data", async () => {
        const user = userEvent.setup();
        const { rerender } = renderView(<RecordsView table={table} session={session} />);
        const search = screen.getByRole("searchbox", { name: "Search records" });
        await user.type(search, "phase 2");
        expect(screen.getByText("1 of 3 records")).toBeTruthy();
        const record = readRecords(table, session).rows[1];
        await waitFor(() => expect(detailToggle(record.key)).toBeTruthy());
        await user.click(detailToggle(record.key));
        expect(screen.getByTitle("Record ID").textContent).toBe("#-1");
        expect(screen.getByText("10:00:00 UTC")).toBeTruthy();
        rerender(<RecordsView table={{ cells: [header, [100, ...rows[0].slice(1)], ...rows] }} session={{ ...session }} />);
        await waitFor(() => expect(detailToggle(record.key, true)).toBeTruthy());
        await user.click(detailToggle(record.key, true));
        expect(screen.queryByTitle("Record ID")).toBeNull();
        expect((search as HTMLInputElement).value).toBe("phase 2");
        const trigger = screen.getByRole("button", { name: "Export" });
        trigger.focus();
        await user.keyboard("{Enter}");
        await user.click(await screen.findByRole("menuitem", { name: "Copy CSV" }));
        expect(await screen.findByText("Copied CSV.")).toBeTruthy();
        const copied = await navigator.clipboard.readText();
        expect(copied).toContain('"#grant City funds, ""phase 2""\nNext line"');
        expect(copied).toContain("987654321987654321");
        expect(copied).not.toContain("#deposit");
        await user.clear(search);
        await user.type(search, "does-not-exist");
        expect(await screen.findByText("No data to display")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Clear filters" }));
        await waitFor(() => expect(screen.getAllByRole("button", { name: /^Show details for / })).toHaveLength(4));
    });

    it("uses omitted nation for self and does not expose data when scope is unavailable", async () => {
        useSession.mockReturnValue({ session, scopeVersion: 1 });
        bulkQueryOptions.mockImplementation(() => ({ queryKey: ["records", {}], queryFn: async () => ({ data: table }) }));
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const app = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={["/records?nation=32"]}><Records /></MemoryRouter></QueryClientProvider>;
        const { rerender } = render(app());
        expect(await screen.findByRole("heading", { name: "My transactions" })).toBeTruthy();
        await screen.findByText("#deposit");
        expect(bulkQueryOptions).toHaveBeenCalledWith(RECORDS.endpoint, {});
        expect(screen.getByRole("link", { name: "My bank" }).getAttribute("href")).toBe("/balance/self");
        useSession.mockReturnValue({ session: null, scopeVersion: 2, scopeUnavailable: true });
        rerender(app());
        expect(screen.queryByRole("button", { name: /^Show details for / })).toBeNull();
        client.clear();
    });

    it("reads exact inspected nation without self fallback and applies the route note context", async () => {
        useSession.mockReturnValue({ session, scopeVersion: 1 });
        const city = [100, "BANK", "2026-12-15 10:00:00", "21", 2, "42", 1, 81, "#city=17", 0, 1200, 0];
        const tax = [101, ...city.slice(1, 8), "#tax", ...city.slice(9)];
        bulkQueryOptions.mockImplementation((endpoint, args) => ({ queryKey: [endpoint.name, args], queryFn: async () => ({ data: endpoint === RECORDS.endpoint ? { cells: [header, city, tax] } : { cells: [["id", "name"], [42, "Inspected"]] } }) }));
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/records?nation=42&note=city&direction=incoming"]}><Records /></MemoryRouter></QueryClientProvider>);
        expect(await screen.findByRole("heading", { name: "Transactions" })).toBeTruthy();
        expect(await screen.findByText("#city=17")).toBeTruthy();
        expect(screen.getByText("1 of 2 records")).toBeTruthy();
        expect(screen.queryByRole("cell", { name: "#tax" })).toBeNull();
        expect(bulkQueryOptions).toHaveBeenCalledWith(RECORDS.endpoint, { nation: "42" });
        expect((screen.getByRole("combobox", { name: "Note tag" }) as HTMLSelectElement).value).toBe("city");
        client.clear();
    });
});
