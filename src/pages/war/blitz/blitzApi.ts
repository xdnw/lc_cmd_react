import type * as ApiTypes from "@/lib/apitypes";
import type { WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import type { PlaceholderCommandArgs, PlaceholderCommandName } from "@/lib/layouts/types";
import { placeholder } from "@/lib/placeholders";
import {
  formatActivityBp,
  formatDecimal as sharedFormatDecimal,
  formatInactiveMinutes,
  labelFromOrdinal as sharedLabelFromOrdinal,
  parseCellText,
  parsePositiveInt,
  titleCaseFromIdentifier,
} from "@/lib/utils";

// Re-export shared formatters under the historical names so call sites in this
// folder don't need to be touched as part of the dedup pass.
export const formatDecimal = sharedFormatDecimal;
export const labelFromOrdinal = sharedLabelFromOrdinal;
export { formatActivityBp, formatInactiveMinutes };

// ---------------------------------------------------------------------------
// API request/response types: re-exports of the generated apitypes.d.ts
// records produced by the backend `typescript-generator` task. The generator
// collapses Java boxed wrappers (`Boolean` / `Integer`) and nullable record
// fields to non-nullable primitives, so the few nullable-in-JSON fields are
// re-typed here through `Omit` + intersection. Do NOT redefine these shapes.
// ---------------------------------------------------------------------------

export type BlitzDraftEdit = Omit<
  ApiTypes.BlitzDraftEdit,
  | "forceActive"
  | "policyOrdinal"
  | "avgInfraCents"
  | "resetHour"
  | "unitCountsByMilitaryUnitOrdinal"
  | "unitsBoughtTodayByMilitaryUnitOrdinal"
> & {
  forceActive: boolean | null;
  policyOrdinal: number | null;
  avgInfraCents: number | null;
  resetHour: number | null;
  unitCountsByMilitaryUnitOrdinal: number[] | null;
  unitsBoughtTodayByMilitaryUnitOrdinal: number[] | null;
};

export type BlitzPlanRequest = Omit<ApiTypes.BlitzPlanRequest, "currentTurnOverride" | "edits"> & {
  currentTurnOverride: number | null;
  edits: BlitzDraftEdit[];
};

export type BlitzPlanResponse = Omit<ApiTypes.BlitzPlanResponse, "objective" | "trace"> & {
  objective: ApiTypes.BlitzObjectiveSummary | null;
  trace: ApiTypes.BlitzReplayTrace | null;
};

export type BlitzPlannedWar = ApiTypes.BlitzPlannedWar;
export type BlitzNationRow = ApiTypes.BlitzNationRow;
export type BlitzExistingWar = ApiTypes.BlitzExistingWar;
export type BlitzLegalEdge = ApiTypes.BlitzLegalEdge;
export type BlitzAssignedWar = ApiTypes.BlitzAssignedWar;
export type BlitzWarning = ApiTypes.BlitzWarning;
export type PlannerDiagnostic = ApiTypes.PlannerDiagnostic;
export type BlitzObjectiveSummary = ApiTypes.BlitzObjectiveSummary;
export type BlitzNationReplayState = ApiTypes.BlitzNationReplayState;
export type BlitzWarReplayState = ApiTypes.BlitzWarReplayState;
export type BlitzReplayDeclaredWar = ApiTypes.BlitzReplayDeclaredWar;
export type BlitzReplayConcludedWar = ApiTypes.BlitzReplayConcludedWar;
export type BlitzReplayFrame = ApiTypes.BlitzReplayFrame;
export type BlitzReplayDelta = ApiTypes.BlitzReplayDelta;
export type BlitzReplayTrace = ApiTypes.BlitzReplayTrace;

export type BlitzNationLookupRow = {
  nationId: number;
  nationName: string;
  allianceId: number;
  allianceName: string;
  scoreText: string;
  inactiveText: string;
  loginChanceText: string;
  weeklyActivityText: string;
};

// Build placeholder column arrays through a typed helper so command names are
// checked against COMMANDS.placeholders.DBNation at compile time.
const dbn = <C extends PlaceholderCommandName<"DBNation">>(
  cmd: C,
  args?: PlaceholderCommandArgs<"DBNation", C>,
): string => placeholder("DBNation", cmd, args);

export const BLITZ_NATION_LOOKUP_COLUMNS = [
  dbn("getid"),
  dbn("getname"),
  dbn("getalliance_id"),
  dbn("getalliancename"),
  dbn("getscore"),
  dbn("getactive_m"),
  dbn("login_daychange"),
  dbn("avg_daily_login_week"),
] as const;

// ---------------------------------------------------------------------------
// Display labels for backend enums. Source of truth is `COMMANDS.options`,
// which is regenerated from the Java enums; we only do title-casing here to
// keep "AIRCRAFT" / "DEFENDER_VICTORY" out of UI copy. Adding/renaming an
// enum value on the backend automatically propagates here.
// ---------------------------------------------------------------------------
const enumNames = (key: string): readonly string[] => {
  const options = COMMANDS.options as Record<string, { options?: readonly string[] } | undefined>;
  return options[key]?.options ?? [];
};
const titleCaseEnum = (key: string): readonly string[] => enumNames(key).map(titleCaseFromIdentifier);

export const WAR_TYPE_LABELS = titleCaseEnum("WarType");
export const WAR_POLICY_LABELS = titleCaseEnum("WarPolicy");
export const WAR_STATUS_LABELS = titleCaseEnum("WarStatus");
export const MILITARY_UNIT_LABELS = titleCaseEnum("MilitaryUnit");
// Color renderer keys off the enum NAME (uppercase), so do not title-case.
export const NATION_COLOR_LABELS = enumNames("NationColor");

// `BlitzSideMode` / `BlitzRebuyMode` / `BlitzAssignedWarSource` Java enums are
// not yet exposed via COMMANDS.options (they aren't reachable from any
// placeholder/argument binding). Until the backend registers them, these
// short lists stay frontend-local — extend the binder rather than growing
// these arrays.
export const BLITZ_SIDE_MODE_LABELS = ["Attackers Only", "Defenders Only", "Both Sides"] as const;
export const BLITZ_REBUY_MODE_LABELS = ["Current Buys", "Full Rebuys", "No Rebuy"] as const;
export const BLITZ_ASSIGNED_SOURCE_LABELS = ["User Pinned", "Planner"] as const;
export const ACTIVE_OVERRIDE_OPTION_LABELS = ["Force Active", "Force Inactive", "Auto"] as const;
export const EDITABLE_MILITARY_UNIT_ORDINALS = [0, 1, 2, 3] as const;

export function createBlitzNationLookupArgs(nationIds: readonly number[] | null | undefined): {
  type: "DBNation";
  selection_str: string;
  columns: string[];
} | null {
  const uniqueIds = Array.from(new Set((nationIds ?? [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0)
    .map((id) => Math.trunc(id))));

  if (uniqueIds.length === 0) {
    return null;
  }

  uniqueIds.sort((left, right) => left - right);
  return {
    type: "DBNation",
    selection_str: uniqueIds.join(","),
    columns: [...BLITZ_NATION_LOOKUP_COLUMNS],
  };
}

export function parseBlitzNationLookupTable(table?: WebTable | null): Map<number, BlitzNationLookupRow> {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  const lookup = new Map<number, BlitzNationLookupRow>();

  rows.forEach((row) => {
    if (!Array.isArray(row)) {
      return;
    }

    const nationId = parsePositiveInt(row[0]);
    const allianceId = parsePositiveInt(row[2]) ?? 0;
    if (!nationId) {
      return;
    }

    lookup.set(nationId, {
      nationId,
      nationName: parseCellText(row[1]) || `Nation ${nationId}`,
      allianceId,
      allianceName: parseCellText(row[3]) || (allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance"),
      scoreText: parseCellText(row[4]),
      inactiveText: parseCellText(row[5]),
      loginChanceText: parseCellText(row[6]),
      weeklyActivityText: parseCellText(row[7]),
    });
  });

  return lookup;
}
