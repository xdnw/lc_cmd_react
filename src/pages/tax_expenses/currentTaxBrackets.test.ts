import { describe, expect, it } from "vitest";
import type { WebTable } from "@/lib/apitypes";
import { assignmentAlliance, assignmentTargets, currentBracketLabel, parseCurrentBrackets, parseCurrentMember } from "./currentTaxBrackets";

const brackets = parseCurrentBrackets({
  cells: [
    ["id", "alliance", "name", "money", "resources"],
    [81, 4, "Standard", 25, 35],
    [82, 4, "Relief", 5, 10],
    [83, 5, "External", 0, 0],
    [84, 4, "", -1, -1],
  ],
} as WebTable, [4, 5]);
const first = parseCurrentMember(101, "First", [81, 4, 2]);
const second = parseCurrentMember(102, "Second", ["82", "4", "3"]);

describe("current tax context", () => {
  it("uses only valid named current brackets in registered alliances, with unequal rates preserved", () => {
    expect(brackets.map(bracket => bracket.id)).toEqual([82, 81, 83]);
    expect(parseCurrentBrackets({ cells: [["id"], [81, 4, "Standard", 25, 35]] } as WebTable, [])).toEqual([]);
    expect(currentBracketLabel(first, new Map(brackets.map(bracket => [bracket.id, bracket])))).toBe("Standard · 25% / 35%");
    expect(currentBracketLabel(parseCurrentMember(99, "Unknown", [777, 4, 2]), new Map())).toBe("#777");
  });

  it("does not infer current membership from historic receipts or silently narrow an invalid checked set", () => {
    expect(parseCurrentMember(101, "First", [null, null, null])).toBeNull();
    expect(assignmentAlliance([first], [4])).toBe(4);
    expect(assignmentAlliance([first, second], [4, 5])).toBe(4);
    expect(assignmentTargets([first, null], brackets, [4, 5])).toEqual([]);
    expect(assignmentTargets([first, parseCurrentMember(103, "Applicant", [81, 4, 1])], brackets, [4, 5])).toEqual([]);
    expect(assignmentTargets([first, parseCurrentMember(104, "Other", [83, 5, 2])], brackets, [4, 5])).toEqual([]);
    expect(assignmentTargets([first], brackets, [5])).toEqual([]);
  });

  it("allows named same-alliance targets only, including an unused bracket, without changing the selected subjects", () => {
    expect(assignmentTargets([first], brackets, [4, 5]).map(bracket => bracket.id)).toEqual([82]);
    expect(assignmentTargets([first, second], brackets, [4, 5]).map(bracket => bracket.id)).toEqual([82, 81]);
    expect(currentBracketLabel(parseCurrentMember(105, "Other", [81, 5, 2]), new Map(brackets.map(bracket => [bracket.id, bracket])))).toBe("#81");
  });
});
