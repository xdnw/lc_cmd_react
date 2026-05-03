import {
  parseSearchParamStringRecord,
  readSearchParamBoolean,
  readTrimmedSearchParam,
  writeSearchParamBoolean,
  writeSearchParamStringRecord,
  type SearchParamStringSpec,
} from "@/lib/searchParams";
import {
  formatActivityBp,
  formatDecimal,
  formatInactiveMinutes,
  parseNonNegativeInt,
  parsePositiveInt,
} from "@/lib/utils";

import {
  ATTACK_TYPE_LABELS,
  WAR_TYPE_LABELS,
  assignments as decodeAssignments,
  type BlitzMilitaryRules,
  type BlitzAssignedWar,
  type BlitzDraftEdit,
  DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL,
  existingWars as decodeExistingWars,
  plannerNationById,
  plannerNationRows,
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
  MILITARY_UNIT_LABELS,
  SUCCESS_TYPE_LABELS,
  WAR_STATUS_NAMES,
} from "./blitzApi";
import { applyBlitzNationEdit, computeBlitzNationScore, diffBits, mmrOverridesForNation, parseProjectBitsInput, parseResearchBitsInput } from "./blitzNationMath";
import { BLITZ_COMPACT_TABLE_UNIT_NAMES, blitzUnitByName } from "./blitzMilitaryUnits";

export type BlitzResultMode = "preview" | "run";
export type BlitzForceActiveValue = "AUTO" | "TRUE" | "FALSE";

export type BlitzPlannerFieldState = {
  attackers: string;
  defenders: string;
  sideModeOrdinal: number;
  rebuyModeOrdinal: number;
  objectiveOrdinal: number;
  turn1DeclarePolicyOrdinal: number;
  horizonTurns: string;
  includeExistingWars: boolean;
  assume5553Buildings: boolean;
  captureTrace: boolean;
};

export type BlitzPlannerSearchParamState = {
  attackers?: string;
  defenders?: string;
  includeExistingWars?: boolean;
  forceActive?: BlitzForceActiveValue;
  clearBeige?: boolean;
  clearVacationMode?: boolean;
  avgInfra?: string;
  unitMmr?: string;
  buyMmr?: string;
};

export type BlitzRouteOverrideValues = Pick<
  BlitzPlannerSearchParamState,
  "forceActive" | "clearBeige" | "clearVacationMode" | "avgInfra" | "unitMmr" | "buyMmr"
>;

type BlitzPlannerSelectorSearchParamState = Pick<BlitzPlannerSearchParamState, "attackers" | "defenders">;

const BLITZ_PLANNER_SEARCH_PARAM_SPEC: SearchParamStringSpec<BlitzPlannerSelectorSearchParamState> = {
  attackers: {},
  defenders: {},
};

const BLITZ_ROUTE_OVERRIDE_SEARCH_PARAM_SPEC: SearchParamStringSpec<Pick<BlitzRouteOverrideValues, "avgInfra" | "unitMmr" | "buyMmr">> = {
  avgInfra: {},
  unitMmr: { aliases: ["mmr"] },
  buyMmr: { aliases: ["buysMmr"] },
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

export type BlitzWarDraftEndpoint = "declarer" | "target";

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
  summary: BlitzTraceSummary;
};

export type BlitzReplayTimeline = {
  frameCount: number;
  getFrame: (frameIndex: number) => BlitzReplayFrameView | null;
};

export type BlitzTraceSideSummary = {
  warsDeclared: number;
  warsWon: number;
  warsLost: number;
  warsExpired: number;
  warDeclarationsByTypeOrdinal: number[];
  attackCountsByTypeOrdinal: number[];
  unitLossesByMilitaryUnitOrdinal: number[];
  infraLost: number;
};

export type BlitzTraceSummary = {
  attackers: BlitzTraceSideSummary;
  defenders: BlitzTraceSideSummary;
};

export type BlitzPlannerState = BlitzPlannerFieldState & {
  rules: BlitzMilitaryRules | null;
  manualWars: BlitzManualWarDraft[];
  nationEditsById: Record<number, BlitzNationEditDraft>;
  previewResponse: BlitzPlanResponse | null;
  runResponse: BlitzPlanResponse | null;
  activeResultMode: BlitzResultMode;
};

export type BlitzPlannerAction =
  | { type: "set-text-field"; field: "attackers" | "defenders" | "horizonTurns"; value: string }
  | { type: "set-ordinal-field"; field: "sideModeOrdinal" | "rebuyModeOrdinal" | "objectiveOrdinal" | "turn1DeclarePolicyOrdinal"; value: number }
  | { type: "set-boolean-field"; field: "includeExistingWars" | "assume5553Buildings" | "captureTrace"; value: boolean }
  | { type: "set-rules"; rules: BlitzMilitaryRules }
  | { type: "clear-built-state" }
  | { type: "apply-response"; mode: BlitzResultMode; response: BlitzPlanResponse }
  | { type: "set-active-result-mode"; value: BlitzResultMode }
  | { type: "back-to-draft" }
  | { type: "add-manual-war"; draft?: Partial<Omit<BlitzManualWarDraft, "id">> }
  | { type: "add-manual-wars"; drafts: readonly Partial<Omit<BlitzManualWarDraft, "id">>[] }
  | { type: "remove-manual-war"; id: string }
  | { type: "update-manual-war"; id: string; field: keyof Omit<BlitzManualWarDraft, "id">; value: string | number | boolean }
  | { type: "clear-manual-wars" }
  | { type: "clear-manual-wars-by-endpoint"; endpoint: BlitzWarDraftEndpoint; nationIds: readonly number[] }
  | { type: "set-nation-edit-field"; nationId: number; field: "forceActive" | "policyOrdinal" | "avgInfraCents" | "resetHour"; value: string }
  | { type: "set-nation-edit-field-bulk"; nationIds: readonly number[]; field: "forceActive" | "policyOrdinal" | "avgInfraCents" | "resetHour"; value: string }
  | { type: "set-nation-toggle-field-bulk"; nationIds: readonly number[]; field: "clearBeige" | "clearVacationMode"; value: boolean }
  | { type: "replace-nation-bit-field-bulk"; nationIds: readonly number[]; field: "projectBits" | "researchBits"; value: number }
  | { type: "replace-nation-typed-bit-field-bulk"; nationIds: readonly number[]; field: "projects" | "research"; value: string }
  | { type: "set-nation-unit-field"; nationId: number; bucket: "unitCounts" | "unitsBoughtToday"; ordinal: number; value: string }
  | { type: "set-nation-unit-field-bulk"; nationIds: readonly number[]; bucket: "unitCounts" | "unitsBoughtToday"; ordinal: number; value: string }
  | { type: "set-nation-mmr-field-bulk"; nationIds: readonly number[]; bucket: "unitCounts" | "unitsBoughtToday"; value: string }
  | { type: "apply-route-overrides"; nationIds: readonly number[]; overrides: BlitzRouteOverrideValues }
  | { type: "set-selected-unit-counts-to-caps"; nationIds: readonly number[] }
  | { type: "clear-nation-edit"; nationId: number }
  | { type: "clear-nation-edits"; nationIds: readonly number[] };

let manualWarCounter = 0;

export const BLITZ_DEFAULT_HORIZON_TURNS = 72;
export const BLITZ_MAX_HORIZON_TURNS = 720;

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

export type BlitzSheetTsvOptions = {
  attackerAllianceIds?: readonly number[];
  includeWarType?: boolean;
  includeInitialAttacks?: boolean;
};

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

function createManualWarDraft(overrides?: Partial<Omit<BlitzManualWarDraft, "id">>): BlitzManualWarDraft {
  return {
    ...createEmptyManualWarDraft(),
    ...overrides,
  };
}

export function createInitialBlitzPlannerState(): BlitzPlannerState {
  return {
    attackers: "*",
    defenders: "*",
    sideModeOrdinal: 0,
    rebuyModeOrdinal: 0,
    objectiveOrdinal: 0,
    turn1DeclarePolicyOrdinal: DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL,
    horizonTurns: String(BLITZ_DEFAULT_HORIZON_TURNS),
    includeExistingWars: true,
    assume5553Buildings: true,
    captureTrace: false,
    rules: null,
    manualWars: [],
    nationEditsById: {},
    previewResponse: null,
    runResponse: null,
    activeResultMode: "preview",
  };
}

function parseForceActiveSearchParam(searchParams: URLSearchParams): BlitzForceActiveValue | undefined {
  const value = readTrimmedSearchParam(searchParams, "forceActive", "active")?.toLowerCase();
  if (value == null) return undefined;
  if (["1", "true", "yes", "y", "on", "active"].includes(value)) return "TRUE";
  if (["0", "false", "no", "n", "off", "inactive"].includes(value)) return "FALSE";
  if (["auto", "unset"].includes(value)) return "AUTO";
  return undefined;
}

export function pickBlitzRouteOverrideValues(params: BlitzPlannerSearchParamState): BlitzRouteOverrideValues {
  return {
    forceActive: params.forceActive,
    clearBeige: params.clearBeige,
    clearVacationMode: params.clearVacationMode,
    avgInfra: params.avgInfra,
    unitMmr: params.unitMmr,
    buyMmr: params.buyMmr,
  };
}

export function hasBlitzRouteOverrideValues(overrides: BlitzRouteOverrideValues): boolean {
  return (overrides.forceActive != null && overrides.forceActive !== "AUTO")
    || overrides.clearBeige === true
    || overrides.clearVacationMode === true
    || Boolean(overrides.avgInfra?.trim())
    || Boolean(overrides.unitMmr?.trim())
    || Boolean(overrides.buyMmr?.trim());
}

export function serializeBlitzRouteOverrideValues(overrides: BlitzRouteOverrideValues): string {
  if (!hasBlitzRouteOverrideValues(overrides)) return "";
  return JSON.stringify({
    forceActive: overrides.forceActive ?? null,
    clearBeige: overrides.clearBeige === true,
    clearVacationMode: overrides.clearVacationMode === true,
    avgInfra: overrides.avgInfra?.trim() || null,
    unitMmr: overrides.unitMmr?.trim() || null,
    buyMmr: overrides.buyMmr?.trim() || null,
  });
}

export function parseBlitzPlannerSearchParamState(searchParams: URLSearchParams): BlitzPlannerSearchParamState {
  const overrideStrings = parseSearchParamStringRecord(searchParams, BLITZ_ROUTE_OVERRIDE_SEARCH_PARAM_SPEC);
  return {
    ...parseSearchParamStringRecord(searchParams, BLITZ_PLANNER_SEARCH_PARAM_SPEC),
    includeExistingWars: readSearchParamBoolean(searchParams, "includeExistingWars"),
    forceActive: parseForceActiveSearchParam(searchParams),
    clearBeige: readSearchParamBoolean(searchParams, "clearBeige"),
    clearVacationMode: readSearchParamBoolean(searchParams, "clearVacationMode", undefined, ["clearVM", "clearVm"]),
    ...overrideStrings,
  };
}

export function writeBlitzPlannerSearchParamState(
  searchParams: URLSearchParams,
  values: BlitzPlannerSearchParamState,
): URLSearchParams {
  return writeSearchParamBoolean(
    writeSearchParamStringRecord(searchParams, values, BLITZ_PLANNER_SEARCH_PARAM_SPEC),
    "includeExistingWars",
    values.includeExistingWars,
  );
}

function decodedPlannerRows(response: BlitzPlanResponse | null | undefined): BlitzNationRow[] {
  return plannerNationRows(response);
}

function plannerNationMap(response: BlitzPlanResponse | null | undefined): Map<number, BlitzNationRow> {
  return new Map(decodedPlannerRows(response).map((nation) => [nation.nationId, nation]));
}

function plannerNationIdsForSide(response: BlitzPlanResponse | null | undefined, sideOrdinal: number): number[] {
  return decodedPlannerRows(response)
    .filter((nation) => nation.sideOrdinal === sideOrdinal)
    .map((nation) => nation.nationId);
}

function replaceNationBitFieldBulk(
  state: BlitzPlannerState,
  nationIds: readonly number[],
  field: "projectBits" | "researchBits",
  value: number,
): BlitzPlannerState {
  if (nationIds.length === 0) {
    return state;
  }

  const activeResponse = getActiveBlitzResponse(state);
  const rules = state.rules;
  if (!rules) {
    return state;
  }

  const baseNationById = plannerNationMap(activeResponse);
  const nextEdits = { ...state.nationEditsById };
  nationIds.forEach((nationId) => {
    const currentEdit = nextEdits[nationId] ?? createEmptyNationEdit(nationId);
    const baseNation = baseNationById.get(nationId);
    const baseBits = field === "projectBits"
      ? baseNation?.projectBits ?? 0
      : baseNation?.researchBits ?? 0;
    const { setBits, clearBits } = diffBits(baseBits, value, rules);
    nextEdits[nationId] = {
      ...currentEdit,
      ...(field === "projectBits"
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
    case "set-rules":
      return {
        ...state,
        rules: action.rules,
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
    case "clear-manual-wars-by-endpoint": {
      if (action.nationIds.length === 0 || state.manualWars.length === 0) {
        return state;
      }

      const nationIds = new Set(action.nationIds);
      return {
        ...state,
        manualWars: state.manualWars.filter((war) => {
          const endpointNationId = action.endpoint === "declarer" ? war.declarerNationId : war.targetNationId;
          return !nationIds.has(Number(endpointNationId));
        }),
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
      return replaceNationBitFieldBulk(state, action.nationIds, action.field, action.value);
    }
    case "replace-nation-typed-bit-field-bulk": {
      const rules = state.rules;
      if (!rules) {
        return state;
      }

      return replaceNationBitFieldBulk(
        state,
        action.nationIds,
        action.field === "projects" ? "projectBits" : "researchBits",
        action.field === "projects" ? parseProjectBitsInput(action.value) : parseResearchBitsInput(action.value, rules),
      );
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
      const rules = state.rules;
      if (!rules) {
        return state;
      }
      const nextEdits = { ...state.nationEditsById };
      decodedPlannerRows(activeResponse).forEach((nation) => {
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
    case "apply-route-overrides": {
      if (action.nationIds.length === 0 || !hasBlitzRouteOverrideValues(action.overrides)) {
        return state;
      }

      const activeResponse = getActiveBlitzResponse(state);
      const rules = state.rules;
      const baseNationById = plannerNationMap(activeResponse);
      const avgInfra = action.overrides.avgInfra?.trim() ? Number(action.overrides.avgInfra) : NaN;
      const avgInfraCents = Number.isFinite(avgInfra) && avgInfra >= 0 ? String(Math.round(avgInfra * 100)) : undefined;
      const nextEdits = { ...state.nationEditsById };
      action.nationIds.forEach((nationId) => {
        const baseNation = baseNationById.get(nationId);
        const existingEdit = nextEdits[nationId];
        let currentEdit = nextEdits[nationId] ?? createEmptyNationEdit(nationId);
        let changed = false;

        if (action.overrides.forceActive != null && action.overrides.forceActive !== "AUTO") {
          if (currentEdit.forceActive !== action.overrides.forceActive) {
            currentEdit = { ...currentEdit, forceActive: action.overrides.forceActive };
            changed = true;
          }
        }
        if (avgInfraCents != null && currentEdit.avgInfraCents !== avgInfraCents) {
          currentEdit = { ...currentEdit, avgInfraCents };
          changed = true;
        }
        if (action.overrides.clearBeige === true && !currentEdit.clearBeige) {
          currentEdit = { ...currentEdit, clearBeige: true };
          changed = true;
        }
        if (action.overrides.clearVacationMode === true && !currentEdit.clearVacationMode) {
          currentEdit = { ...currentEdit, clearVacationMode: true };
          changed = true;
        }

        if (rules && baseNation && action.overrides.unitMmr?.trim()) {
          const effectiveNation = applyBlitzNationEdit(baseNation, currentEdit, rules);
          currentEdit = {
            ...currentEdit,
            unitCounts: mmrOverridesForNation({
              bucket: "unitCounts",
              cities: baseNation.cities,
              projectBits: effectiveNation.projectBits,
              researchBits: effectiveNation.researchBits,
              mmrValue: action.overrides.unitMmr,
              currentOverrides: currentEdit.unitCounts,
              rules,
            }),
          };
          changed = true;
        }
        if (rules && baseNation && action.overrides.buyMmr?.trim()) {
          const effectiveNation = applyBlitzNationEdit(baseNation, currentEdit, rules);
          currentEdit = {
            ...currentEdit,
            unitsBoughtToday: mmrOverridesForNation({
              bucket: "unitsBoughtToday",
              cities: baseNation.cities,
              projectBits: effectiveNation.projectBits,
              researchBits: effectiveNation.researchBits,
              mmrValue: action.overrides.buyMmr,
              currentOverrides: currentEdit.unitsBoughtToday,
              rules,
            }),
          };
          changed = true;
        }

        if (changed || existingEdit) {
          nextEdits[nationId] = currentEdit;
        }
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
      const rules = state.rules;
      if (!rules) {
        return state;
      }
      const nextEdits = { ...state.nationEditsById };
      decodedPlannerRows(activeResponse).forEach((nation) => {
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

export function clampHorizonTurns(value: string | number | null | undefined): number {
  const parsed = parsePositiveInt(value);
  if (parsed == null) return BLITZ_DEFAULT_HORIZON_TURNS;
  return Math.min(BLITZ_MAX_HORIZON_TURNS, Math.max(1, parsed));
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
  const nationById = plannerNationMap(referenceResponse);
  const attackerNationIds = plannerNationIdsForSide(referenceResponse, 0);
  const defenderNationIds = plannerNationIdsForSide(referenceResponse, 1);
  const attackerSelector = attackerNationIds.length
    ? attackerNationIds.join(",")
    : (state.attackers.trim() || "*");
  const defenderSelector = defenderNationIds.length
    ? defenderNationIds.join(",")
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
    objectiveOrdinal: state.objectiveOrdinal,
    turn1DeclarePolicyOrdinal: state.turn1DeclarePolicyOrdinal,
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

function compactTableUnitCounts(row: BlitzNationRow): string[] {
  return BLITZ_COMPACT_TABLE_UNIT_NAMES.map((name) => {
    const ordinal = blitzUnitByName(name)?.ordinal;
    return String(ordinal == null ? 0 : (row.unitsByMilitaryUnitOrdinal[ordinal] ?? 0));
  });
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

function renderAssignmentCell(assignment: BlitzAssignedWar, nationById: Map<number, BlitzNationRow>, options: BlitzSheetTsvOptions): string {
  const declarer = nationById.get(assignment.declarerNationId);
  const label = declarer?.nationName || `Nation ${assignment.declarerNationId}`;
  const base = hyperlinkFormula(nationUrl(assignment.declarerNationId), label);
  const warTypeSuffix = options.includeWarType
    ? `|type:${labelFromOrdinal(WAR_TYPE_LABELS, assignment.warTypeOrdinal, `Type ${assignment.warTypeOrdinal}`)}`
    : "";
  const initialAttackSuffix = options.includeInitialAttacks && assignment.initialAttackTypeOrdinal >= 0
    ? `|attack:${labelFromOrdinal(ATTACK_TYPE_LABELS, assignment.initialAttackTypeOrdinal, `Attack ${assignment.initialAttackTypeOrdinal}`)}`
    : "";
  return `${base}${warTypeSuffix}${initialAttackSuffix}`;
}

export function buildBlitzSheetTsv(response: BlitzPlanResponse | null, rules: BlitzMilitaryRules | null, options: BlitzSheetTsvOptions = {}): string {
  const responseAssignments = decodeAssignments(response);
  if (!response || responseAssignments.length === 0) {
    return BLITZ_SHEET_HEADER.join("\t");
  }

  const nationById = plannerNationMap(response);
  const assignmentsByDefender = new Map<number, BlitzAssignedWar[]>();
  const includedAttackerAllianceIds = options.attackerAllianceIds
    ? new Set(options.attackerAllianceIds)
    : null;

  responseAssignments.forEach((assignment) => {
    if (includedAttackerAllianceIds && !includedAttackerAllianceIds.has(nationById.get(assignment.declarerNationId)?.allianceId ?? 0)) {
      return;
    }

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
      .map((assignment) => renderAssignmentCell(assignment, nationById, options));

    while (assignmentCells.length < 3) {
      assignmentCells.push("");
    }

    return [
      hyperlinkFormula(allianceUrl(defender.allianceId), allianceLabel),
      hyperlinkFormula(nationUrl(defender.nationId), nationLabel),
      String(defender.cities),
      formatDecimal(defender.avgInfraCents / 100),
      ...compactTableUnitCounts(defender),
      formatDecimal(rules ? computeBlitzNationScore(defender.cities, defender.projectBits, defender.researchBits, defender.avgInfraCents, defender.unitsByMilitaryUnitOrdinal, rules) : 0),
      String(defender.beigeTurns),
      formatInactiveMinutes(defender.inactiveMinutes),
      formatActivityBp(defender.loginDayChangeBp),
      formatActivityBp(defender.weeklyActivityBp),
      ...assignmentCells,
    ].join("\t");
  });

  return [BLITZ_SHEET_HEADER.join("\t"), ...rows].join("\n");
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

const REPLAY_CHECKPOINT_INTERVAL = 64;
const NATION_MASK_AVG_INFRA_CENTS = 0x1;
const NATION_MASK_UNIT_COUNTS = 0x2;
const WAR_MASK_COMBAT_STATE = 0x1;
const WAR_MASK_FLAGS = 0x2;
const INITIAL_WAR_LANE_STRIDE = 3;
const DECLARED_WAR_LANE_STRIDE = 5;
const CONCLUDED_WAR_LANE_STRIDE = 2;
const TURN_META_LANE_STRIDE = 13;
const PURCHASABLE_SUMMARY_UNIT_NAMES = ["SOLDIER", "TANK", "AIRCRAFT", "SHIP", "MISSILE", "NUKE"] as const;
const PURCHASABLE_SUMMARY_UNIT_ORDINALS = PURCHASABLE_SUMMARY_UNIT_NAMES
  .map((name) => blitzUnitByName(name)?.ordinal)
  .filter((ordinal): ordinal is number => ordinal != null);

type ReplayTurnSlice = {
  turn: number;
  changedNationIndexes: number[];
  changedNationMasks: number[];
  changedNationLanes: number[];
  changedWarIndexes: number[];
  changedWarMasks: number[];
  changedWarLanes: number[];
  declaredWarPairs: number[];
  declaredWarLanes: number[];
  concludedWarLanes: number[];
  summaryScalarLanes: number[];
  summaryWarTypeCounts: number[];
  summaryAttackOutcomeCounts: number[];
  summaryUnitLossCounts: number[];
  summaryInfraLossCents: number[];
  summaryStrategicUnitLossCents: number[];
};

type ReplayMutableNation = {
  nationId: number;
  avgInfraCents: number;
  unitsByMilitaryUnitOrdinal: number[];
  beigeUntilTurn: number;
};

type ReplayMutableWar = {
  warIndex: number;
  active: boolean;
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  startTurn: number;
  statusOrdinal: number;
  attackerMaps: number;
  defenderMaps: number;
  attackerResistance: number;
  defenderResistance: number;
  groundControlOwnerOrdinal: number;
  airSuperiorityOwnerOrdinal: number;
  blockadeOwnerOrdinal: number;
  attackerFortified: boolean;
  defenderFortified: boolean;
};

type ReplayReductionState = {
  nations: ReplayMutableNation[];
  wars: ReplayMutableWar[];
  activeWarCount: number;
  declaredWarCount: number;
  concludedWarCount: number;
  summary: BlitzTraceSummary;
};

const EMPTY_REPLAY_TIMELINE: BlitzReplayTimeline = {
  frameCount: 0,
  getFrame: () => null,
};

function createTraceSideSummary(): BlitzTraceSideSummary {
  return {
    warsDeclared: 0,
    warsWon: 0,
    warsLost: 0,
    warsExpired: 0,
    warDeclarationsByTypeOrdinal: [],
    attackCountsByTypeOrdinal: [],
    unitLossesByMilitaryUnitOrdinal: [],
    infraLost: 0,
  };
}

function createTraceSummary(): BlitzTraceSummary {
  return {
    attackers: createTraceSideSummary(),
    defenders: createTraceSideSummary(),
  };
}

function cloneTraceSideSummary(summary: BlitzTraceSideSummary): BlitzTraceSideSummary {
  return {
    ...summary,
    warDeclarationsByTypeOrdinal: [...summary.warDeclarationsByTypeOrdinal],
    attackCountsByTypeOrdinal: [...summary.attackCountsByTypeOrdinal],
    unitLossesByMilitaryUnitOrdinal: [...summary.unitLossesByMilitaryUnitOrdinal],
  };
}

function cloneTraceSummary(summary: BlitzTraceSummary): BlitzTraceSummary {
  return {
    attackers: cloneTraceSideSummary(summary.attackers),
    defenders: cloneTraceSideSummary(summary.defenders),
  };
}

function incrementOrdinal(values: number[], ordinal: number, amount: number): void {
  if (!Number.isFinite(ordinal) || ordinal < 0 || amount <= 0) return;
  while (values.length <= ordinal) values.push(0);
  values[ordinal] += amount;
}

function cloneReplayReductionState(state: ReplayReductionState): ReplayReductionState {
  return {
    nations: state.nations.map((nation) => ({
      ...nation,
      unitsByMilitaryUnitOrdinal: [...nation.unitsByMilitaryUnitOrdinal],
    })),
    wars: state.wars.map((war) => ({ ...war })),
    activeWarCount: state.activeWarCount,
    declaredWarCount: state.declaredWarCount,
    concludedWarCount: state.concludedWarCount,
    summary: cloneTraceSummary(state.summary),
  };
}

function decodeCombatState(war: ReplayMutableWar, packedCombatState: number): void {
  war.attackerMaps = packedCombatState & 0xF;
  war.defenderMaps = (packedCombatState >>> 4) & 0xF;
  war.attackerResistance = (packedCombatState >>> 8) & 0x7F;
  war.defenderResistance = (packedCombatState >>> 15) & 0x7F;
}

function decodeFlags(war: ReplayMutableWar, packedFlags: number): void {
  war.warTypeOrdinal = packedFlags & 0x3F;
  war.statusOrdinal = (packedFlags >>> 6) & 0x1F;
  war.groundControlOwnerOrdinal = (packedFlags >>> 11) & 0x3;
  war.airSuperiorityOwnerOrdinal = (packedFlags >>> 13) & 0x3;
  war.blockadeOwnerOrdinal = (packedFlags >>> 15) & 0x3;
  war.attackerFortified = ((packedFlags >>> 17) & 0x1) === 1;
  war.defenderFortified = ((packedFlags >>> 18) & 0x1) === 1;
}

function createMutableWar(
  warIndex: number,
  declarerNationId: number,
  targetNationId: number,
  startTurn: number,
  packedCombatState: number,
  packedFlags: number,
): ReplayMutableWar {
  const war: ReplayMutableWar = {
    warIndex,
    active: true,
    declarerNationId,
    targetNationId,
    warTypeOrdinal: 0,
    startTurn,
    statusOrdinal: 0,
    attackerMaps: 0,
    defenderMaps: 0,
    attackerResistance: 0,
    defenderResistance: 0,
    groundControlOwnerOrdinal: 0,
    airSuperiorityOwnerOrdinal: 0,
    blockadeOwnerOrdinal: 0,
    attackerFortified: false,
    defenderFortified: false,
  };
  decodeCombatState(war, packedCombatState);
  decodeFlags(war, packedFlags);
  return war;
}

function traceTurnCount(trace: BlitzReplayTrace): number {
  return Math.floor(trace.turnMetaLanes.length / TURN_META_LANE_STRIDE);
}

function replayTurnSlice(trace: BlitzReplayTrace, turnIndex: number): ReplayTurnSlice {
  const metaOffset = turnIndex * TURN_META_LANE_STRIDE;
  const nextMetaOffset = metaOffset + TURN_META_LANE_STRIDE;
  const hasNext = turnIndex + 1 < traceTurnCount(trace);
  const changedNationEntryStart = trace.turnMetaLanes[metaOffset] ?? 0;
  const changedNationLaneStart = trace.turnMetaLanes[metaOffset + 1] ?? 0;
  const changedWarEntryStart = trace.turnMetaLanes[metaOffset + 2] ?? 0;
  const changedWarLaneStart = trace.turnMetaLanes[metaOffset + 3] ?? 0;
  const declaredWarPairStart = trace.turnMetaLanes[metaOffset + 4] ?? 0;
  const declaredWarLaneStart = trace.turnMetaLanes[metaOffset + 5] ?? 0;
  const concludedWarLaneStart = trace.turnMetaLanes[metaOffset + 6] ?? 0;
  const summaryScalarLaneStart = trace.turnMetaLanes[metaOffset + 7] ?? 0;
  const summaryWarTypeLaneStart = trace.turnMetaLanes[metaOffset + 8] ?? 0;
  const summaryAttackOutcomeLaneStart = trace.turnMetaLanes[metaOffset + 9] ?? 0;
  const summaryUnitLossLaneStart = trace.turnMetaLanes[metaOffset + 10] ?? 0;
  const summaryInfraLossLaneStart = trace.turnMetaLanes[metaOffset + 11] ?? 0;
  const summaryStrategicUnitLossLaneStart = trace.turnMetaLanes[metaOffset + 12] ?? 0;

  const changedNationEntryEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset] ?? trace.changedNationIndexes.length) : trace.changedNationIndexes.length;
  const changedNationLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 1] ?? trace.changedNationLanes.length) : trace.changedNationLanes.length;
  const changedWarEntryEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 2] ?? trace.changedWarIndexes.length) : trace.changedWarIndexes.length;
  const changedWarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 3] ?? trace.changedWarLanes.length) : trace.changedWarLanes.length;
  const declaredWarPairEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 4] ?? trace.declaredWarPairs.length) : trace.declaredWarPairs.length;
  const declaredWarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 5] ?? trace.declaredWarLanes.length) : trace.declaredWarLanes.length;
  const concludedWarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 6] ?? trace.concludedWarLanes.length) : trace.concludedWarLanes.length;
  const summaryScalarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 7] ?? trace.summaryScalarLanes.length) : trace.summaryScalarLanes.length;
  const summaryWarTypeLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 8] ?? trace.summaryWarTypeCounts.length) : trace.summaryWarTypeCounts.length;
  const summaryAttackOutcomeLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 9] ?? trace.summaryAttackOutcomeCounts.length) : trace.summaryAttackOutcomeCounts.length;
  const summaryUnitLossLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 10] ?? trace.summaryUnitLossCounts.length) : trace.summaryUnitLossCounts.length;
  const summaryInfraLossLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 11] ?? trace.summaryInfraLossCents.length) : trace.summaryInfraLossCents.length;
  const summaryStrategicUnitLossLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 12] ?? trace.summaryStrategicUnitLossCents.length) : trace.summaryStrategicUnitLossCents.length;

  return {
    turn: trace.startTurn + turnIndex + 1,
    changedNationIndexes: trace.changedNationIndexes.slice(changedNationEntryStart, changedNationEntryEnd),
    changedNationMasks: trace.changedNationMasks.slice(changedNationEntryStart, changedNationEntryEnd),
    changedNationLanes: trace.changedNationLanes.slice(changedNationLaneStart, changedNationLaneEnd),
    changedWarIndexes: trace.changedWarIndexes.slice(changedWarEntryStart, changedWarEntryEnd),
    changedWarMasks: trace.changedWarMasks.slice(changedWarEntryStart, changedWarEntryEnd),
    changedWarLanes: trace.changedWarLanes.slice(changedWarLaneStart, changedWarLaneEnd),
    declaredWarPairs: trace.declaredWarPairs.slice(declaredWarPairStart, declaredWarPairEnd),
    declaredWarLanes: trace.declaredWarLanes.slice(declaredWarLaneStart, declaredWarLaneEnd),
    concludedWarLanes: trace.concludedWarLanes.slice(concludedWarLaneStart, concludedWarLaneEnd),
    summaryScalarLanes: trace.summaryScalarLanes.slice(summaryScalarLaneStart, summaryScalarLaneEnd),
    summaryWarTypeCounts: trace.summaryWarTypeCounts.slice(summaryWarTypeLaneStart, summaryWarTypeLaneEnd),
    summaryAttackOutcomeCounts: trace.summaryAttackOutcomeCounts.slice(summaryAttackOutcomeLaneStart, summaryAttackOutcomeLaneEnd),
    summaryUnitLossCounts: trace.summaryUnitLossCounts.slice(summaryUnitLossLaneStart, summaryUnitLossLaneEnd),
    summaryInfraLossCents: trace.summaryInfraLossCents.slice(summaryInfraLossLaneStart, summaryInfraLossLaneEnd),
    summaryStrategicUnitLossCents: trace.summaryStrategicUnitLossCents.slice(summaryStrategicUnitLossLaneStart, summaryStrategicUnitLossLaneEnd),
  };
}

function createInitialReplayState(response: BlitzPlanResponse, trace: BlitzReplayTrace): ReplayReductionState {
  const nations = plannerNationRows(response).map((nation) => ({
    nationId: nation.nationId,
    avgInfraCents: nation.avgInfraCents,
    unitsByMilitaryUnitOrdinal: [...nation.unitsByMilitaryUnitOrdinal],
    beigeUntilTurn: trace.startTurn + Math.max(0, nation.beigeTurns),
  }));
  const wars: ReplayMutableWar[] = [];
  let activeWarCount = 0;

  decodeExistingWars(response).forEach((existingWar, warIndex) => {
    const packedCombatState = (existingWar.attackerMaps & 0xF)
      | ((existingWar.defenderMaps & 0xF) << 4)
      | ((existingWar.attackerResistance & 0x7F) << 8)
      | ((existingWar.defenderResistance & 0x7F) << 15);
    const packedFlags = (existingWar.warTypeOrdinal & 0x3F)
      | ((existingWar.statusOrdinal & 0x1F) << 6)
      | ((existingWar.groundControlOwnerOrdinal & 0x3) << 11)
      | ((existingWar.airSuperiorityOwnerOrdinal & 0x3) << 13)
      | ((existingWar.blockadeOwnerOrdinal & 0x3) << 15)
      | (existingWar.attackerFortified ? (1 << 17) : 0)
      | (existingWar.defenderFortified ? (1 << 18) : 0);
    const war = createMutableWar(
      warIndex,
      existingWar.attackerNationId,
      existingWar.defenderNationId,
      existingWar.startTurn,
      packedCombatState,
      packedFlags,
    );
    wars.push(war);
    if (war.active) {
      activeWarCount += 1;
    }
  });

  return {
    nations,
    wars,
    activeWarCount,
    declaredWarCount: 0,
    concludedWarCount: 0,
    summary: createTraceSummary(),
  };
}

function updateBeigeUntil(
  state: ReplayReductionState,
  nationIndexById: ReadonlyMap<number, number>,
  nationId: number,
  untilTurn: number,
): void {
  const nationIndex = nationIndexById.get(nationId);
  if (nationIndex == null) {
    return;
  }
  const nation = state.nations[nationIndex];
  if (!nation) {
    return;
  }
  const currentTurn = untilTurn - 24;
  const baselineTurn = Math.max(nation.beigeUntilTurn, currentTurn);
  nation.beigeUntilTurn = baselineTurn + 24;
}

function resetBeigeToCurrentTurn(
  state: ReplayReductionState,
  nationIndexById: ReadonlyMap<number, number>,
  nationId: number,
  currentTurn: number,
): void {
  const nationIndex = nationIndexById.get(nationId);
  if (nationIndex == null) {
    return;
  }
  const nation = state.nations[nationIndex];
  if (!nation) {
    return;
  }
  nation.beigeUntilTurn = currentTurn;
}

function applySummaryDelta(summary: BlitzTraceSummary, turn: ReplayTurnSlice): void {
  summary.attackers.warsDeclared += turn.summaryScalarLanes[0] ?? 0;
  summary.attackers.warsWon += turn.summaryScalarLanes[1] ?? 0;
  summary.attackers.warsLost += turn.summaryScalarLanes[2] ?? 0;
  summary.attackers.warsExpired += turn.summaryScalarLanes[3] ?? 0;
  summary.defenders.warsDeclared += turn.summaryScalarLanes[4] ?? 0;
  summary.defenders.warsWon += turn.summaryScalarLanes[5] ?? 0;
  summary.defenders.warsLost += turn.summaryScalarLanes[6] ?? 0;
  summary.defenders.warsExpired += turn.summaryScalarLanes[7] ?? 0;

  const sides: BlitzTraceSideSummary[] = [summary.attackers, summary.defenders];
  sides.forEach((sideSummary, sideIndex) => {
    for (let warTypeOrdinal = 0; warTypeOrdinal < WAR_TYPE_LABELS.length; warTypeOrdinal += 1) {
      incrementOrdinal(
        sideSummary.warDeclarationsByTypeOrdinal,
        warTypeOrdinal,
        turn.summaryWarTypeCounts[(sideIndex * WAR_TYPE_LABELS.length) + warTypeOrdinal] ?? 0,
      );
    }

    for (let attackTypeOrdinal = 0; attackTypeOrdinal < ATTACK_TYPE_LABELS.length; attackTypeOrdinal += 1) {
      let total = 0;
      for (let successOrdinal = 0; successOrdinal < SUCCESS_TYPE_LABELS.length; successOrdinal += 1) {
        const bucket = ((sideIndex * ATTACK_TYPE_LABELS.length) + attackTypeOrdinal) * SUCCESS_TYPE_LABELS.length + successOrdinal;
        total += turn.summaryAttackOutcomeCounts[bucket] ?? 0;
      }
      incrementOrdinal(sideSummary.attackCountsByTypeOrdinal, attackTypeOrdinal, total);
    }

    PURCHASABLE_SUMMARY_UNIT_ORDINALS.forEach((unitOrdinal, unitIndex) => {
      incrementOrdinal(
        sideSummary.unitLossesByMilitaryUnitOrdinal,
        unitOrdinal,
        turn.summaryUnitLossCounts[(sideIndex * PURCHASABLE_SUMMARY_UNIT_ORDINALS.length) + unitIndex] ?? 0,
      );
    });

    sideSummary.infraLost += (turn.summaryInfraLossCents[sideIndex] ?? 0) / 100;
  });
}

function materializeReplayFrame(
  trace: BlitzReplayTrace,
  state: ReplayReductionState,
  frameIndex: number,
  absoluteTurn: number,
  deltaDeclaredWars: BlitzReplayDeclaredWar[],
  deltaConcludedWars: BlitzReplayConcludedWar[],
): BlitzReplayFrameView {
  return {
    key: frameIndex === 0 ? "initial" : `frame-${frameIndex}`,
    label: `Turn ${Math.max(0, absoluteTurn - trace.startTurn)}`,
    currentTurn: Math.max(0, absoluteTurn - trace.startTurn),
    absoluteTurn,
    nations: state.nations.map((nation) => ({
      nationId: nation.nationId,
      avgInfraCents: nation.avgInfraCents,
      unitsByMilitaryUnitOrdinal: [...nation.unitsByMilitaryUnitOrdinal],
      beigeTurns: Math.max(0, nation.beigeUntilTurn - absoluteTurn),
    })),
    wars: state.wars
      .filter((war) => war.active)
      .map((war) => ({
        warIndex: war.warIndex,
        declarerNationId: war.declarerNationId,
        targetNationId: war.targetNationId,
        warTypeOrdinal: war.warTypeOrdinal,
        startTurn: war.startTurn,
        statusOrdinal: war.statusOrdinal,
        attackerMaps: war.attackerMaps,
        defenderMaps: war.defenderMaps,
        attackerResistance: war.attackerResistance,
        defenderResistance: war.defenderResistance,
        groundControlOwnerOrdinal: war.groundControlOwnerOrdinal,
        airSuperiorityOwnerOrdinal: war.airSuperiorityOwnerOrdinal,
        blockadeOwnerOrdinal: war.blockadeOwnerOrdinal,
        attackerFortified: war.attackerFortified,
        defenderFortified: war.defenderFortified,
      })),
    deltaDeclaredWars,
    deltaConcludedWars,
    declaredWarCount: state.declaredWarCount,
    concludedWarCount: state.concludedWarCount,
    summary: cloneTraceSummary(state.summary),
  };
}

function applyReplayTurn(
  state: ReplayReductionState,
  turn: ReplayTurnSlice,
  nationIndexById: ReadonlyMap<number, number>,
  participantIds: readonly number[],
): { declaredWars: BlitzReplayDeclaredWar[]; concludedWars: BlitzReplayConcludedWar[] } {
  let nationLaneOffset = 0;
  turn.changedNationIndexes.forEach((nationIndex, changeIndex) => {
    const nation = state.nations[nationIndex];
    const mask = turn.changedNationMasks[changeIndex] ?? 0;
    if (!nation) {
      if ((mask & NATION_MASK_AVG_INFRA_CENTS) !== 0) nationLaneOffset += 1;
      if ((mask & NATION_MASK_UNIT_COUNTS) !== 0) nationLaneOffset += MILITARY_UNIT_LABELS.length;
      return;
    }

    if ((mask & NATION_MASK_AVG_INFRA_CENTS) !== 0) {
      nation.avgInfraCents = turn.changedNationLanes[nationLaneOffset] ?? nation.avgInfraCents;
      nationLaneOffset += 1;
    }
    if ((mask & NATION_MASK_UNIT_COUNTS) !== 0) {
      nation.unitsByMilitaryUnitOrdinal = turn.changedNationLanes.slice(nationLaneOffset, nationLaneOffset + MILITARY_UNIT_LABELS.length);
      nationLaneOffset += MILITARY_UNIT_LABELS.length;
    }
  });

  let warLaneOffset = 0;
  turn.changedWarIndexes.forEach((warIndex, changeIndex) => {
    const war = state.wars[warIndex];
    const mask = turn.changedWarMasks[changeIndex] ?? 0;
    if (!war) {
      if ((mask & WAR_MASK_COMBAT_STATE) !== 0) warLaneOffset += 1;
      if ((mask & WAR_MASK_FLAGS) !== 0) warLaneOffset += 1;
      return;
    }

    if ((mask & WAR_MASK_COMBAT_STATE) !== 0) {
      decodeCombatState(war, turn.changedWarLanes[warLaneOffset] ?? 0);
      warLaneOffset += 1;
    }
    if ((mask & WAR_MASK_FLAGS) !== 0) {
      decodeFlags(war, turn.changedWarLanes[warLaneOffset] ?? 0);
      warLaneOffset += 1;
    }
  });

  const declaredWars: BlitzReplayDeclaredWar[] = [];
  for (let laneOffset = 0, pairOffset = 0; laneOffset < turn.declaredWarLanes.length; laneOffset += 3, pairOffset += 2) {
    const warIndex = state.wars.length;
    const declarerNationId = participantIds[turn.declaredWarPairs[pairOffset] ?? -1] ?? 0;
    const targetNationId = participantIds[turn.declaredWarPairs[pairOffset + 1] ?? -1] ?? 0;
    const startTurn = turn.declaredWarLanes[laneOffset] ?? turn.turn;
    const war = createMutableWar(
      warIndex,
      declarerNationId,
      targetNationId,
      startTurn,
      turn.declaredWarLanes[laneOffset + 1] ?? 0,
      turn.declaredWarLanes[laneOffset + 2] ?? 0,
    );
    state.wars.push(war);
    state.activeWarCount += 1;
    state.declaredWarCount += 1;
    resetBeigeToCurrentTurn(state, nationIndexById, declarerNationId, turn.turn);
    declaredWars.push({
      warIndex,
      declarerNationId,
      targetNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      startTurn,
    });
  }

  const concludedWars: BlitzReplayConcludedWar[] = [];
  for (let laneOffset = 0; laneOffset < turn.concludedWarLanes.length; laneOffset += CONCLUDED_WAR_LANE_STRIDE) {
    const warIndex = turn.concludedWarLanes[laneOffset] ?? -1;
    const endStatusOrdinal = turn.concludedWarLanes[laneOffset + 1] ?? -1;
    const war = state.wars[warIndex];
    if (!war) {
      continue;
    }
    if (war.active) {
      war.active = false;
      state.activeWarCount = Math.max(0, state.activeWarCount - 1);
    }
    war.statusOrdinal = endStatusOrdinal;
    state.concludedWarCount += 1;
    const statusName = WAR_STATUS_NAMES[endStatusOrdinal] ?? "";
    if (statusName === "ATTACKER_VICTORY") {
      updateBeigeUntil(state, nationIndexById, war.targetNationId, turn.turn + 24);
    } else if (statusName === "DEFENDER_VICTORY") {
      updateBeigeUntil(state, nationIndexById, war.declarerNationId, turn.turn + 24);
    }
    concludedWars.push({
      warIndex,
      declarerNationId: war.declarerNationId,
      targetNationId: war.targetNationId,
      endStatusOrdinal,
    });
  }

  applySummaryDelta(state.summary, turn);
  return { declaredWars, concludedWars };
}

export function buildReplayTimeline(response: BlitzPlanResponse | null | undefined): BlitzReplayTimeline {
  const trace = response?.trace;
  if (!response || !trace) {
    return EMPTY_REPLAY_TIMELINE;
  }

  const nationIndexById = new Map<number, number>(plannerNationRows(response).map((nation, nationIndex) => [nation.nationId, nationIndex]));
  const frameCount = traceTurnCount(trace) + 1;
  const checkpoints = new Map<number, ReplayReductionState>();
  const rollingState = createInitialReplayState(response, trace);
  checkpoints.set(0, cloneReplayReductionState(rollingState));

  for (let turnIndex = 0; turnIndex < traceTurnCount(trace); turnIndex += 1) {
    const turn = replayTurnSlice(trace, turnIndex);
    applyReplayTurn(rollingState, turn, nationIndexById, response.participantIds);
    const frameIndex = turnIndex + 1;
    if (frameIndex % REPLAY_CHECKPOINT_INTERVAL === 0) {
      checkpoints.set(frameIndex, cloneReplayReductionState(rollingState));
    }
  }

  return {
    frameCount,
    getFrame(frameIndex) {
      if (frameCount === 0) {
        return null;
      }

      const clampedFrameIndex = Math.max(0, Math.min(frameIndex, frameCount - 1));
      const checkpointFrameIndex = Math.floor(clampedFrameIndex / REPLAY_CHECKPOINT_INTERVAL) * REPLAY_CHECKPOINT_INTERVAL;
      const checkpoint = checkpoints.get(checkpointFrameIndex) ?? checkpoints.get(0);
      if (!checkpoint) {
        return null;
      }

      const state = cloneReplayReductionState(checkpoint);
      let deltaDeclaredWars: BlitzReplayDeclaredWar[] = [];
      let deltaConcludedWars: BlitzReplayConcludedWar[] = [];
      for (let sourceFrameIndex = checkpointFrameIndex; sourceFrameIndex < clampedFrameIndex; sourceFrameIndex += 1) {
        const applied = applyReplayTurn(state, replayTurnSlice(trace, sourceFrameIndex), nationIndexById, response.participantIds);
        if (sourceFrameIndex + 1 === clampedFrameIndex) {
          deltaDeclaredWars = applied.declaredWars;
          deltaConcludedWars = applied.concludedWars;
        }
      }

      const absoluteTurn = clampedFrameIndex === 0
        ? trace.startTurn
        : replayTurnSlice(trace, clampedFrameIndex - 1).turn;
      return materializeReplayFrame(trace, state, clampedFrameIndex, absoluteTurn, deltaDeclaredWars, deltaConcludedWars);
    },
  };
}

export function getActiveBlitzResponse(state: BlitzPlannerState): BlitzPlanResponse | null {
  if (state.activeResultMode === "run") {
    return state.runResponse ?? state.previewResponse;
  }

  return state.previewResponse ?? state.runResponse;
}
