import { describe, expect, it } from "vitest";

import { BLITZ_WARNING_CODE_LABELS, type BlitzWarning } from "./blitzApi";
import { formatBlitzWarning } from "./blitzWarningFormat";

describe("formatBlitzWarning", () => {
  it("formats detail-free warning DTOs from generated ordinal metadata", () => {
    const warning: BlitzWarning = {
      codeOrdinal: BLITZ_WARNING_CODE_LABELS.indexOf("BEIGE_DEFENDER"),
      attackerNationId: 1,
      defenderNationId: 2,
      warId: 0,
    };
    const lookup = new Map([
      [1, { nationName: "Attacker", allianceId: 10, allianceName: "Attackers" }],
      [2, { nationName: "Defender", allianceId: 20, allianceName: "Defenders" }],
    ]);

    expect(formatBlitzWarning(warning, lookup)).toBe("Defender: defender is on beige");
  });

  it("falls back to an ordinal label for unknown warning ordinals", () => {
    const warning: BlitzWarning = {
      codeOrdinal: 999,
      attackerNationId: 0,
      defenderNationId: 0,
      warId: 0,
    };

    expect(formatBlitzWarning(warning, new Map())).toBe("Code 999");
  });
});