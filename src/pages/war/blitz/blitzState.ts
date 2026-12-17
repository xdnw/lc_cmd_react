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
  type BlitzReplayAction,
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
} from "./blitzApi";
import { applyBlitzNationEdit, computeBlitzNationScore, diffBits, mmrOverridesForNation, parseProjectBitsInput, parseResearchBitsInput } from "./blitzNationMath";
import { BLITZ_COMPACT_TABLE_UNITS, BLITZ_DISPLAY_UNITS } from "./blitzMilitaryUnits";
import { buildDirectedWarFacts, reviewedOpeningAssignments } from "./blitzWarFacts";

export type BlitzResultMode = "preview" | "run";
export type BlitzRequestMode = BlitzResultMode | "simulate";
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
  /** null means this trace has no usable ordered event detail. */
  actions: BlitzReplayAction[] | null;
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
  /** [attackTypeOrdinal * SUCCESS_TYPE_COUNT + successOrdinal] = count */
  attackOutcomesByTypeAndSuccess: number[];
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
  | { type: "restore-accepted-run"; state: BlitzPlannerState }
  | { type: "apply-response"; mode: BlitzResultMode; response: BlitzPlanResponse }
  | { type: "set-active-result-mode"; value: BlitzResultMode }
  | { type: "back-to-draft" }
  | { type: "add-manual-war"; draft?: Partial<Omit<BlitzManualWarDraft, "id">> }
  | { type: "add-manual-wars"; drafts: readonly Partial<Omit<BlitzManualWarDraft, "id">>[] }
  | { type: "set-assignment-pin"; declarerNationId: number; targetNationId: number; warTypeOrdinal: number; pinned: boolean }
  | { type: "remove-manual-war"; id: string }
  | { type: "remove-manual-war-by-pair"; declarerNationId: number; targetNationId: number }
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
    case "restore-accepted-run":
      return action.state;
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
    case "set-assignment-pin": {
      const manualWars = state.manualWars.filter(war => Number(war.declarerNationId) !== action.declarerNationId || Number(war.targetNationId) !== action.targetNationId);
      if (action.pinned) manualWars.push(createManualWarDraft({ declarerNationId: String(action.declarerNationId), targetNationId: String(action.targetNationId), warTypeOrdinal: action.warTypeOrdinal, userPinned: true }));
      return { ...state, manualWars };
    }
    case "remove-manual-war":
      return {
        ...state,
        manualWars: state.manualWars.filter((war) => war.id !== action.id),
      };
    case "remove-manual-war-by-pair": {
      const manualWars = state.manualWars.filter((war) =>
        Number(war.declarerNationId) !== action.declarerNationId ||
        Number(war.targetNationId) !== action.targetNationId);
      return manualWars.length === state.manualWars.length ? state : { ...state, manualWars };
    }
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

function reviewedResponseOpening(
  response: BlitzPlanResponse | null,
  manualWars: readonly BlitzManualWarDraft[],
  removedAssignmentKeys?: ReadonlySet<string>,
  excludedWarIds: ReadonlySet<number> = new Set(),
): BlitzAssignedWar[] {
  const assignments = decodeAssignments(response).filter(war => !removedAssignmentKeys?.has(`${war.declarerNationId}:${war.targetNationId}`));
  const existingWars = decodeExistingWars(response).filter(war => !excludedWarIds.has(war.warId));
  return reviewedOpeningAssignments(buildDirectedWarFacts({ assignments, existingWars, manualWars }), assignments);
}

const openingWarKey = (war: Pick<BlitzPlannedWar, "declarerNationId" | "targetNationId" | "warTypeOrdinal">) =>
  `${war.declarerNationId}:${war.targetNationId}:${war.warTypeOrdinal}`;

/** Pinning is an optimizer constraint, not a change to the currently reviewed opening. */
export function openingMatchesResponse(response: BlitzPlanResponse, manualWars: readonly BlitzManualWarDraft[], removedAssignmentKeys: ReadonlySet<string>, excludedWarIds: ReadonlySet<number>): boolean {
  const accepted = new Set(decodeAssignments(response).map(openingWarKey));
  const reviewed = reviewedResponseOpening(response, manualWars, removedAssignmentKeys, excludedWarIds);
  return manualWars.every(war => toPlannedWar(war) !== null) && reviewed.length === accepted.size && reviewed.every(war => accepted.delete(openingWarKey(war)));
}

export function buildBlitzPlanRequest(
  state: BlitzPlannerState,
  mode: BlitzRequestMode,
  removedAssignmentKeys?: ReadonlySet<string>,
  excludedWarIds: ReadonlySet<number> = new Set(),
  excludedOpeningKeys: ReadonlySet<string> = new Set(),
): BlitzPlanRequest {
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
  const manualWars = state.manualWars.map(toPlannedWar);
  if (mode === "simulate" && manualWars.some((war) => war === null)) {
    throw new Error("Complete or remove the invalid manual declaration before simulating.");
  }
  let plannedWars = manualWars.filter((war): war is BlitzPlannedWar => Boolean(war));
  if (mode === "simulate") {
    const response = getActiveBlitzResponse(state);
    const pins = new Map(plannedWars.map(war => [`${war.declarerNationId}:${war.targetNationId}`, war.userPinned]));
    plannedWars = reviewedResponseOpening(response, state.manualWars, removedAssignmentKeys, excludedWarIds).map(war => ({
      declarerNationId: war.declarerNationId,
      targetNationId: war.targetNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      userPinned: pins.get(`${war.declarerNationId}:${war.targetNationId}`) ?? false,
    }));
  }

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
    excludedWarIds: Array.from(excludedWarIds).sort((left, right) => left - right),
    excludedOpeningPairs: mode === "run" ? Array.from(excludedOpeningKeys).sort().flatMap(pair => pair.split(":").map(Number)) : [],
    runAssignment: mode === "run",
    captureTrace: mode === "simulate" || (mode === "run" && state.captureTrace),
  };
}

/** An older/incompatible server must not silently restore a rejected opening. */
export function assertOpeningExclusions(request: BlitzPlanRequest, response: BlitzPlanResponse): void {
  const excluded = new Set<string>();
  for (let i = 0; i < request.excludedOpeningPairs.length; i += 2) {
    excluded.add(`${request.excludedOpeningPairs[i]}:${request.excludedOpeningPairs[i + 1]}`);
  }
  if (decodeAssignments(response).some(war => excluded.has(`${war.declarerNationId}:${war.targetNationId}`))) {
    throw new Error("The optimizer returned an excluded opening pair. Plan left unchanged; update the backend before retrying.");
  }
}

/** Keep the current review if the optimizer drops or changes an explicit fixed declaration. */
export function assertPinnedOpenings(request: BlitzPlanRequest, response: BlitzPlanResponse): void {
  const accepted = new Set(decodeAssignments(response).map(openingWarKey));
  const missing = request.plannedWars.filter(war => !accepted.has(openingWarKey(war)));
  if (missing.length) {
    const first = missing[0];
    throw new Error(`Pinned opening ${first.declarerNationId} → ${first.targetNationId} was rejected. Review its current eligibility or unpin it before optimizing.`);
  }
}

/** Don't show an exact replay when a stale/incompatible server omitted or added an opening. */
export function assertExactPlanResponse(request: BlitzPlanRequest, response: BlitzPlanResponse): void {
  const expected = new Set(request.plannedWars.map(openingWarKey));
  const actual = decodeAssignments(response);
  if (!response.trace || !response.objective ||
      expected.size !== request.plannedWars.length ||
      actual.length !== expected.size ||
      actual.some((war) => !expected.delete(openingWarKey(war))) ||
      expected.size !== 0) {
    throw new Error("The server did not return a replay of the reviewed opening plan. Plan left unchanged.");
  }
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
  return BLITZ_COMPACT_TABLE_UNITS.map((unit) => {
    return String(row.unitsByMilitaryUnitOrdinal[unit.ordinal] ?? 0);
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
  const warTypeSuffix = options.includeWarType
    ? `|type:${labelFromOrdinal(WAR_TYPE_LABELS, assignment.warTypeOrdinal, `Type ${assignment.warTypeOrdinal}`)}`
    : "";
  const initialAttackSuffix = options.includeInitialAttacks && assignment.initialAttackTypeOrdinal >= 0
    ? `|attack:${labelFromOrdinal(ATTACK_TYPE_LABELS, assignment.initialAttackTypeOrdinal, `Attack ${assignment.initialAttackTypeOrdinal}`)}`
    : "";
  return hyperlinkFormula(nationUrl(assignment.declarerNationId), `${label}${warTypeSuffix}${initialAttackSuffix}`);
}

export function buildBlitzSheetTsv(response: BlitzPlanResponse | null, rules: BlitzMilitaryRules | null, options: BlitzSheetTsvOptions = {}, responseAssignments: readonly BlitzAssignedWar[] = decodeAssignments(response)): string {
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

    if (!nationById.has(assignment.targetNationId) || !nationById.has(assignment.declarerNationId)) {
      throw new Error("A declaration references a nation outside the plan.");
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
    const defenderAssignments = assignmentsByDefender.get(defender.nationId) ?? [];
    if (defenderAssignments.length > 3) {
      throw new Error(`${nationLabel} has ${defenderAssignments.length} declarations; a blitz sheet supports at most three per target.`);
    }
    const assignmentCells = [...defenderAssignments]
      .sort((left, right) => compareAssignments(left, right, nationById))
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
const NATION_MASK_BEIGE_UNTIL_TURN = 0x4;
const NATION_MASK_VM_UNTIL_TURN = 0x8;
const WAR_MASK_COMBAT_STATE = 0x1;
const WAR_MASK_FLAGS = 0x2;
const INITIAL_WAR_LANE_STRIDE = 3;
const DECLARED_WAR_LANE_STRIDE = 3;
const CONCLUDED_WAR_LANE_STRIDE = 2;
const TURN_META_LANE_STRIDE = 12;
const PURCHASABLE_SUMMARY_UNIT_ORDINALS = BLITZ_DISPLAY_UNITS.map((unit) => unit.ordinal);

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
};

type ReplayMutableNation = {
  nationId: number;
  avgInfraCents: number;
  unitsByMilitaryUnitOrdinal: number[];
  beigeUntilTurn: number;
  vmUntilTurn: number;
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
    attackOutcomesByTypeAndSuccess: [],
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
    attackOutcomesByTypeAndSuccess: [...summary.attackOutcomesByTypeAndSuccess],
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

function materializeWar(war: ReplayMutableWar): BlitzWarReplayState {
  const { active: _active, ...state } = war;
  return state;
}

function traceTurnCount(trace: BlitzReplayTrace): number {
  return Math.floor(trace.turnMetaLanes.length / TURN_META_LANE_STRIDE);
}

type ReplaySummarySlice = Pick<ReplayTurnSlice, "summaryScalarLanes" | "summaryWarTypeCounts" | "summaryAttackOutcomeCounts" | "summaryUnitLossCounts" | "summaryInfraLossCents">;

function replaySummarySlice(trace: BlitzReplayTrace, turnIndex: number): ReplaySummarySlice {
  const offset = turnIndex * TURN_META_LANE_STRIDE;
  const next = offset + TURN_META_LANE_STRIDE;
  const hasNext = turnIndex + 1 < traceTurnCount(trace);
  const slice = (lane: number[], index: number) =>
    lane.slice(trace.turnMetaLanes[offset + index] ?? 0, hasNext ? (trace.turnMetaLanes[next + index] ?? lane.length) : lane.length);
  return {
    summaryScalarLanes: slice(trace.summaryScalarLanes, 7),
    summaryWarTypeCounts: slice(trace.summaryWarTypeCounts, 8),
    summaryAttackOutcomeCounts: slice(trace.summaryAttackOutcomeCounts, 9),
    summaryUnitLossCounts: slice(trace.summaryUnitLossCounts, 10),
    summaryInfraLossCents: slice(trace.summaryInfraLossCents, 11),
  };
}

/** Campaign totals without materializing or replaying the event/war/nation lanes. */
export function summarizeBlitzReplay(trace: BlitzReplayTrace | null): BlitzTraceSummary | null {
  if (!trace) return null;
  const summary = createTraceSummary();
  for (let turn = 0; turn < traceTurnCount(trace); turn++) applySummaryDelta(summary, replaySummarySlice(trace, turn));
  return summary;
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

  const changedNationEntryEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset] ?? trace.changedNationIndexes.length) : trace.changedNationIndexes.length;
  const changedNationLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 1] ?? trace.changedNationLanes.length) : trace.changedNationLanes.length;
  const changedWarEntryEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 2] ?? trace.changedWarIndexes.length) : trace.changedWarIndexes.length;
  const changedWarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 3] ?? trace.changedWarLanes.length) : trace.changedWarLanes.length;
  const declaredWarPairEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 4] ?? trace.declaredWarPairs.length) : trace.declaredWarPairs.length;
  const declaredWarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 5] ?? trace.declaredWarLanes.length) : trace.declaredWarLanes.length;
  const concludedWarLaneEnd = hasNext ? (trace.turnMetaLanes[nextMetaOffset + 6] ?? trace.concludedWarLanes.length) : trace.concludedWarLanes.length;

  return {
    // First execution frame is the opening at the scenario's start turn.
    turn: trace.startTurn + turnIndex,
    changedNationIndexes: trace.changedNationIndexes.slice(changedNationEntryStart, changedNationEntryEnd),
    changedNationMasks: trace.changedNationMasks.slice(changedNationEntryStart, changedNationEntryEnd),
    changedNationLanes: trace.changedNationLanes.slice(changedNationLaneStart, changedNationLaneEnd),
    changedWarIndexes: trace.changedWarIndexes.slice(changedWarEntryStart, changedWarEntryEnd),
    changedWarMasks: trace.changedWarMasks.slice(changedWarEntryStart, changedWarEntryEnd),
    changedWarLanes: trace.changedWarLanes.slice(changedWarLaneStart, changedWarLaneEnd),
    declaredWarPairs: trace.declaredWarPairs.slice(declaredWarPairStart, declaredWarPairEnd),
    declaredWarLanes: trace.declaredWarLanes.slice(declaredWarLaneStart, declaredWarLaneEnd),
    concludedWarLanes: trace.concludedWarLanes.slice(concludedWarLaneStart, concludedWarLaneEnd),
    ...replaySummarySlice(trace, turnIndex),
  };
}

function createInitialReplayState(response: BlitzPlanResponse, trace: BlitzReplayTrace): ReplayReductionState {
  const nations = plannerNationRows(response).map((nation) => ({
    nationId: nation.nationId,
    avgInfraCents: nation.avgInfraCents,
    unitsByMilitaryUnitOrdinal: [...nation.unitsByMilitaryUnitOrdinal],
    beigeUntilTurn: nation.beigeTurns > 0 ? trace.startTurn + nation.beigeTurns : 0,
    vmUntilTurn: nation.vmTurns > 0 ? trace.startTurn + nation.vmTurns : 0,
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

function applySummaryDelta(summary: BlitzTraceSummary, turn: ReplaySummarySlice): void {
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
      for (let successOrdinal = 0; successOrdinal < SUCCESS_TYPE_LABELS.length; successOrdinal += 1) {
        const bucket = ((sideIndex * ATTACK_TYPE_LABELS.length) + attackTypeOrdinal) * SUCCESS_TYPE_LABELS.length + successOrdinal;
        const summaryBucket = attackTypeOrdinal * SUCCESS_TYPE_LABELS.length + successOrdinal;
        incrementOrdinal(
          sideSummary.attackOutcomesByTypeAndSuccess,
          summaryBucket,
          turn.summaryAttackOutcomeCounts[bucket] ?? 0,
        );
      }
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

function replayLifecycleDelta(state: ReplayReductionState, turn: ReplayTurnSlice | null): {
  declaredWars: BlitzReplayDeclaredWar[];
  concludedWars: BlitzReplayConcludedWar[];
} {
  const declaredWars: BlitzReplayDeclaredWar[] = [];
  const concludedWars: BlitzReplayConcludedWar[] = [];
  if (!turn) return { declaredWars, concludedWars };

  const declarationCount = Math.floor(turn.declaredWarLanes.length / DECLARED_WAR_LANE_STRIDE);
  const firstWarIndex = state.wars.length - declarationCount;
  for (let ordinal = 0; ordinal < declarationCount; ordinal += 1) {
    const war = state.wars[firstWarIndex + ordinal];
    if (war) declaredWars.push({
      warIndex: war.warIndex,
      declarerNationId: war.declarerNationId,
      targetNationId: war.targetNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      startTurn: war.startTurn,
    });
  }
  for (let offset = 0; offset + 1 < turn.concludedWarLanes.length; offset += CONCLUDED_WAR_LANE_STRIDE) {
    const war = state.wars[turn.concludedWarLanes[offset]];
    if (war) concludedWars.push({
      warIndex: war.warIndex,
      declarerNationId: war.declarerNationId,
      targetNationId: war.targetNationId,
      endStatusOrdinal: turn.concludedWarLanes[offset + 1],
    });
  }
  return { declaredWars, concludedWars };
}

/** Shared framing of the packed event stream. The full decoder additionally
 * validates lifecycle and action state; navigation only needs stable identity. */
function replayEventBounds(lanes: readonly number[], offset: number, end: number) {
  if (offset + 2 > end) return null;
  const header = lanes[offset], warIndex = lanes[offset + 1];
  if (!Number.isInteger(header) || header < 0 || header > 0x1ffff ||
      !Number.isSafeInteger(warIndex) || warIndex < 0) return null;
  const kind = header & 3;
  if (kind === 0 || kind === 2) return header === kind ? { header, warIndex, next: offset + 2 } : null;
  if (kind !== 1 || offset + 7 > end || ((header >>> 15) & 3) > 2) return null;
  let next = offset + 7;
  for (const mask of [lanes[offset + 5], lanes[offset + 6]]) {
    if (!Number.isInteger(mask) || mask < 0 || mask >= 2 ** MILITARY_UNIT_LABELS.length) return null;
    for (let bits = mask; bits; bits &= bits - 1) next++;
  }
  return next <= end ? { header, warIndex, next } : null;
}
function replayEventRange(trace: BlitzReplayTrace, frame: number): [number, number] | null {
  const { eventTurnOffsets: offsets, eventLanes: lanes } = trace;
  if (!offsets || !lanes || offsets.length !== traceTurnCount(trace) + 1 ||
      offsets[0] !== 0 || offsets[offsets.length - 1] !== lanes.length) return null;
  if (frame === 0) return [0, 0];
  const start = offsets[frame - 1], end = offsets[frame];
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start <= end && end <= lanes.length
    ? [start, end] : null;
}

export type BlitzReplayActivityIndex = {all: number[]; nations: Map<number, number[]>; wars: Map<number, number[]>};

/** Index unique action turns by stable war instance and participant identity,
 * without storing action objects or replaying state. O(events + war instances
 * + turns), retained storage proportional to unique war/nation turn entries. */
export function buildReplayActivityIndex(response: BlitzPlanResponse | null | undefined): BlitzReplayActivityIndex | null {
  const trace = response?.trace;
  if (!response || !trace?.eventLanes || !replayEventRange(trace, 0)) return null;
  const result: BlitzReplayActivityIndex = { all: [], nations: new Map(), wars: new Map() };
  const pairs = decodeExistingWars(response).map(w => [w.attackerNationId, w.defenderNationId]);
  for (let p = 0; p + 1 < trace.declaredWarPairs.length; p += 2) {
    pairs.push([response.participantIds[trace.declaredWarPairs[p]], response.participantIds[trace.declaredWarPairs[p + 1]]]);
  }
  const append = (map: Map<number, number[]>, key: number, frame: number) => {
    if (!Number.isSafeInteger(key)) return;
    const values = map.get(key);
    if (!values) map.set(key, [frame]);
    else if (values[values.length - 1] !== frame) values.push(frame);
  };
  for (let frame = 1; frame <= traceTurnCount(trace); frame++) {
    const range = replayEventRange(trace, frame);
    if (!range) return null;
    let [offset, end] = range;
    if (offset < end) result.all.push(frame);
    while (offset < end) {
      const event = replayEventBounds(trace.eventLanes, offset, end);
      if (!event || !pairs[event.warIndex]) return null;
      append(result.wars, event.warIndex, frame);
      for (const id of pairs[event.warIndex]) append(result.nations, id, frame);
      offset = event.next;
    }
  }
  return result;
}

/** Decode only the requested turn; do not materialize event objects during checkpoint reduction. */
function decodeReplayActions(
  trace: BlitzReplayTrace,
  state: ReplayReductionState,
  frameIndex: number,
  turn: ReplayTurnSlice | null,
): BlitzReplayAction[] | null {
  const lanes = trace.eventLanes;
  const range = replayEventRange(trace, frameIndex);
  if (!lanes || !range) return null;
  if (!turn) return [];

  let [offset, end] = range;

  const actions: BlitzReplayAction[] = [];
  const declarationCount = Math.floor(turn.declaredWarLanes.length / DECLARED_WAR_LANE_STRIDE);
  const firstDeclaredIndex = state.wars.length - declarationCount;
  let declarationsRead = 0;
  const pendingConclusions = new Set<number>();
  for (let i = 0; i + 1 < turn.concludedWarLanes.length; i += CONCLUDED_WAR_LANE_STRIDE) {
    pendingConclusions.add(turn.concludedWarLanes[i]);
  }
  const ended = new Set<number>();
  const readLosses = (mask: number): number[] | null => {
    const count = MILITARY_UNIT_LABELS.length;
    if (!Number.isInteger(mask) || mask < 0 || mask >= 2 ** count) return null;
    const losses = new Array<number>(count).fill(0);
    for (let unit = 0; unit < count; unit += 1) {
      if ((mask & (1 << unit)) === 0) continue;
      if (offset >= end || !Number.isSafeInteger(lanes[offset]) || lanes[offset] <= 0) return null;
      losses[unit] = lanes[offset++];
    }
    return losses;
  };

  while (offset < end) {
    const bounds = replayEventBounds(lanes, offset, end);
    if (!bounds) return null;
    const { header, warIndex } = bounds;
    offset += 2;
    const war = state.wars[warIndex];
    if (!war || ended.has(warIndex)) return null;
    const kind = header & 3;
    if (kind === 0) {
      if (header !== 0 || warIndex !== firstDeclaredIndex + declarationsRead
          || declarationsRead >= declarationCount) return null;
      const laneOffset = declarationsRead++ * DECLARED_WAR_LANE_STRIDE;
      const initial = createMutableWar(warIndex, war.declarerNationId, war.targetNationId,
        turn.declaredWarLanes[laneOffset], turn.declaredWarLanes[laneOffset + 1], turn.declaredWarLanes[laneOffset + 2]);
      actions.push({ kind: "declare", war: materializeWar(initial) });
      continue;
    }
    if (warIndex >= firstDeclaredIndex + declarationsRead || (!war.active && !pendingConclusions.has(warIndex))) return null;
    if (kind === 2) {
      if (header !== 2 || !pendingConclusions.delete(warIndex)) return null;
      ended.add(warIndex);
      actions.push({ kind: "conclude", war: materializeWar(war) });
      continue;
    }
    if (kind !== 1 || offset + 5 > end) return null;
    const postAttack = { ...war };
    const packedCombatState = lanes[offset++];
    const packedFlags = lanes[offset++];
    if (!Number.isInteger(packedCombatState) || packedCombatState < 0 || packedCombatState > 0x3fffff
        || !Number.isInteger(packedFlags) || packedFlags < 0 || packedFlags > 0x7ffff) return null;
    decodeCombatState(postAttack, packedCombatState);
    decodeFlags(postAttack, packedFlags);
    const infraLossCents = lanes[offset++];
    const actorLossMask = lanes[offset++];
    const targetLossMask = lanes[offset++];
    const actorLosses = readLosses(actorLossMask);
    const targetLosses = readLosses(targetLossMask);
    if (!actorLosses || !targetLosses || offset !== bounds.next || !Number.isSafeInteger(infraLossCents) || infraLossCents < 0) return null;
    const defenderActing = (header & 4) !== 0;
    const encodedOutcome = (header >>> 9) & 0x3f;
    const groundVariantOrdinal = (header >>> 15) & 3;
    if (groundVariantOrdinal > 2) return null;
    actions.push({
      kind: "attack",
      war: materializeWar(postAttack),
      actorNationId: defenderActing ? war.targetNationId : war.declarerNationId,
      targetNationId: defenderActing ? war.declarerNationId : war.targetNationId,
      attackTypeOrdinal: (header >>> 3) & 0x3f,
      groundVariantOrdinal,
      outcomeOrdinal: encodedOutcome === 0 ? null : encodedOutcome - 1,
      actorLossesByMilitaryUnitOrdinal: actorLosses,
      targetLossesByMilitaryUnitOrdinal: targetLosses,
      infraLossCents,
    });
  }
  // Missing/mismatched lifecycle means this is not a usable ordered event stream.
  return declarationsRead === declarationCount && pendingConclusions.size === 0 ? actions : null;
}

function materializeReplayFrame(
  trace: BlitzReplayTrace,
  state: ReplayReductionState,
  frameIndex: number,
  absoluteTurn: number,
  turn: ReplayTurnSlice | null,
): BlitzReplayFrameView {
  const { declaredWars, concludedWars } = replayLifecycleDelta(state, turn);
  return {
    key: frameIndex === 0 ? "initial" : `frame-${frameIndex}`,
    label: frameIndex === 1 && absoluteTurn === trace.startTurn ? "Opening" : `Turn ${Math.max(0, absoluteTurn - trace.startTurn)}`,
    currentTurn: Math.max(0, absoluteTurn - trace.startTurn),
    absoluteTurn,
    nations: state.nations.map((nation) => ({
      nationId: nation.nationId,
      avgInfraCents: nation.avgInfraCents,
      unitsByMilitaryUnitOrdinal: [...nation.unitsByMilitaryUnitOrdinal],
      beigeTurns: Math.max(0, nation.beigeUntilTurn - absoluteTurn),
      vmTurns: Math.max(0, nation.vmUntilTurn - absoluteTurn),
    })),
    wars: state.wars.filter((war) => war.active).map(materializeWar),
    deltaDeclaredWars: declaredWars,
    deltaConcludedWars: concludedWars,
    actions: decodeReplayActions(trace, state, frameIndex, turn),
    declaredWarCount: state.declaredWarCount,
    concludedWarCount: state.concludedWarCount,
    summary: cloneTraceSummary(state.summary),
  };
}

type ReplayChangeObserver = {
  units: (nation: ReplayMutableNation, sign: 1 | -1) => void;
  war: (war: ReplayMutableWar, sign: 1 | -1) => void;
};

function applyReplayTurn(
  state: ReplayReductionState,
  turn: ReplayTurnSlice,
  participantIds: readonly number[],
  observer?: ReplayChangeObserver,
): void {
  let nationLaneOffset = 0;
  turn.changedNationIndexes.forEach((nationIndex, changeIndex) => {
    const nation = state.nations[nationIndex];
    const mask = turn.changedNationMasks[changeIndex] ?? 0;
    if (!nation) {
      if ((mask & NATION_MASK_AVG_INFRA_CENTS) !== 0) nationLaneOffset += 1;
      if ((mask & NATION_MASK_UNIT_COUNTS) !== 0) nationLaneOffset += MILITARY_UNIT_LABELS.length;
      if ((mask & NATION_MASK_BEIGE_UNTIL_TURN) !== 0) nationLaneOffset += 1;
      if ((mask & NATION_MASK_VM_UNTIL_TURN) !== 0) nationLaneOffset += 1;
      return;
    }

    if ((mask & NATION_MASK_AVG_INFRA_CENTS) !== 0) {
      nation.avgInfraCents = turn.changedNationLanes[nationLaneOffset] ?? nation.avgInfraCents;
      nationLaneOffset += 1;
    }
    if ((mask & NATION_MASK_UNIT_COUNTS) !== 0) {
      observer?.units(nation, -1);
      nation.unitsByMilitaryUnitOrdinal = turn.changedNationLanes.slice(nationLaneOffset, nationLaneOffset + MILITARY_UNIT_LABELS.length);
      observer?.units(nation, 1);
      nationLaneOffset += MILITARY_UNIT_LABELS.length;
    }
    if ((mask & NATION_MASK_BEIGE_UNTIL_TURN) !== 0) {
      nation.beigeUntilTurn = turn.changedNationLanes[nationLaneOffset] ?? nation.beigeUntilTurn;
      nationLaneOffset += 1;
    }
    if ((mask & NATION_MASK_VM_UNTIL_TURN) !== 0) {
      nation.vmUntilTurn = turn.changedNationLanes[nationLaneOffset] ?? nation.vmUntilTurn;
      nationLaneOffset += 1;
    }
  });

  for (let laneOffset = 0, pairOffset = 0; laneOffset < turn.declaredWarLanes.length; laneOffset += DECLARED_WAR_LANE_STRIDE, pairOffset += 2) {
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
    observer?.war(war, 1);
    state.activeWarCount += 1;
    state.declaredWarCount += 1;
  }

  let warLaneOffset = 0;
  turn.changedWarIndexes.forEach((warIndex, changeIndex) => {
    const war = state.wars[warIndex];
    const mask = turn.changedWarMasks[changeIndex] ?? 0;
    if (!war) {
      if ((mask & WAR_MASK_COMBAT_STATE) !== 0) warLaneOffset += 1;
      if ((mask & WAR_MASK_FLAGS) !== 0) warLaneOffset += 1;
      return;
    }

    observer?.war(war, -1);
    if ((mask & WAR_MASK_COMBAT_STATE) !== 0) {
      decodeCombatState(war, turn.changedWarLanes[warLaneOffset] ?? 0);
      warLaneOffset += 1;
    }
    if ((mask & WAR_MASK_FLAGS) !== 0) {
      decodeFlags(war, turn.changedWarLanes[warLaneOffset] ?? 0);
      warLaneOffset += 1;
    }
    observer?.war(war, 1);
  });

  for (let laneOffset = 0; laneOffset < turn.concludedWarLanes.length; laneOffset += CONCLUDED_WAR_LANE_STRIDE) {
    const warIndex = turn.concludedWarLanes[laneOffset] ?? -1;
    const endStatusOrdinal = turn.concludedWarLanes[laneOffset + 1] ?? -1;
    const war = state.wars[warIndex];
    if (!war?.active) continue;
    observer?.war(war, -1);
    war.active = false;
    state.activeWarCount = Math.max(0, state.activeWarCount - 1);
    war.statusOrdinal = endStatusOrdinal;
    state.concludedWarCount += 1;
  }

  applySummaryDelta(state.summary, turn);
}

/** One selected side's end-of-frame military / control and cumulative outcomes.
 * Control counts only active wars between the two selected sides. */
export type BlitzCampaignSide = {
  units: number[];
  groundControl: number;
  airControl: number;
  blockades: number;
  activeOpposingWars: number;
  wins: number;
  losses: number;
  expired: number;
  infraLost: number;
  unitLosses: number[];
};
export type BlitzCampaignPoint = { frameIndex: number; attackers: BlitzCampaignSide; defenders: BlitzCampaignSide };

/** Reduce the same packed deltas as replay, once, without materializing frames or
 * decoding ordered events. Work is O(initial nations + initial wars + changed
 * nation/war lanes + turns × fixed summary width); storage O(turns × metrics).
 * Exact selected-side military stocks include both losses and purchases. */
export function buildReplayCampaignSeries(response: BlitzPlanResponse | null | undefined): BlitzCampaignPoint[] {
  const trace = response?.trace;
  if (!response || !trace) return [];
  const state = createInitialReplayState(response, trace);
  const sideById = new Map(plannerNationRows(response).map(n => [n.nationId, n.sideOrdinal]));
  const createSide = (): BlitzCampaignSide => ({
    units: Array(MILITARY_UNIT_LABELS.length).fill(0), groundControl: 0, airControl: 0, blockades: 0,
    activeOpposingWars: 0, wins: 0, losses: 0, expired: 0, infraLost: 0, unitLosses: [],
  });
  const sides = [createSide(), createSide()];
  const observer: ReplayChangeObserver = {
    units(nation, sign) {
      const side = sides[sideById.get(nation.nationId) ?? -1];
      if (!side) return;
      for (let i = 0; i < side.units.length; i++) side.units[i] += sign * (nation.unitsByMilitaryUnitOrdinal[i] ?? 0);
    },
    war(war, sign) {
      if (!war.active) return;
      const a = sideById.get(war.declarerNationId), d = sideById.get(war.targetNationId);
      if (a == null || d == null || a === d || !sides[a] || !sides[d]) return;
      sides[a].activeOpposingWars += sign;
      sides[d].activeOpposingWars += sign;
      const count = (owner: number, metric: "groundControl" | "airControl" | "blockades") => {
        if (owner === 1) sides[a][metric] += sign;
        else if (owner === 2) sides[d][metric] += sign;
      };
      count(war.groundControlOwnerOrdinal, "groundControl");
      count(war.airSuperiorityOwnerOrdinal, "airControl");
      count(war.blockadeOwnerOrdinal, "blockades");
    },
  };
  state.nations.forEach(n => observer.units(n, 1));
  state.wars.forEach(w => observer.war(w, 1));
  const snapshot = (side: BlitzCampaignSide, summary: BlitzTraceSideSummary): BlitzCampaignSide => ({
    ...side, units: [...side.units], wins: summary.warsWon, losses: summary.warsLost,
    expired: summary.warsExpired, infraLost: summary.infraLost, unitLosses: [...summary.unitLossesByMilitaryUnitOrdinal],
  });
  const point = (frameIndex: number): BlitzCampaignPoint => ({
    frameIndex, attackers: snapshot(sides[0], state.summary.attackers), defenders: snapshot(sides[1], state.summary.defenders),
  });
  const result = [point(0)];
  for (let turn = 0; turn < traceTurnCount(trace); turn++) {
    applyReplayTurn(state, replayTurnSlice(trace, turn), response.participantIds, observer);
    result.push(point(turn + 1));
  }
  return result;
}

export function buildReplayTimeline(response: BlitzPlanResponse | null | undefined): BlitzReplayTimeline {
  const trace = response?.trace;
  if (!response || !trace) return EMPTY_REPLAY_TIMELINE;

  const frameCount = traceTurnCount(trace) + 1;
  // Build checkpoints as the replay is visited, rather than reducing the entire horizon
  // before showing frame zero. Keep one forward cursor for ordinary stepping.
  const checkpoints = new Map<number, ReplayReductionState>();
  let cursor = createInitialReplayState(response, trace);
  let cursorFrameIndex = 0;
  let newestCheckpointIndex = 0;
  let cursorTurn: ReplayTurnSlice | null = null;
  checkpoints.set(0, cloneReplayReductionState(cursor));

  return {
    frameCount,
    getFrame(frameIndex) {
      if (Number.isNaN(frameIndex)) return null;
      const target = Math.max(0, Math.min(Math.trunc(frameIndex), frameCount - 1));
      const nearestCheckpointIndex = Math.min(
        Math.floor(target / REPLAY_CHECKPOINT_INTERVAL) * REPLAY_CHECKPOINT_INTERVAL,
        newestCheckpointIndex,
      );
      if (target < cursorFrameIndex || cursorFrameIndex < nearestCheckpointIndex) {
        cursor = cloneReplayReductionState(checkpoints.get(nearestCheckpointIndex)!);
        cursorFrameIndex = nearestCheckpointIndex;
        cursorTurn = cursorFrameIndex > 0 ? replayTurnSlice(trace, cursorFrameIndex - 1) : null;
      }
      while (cursorFrameIndex < target) {
        cursorTurn = replayTurnSlice(trace, cursorFrameIndex);
        applyReplayTurn(cursor, cursorTurn, response.participantIds);
        cursorFrameIndex += 1;
        if (cursorFrameIndex > newestCheckpointIndex && cursorFrameIndex % REPLAY_CHECKPOINT_INTERVAL === 0) {
          checkpoints.set(cursorFrameIndex, cloneReplayReductionState(cursor));
          newestCheckpointIndex = cursorFrameIndex;
        }
      }
      // Public frames do not share mutable nation, war or summary state with this cursor.
      return materializeReplayFrame(trace, cursor, target, cursorTurn?.turn ?? trace.startTurn, cursorTurn);
    },
  };
}

export function getActiveBlitzResponse(state: BlitzPlannerState): BlitzPlanResponse | null {
  if (state.activeResultMode === "run") {
    return state.runResponse ?? state.previewResponse;
  }

  return state.previewResponse ?? state.runResponse;
}
