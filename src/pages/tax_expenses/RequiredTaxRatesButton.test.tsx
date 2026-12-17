import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loadRates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queries", () => ({
  bulkQueryOptions: (endpoint: { name: string }, args: unknown) => ({
    queryKey: [endpoint.name, args],
    queryFn: () => loadRates(endpoint.name, args),
    retry: false,
  }),
}));

vi.mock("./TaxPolicyRules", () => ({ TaxPolicyRules: () => <div>Saved tax settings</div> }));
import { TaxPolicyButton } from "./RequiredTaxRatesButton";
vi.mock("./TaxBracketActions", () => ({ useCurrentTaxBrackets: () => ({}) }));
import { DialogProvider } from "@/components/layout/DialogContext";

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><DialogProvider><TaxPolicyButton /></DialogProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { loadRates.mockReset(); });
afterEach(cleanup);

describe("required tax rates", () => {
  it("requests the report only when opened, and renders actual rule matches", async () => {
    loadRates.mockResolvedValue({
      data: {
        cells: [
          ["Nation", "Cities", "Required bracket", "Bracket rate", "Internal rate", "Bracket ID", "Bracket rule", "Internal rule"],
          ["Alpha", 12, "Standard", "25/35", "5/6", 50, "cities > 10", "cities > 10"],
          ["Beta", 3, null, null, null, null, null, null],
        ],
        renderers: ["normal", "text", "text", "text", "text", "text", "text", "text"],
      },
    });
    mount();
    expect(loadRates).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tax policy" }));
    expect(loadRates).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Required tax rates" }));
    await screen.findByText("Alpha");
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByText("25/35")).toBeTruthy();
    expect(loadRates).toHaveBeenCalledWith("required_tax_rates", {});
  });

  it("reports a denied endpoint response without inventing results", async () => {
    loadRates.mockRejectedValue(new Error("Economics staff role required."));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Tax policy" }));
    expect(loadRates).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Required tax rates" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Economics staff role required.");
  });
});
