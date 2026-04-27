import { parseSearchParamStringRecord, writeSearchParamStringRecord, type SearchParamStringSpec } from "@/lib/searchParams";
import {
  formatActivityBp,
  formatDecimal,
  formatInactiveMinutes,
  parseNonNegativeInt,
  parsePositiveInt,
} from "@/lib/utils";

import {
  WAR_TYPE_LABELS,
  type BlitzAssignedWar,
  type BlitzDraftEdit,
  type BlitzLegalEdge,
  type BlitzReplayConcludedWar,
  type BlitzReplayDeclaredWar,
  type BlitzNationReplayState,
  type BlitzNationRow,
  type BlitzPlanRequest,
  type BlitzPlanResponse,
  type BlitzPlannedWar,
  type BlitzReplayTrace,
  type BlitzWarReplayState,
  labelFromOrdinal,
} from "./blitzApi";
import { applyBlitzNationEdit, diffBits, mmrOverridesForNation } from "./blitzNationMath";

export type BlitzResultMode = "preview" | "run";
export type BlitzForceActiveValue = "AUTO" | "TRUE" | "FALSE";

export type BlitzPlannerFieldState = {
  attackers: string;
  defenders: string;
  sideModeOrdinal: number;
  rebuyModeOrdinal: number;
  horizonTurns: string;
  includeExistingWars: boolean;
  assume5553Buildings: boolean;
  captureTrace: boolean;
};

export type BlitzPlannerSearchParamState = {
  attackers?: string;
  defenders?: string;
};

const BLITZ_PLANNER_SEARCH_PARAM_SPEC: SearchParamStringSpec<BlitzPlannerSearchParamState> = {
  attackers: {},
  defenders: {},
};

export type BlitzNationEditDraft = {
  nationId: number;
  forceActive: BlitzForceActiveValue;
  policyOrdinal: string;
  avgInfraCents: string;
  resetHour: string;
  clearBeige: boolean;
  clearVacationMode: boolean;
  projectBitsSet: number;
  projectBitsClear: number;
  researchBitsSet: number;
  researchBitsClear: number;
  unitCounts: Partial<Record<number, string>>;
  unitsBoughtToday: Partial<Record<number, string>>;
};

export type BlitzManualWarDraft = {
  id: string;
  declarerNationId: string;
  targetNationId: string;
  warTypeOrdinal: number;
  userPinned: boolean;
};

export type BlitzReplayFrameView = {
  key: string;
  label: string;
  currentTurn: number;
  absoluteTurn: number;
  nations: BlitzNationReplayState[];
  wars: BlitzWarReplayState[];
  deltaDeclaredWars: BlitzReplayDeclaredWar[];
  deltaConcludedWars: BlitzReplayConcludedWar[];
  declaredWarCount: number;
  concludedWarCount: number;
};

export type BlitzPlannerState = BlitzPlannerFieldState & {
  manualWars: BlitzManualWarDraft[];
  nationEditsById: Record<number, BlitzNationEditDraft>;
  previewResponse: BlitzPlanResponse | null;
  runResponse: BlitzPlanResponse | null;
  activeResultMode: BlitzResultMode;
};

export type BlitzPlannerAction =
  | { type: "set-text-field"; field: "attackers" | "defenders" | "horizonTurns"; value: string }
  | { type: "set-ordinal-field"; field: "sideModeOrdinal" | "rebuyModeOrdinal"; value: number }
  | { type: "set-boolean-field"; field: "includeExistingWars" | "assume5553Buildings" | "captureTrace"; value: boolean }
  | { type: "clear-built-state" }
  | { type: "apply-response"; mode: BlitzResultMode; response: BlitzPlanResponse }
  | { type: "set-active-result-mode"; value: BlitzResultMode }
  | { type: "back-to-draft" }
  | { type: "keep-run-assignments" }
  | { type: "add-manual-war"; draft?: Partial<Omit<BlitzManualWarDraft, "id">> }
  | { type: "add-manual-wars"; drafts: readonly Partial<Omit<BlitzManualWarDraft, "id">>[] }
  | { type: "remove-manual-war"; id: string }
  | { type: "update-manual-war"; id: string; field: keyof Omit<BlitzManualWarDraft, "id">; value: string | number | boolean }
  | { type: "clear-manual-wars" }
  | { type: "clear-manual-wars-by-declarers"; nationIds: readonly number[] }
  | { type: "set-nation-edit-field"; nationId: number; field: "forceActive" | "policyOrdinal" | "avgInfraCents" | "resetHour"; value: string }
  | { type: "set-nation-edit-field-bulk"; nationIds: readonly number[]; field: "forceActive" | "policyOrdinal" | "avgInfraCents" | "resetHour"; value: string }
  | { type: "set-nation-toggle-field-bulk"; nationIds: readonly number[]; field: "clearBeige" | "clearVacationMode"; value: boolean }
  | { type: "replace-nation-bit-field-bulk"; nationIds: readonly number[]; field: "projectBits" | "researchBits"; value: number }
  | { type: "set-nation-unit-field"; nationId: number; bucket: "unitCounts" | "unitsBoughtToday"; ordinal: number; value: string }
  | { type: "set-nation-unit-field-bulk"; nationIds: readonly number[]; bucket: "unitCounts" | "unitsBoughtToday"; ordinal: number; value: string }
  | { type: "set-nation-mmr-field-bulk"; nationIds: readonly number[]; bucket: "unitCounts" | "unitsBoughtToday"; value: string }
  | { type: "set-selected-unit-counts-to-caps"; nationIds: readonly number[] }
  | { type: "clear-nation-edit"; nationId: number }
  | { type: "clear-nation-edits"; nationIds: readonly number[] };

let manualWarCounter = 0;

export const BLITZ_SHEET_HEADER = [
  "alliance",
  "nation",
  "cities",
  "infra",
  "soldiers",
  "tanks",
  "planes",
  "ships",
  "score",
  "beige",
  "inactive",
  "login_chance",
  "weekly_activity",
  "att1",
  "att2",
  "att3",
] as const;

function nextManualWarId(): string {
  manualWarCounter += 1;
  return `manual-war-${manualWarCounter}`;
}

function createEmptyNationEdit(nationId: number): BlitzNationEditDraft {
  return {
    nationId,
    forceActive: "AUTO",
    policyOrdinal: "",
    avgInfraCents: "",
    resetHour: "",
    clearBeige: false,
    clearVacationMode: false,
    projectBitsSet: 0,
    projectBitsClear: 0,
    researchBitsSet: 0,
    researchBitsClear: 0,
    unitCounts: {},
    unitsBoughtToday: {},
  };
}

export function createEmptyManualWarDraft(): BlitzManualWarDraft {
  return {
    id: nextManualWarId(),
    declarerNationId: "",
    targetNationId: "",
    warTypeOrdinal: 1,
    userPinned: true,
  };
}

function createManualWarDraftFromAssignment(assignment: BlitzAssignedWar): BlitzManualWarDraft {
  return {
    id: nextManualWarId(),
    declarerNationId: String(assignment.declarerNationId),
    targetNationId: String(assignment.targetNationId),
    warTypeOrdinal: assignment.warTypeOrdinal,
    userPinned: assignment.sourceOrdinal === 0,
  };
}

function createManualWarDraft(overrides?: Partial<Omit<BlitzManualWarDraft, "id">>): BlitzManualWarDraft {
  return {
    ...createEmptyManualWarDraft(),
    ...overrides,
  };
}

function plannedWarKey(war: Pick<BlitzManualWarDraft, "declarerNationId" | "targetNationId">): string | null {
  const declarerNationId = parsePositiveInt(war.declarerNationId);
  const targetNationId = parsePositiveInt(war.targetNationId);
  if (declarerNationId == null || targetNationId == null || declarerNationId === targetNationId) {
    return null;
  }

  return `${declarerNationId}:${targetNationId}`;
}

function assignmentKey(assignment: BlitzAssignedWar): string {
  return `${assignment.declarerNationId}:${assignment.targetNationId}`;
}

function mergeRunAssignmentsIntoManualWars(
  currentWars: readonly BlitzManualWarDraft[],
  assignments: readonly BlitzAssignedWar[],
): BlitzManualWarDraft[] {
  const existingKeys = new Set<string>();
  const retainedWars = currentWars.map((war) => {
    const key = plannedWarKey(war);
    if (key) {
      existingKeys.add(key);
    }

    return war;
  });

  assignments.forEach((assignment) => {
    const key = assignmentKey(assignment);
    if (existingKeys.has(key)) {
      return;
    }

    retainedWars.push(createManualWarDraftFromAssignment(assignment));
    existingKeys.add(key);
  });

  return retainedWars;
}

export function createInitialBlitzPlannerState(): BlitzPlannerState {
  return {
    attackers: "*",
    defenders: "*",
    sideModeOrdinal: 0,
    rebuyModeOrdinal: 0,
    horizonTurns: "6",
    includeExistingWars: true,
    assume5553Buildings: true,
    captureTrace: false,
    manualWars: [],
    nationEditsById: {},
    previewResponse: null,
    runResponse: null,
    activeResultMode: "preview",
  };
}

export function parseBlitzPlannerSearchParamState(searchParams: URLSearchParams): BlitzPlannerSearchParamState {
  return parseSearchParamStringRecord(searchParams, BLITZ_PLANNER_SEARCH_PARAM_SPEC);
}

export function writeBlitzPlannerSearchParamState(
  searchParams: URLSearchParams,
  values: BlitzPlannerSearchParamState,
): URLSearchParams {
  return writeSearchParamStringRecord(searchParams, values, BLITZ_PLANNER_SEARCH_PARAM_SPEC);
}

export function blitzPlannerReducer(state: BlitzPlannerState, action: BlitzPlannerAction): BlitzPlannerState {
  switch (action.type) {
    case "set-text-field":
      return {
        ...state,
        [action.field]: action.value,
      };
    case "set-ordinal-field":
      return {
        ...state,
        [action.field]: action.value,
      };
    case "set-boolean-field":
      return {
        ...state,
        [action.field]: action.value,
      };
    case "clear-built-state":
      return {
        ...state,
        manualWars: [],
        nationEditsById: {},
        previewResponse: null,
        runResponse: null,
        activeResultMode: "preview",
      };
    case "apply-response": {
      const normalizedResponse = action.response;
      if (action.mode === "preview") {
        return {
          ...state,
          previewResponse: normalizedResponse,
          runResponse: null,
          activeResultMode: "preview",
        };
      }

      return {
        ...state,
        previewResponse: state.previewResponse,
        runResponse: normalizedResponse,
        activeResultMode: "run",
      };
    }
    case "set-active-result-mode":
      return {
        ...state,
        activeResultMode: action.value,
      };
    case "back-to-draft":
      return {
        ...state,
        activeResultMode: "preview",
      };
    case "keep-run-assignments":
      if (!state.runResponse || state.runResponse.assignments.length === 0) {
        return state;
      }

      return {
        ...state,
        manualWars: mergeRunAssignmentsIntoManualWars(state.manualWars, state.runResponse.assignments),
        activeResultMode: "preview",
      };
    case "add-manual-war":
      return {
        ...state,
        manualWars: [...state.manualWars, createManualWarDraft(action.draft)],
      };
    case "add-manual-wars":
      if (action.drafts.length === 0) {
        return state;
      }

      return {
        ...state,
        manualWars: [...state.manualWars, ...action.drafts.map((draft) => createManualWarDraft(draft))],
      };
    case "remove-manual-war":
      return {
        ...state,
        manualWars: state.manualWars.filter((war) => war.id !== action.id),
      };
    case "update-manual-war":
      return {
        ...state,
        manualWars: state.manualWars.map((war) => war.id === action.id ? {
          ...war,
          [action.field]: action.value,
        } : war),
      };
    case "clear-manual-wars":
      return {
        ...state,
        manualWars: [],
      };
    case "clear-manual-wars-by-declarers": {
      if (action.nationIds.length === 0 || state.manualWars.length === 0) {
        return state;
      }

      const declarerIds = new Set(action.nationIds);
      return {
        ...state,
        manualWars: state.manualWars.filter((war) => !declarerIds.has(Number(war.declarerNationId))),
      };
    }
    case "set-nation-edit-field": {
      const nextEdit = {
        ...(state.nationEditsById[action.nationId] ?? createEmptyNationEdit(action.nationId)),
        [action.field]: action.value,
      };

      return {
        ...state,
        nationEditsById: {
          ...state.nationEditsById,
          [action.nationId]: nextEdit,
        },
      };
    }
    case "set-nation-edit-field-bulk": {
      const nextEdits = { ...state.nationEditsById };
      action.nationIds.forEach((nationId) => {
        nextEdits[nationId] = {
          ...(nextEdits[nationId] ?? createEmptyNationEdit(nationId)),
          [action.field]: action.value,
        };
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "set-nation-toggle-field-bulk": {
      const nextEdits = { ...state.nationEditsById };
      action.nationIds.forEach((nationId) => {
        nextEdits[nationId] = {
          ...(nextEdits[nationId] ?? createEmptyNationEdit(nationId)),
          [action.field]: action.value,
        };
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "replace-nation-bit-field-bulk": {
      if (action.nationIds.length === 0) {
        return state;
      }

      const activeResponse = getActiveBlitzResponse(state);
      const rules = activeResponse?.rules;
      if (!rules) {
        return state;
      }
      const baseNationById = new Map<number, BlitzNationRow>((activeResponse?.nations ?? []).map((nation) => [nation.nationId, nation]));
      const nextEdits = { ...state.nationEditsById };
      action.nationIds.forEach((nationId) => {
        const currentEdit = nextEdits[nationId] ?? createEmptyNationEdit(nationId);
        const baseNation = baseNationById.get(nationId);
        const baseBits = action.field === "projectBits"
          ? baseNation?.projectBits ?? 0
          : baseNation?.researchBits ?? 0;
        const { setBits, clearBits } = diffBits(baseBits, action.value, rules);
        nextEdits[nationId] = {
          ...currentEdit,
          ...(action.field === "projectBits"
            ? {
              projectBitsSet: setBits,
              projectBitsClear: clearBits,
            }
            : {
              researchBitsSet: setBits,
              researchBitsClear: clearBits,
            }),
        };
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "set-nation-unit-field": {
      const currentEdit = state.nationEditsById[action.nationId] ?? createEmptyNationEdit(action.nationId);
      const currentBucket = currentEdit[action.bucket];
      const nextBucket = {
        ...currentBucket,
        [action.ordinal]: action.value,
      };

      return {
        ...state,
        nationEditsById: {
          ...state.nationEditsById,
          [action.nationId]: {
            ...currentEdit,
            [action.bucket]: nextBucket,
          },
        },
      };
    }
    case "set-nation-unit-field-bulk": {
      if (action.nationIds.length === 0) {
        return state;
      }

      const nextEdits = { ...state.nationEditsById };
      action.nationIds.forEach((nationId) => {
        const currentEdit = nextEdits[nationId] ?? createEmptyNationEdit(nationId);
        nextEdits[nationId] = {
          ...currentEdit,
          [action.bucket]: {
            ...currentEdit[action.bucket],
            [action.ordinal]: action.value,
          },
        };
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "set-nation-mmr-field-bulk": {
      if (action.nationIds.length === 0) {
        return state;
      }

      const selectedIds = new Set(action.nationIds);
      const activeResponse = getActiveBlitzResponse(state);
      const rules = activeResponse?.rules;
      if (!rules) {
        return state;
      }
      const nextEdits = { ...state.nationEditsById };
      activeResponse?.nations.forEach((nation) => {
        if (!selectedIds.has(nation.nationId)) {
          return;
        }

        const currentEdit = nextEdits[nation.nationId] ?? createEmptyNationEdit(nation.nationId);
        const effectiveNation = applyBlitzNationEdit(nation, currentEdit, rules);
        nextEdits[nation.nationId] = {
          ...currentEdit,
          [action.bucket]: mmrOverridesForNation({
            bucket: action.bucket,
            cities: nation.cities,
            projectBits: effectiveNation.projectBits,
            researchBits: effectiveNation.researchBits,
            mmrValue: action.value,
            currentOverrides: currentEdit[action.bucket],
            rules,
          }),
        };
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "set-selected-unit-counts-to-caps": {
      const selectedIds = new Set(action.nationIds);
      if (selectedIds.size === 0) {
        return state;
      }

      const activeResponse = getActiveBlitzResponse(state);
      const rules = activeResponse?.rules;
      if (!rules) {
        return state;
      }
      const nextEdits = { ...state.nationEditsById };
      activeResponse?.nations.forEach((nation) => {
        if (!selectedIds.has(nation.nationId)) {
          return;
        }

        const currentEdit = nextEdits[nation.nationId] ?? createEmptyNationEdit(nation.nationId);
        const effectiveNation = applyBlitzNationEdit(nation, currentEdit, rules);
        const nextUnitCounts = { ...currentEdit.unitCounts };
        rules.mmrUnitOrdinals.forEach((ordinal) => {
          nextUnitCounts[ordinal] = String(effectiveNation.unitCapsByMilitaryUnitOrdinal[ordinal] ?? 0);
        });
        nextEdits[nation.nationId] = {
          ...currentEdit,
          unitCounts: nextUnitCounts,
        };
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "clear-nation-edit": {
      if (!(action.nationId in state.nationEditsById)) {
        return state;
      }

      const nextEdits = { ...state.nationEditsById };
      delete nextEdits[action.nationId];
      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
    case "clear-nation-edits": {
      const nextEdits = { ...state.nationEditsById };
      action.nationIds.forEach((nationId) => {
        delete nextEdits[nationId];
      });

      return {
        ...state,
        nationEditsById: nextEdits,
      };
    }
  }
}

function clampHorizonTurns(value: string | number | null | undefined): number {
  const parsed = parsePositiveInt(value);
  if (parsed == null) return 6;
  return Math.min(12, Math.max(1, parsed));
}

function mergeOrdinalArray(base: readonly number[], overrides: Partial<Record<number, string>>): number[] | null {
  const next = [...base];
  let changed = false;

  Object.entries(overrides).forEach(([key, rawValue]) => {
    const ordinal = Number(key);
    if (!Number.isFinite(ordinal) || ordinal < 0 || ordinal >= next.length) {
      return;
    }

    if (rawValue == null || rawValue.trim() === "") {
      return;
    }

    const parsed = parseNonNegativeInt(rawValue);
    if (parsed == null || parsed === next[ordinal]) {
      return;
    }

    next[ordinal] = parsed;
    changed = true;
  });

  return changed ? next : null;
}

function toDraftEdit(edit: BlitzNationEditDraft, baseRow: BlitzNationRow | undefined): BlitzDraftEdit | null {
  const policyOrdinal = parseNonNegativeInt(edit.policyOrdinal);
  const avgInfraCents = parseNonNegativeInt(edit.avgInfraCents);
  const resetHour = parseNonNegativeInt(edit.resetHour);
  const forceActive = edit.forceActive === "AUTO"
    ? null
    : edit.forceActive === "TRUE";
  const clearBeige = edit.clearBeige ? true : null;
  const clearVacationMode = edit.clearVacationMode ? true : null;
  const unitCountsByMilitaryUnitOrdinal = baseRow ? mergeOrdinalArray(baseRow.unitsByMilitaryUnitOrdinal, edit.unitCounts) : null;
  const unitsBoughtTodayByMilitaryUnitOrdinal = baseRow ? mergeOrdinalArray(baseRow.unitsBoughtTodayByMilitaryUnitOrdinal, edit.unitsBoughtToday) : null;
  const hasMeaningfulChange = forceActive != null
    || policyOrdinal != null
    || avgInfraCents != null
    || resetHour != null
    || clearBeige != null
    || clearVacationMode != null
    || edit.projectBitsSet !== 0
    || edit.projectBitsClear !== 0
    || edit.researchBitsSet !== 0
    || edit.researchBitsClear !== 0
    || unitCountsByMilitaryUnitOrdinal != null
    || unitsBoughtTodayByMilitaryUnitOrdinal != null;

  if (!hasMeaningfulChange) {
    return null;
  }

  return {
    nationId: edit.nationId,
    forceActive,
    policyOrdinal,
    avgInfraCents,
    unitCountsByMilitaryUnitOrdinal,
    unitsBoughtTodayByMilitaryUnitOrdinal,
    clearBeige,
    clearVacationMode,
    projectBitsSet: edit.projectBitsSet,
    projectBitsClear: edit.projectBitsClear,
    researchBitsSet: edit.researchBitsSet,
    researchBitsClear: edit.researchBitsClear,
    resetHour,
  };
}

function toPlannedWar(draft: BlitzManualWarDraft): BlitzPlannedWar | null {
  const declarerNationId = parsePositiveInt(draft.declarerNationId);
  const targetNationId = parsePositiveInt(draft.targetNationId);
  if (!declarerNationId || !targetNationId || declarerNationId === targetNationId) {
    return null;
  }

  return {
    declarerNationId,
    targetNationId,
    warTypeOrdinal: Math.max(0, Math.trunc(draft.warTypeOrdinal)),
    userPinned: draft.userPinned,
  };
}

export function buildBlitzPlanRequest(state: BlitzPlannerState, mode: BlitzResultMode): BlitzPlanRequest {
  const referenceResponse = state.previewResponse ?? state.runResponse;
  const nationById = new Map<number, BlitzNationRow>((referenceResponse?.nations ?? []).map((row) => [row.nationId, row]));
  const attackerSelector = referenceResponse?.attackerNationIds.length
    ? referenceResponse.attackerNationIds.join(",")
    : (state.attackers.trim() || "*");
  const defenderSelector = referenceResponse?.defenderNationIds.length
    ? referenceResponse.defenderNationIds.join(",")
    : (state.defenders.trim() || "*");
  const edits = Object.values(state.nationEditsById)
    .map((edit) => toDraftEdit(edit, nationById.get(edit.nationId)))
    .filter((edit): edit is BlitzDraftEdit => Boolean(edit));
  const plannedWars = state.manualWars
    .map(toPlannedWar)
    .filter((war): war is BlitzPlannedWar => Boolean(war));

  return {
    attackers: attackerSelector,
    defenders: defenderSelector,
    edits,
    plannedWars,
    sideModeOrdinal: state.sideModeOrdinal,
    rebuyModeOrdinal: state.rebuyModeOrdinal,
    horizonTurns: clampHorizonTurns(state.horizonTurns),
    includeExistingWars: state.includeExistingWars,
    assume5553Buildings: state.assume5553Buildings,
    stochasticSeed: 1,
    currentTurnOverride: null,
    excludedWarIds: [],
    runAssignment: mode === "run",
    captureTrace: mode === "run" && state.captureTrace,
  };
}

function compareNationRows(left: BlitzNationRow, right: BlitzNationRow): number {
  if (right.cities !== left.cities) {
    return right.cities - left.cities;
  }

  return left.nationId - right.nationId;
}

function compareAssignments(left: BlitzAssignedWar, right: BlitzAssignedWar, nationById: Map<number, BlitzNationRow>): number {
  const leftNation = nationById.get(left.declarerNationId);
  const rightNation = nationById.get(right.declarerNationId);
  if (leftNation && rightNation) {
    if (rightNation.cities !== leftNation.cities) {
      return rightNation.cities - leftNation.cities;
    }
  }

  return left.declarerNationId - right.declarerNationId;
}

function escapeFormulaText(value: string): string {
  return value.split('"').join('""');
}

function nationUrl(nationId: number): string {
  return `https://politicsandwar.com/nation/id=${nationId}`;
}

function allianceUrl(allianceId: number): string {
  return `https://politicsandwar.com/alliance/id=${allianceId}`;
}

function hyperlinkFormula(url: string, label: string): string {
  return `=HYPERLINK("${escapeFormulaText(url)}","${escapeFormulaText(label)}")`;
}

// formatDecimal / formatInactiveMinutes / formatActivityBp now come from
// @/lib/utils so the duplicates in this file have been removed.

function renderAssignmentCell(assignment: BlitzAssignedWar, nationById: Map<number, BlitzNationRow>): string {
  const declarer = nationById.get(assignment.declarerNationId);
  const label = declarer?.nationName || `Nation ${assignment.declarerNationId}`;
  const base = hyperlinkFormula(nationUrl(assignment.declarerNationId), label);
  const warTypeSuffix = assignment.warTypeOrdinal === 1
    ? ""
    : `|type:${labelFromOrdinal(WAR_TYPE_LABELS, assignment.warTypeOrdinal, `Type ${assignment.warTypeOrdinal}`)}`;
  return `${base}${warTypeSuffix}`;
}

export function buildBlitzSheetTsv(response: BlitzPlanResponse | null): string {
  if (!response || response.assignments.length === 0) {
    return BLITZ_SHEET_HEADER.join("\t");
  }

  const nationById = new Map(response.nations.map((row) => [row.nationId, row]));
  const assignmentsByDefender = new Map<number, BlitzAssignedWar[]>();

  response.assignments.forEach((assignment) => {
    const bucket = assignmentsByDefender.get(assignment.targetNationId) ?? [];
    bucket.push(assignment);
    assignmentsByDefender.set(assignment.targetNationId, bucket);
  });

  const defenders = Array.from(assignmentsByDefender.keys())
    .map((nationId) => nationById.get(nationId))
    .filter((row): row is BlitzNationRow => Boolean(row))
    .sort(compareNationRows);

  const rows = defenders.map((defender) => {
    const allianceLabel = defender.allianceName || (defender.allianceId > 0 ? `Alliance ${defender.allianceId}` : "No Alliance");
    const nationLabel = defender.nationName || `Nation ${defender.nationId}`;
    const assignmentCells = [...(assignmentsByDefender.get(defender.nationId) ?? [])]
      .sort((left, right) => compareAssignments(left, right, nationById))
      .slice(0, 3)
      .map((assignment) => renderAssignmentCell(assignment, nationById));

    while (assignmentCells.length < 3) {
      assignmentCells.push("");
    }

    return [
      hyperlinkFormula(allianceUrl(defender.allianceId), allianceLabel),
      hyperlinkFormula(nationUrl(defender.nationId), nationLabel),
      String(defender.cities),
      formatDecimal(defender.avgInfraCents / 100),
      String(defender.unitsByMilitaryUnitOrdinal[0] ?? 0),
      String(defender.unitsByMilitaryUnitOrdinal[1] ?? 0),
      String(defender.unitsByMilitaryUnitOrdinal[2] ?? 0),
      String(defender.unitsByMilitaryUnitOrdinal[3] ?? 0),
      formatDecimal(defender.score),
      String(defender.beigeTurns),
      formatInactiveMinutes(defender.inactiveMinutes),
      formatActivityBp(defender.loginDayChangeBp),
      formatActivityBp(defender.weeklyActivityBp),
      ...assignmentCells,
    ].join("\t");
  });

  return [BLITZ_SHEET_HEADER.join("\t"), ...rows].join("\n");
}

export function getLegalManualWarDeclarerIds(legalEdges: readonly BlitzLegalEdge[]): number[] {
  return Array.from(new Set(legalEdges
    .filter((edge) => edge.legal)
    .map((edge) => edge.declarerNationId)))
    .sort((left, right) => left - right);
}

export function getLegalManualWarTargetIds(legalEdges: readonly BlitzLegalEdge[], declarerNationId: string | number | null | undefined): number[] {
  const declarerId = parsePositiveInt(declarerNationId);
  if (declarerId == null) {
    return [];
  }

  return Array.from(new Set(legalEdges
    .filter((edge) => edge.legal && edge.declarerNationId === declarerId)
    .map((edge) => edge.targetNationId)))
    .sort((left, right) => left - right);
}

export function getMatchingBlitzNationIds(
  query: string,
  nations: readonly BlitzNationRow[],
): number[] {
  const tokens = query
    .split(/[,\n]/)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    return [];
  }

  return nations
    .filter((nation) => {
      const searchable = [
        String(nation.nationId),
        nation.nationName,
        String(nation.allianceId),
        nation.allianceName,
      ].map((value) => value.toLowerCase());

      return tokens.some((token) => token === "*" || searchable.some((value) => value.includes(token)));
    })
    .map((nation) => nation.nationId)
    .sort((left, right) => left - right);
}

function replayWarKey(war: Pick<BlitzWarReplayState, "declarerNationId" | "targetNationId">): string {
  return `${war.declarerNationId}:${war.targetNationId}`;
}

export function buildReplayFrameViews(trace: BlitzReplayTrace | null | undefined): BlitzReplayFrameView[] {
  if (!trace) {
    return [];
  }

  const initialAbsoluteTurn = trace.initialFrame.currentTurn;
  const nationById = new Map<number, BlitzNationReplayState>(trace.initialFrame.nations.map((nation) => [nation.nationId, nation]));
  const warByKey = new Map<string, BlitzWarReplayState>(trace.initialFrame.wars.map((war) => [replayWarKey(war), war]));
  let declaredWarCount = 0;
  let concludedWarCount = 0;
  const frames: BlitzReplayFrameView[] = [{
    key: "initial",
    label: "Turn 0",
    currentTurn: 0,
    absoluteTurn: initialAbsoluteTurn,
    nations: Array.from(nationById.values()).sort((left, right) => left.nationId - right.nationId),
    wars: Array.from(warByKey.values()).sort((left, right) => replayWarKey(left).localeCompare(replayWarKey(right))),
    deltaDeclaredWars: [],
    deltaConcludedWars: [],
    declaredWarCount: 0,
    concludedWarCount: 0,
  }];

  trace.deltas.forEach((delta, index) => {
    delta.nations.forEach((nation) => {
      nationById.set(nation.nationId, nation);
    });
    delta.wars.forEach((war) => {
      warByKey.set(replayWarKey(war), war);
    });
    delta.concludedWars.forEach((war) => {
      warByKey.delete(`${war.declarerNationId}:${war.targetNationId}`);
    });
    declaredWarCount += delta.declaredWars.length;
    concludedWarCount += delta.concludedWars.length;

    frames.push({
      key: `delta-${index}`,
      label: `Turn ${Math.max(0, delta.turn - initialAbsoluteTurn)}`,
      currentTurn: Math.max(0, delta.turn - initialAbsoluteTurn),
      absoluteTurn: delta.turn,
      nations: Array.from(nationById.values()).sort((left, right) => left.nationId - right.nationId),
      wars: Array.from(warByKey.values()).sort((left, right) => replayWarKey(left).localeCompare(replayWarKey(right))),
      deltaDeclaredWars: [...delta.declaredWars],
      deltaConcludedWars: [...delta.concludedWars],
      declaredWarCount,
      concludedWarCount,
    });
  });

  return frames;
}

export function getActiveBlitzResponse(state: BlitzPlannerState): BlitzPlanResponse | null {
  if (state.activeResultMode === "run") {
    return state.runResponse ?? state.previewResponse;
  }

  return state.previewResponse ?? state.runResponse;
}
