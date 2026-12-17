/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getScopeGeneration } from "@/lib/sessionScope";
import type { CommandStoreType } from "@/utils/StateUtil";
import EditRankingRoute from "./edit_ranking";
import ViewRankingRoute from "./view_ranking";

const SAMPLE_RESULT = {
  kind: "NATION_ATTRIBUTE", keyType: "NATION", keyIds: [1],
  valueColumns: [{ kind: "PRIMARY", format: "NUMBER", values: [123] }],
  sectionRanges: [{ kind: "NATIONS", rowOffset: 0, rowCount: 1 }],
  highlightedIds: [], asOfMs: 0,
};
vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: null }) }));
const mockEndpointWrapper = vi.fn();
const submit = vi.fn();
vi.mock("@/components/api/apiform", () => ({
  ApiFormHandler: ({ store, handle_response, handle_error, label }: {
    store: CommandStoreType; handle_response: (payload: unknown) => void;
    handle_error: (error: Error) => void; label: string;
  }) => <button onClick={() => {
    const query = store.getState().output;
    submit(query);
    if (query.attribute === "invalid") handle_error(new Error("Invalid measure"));
    else handle_response({ data: SAMPLE_RESULT, query });
  }}>{label}</button>,
}));
vi.mock("@/components/cmd/QueryComponent", () => ({
  CompositeQueryComponent: ({ argName, initialValue, setOutputValue }: { argName: string; initialValue: string; setOutputValue: (key: string, value: string) => void }) => <input aria-label={argName} defaultValue={initialValue} onChange={e => setOutputValue(argName, e.target.value)} />,
  default: ({ argName, initialValue, setOutputValue }: { argName: string; initialValue: string; setOutputValue: (key: string, value: string) => void }) => <input aria-label={argName} defaultValue={initialValue} onChange={e => setOutputValue(argName, e.target.value)} />,
}));
vi.mock("@/components/cmd/ArgInput", () => ({
  default: ({ argName, initialValue, setOutputValue }: {
    argName: string; initialValue: string; setOutputValue: (key: string, value: string) => void;
  }) => <input aria-label={argName} defaultValue={initialValue} onChange={e => setOutputValue(argName, e.target.value)} />,
}));
vi.mock("@/components/api/bulkwrapper", () => ({
  default: ({ args, children }: { args: Record<string, string>; children: (payload: { data: unknown }) => ReactNode }) => {
    mockEndpointWrapper(args);
    return <>{children({ data: SAMPLE_RESULT })}</>;
  },
}));
vi.mock("./RankingResultTable", () => ({
  RankingResultTable: ({ args, children }: { args: Record<string, string>; children?: ReactNode }) => <><div data-testid="ranking-result">{JSON.stringify(args)}</div>{children}</>,
}));
const mountEdit = (path: string) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/edit_ranking" element={<EditRankingRoute />} />
  <Route path="/edit_ranking/:type" element={<EditRankingRoute />} />
</Routes></MemoryRouter></QueryClientProvider>);

describe("ranking routes", () => {
  beforeEach(() => {
    window.location.hash = "";
    submit.mockClear(); mockEndpointWrapper.mockClear();
  });
  it("starts directly in a nation ranking and makes specialist queries searchable", () => {
    mountEdit("/edit_ranking");
    expect(screen.getByRole("heading", { name: "Rank nations" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Rank alliances" })).toBeTruthy();
    expect(screen.getByLabelText("nations")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Other rankings" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Find a ranking" }), { target: { value: "baseball" } });
    expect(screen.getAllByRole("link", { name: /baseball/i }).length).toBeGreaterThan(1);
    expect(screen.queryByRole("link", { name: /^Rank nations$/i })).toBeNull();
  });
  it("opens a usable editor from a bare view route rather than executing an empty query", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/view_ranking"]}><Routes><Route path="/view_ranking" element={<ViewRankingRoute />} /></Routes></MemoryRouter></QueryClientProvider>);
    expect(screen.getByRole("heading", { name: "Rank nations" })).toBeTruthy();
    expect(mockEndpointWrapper).not.toHaveBeenCalled();
  });
  it("falls back to searchable endpoint picker on an invalid key", () => {
    mountEdit("/edit_ranking/unknown");
    expect(screen.getByRole("textbox", { name: "Find a ranking" })).toBeTruthy();
  });
  it("passes filtered URL defaults, preserves advanced settings and keeps shares tied to the executed query", () => {
    window.location.hash = "#/edit_ranking/nationattributeranking?nations=12%2C34&unknown=wrong&total=true";
    mountEdit("/edit_ranking/nationattributeranking");
    expect((screen.getByLabelText("nations") as HTMLInputElement).value).toBe("12,34");
    expect(screen.getByRole("button", { name: "Clear & pick" })).toBeTruthy();
    expect((screen.getByLabelText("Measure") as HTMLSelectElement).value).toBe("{getcities}");
    expect((screen.getByLabelText("Rank by") as HTMLSelectElement).value).toBe("nation");
    fireEvent.click(screen.getByRole("button", { name: "Run ranking" }));
    expect(submit).toHaveBeenLastCalledWith({ nations: "12,34", attribute: "{getcities}", total: "True" });
    const shareHref = () => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Share" }), { key: "Enter" });
      const href = screen.getByRole("menuitem", { name: /open view/i }).getAttribute("href");
      fireEvent.keyDown(screen.getByRole("button", { name: "Share" }), { key: "Enter" });
      return href;
    };
    expect(shareHref()).toContain("nations=12%2C34");
    expect(shareHref()).not.toContain("unknown");
    fireEvent.change(screen.getByLabelText("Measure"), { target: { value: "__custom" } });
    fireEvent.change(screen.getByLabelText("attribute"), { target: { value: "invalid" } });
    expect(screen.getByRole("status").textContent).toMatch(/Unapplied changes/);
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    expect(screen.getByRole("alert").textContent).toBe("Invalid measure");
    expect(shareHref()).toContain("getcities");
    fireEvent.change(screen.getByLabelText("Measure"), { target: { value: "{getscore}" } });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(shareHref()).toContain("getscore");
  });
  it("reopens qualified nation and alliance populations in the picker rather than an expression", () => {
    window.location.hash = "#/edit_ranking/nationattributeranking?nations=nation%3A12%2CAA%3A34";
    mountEdit("/edit_ranking/nationattributeranking");
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
    expect((screen.getByLabelText("nations") as HTMLInputElement).value).toBe("nation:12,AA:34");
    fireEvent.change(screen.getByLabelText("nations"), { target: { value: "AA:34" } });
    fireEvent.click(screen.getByRole("button", { name: "Run ranking" }));
    expect(submit).toHaveBeenLastCalledWith({ nations: "AA:34", attribute: "{getcities}" });
  });
  it("keeps qualified populations with filters in the expression editor", () => {
    window.location.hash = "#/edit_ranking/nationattributeranking?nations=AA%3A34%2C%23cities%3E10";
    mountEdit("/edit_ranking/nationattributeranking");
    expect(screen.getByRole("button", { name: "Clear & pick" })).toBeTruthy();
    expect((screen.getByLabelText("nations") as HTMLInputElement).value).toBe("AA:34,#cities>10");
  });
  it("maps the grouping choice to the actual endpoint flags", () => {
    window.location.hash = "#/edit_ranking/nationattributeranking?nations=1";
    mountEdit("/edit_ranking/nationattributeranking");
    fireEvent.change(screen.getByLabelText("Rank by"), { target: { value: "total" } });
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "asc" } });
    fireEvent.click(screen.getByRole("button", { name: "Run ranking" }));
    expect(submit).toHaveBeenLastCalledWith({ nations: "1", attribute: "{getcities}", groupByAlliance: "True", total: "True", reverseOrder: "True" });
  });
  it("retains a current-scope result when editing an opened view", () => {
    const args = { nations: "1", attribute: "{getcities}" };
    const client = new QueryClient();
    client.setQueryData(["nationattributeranking", args], { data: SAMPLE_RESULT, query: args, endpoint: "nationattributeranking", error: null, update_ms: 1 });
    window.location.hash = "#/edit_ranking/nationattributeranking?nations=1&attribute=%7Bgetcities%7D";
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[{ pathname: "/edit_ranking/nationattributeranking", state: { analysisEditGeneration: getScopeGeneration() } }]}><Routes>
      <Route path="/edit_ranking/:type" element={<EditRankingRoute />} />
    </Routes></MemoryRouter></QueryClientProvider>);
    expect(screen.getByTestId("ranking-result").textContent).toContain("getcities");
    expect(screen.getByRole("button", { name: "Update" })).toBeTruthy();
    expect(submit).not.toHaveBeenCalled();
  });
  it("loads filtered view args and links back to edit the same query", () => {
    window.location.hash = "#/view_ranking/allianceattributeranking?attribute=%7Bgetcities%7D&allianceS=AA%3A3&unknown=x";
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/view_ranking/allianceattributeranking"]}><Routes><Route path="/view_ranking/:type" element={<ViewRankingRoute />} /></Routes></MemoryRouter></QueryClientProvider>);
    expect(mockEndpointWrapper).toHaveBeenCalledWith({ attribute: "{getcities}", alliances: "AA:3" });
    expect(screen.getByRole("link", { name: /edit/i }).getAttribute("href")).toContain("alliances=AA%3A3");
    expect(screen.getByTestId("ranking-result").textContent).not.toContain("unknown");
  });
});
