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
  type BlitzAssignedWar,
  type BlitzDraftEdit,
  DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL,
  type BlitzReplayConcludedWar,
  type BlitzReplayDeclaredWar,
  type BlitzReplayAttackSummary,
  type BlitzNationReplayState,
  type BlitzNationRow,
  type BlitzPlanRequest,
  type BlitzPlanResponse,
  type BlitzPlannedWar,
  type BlitzReplayTrace,
  type BlitzWarReplayState,
  labelFromOrdinal,
  WAR_STATUS_LABELS,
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
  const rules = activeResponse?.rules;
  if (!rules) {
    return state;
  }

  const baseNationById = new Map<number, BlitzNationRow>((activeResponse?.nations ?? []).map((nation) => [nation.nationId, nation]));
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
      const activeResponse = getActiveBlitzResponse(state);
      const rules = activeResponse?.rules;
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
    case "apply-route-overrides": {
      if (action.nationIds.length === 0 || !hasBlitzRouteOverrideValues(action.overrides)) {
        return state;
      }

      const activeResponse = getActiveBlitzResponse(state);
      const rules = activeResponse?.rules;
      const baseNationById = new Map<number, BlitzNationRow>((activeResponse?.nations ?? []).map((nation) => [nation.nationId, nation]));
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

export function buildBlitzSheetTsv(response: BlitzPlanResponse | null, options: BlitzSheetTsvOptions = {}): string {
  if (!response || response.assignments.length === 0) {
    return BLITZ_SHEET_HEADER.join("\t");
  }

  const nationById = new Map(response.nations.map((row) => [row.nationId, row]));
  const assignmentsByDefender = new Map<number, BlitzAssignedWar[]>();
  const includedAttackerAllianceIds = options.attackerAllianceIds
    ? new Set(options.attackerAllianceIds)
    : null;

  response.assignments.forEach((assignment) => {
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
      formatDecimal(response.rules ? computeBlitzNationScore(defender.cities, defender.projectBits, defender.researchBits, defender.avgInfraCents, defender.unitsByMilitaryUnitOrdinal, response.rules) : 0),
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

function replayWarKey(war: Pick<BlitzWarReplayState, "declarerNationId" | "targetNationId">): string {
  return `${war.declarerNationId}:${war.targetNationId}`;
}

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

function addOrdinalLosses(target: number[], losses: readonly number[] | null | undefined): void {
  if (!losses) return;
  losses.forEach((loss, ordinal) => incrementOrdinal(target, ordinal, loss));
}

function sideForNation(nationId: number, attackerIds: ReadonlySet<number>, defenderIds: ReadonlySet<number>): "attackers" | "defenders" | null {
  if (attackerIds.has(nationId)) return "attackers";
  if (defenderIds.has(nationId)) return "defenders";
  return null;
}

function applyDeclaredWarSummary(
  summary: BlitzTraceSummary,
  war: BlitzReplayDeclaredWar,
  attackerIds: ReadonlySet<number>,
  defenderIds: ReadonlySet<number>,
): void {
  const side = sideForNation(war.declarerNationId, attackerIds, defenderIds);
  if (!side) return;
  summary[side].warsDeclared += 1;
  incrementOrdinal(summary[side].warDeclarationsByTypeOrdinal, war.warTypeOrdinal, 1);
}

function applyConcludedWarSummary(
  summary: BlitzTraceSummary,
  war: BlitzReplayConcludedWar,
  attackerIds: ReadonlySet<number>,
  defenderIds: ReadonlySet<number>,
): void {
  const declarerSide = sideForNation(war.declarerNationId, attackerIds, defenderIds);
  const targetSide = sideForNation(war.targetNationId, attackerIds, defenderIds);
  const statusLabel = labelFromOrdinal(WAR_STATUS_LABELS, war.endStatusOrdinal, "").toLowerCase();
  if (statusLabel.includes("expired")) {
    if (declarerSide) summary[declarerSide].warsExpired += 1;
    if (targetSide) summary[targetSide].warsExpired += 1;
    return;
  }
  const winningSide = statusLabel.includes("attacker victory") ? declarerSide
    : statusLabel.includes("defender victory") ? targetSide
      : null;
  const losingSide = winningSide === declarerSide ? targetSide
    : winningSide === targetSide ? declarerSide
      : null;
  if (winningSide) summary[winningSide].warsWon += 1;
  if (losingSide) summary[losingSide].warsLost += 1;
}

function applyAttackSummary(
  summary: BlitzTraceSummary,
  attack: BlitzReplayAttackSummary,
  attackerIds: ReadonlySet<number>,
  defenderIds: ReadonlySet<number>,
): void {
  const actorSide = sideForNation(attack.actorNationId, attackerIds, defenderIds);
  const targetSide = sideForNation(attack.targetNationId, attackerIds, defenderIds);
  if (actorSide) {
    incrementOrdinal(summary[actorSide].attackCountsByTypeOrdinal, attack.attackTypeOrdinal, attack.count);
    addOrdinalLosses(summary[actorSide].unitLossesByMilitaryUnitOrdinal, attack.actorUnitLossesByMilitaryUnitOrdinal);
  }
  if (targetSide) {
    addOrdinalLosses(summary[targetSide].unitLossesByMilitaryUnitOrdinal, attack.targetUnitLossesByMilitaryUnitOrdinal);
    summary[targetSide].infraLost += Math.max(0, attack.targetInfraDestroyed);
  }
}

export function buildReplayFrameViews(
  trace: BlitzReplayTrace | null | undefined,
  attackerNationIds: readonly number[] = [],
  defenderNationIds: readonly number[] = [],
): BlitzReplayFrameView[] {
  if (!trace) {
    return [];
  }

  const initialAbsoluteTurn = trace.initialFrame.currentTurn;
  const attackerIds = new Set(attackerNationIds);
  const defenderIds = new Set(defenderNationIds);
  const nationById = new Map<number, BlitzNationReplayState>(trace.initialFrame.nations.map((nation) => [nation.nationId, nation]));
  const warByKey = new Map<string, BlitzWarReplayState>(trace.initialFrame.wars.map((war) => [replayWarKey(war), war]));
  let declaredWarCount = 0;
  let concludedWarCount = 0;
  const summary = createTraceSummary();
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
    summary: cloneTraceSummary(summary),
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
    delta.declaredWars.forEach((war) => applyDeclaredWarSummary(summary, war, attackerIds, defenderIds));
    delta.concludedWars.forEach((war) => applyConcludedWarSummary(summary, war, attackerIds, defenderIds));
    (delta.attackSummaries ?? []).forEach((attack) => applyAttackSummary(summary, attack, attackerIds, defenderIds));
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
      summary: cloneTraceSummary(summary),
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
