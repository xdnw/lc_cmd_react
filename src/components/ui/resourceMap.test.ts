import { describe, expect, it } from "vitest";

import { formatResourceMapText, parseResourceMap, formatCompleteResourceVector } from "./resourceMap";

import { formatResourceQuantity } from "./resourceQuantity";

describe("resourceMap", () => {
  it("formats object-backed resource maps", () => {
    expect(formatResourceMapText({ money: 1, food: 2, coal: 0 })).toBe("{money=1,food=2}");
  });

  it("formats array-backed resource maps when resource keys are provided", () => {
    expect(formatResourceMapText([1234, 0, 5678.5], { resourceKeys: ["money", "credits", "food"] })).toBe("{money=1234,food=5678.5}");
  });

  it("retains signed and fractional quantities, including decimal exponent values", () => {
    expect(formatResourceMapText({ money: -1234.123456, food: 1e-7 })).toBe("{money=-1234.123456,food=0.0000001}");
    expect(formatResourceQuantity("money", -1234.123456)).toBe("-$1,234.123456");
    expect(formatResourceQuantity("food", 1e-7)).toBe("0.0000001");
    expect(formatResourceQuantity("food", undefined)).toBe("—");
    expect(formatResourceQuantity("food", 0)).toBe("0");
  });

  it("copies complete vectors only and distinguishes zero from unavailable", () => {
    expect(formatCompleteResourceVector([0, -3.125], ["money", "food"])).toBe("{food=-3.125}");
    expect(formatCompleteResourceVector([0, 0], ["money", "food"])).toBe("{}");
    expect(formatCompleteResourceVector([0], ["money", "food"])).toBeNull();
    expect(formatCompleteResourceVector([0, null], ["money", "food"])).toBeNull();
    expect(formatCompleteResourceVector([0, NaN], ["money", "food"])).toBeNull();
  });

  it("distinguishes empty maps from malformed or incomplete resource data", () => {
    expect(formatResourceMapText({})).toBe("{}");
    expect(formatResourceMapText(null)).toBe("—");
    expect(formatResourceMapText({ food: 4, money: null })).toBe("—");
    expect(formatResourceMapText([100, 0], { resourceKeys: ["money", "credits", "food"] })).toBe("—");
    expect(formatResourceMapText("{money=1,234.125,food=-2}")).toBe("{money=1234.125,food=-2}");
    expect(formatResourceMapText("{money=1,money=2}")).toBe("—");
  });

  it("parses array-backed resource maps when resource keys are provided", () => {
    expect(parseResourceMap([0, 50, 0, 2], { resourceKeys: ["money", "credits", "food", "coal"] })).toEqual({ credits: 50, coal: 2 });
  });
});
