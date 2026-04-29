import { describe, expect, it } from "vitest";

import { COMMANDS } from "@/lib/commands";
import {
  BLITZ_ASSIGNED_SOURCE_LABELS,
  BLITZ_REBUY_MODE_LABELS,
  BLITZ_SIDE_MODE_LABELS,
  BLITZ_WARNING_CODE_LABELS,
  PLANNER_DIAGNOSTIC_CODE_LABELS,
  PLANNER_DIAGNOSTIC_NATION_ROLE_LABELS,
  PLANNER_DIAGNOSTIC_SEVERITY_LABELS,
  TURN_1_DECLARE_POLICY_LABELS,
} from "./blitzApi";
import { BLITZ_COMPACT_TABLE_UNITS, BLITZ_EXACT_OVERRIDE_UNITS } from "./blitzMilitaryUnits";

type CommandOptionMap = Record<string, { options?: readonly string[] }>;

const commandOptions = COMMANDS.options as CommandOptionMap;

describe("blitz API enum labels", () => {
  it("reads blitz enum options from generated command metadata", () => {
    expect(commandOptions.BlitzSideMode?.options).toEqual(["ATTACKERS_ONLY", "DEFENDERS_ONLY", "BOTH"]);
    expect(commandOptions.BlitzRebuyMode?.options).toEqual(["CURRENT_BUYS", "FULL_REBUYS", "NO_REBUYS"]);
    expect(commandOptions.BlitzAssignedWarSource?.options).toEqual(["USER_PINNED", "PLANNER"]);
    expect(commandOptions.Turn1DeclarePolicy?.options).toEqual(["ATTACKERS_OPEN_THEN_FREE_DEFENDERS_COUNTER", "BOTH_FREE"]);
    expect(commandOptions.BlitzWarningCode?.options?.slice(0, 3)).toEqual(["BELOW_WAR_RANGE", "ABOVE_WAR_RANGE", "UPDECLARE_TOO_STRONG"]);
    expect(commandOptions.PlannerDiagnosticCode?.options).toEqual(["RESET_HOUR_FALLBACK"]);
    expect(commandOptions.PlannerDiagnosticSeverity?.options).toEqual(["WARNING"]);
    expect(commandOptions.PlannerDiagnosticNationRole?.options).toEqual(["ATTACKER", "DEFENDER"]);
  });

  it("derives UI labels from generated blitz enum options", () => {
    expect(BLITZ_SIDE_MODE_LABELS).toEqual(["Attackers Only", "Defenders Only", "Both"]);
    expect(BLITZ_REBUY_MODE_LABELS).toEqual(["Current Buys", "Full Rebuys", "No Rebuys"]);
    expect(BLITZ_ASSIGNED_SOURCE_LABELS).toEqual(["User Pinned", "Planner"]);
    expect(TURN_1_DECLARE_POLICY_LABELS).toEqual(["Attackers Open Then Free Defenders Counter", "Both Free"]);
    expect(BLITZ_WARNING_CODE_LABELS.slice(0, 3)).toEqual(["BELOW_WAR_RANGE", "ABOVE_WAR_RANGE", "UPDECLARE_TOO_STRONG"]);
    expect(PLANNER_DIAGNOSTIC_CODE_LABELS).toEqual(["RESET_HOUR_FALLBACK"]);
    expect(PLANNER_DIAGNOSTIC_SEVERITY_LABELS).toEqual(["Warning"]);
    expect(PLANNER_DIAGNOSTIC_NATION_ROLE_LABELS).toEqual(["Attacker", "Defender"]);
  });

  it("limits exact military override controls to non-MMR war units", () => {
    expect(BLITZ_EXACT_OVERRIDE_UNITS.map((unit) => unit.name)).toEqual(["MISSILE", "NUKE"]);
  });

  it("derives compact table unit ordinals from generated military-unit metadata", () => {
    expect(BLITZ_COMPACT_TABLE_UNITS.map((unit) => [unit.name, unit.ordinal])).toEqual([
      ["SOLDIER", commandOptions.MilitaryUnit?.options?.indexOf("SOLDIER")],
      ["TANK", commandOptions.MilitaryUnit?.options?.indexOf("TANK")],
      ["AIRCRAFT", commandOptions.MilitaryUnit?.options?.indexOf("AIRCRAFT")],
      ["SHIP", commandOptions.MilitaryUnit?.options?.indexOf("SHIP")],
    ]);
  });
});
