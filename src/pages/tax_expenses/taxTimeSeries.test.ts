import { describe, expect, it } from "vitest";
import { taxTimePlot, scaleTaxTimeResource } from "./taxTimeSeries";
import { buildTimeEndpointArgs, buildTimeFilterSignature, parseTaxExpenseTimeFilters, writeTaxExpenseTimeQueryFilters } from "./taxExpensesState";

describe("tax time comparison", () => {
  const categories = [
    { name: "TAX", expense: false },
    { name: "DEPOSIT", expense: false },
    { name: "GRANT", expense: true },
    { name: "WITHDRAWAL", expense: true },
  ];
  it("keeps income, expenses and signed net separate for every sample", () => {
    const plot = taxTimePlot([{ name: "Standard", series: [[10, 5], [1, 2], [4, 12], [3, 1]] }], categories, 2, "flows");
    expect(plot.categories.map(c => c.name)).toEqual(["Income", "Expense", "Net"]);
    expect(plot.series).toEqual([[11, 7], [7, 13], [4, -6]]);
  });
  it("compares each bracket's real category series without combining populations", () => {
    const standard = [[10, 4], [1, 0], [4, 2], [3, 0]];
    const relief = [[6, 5], [0, 0], [0, 7], [1, 0]];
    const plot = taxTimePlot([{ name: "Standard", series: standard }, { name: "Relief", series: relief }], categories, 2, "categories");
    expect(plot.categories.map(c => c.name)).toEqual([
      "Standard · Tax receipts", "Standard · Deposits", "Standard · Expiring transfers", "Standard · Other outgoing transfers",
      "Relief · Tax receipts", "Relief · Deposits", "Relief · Expiring transfers", "Relief · Other outgoing transfers",
    ]);
    expect(plot.series).toEqual([...standard, ...relief]);
  });
  it("converts resource data explicitly and leaves raw values unchanged", () => {
    const raw = [[2, 0], [1, 3]];
    expect(scaleTaxTimeResource(raw, 200)).toEqual([[400, 0], [200, 600]]);
    expect(raw).toEqual([[2, 0], [1, 3]]);
  });
  it("preserves custom date, population and every transaction switch", () => {
    const parsed = parseTaxExpenseTimeFilters(new URLSearchParams("start=timestamp:1775001600000&end=timestamp:1775433599999&nationList=AA:Rose&dontRequireGrant=true&dontRequireTagged=true&dontRequireExpiry=true&includeDeposits=true"));
    expect(buildTimeEndpointArgs(parsed)).toEqual({ start: "timestamp:1775001600000", end: "timestamp:1775433599999", nationFilter: "AA:Rose", dontRequireGrant: "true", dontRequireTagged: "true", dontRequireExpiry: "true", includeDeposits: "true" });
  });
  it("separates URL presentation settings from dataset filters", () => {
    const params = new URLSearchParams("start=7d&nationList=92001&chartMode=moving-average&movingAverageWindow=6");
    const filters = parseTaxExpenseTimeFilters(params);
    expect(buildTimeEndpointArgs(filters)).toEqual({ start: "7d", nationFilter: "92001" });
    expect(buildTimeFilterSignature(filters)).toBe(buildTimeFilterSignature({ ...filters, chartMode: "cumulative", movingAverageWindow: 2 } as typeof filters));
    expect(Object.fromEntries(writeTaxExpenseTimeQueryFilters(params, { start: "90d", dontRequireGrant: "true" })))
      .toEqual({ chartMode: "moving-average", movingAverageWindow: "6", start: "90d", dontRequireGrant: "true" });
  });
});
