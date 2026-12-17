import { describe, expect, it } from "vitest";
import { validPolicyMembers, validRatePair, validTaxRate, parsePolicyRules, serializePolicyRules, validatePolicyRules, currentInternalRate, requiredRateNation, bracketAssignmentFailures } from "./taxPolicy";
import type { CurrentTaxMember } from "./currentTaxBrackets";

const member = (id: number, allianceId = 1, position = 2): CurrentTaxMember => ({ id, name: String(id), allianceId, position, taxId: 10 });

describe("tax policy scope and values", () => {
  it("requires every reviewed nation to be an identified current member of a registered alliance", () => {
    expect(validPolicyMembers([member(1), member(2, 3)], [1, 3])).toBe(true);
    expect(validPolicyMembers([], [1])).toBe(false);
    expect(validPolicyMembers([member(1), null], [1])).toBe(false);
    expect(validPolicyMembers([member(1), member(2, 4)], [1, 3])).toBe(false);
    expect(validPolicyMembers([member(1), member(2, 1, 1)], [1])).toBe(false);
    expect(validPolicyMembers([member(1), member(2, 1, 1)], [1], false)).toBe(true);
    expect(validPolicyMembers([member(1), member(1)], [1])).toBe(false);
  });

  it("accepts the per-field inherit sentinel and refuses incomplete or out-of-range pairs", () => {
    expect(validRatePair({ money: "-1", resources: "37" })).toBe(true);
    expect(validRatePair({ money: "0", resources: "100" })).toBe(true);
    expect(validRatePair({ money: "", resources: "37" })).toBe(false);
    expect(validRatePair({ money: "101", resources: "37" })).toBe(false);
    expect(validTaxRate("-2")).toBe(false);
    expect(validTaxRate("1.5")).toBe(false);
    expect(validTaxRate("-1", 0)).toBe(false);
  });
});

describe("ordered configured tax rules", () => {
  const ids = new Set([11, 12]);
  it("preserves literal nation filters and first-to-last priority in the persisted newline format", () => {
    const rows = parsePolicyRules("#cities>=15,#active_m<1440,*:11\n*:12");
    expect(rows).toEqual([{ filter: "#cities>=15,#active_m<1440,*", target: "11" }, { filter: "*", target: "12" }]);
    expect(validatePolicyRules(rows, "bracket", ids)).toBeUndefined();
    expect(serializePolicyRules([rows[1], rows[0]])).toBe("*:12\n#cities>=15,#active_m<1440,*:11");
  });
  it("never silently drops malformed or duplicate filters or unavailable brackets", () => {
    for (const raw of ["#cities>=10:11\nbad", "*:11\n*:12", "*:999", "*:", ":11", ""]) {
      expect(validatePolicyRules(parsePolicyRules(raw), "bracket", ids)).toBeTruthy();
    }
  });
  it("validates internal rate pairs separately from bracket ids", () => {
    expect(validatePolicyRules(parsePolicyRules("#cities>=10:-1/37\n*:25/25"), "credit", ids)).toBeUndefined();
    expect(validatePolicyRules(parsePolicyRules("*:25/101"), "credit", ids)).toBeTruthy();
    expect(validatePolicyRules(parsePolicyRules("*:25/25/x"), "credit", ids)).toBeTruthy();
  });
});


describe("current internal read and report subject", () => {
  it("extracts the effective internal field, never the incorrectly duplicated bracket rate", () => {
    expect(currentInternalRate([{ embed: { description: "**Bracket** Standard: 25/25\n**Internal tax rate:** 6/37\n\u0060note: no resources\u0060" } }])).toBe("6/37");
    expect(currentInternalRate([{ content: "**Bracket** Standard: 25/25" }])).toBeNull();
    expect(currentInternalRate([{ content: "note: your taxes do NOT go into your deposits" }])).toBe("No deposit credit");
  });
  it("only derives checked nation subjects from an actual P&W nation link", () => {
    expect(requiredRateNation(["[Alder Reach](https://politicsandwar.com/nation/id=92001)"])).toEqual({ id: 92001, name: "Alder Reach" });
    expect(requiredRateNation(["Alder Reach"])).toBeNull();
    expect(requiredRateNation(["[Alder Reach](https://example.com/nation/id=92001)"])).toBeNull();
  });
});

it("retains explicit per-member bracket failure even when the server summary says moved", () => {
  expect(bracketAssignmentFailures([{ content: "1: false\n2: true\nResult:\n- 1: moved city bracket to Standard" }], [member(1), member(2)])).toEqual(["1"]);
});
