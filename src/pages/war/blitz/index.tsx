import React, { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearchParams } from "react-router-dom";

import { useDialog } from "@/components/layout/DialogContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiEndpoint, type CommonEndpoint } from "@/lib/BulkQuery";
import { BLITZPLAN, TABLE } from "@/lib/endpoints";
import { placeholderColumns } from "@/lib/placeholders";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning } from "@/lib/sessionScope";
import { COMMANDS } from "@/lib/commands";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { CM, getTypeBreakdown } from "@/utils/Command";

import {
  applyBlitzNationEdit,
  computeBlitzNationScore,
} from "./blitzNationMath";

import {
  BLITZ_SIDE_MODE_NAMES,
  coerceBlitzPlanResponse,
  DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL,
  diagnostics as decodeDiagnostics,
  existingWars as decodeExistingWars,
  participantLabelByNationId,
  plannerNationRows,
  TURN_1_COUNTER_POLICY_ORDINAL,
  WAR_POLICY_LABELS,
  BLITZ_DECLARATION_WAR_TYPE_ORDINALS,
  warnings as decodeWarnings,
  type BlitzMilitaryRules,
  type BlitzNationRow,
  type BlitzPlanRequest,
  type BlitzPlanResponse,
} from "./blitzApi";
import {
  assertExactPlanResponse,
  assertOpeningExclusions,
  assertPinnedOpenings,
  openingMatchesResponse,
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildReplayTimeline,
  buildReplayCampaignSeries,
  buildReplayActivityIndex,
  clampHorizonTurns,
  createInitialBlitzPlannerState,
  getActiveBlitzResponse,
  hasBlitzRouteOverrideValues,
  pickBlitzRouteOverrideValues,
  parseBlitzPlannerSearchParamState,
  serializeBlitzRouteOverrideValues,
  writeBlitzPlannerSearchParamState,
  type BlitzForceActiveValue,
  type BlitzManualWarDraft,
  type BlitzNationEditDraft,
  type BlitzRequestMode,
  type BlitzWarDraftEndpoint,
} from "./blitzState";
import {
  applyLocalWarExclusions,
  directedWarKey,
  type BlitzNationLabel,
} from "./blitzLegality";
import { useBlitzRowHover } from "./useBlitzRowHover";
import { useBlitzDerivedData } from "./useBlitzDerivedData";
import { validateManualDeclarations, prepareManualDeclarations, manualDeclarationDraft } from "./blitzManualDeclare";
import type { BlitzOpeningEditorModel } from "./BlitzOpeningEditor";
import { BlitzStage1Form } from "./BlitzStage1Form";
import {
  BlitzBulkOverrideBand,
  BlitzExecuteBand,
  BlitzPlanRunSettingsBand,
  BlitzSelectRowsBand,
  BlitzTraceSlider,
  type BulkOverrideValues,
} from "./BlitzControlBands";
import {
  BlitzRulesContext,
  passthroughEffectiveNation,
} from "./BlitzNationTable";
import { BlitzResultTables } from "./BlitzResultTables";
import { BlitzCopyTsvDialog } from "./BlitzCopyTsvDialog";
import { BlitzReplayActions, type BlitzReplayFocus } from "./BlitzReplayActions";
import { BlitzReplayFocusDetails } from "./BlitzReplayFocusDetails";
import { BlitzCampaignTrend } from "./BlitzCampaignTrend";
import { BlitzRunHistory } from "./BlitzRunHistory";
import type { AcceptedBlitzRun } from "./blitzRunComparison";
import type { BlitzPlannerState } from "./blitzState";
import { reviewedOpeningAssignments } from "./blitzWarFacts";

const EMPTY_NATION_ROWS: BlitzNationRow[] = [];
const WAR_POLICY_OPTIONS = COMMANDS.options.WarPolicy?.options ?? WAR_POLICY_LABELS;
const BOTH_SIDE_MODE_ORDINAL = BLITZ_SIDE_MODE_NAMES.indexOf("BOTH");
const ATTACKER_SIDE_ORDINAL = 0;
const DEFENDER_SIDE_ORDINAL = 1;

const BLITZ_RULES: CommonEndpoint<BlitzMilitaryRules, Record<string, never>, Record<string, never>> = {
  endpoint: new ApiEndpoint<BlitzMilitaryRules>(
    "blitzrules",
    "blitzRules",
    {},
    (data: unknown) => data as BlitzMilitaryRules,
    3600,
    "SessionStorage",
    "BlitzMilitaryRules",
    "Blitz planner static rules",
    false,
  ),
};

type BlitzSelectorField = "attackers" | "defenders";
type BlitzRouteSearchParamOverrides = Partial<{
  attackers: string;
  defenders: string;
  includeExistingWars: boolean;
}>;

function replayInputIdentity(state: BlitzPlannerState, removedExistingWarIds: ReadonlySet<number>) {
  return [
    state.attackers, state.defenders, state.sideModeOrdinal, state.rebuyModeOrdinal,
    state.objectiveOrdinal, state.turn1DeclarePolicyOrdinal, state.horizonTurns,
    state.includeExistingWars, state.assume5553Buildings,
    state.nationEditsById, removedExistingWarIds,
  ] as const;
}

function getSideRows(rows: readonly BlitzNationRow[], rules: BlitzMilitaryRules | null, side: "attackers" | "defenders"): BlitzNationRow[] {
  if (!rules) {
    return EMPTY_NATION_ROWS;
  }

  const sideOrdinal = side === "attackers" ? ATTACKER_SIDE_ORDINAL : DEFENDER_SIDE_ORDINAL;
  // Sort by base (un-edited) score so display order stays stable while the
  // user edits overrides. computeBlitzNationScore mirrors the backend
  // formula so this matches what the planner sees on first build.
  return rows
    .filter((nation) => nation.sideOrdinal === sideOrdinal)
    .map((nation) => ({
      nation,
      score: computeBlitzNationScore(nation.cities, nation.projectBits, nation.researchBits, nation.avgInfraCents, nation.unitsByMilitaryUnitOrdinal, rules),
    }))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      if (right.nation.cities !== left.nation.cities) {
        return right.nation.cities - left.nation.cities;
      }
      return left.nation.nationId - right.nation.nationId;
    })
    .map(({ nation }) => nation);
}

function normalizeSelectedIds(ids: Set<TableRowId>): Set<number> {
  return new Set(Array.from(ids)
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0));
}

function parseWarPolicyOrdinal(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/_/g, " ");
  if (!normalized) {
    return "";
  }

  const ordinal = WAR_POLICY_LABELS.findIndex((label) => label.toLowerCase() === normalized);
  if (ordinal >= 0) {
    return String(ordinal);
  }

  const optionOrdinal = WAR_POLICY_OPTIONS.findIndex((label) => label.toLowerCase().replace(/_/g, " ") === normalized);
  return optionOrdinal >= 0 ? String(optionOrdinal) : "";
}

function parseNationIdTable(table: { cells?: unknown[][] } | null | undefined): number[] {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  return rows.flatMap((row) => {
    const id = Number(Array.isArray(row) ? row[0] : NaN);
    return Number.isFinite(id) && id > 0 ? [Math.trunc(id)] : [];
  });
}

function parseHorizonTurns(value: string): number {
  return clampHorizonTurns(value);
}

function selectedSideIds(selectedNationIds: ReadonlySet<number>, rows: readonly BlitzNationRow[]): number[] {
  return rows.map((row) => row.nationId).filter((nationId) => selectedNationIds.has(nationId));
}

export default function BlitzPlannerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [state, dispatch] = useReducer(blitzPlannerReducer, searchParams, (initialSearchParams) => {
    const initial = createInitialBlitzPlannerState();
    const params = parseBlitzPlannerSearchParamState(initialSearchParams);
    return {
      ...initial,
      attackers: params.attackers ?? initial.attackers,
      defenders: params.defenders ?? initial.defenders,
      includeExistingWars: params.includeExistingWars ?? initial.includeExistingWars,
    };
  });
  const queryClient = useQueryClient();
  const { showDialog } = useDialog();
  const [selectedNationIds, setSelectedNationIds] = useState<Set<number>>(new Set());
  const [rowMatchQuery, setRowMatchQuery] = useState("");
  const [overridesOpen, setOverridesOpen] = useState<boolean | null>(null);
  const [initialStageOpen, setInitialStageOpen] = useState(true);
  const [expandedNationIds, setExpandedNationIds] = useState<TableRowId[]>([]);
  const [removedExistingWarIds, setRemovedExistingWarIds] = useState<Set<number>>(new Set());
  const [removedAssignmentKeys, setRemovedAssignmentKeys] = useState<Set<string>>(new Set());
  const [excludedOpeningKeys, setExcludedOpeningKeys] = useState<Set<string>>(new Set());
  const [requestStatus, setRequestStatus] = useState<"idle" | "loading-tables" | "optimizing" | "simulating">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [acceptedRuns, setAcceptedRuns] = useState<AcceptedBlitzRun[]>([]);
  const nextRunId = useRef(0);
  const [discardedRun, setDiscardedRun] = useState(false);
  const [traceFrameIndex, setTraceFrameIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayView, setReplayView] = useState<"nations" | "actions">("nations");
  const [replayStepMode, setReplayStepMode] = useState<"turn" | "action">("turn");
  const replayActionsTabRef = useRef<HTMLButtonElement>(null);
  const [replayFocus, setReplayFocus] = useState<BlitzReplayFocus | null>(null);
  const [copyTsvOpen, setCopyTsvOpen] = useState(false);
  const [selectorDrafts, setSelectorDrafts] = useState<{ attackers: string; defenders: string }>(() => ({
    attackers: state.attackers,
    defenders: state.defenders,
  }));
  const deferredTraceFrameIndex = useDeferredValue(traceFrameIndex);
  const routeOverrideValues = useMemo(
    () => pickBlitzRouteOverrideValues(parseBlitzPlannerSearchParamState(searchParams)),
    [searchParams],
  );
  const routeOverrideKey = useMemo(() => serializeBlitzRouteOverrideValues(routeOverrideValues), [routeOverrideValues]);
  const appliedRouteOverrideKeyRef = useRef("");

  const activeResponse = useMemo(() => getActiveBlitzResponse(state), [state]);
  const rules = state.rules;
  // Refs handed to NationTableSection so useBlitzRowHover can attach
  // delegated pointer handlers and toggle hover classes imperatively.
  const attackerSectionRef = React.useRef<HTMLElement | null>(null);
  const defenderSectionRef = React.useRef<HTMLElement | null>(null);
  const sectionRefs = React.useMemo(() => [attackerSectionRef, defenderSectionRef], []);
  // The run request payload is heavy (full nation/edits/manual draft serialization).
  // Building it eagerly per state change made every keystroke pay the cost.
  // Build it on demand from the latest state ref when the user clicks Run.
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const removedExistingWarIdsRef = React.useRef(removedExistingWarIds);
  removedExistingWarIdsRef.current = removedExistingWarIds;
  const removedAssignmentKeysRef = useRef(removedAssignmentKeys);
  removedAssignmentKeysRef.current = removedAssignmentKeys;
  const excludedOpeningKeysRef = useRef(excludedOpeningKeys);
  excludedOpeningKeysRef.current = excludedOpeningKeys;
  const buildRunRequest = useCallback((mode: "run" | "simulate"): BlitzPlanRequest =>
    buildBlitzPlanRequest(stateRef.current, mode, removedAssignmentKeysRef.current, removedExistingWarIdsRef.current, excludedOpeningKeysRef.current), []);
  const runInFlightRef = useRef<{ discarded: boolean } | null>(null);
  const discardRun = useCallback(() => {
    if (!runInFlightRef.current) return;
    runInFlightRef.current.discarded = true;
    setDiscardedRun(true);
  }, []);
  useEffect(() => () => { if (runInFlightRef.current) runInFlightRef.current.discarded = true; }, []);
  // A previous replay is not a simulation of an edited draft.
  const replayInputs = replayInputIdentity(state, removedExistingWarIds);
  const replayInputsRef = useRef(replayInputs);
  replayInputsRef.current = replayInputs;
  const [lastReplayInputs, setLastReplayInputs] = useState<typeof replayInputs | null>(null);
  const openingChanged = useMemo(() => Boolean(activeResponse?.trace && !openingMatchesResponse(activeResponse, state.manualWars, removedAssignmentKeys, removedExistingWarIds)), [activeResponse, state.manualWars, removedAssignmentKeys, removedExistingWarIds]);
  const staleReplay = Boolean(activeResponse?.trace && lastReplayInputs && (
    openingChanged || lastReplayInputs.some((value, index) => value !== replayInputs[index])
  ));
  const lookupByNationId = useMemo(() => participantLabelByNationId(activeResponse) as Map<number, BlitzNationLabel>, [activeResponse]);
  const excludedOpeningPairs = useMemo(() => [...excludedOpeningKeys].map(key => {
    const [declarer, target] = key.split(":").map(Number);
    return { key, declarer: lookupByNationId.get(declarer)?.nationName ?? `#${declarer}`, target: lookupByNationId.get(target)?.nationName ?? `#${target}` };
  }), [excludedOpeningKeys, lookupByNationId]);
  const allowOpening = useCallback((key: string) => setExcludedOpeningKeys(current => {
    const next = new Set(current); next.delete(key); return next;
  }), []);


  const setSelectorValue = useCallback((key: string, value: string) => {
    if (key === "attackers" || key === "defenders") {
      setSelectorDrafts((current) => current[key] === value ? current : { ...current, [key]: value });
    }
  }, []);
  const setHorizonTurnsValue = useCallback((_key: string, value: string) => {
    dispatch({ type: "set-text-field", field: "horizonTurns", value });
  }, []);
  const setOrdinalField = useCallback((field: "sideModeOrdinal" | "rebuyModeOrdinal" | "objectiveOrdinal" | "turn1DeclarePolicyOrdinal", value: number) => {
    dispatch({ type: "set-ordinal-field", field, value });
  }, []);
  const setBooleanField = useCallback((field: "includeExistingWars" | "assume5553Buildings" | "captureTrace", value: boolean) => {
    dispatch({ type: "set-boolean-field", field, value });
  }, []);
  const addManualWars = useCallback((drafts: readonly Partial<Omit<BlitzManualWarDraft, "id">>[]) => {
    dispatch({ type: "add-manual-wars", drafts });
    setExcludedOpeningKeys(current => {
      const next = new Set(current);
      for (const draft of drafts) next.delete(`${draft.declarerNationId}:${draft.targetNationId}`);
      return next.size === current.size ? current : next;
    });
  }, []);

  const syncRouteSearchParams = useCallback((overrides?: BlitzRouteSearchParamOverrides) => {
    setSearchParams((previousSearchParams) => {
      const next = writeBlitzPlannerSearchParamState(previousSearchParams, {
        attackers: overrides?.attackers ?? state.attackers,
        defenders: overrides?.defenders ?? state.defenders,
        includeExistingWars: overrides?.includeExistingWars ?? state.includeExistingWars,
      });
      return next;
    }, {
      replace: true,
      preventScrollReset: true,
      // The editable draft rewrites the URL within its current history entry.
      // Keep the in-flight Build/Optimize result in that same cached workspace.
      state: { ...location.state, lcHistoryEntryKey: location.state?.lcHistoryEntryKey ?? location.key },
    });
  }, [setSearchParams, location.key, location.state, state.attackers, state.defenders, state.includeExistingWars]);

  const commitSelectorDraft = useCallback((field: BlitzSelectorField, value: string) => {
    if (state[field] !== value) {
      dispatch({ type: "set-text-field", field, value });
    }

    syncRouteSearchParams({ [field]: value });
  }, [state, syncRouteSearchParams]);
  const handleSelectorFieldBlur = useCallback((field: BlitzSelectorField) => (event: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) {
      return;
    }

    commitSelectorDraft(field, selectorDrafts[field]);
  }, [commitSelectorDraft, selectorDrafts]);
  const removeManualWar = useCallback((id: string) => {
    const war = stateRef.current.manualWars.find(war => war.id === id);
    if (war) setExcludedOpeningKeys(current => new Set(current).add(`${war.declarerNationId}:${war.targetNationId}`));
    dispatch({ type: "remove-manual-war", id });
  }, []);
  const setAssignmentPin = useCallback((declarerNationId: number, targetNationId: number, warTypeOrdinal: number, pinned: boolean) => {
    dispatch({ type: "set-assignment-pin", declarerNationId, targetNationId, warTypeOrdinal, pinned });
  }, []);
  const removeExistingWar = useCallback((warId: number) => {
    setRemovedExistingWarIds((current) => new Set(current).add(warId));
  }, []);
  const removeAssignment = useCallback((declarerNationId: number, targetNationId: number) => {
    const key = `${declarerNationId}:${targetNationId}`;
    setRemovedAssignmentKeys((current) => new Set(current).add(key));
    setExcludedOpeningKeys((current) => new Set(current).add(key));
    // An accepted pin also appears in a server result. Remove the original
    // manual record so it cannot reappear in the next plan.
    dispatch({ type: "remove-manual-war-by-pair", declarerNationId, targetNationId });
  }, []);
  const loadInitialTables = useCallback(async () => {
    const generation = getScopeGeneration();
    if (isScopeTransitioning() || runInFlightRef.current || requestStatus !== "idle") return;
    const attackersSelection = selectorDrafts.attackers;
    const defendersSelection = selectorDrafts.defenders;
    if (state.attackers !== attackersSelection) {
      dispatch({ type: "set-text-field", field: "attackers", value: attackersSelection });
    }
    if (state.defenders !== defendersSelection) {
      dispatch({ type: "set-text-field", field: "defenders", value: defendersSelection });
    }
    syncRouteSearchParams({
      attackers: attackersSelection,
      defenders: defendersSelection,
    });

    setRequestStatus("loading-tables");
    setRequestError(null);
    try {
      let fetchedRules = state.rules;
      if (!fetchedRules) {
        fetchedRules = await queryClient.fetchQuery(bulkQueryOptions(BLITZ_RULES.endpoint, {}, undefined, 10)).then((result) => {
          if (!result.data) {
            throw new Error("Blitz planner rules response was empty");
          }
          return result.data as BlitzMilitaryRules;
        });
      }
      // Rules are globally independent; the following planner read is not.
      if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
      if (!state.rules) {
        if (!fetchedRules) {
          throw new Error("Blitz planner rules response was empty");
        }
        dispatch({ type: "set-rules", rules: fetchedRules });
      }
      const initialRequest: BlitzPlanRequest = {
        attackers: attackersSelection.trim() || "*",
        defenders: defendersSelection.trim() || "*",
        edits: [],
        plannedWars: [],
        sideModeOrdinal: state.sideModeOrdinal,
        rebuyModeOrdinal: state.rebuyModeOrdinal,
        objectiveOrdinal: state.objectiveOrdinal,
        turn1DeclarePolicyOrdinal: state.turn1DeclarePolicyOrdinal,
        horizonTurns: parseHorizonTurns(state.horizonTurns),
        includeExistingWars: state.includeExistingWars,
        assume5553Buildings: state.assume5553Buildings,
        stochasticSeed: 1,
        currentTurnOverride: null,
        excludedWarIds: [],
        excludedOpeningPairs: [],
        runAssignment: false,
        captureTrace: false,
      };
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: JSON.stringify(initialRequest) }, undefined, 30, 10));
      if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
      if (!result.data) {
        throw new Error("Initial planner response was empty");
      }

      setTraceFrameIndex(0);
      setExpandedNationIds([]);
      setRemovedExistingWarIds(new Set());
      setRemovedAssignmentKeys(new Set());
      setExcludedOpeningKeys(new Set());
      setAcceptedRuns([]);
      setLastReplayInputs(null);
      setInitialStageOpen(false);
      dispatch({
        type: "apply-response",
        mode: "preview",
        response: coerceBlitzPlanResponse(result.data),
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [queryClient, requestStatus, selectorDrafts.attackers, selectorDrafts.defenders, state.assume5553Buildings, state.attackers, state.defenders, state.horizonTurns, state.includeExistingWars, state.objectiveOrdinal, state.rebuyModeOrdinal, state.rules, state.sideModeOrdinal, state.turn1DeclarePolicyOrdinal, syncRouteSearchParams]);
  const runPlanner = useCallback(async (mode: Extract<BlitzRequestMode, "run" | "simulate">) => {
    const generation = getScopeGeneration();
    if (isScopeTransitioning() || runInFlightRef.current || requestStatus !== "idle") return;
    const pending = { discarded: false };
    runInFlightRef.current = pending;
    setDiscardedRun(false);
    setRequestStatus(mode === "simulate" ? "simulating" : "optimizing");
    setRequestError(null);
    try {
      const request = buildRunRequest(mode);
      const requestJson = JSON.stringify(request);
      // Explicit optimizer runs should not retain extra full traces in the query cache or retry automatically.
      const result = await queryClient.fetchQuery({
        ...bulkQueryOptions(BLITZPLAN.endpoint, { request: requestJson }, undefined, 0, 10),
        gcTime: 0,
        retry: false,
      });
      if (pending.discarded || generation !== getScopeGeneration() || isScopeTransitioning()) return;
      if (!result.data) throw new Error("Planner returned no data");
      if (JSON.stringify(buildRunRequest(mode)) !== requestJson) {
        throw new Error("The draft changed during the run. Run the current plan again.");
      }
      const response = coerceBlitzPlanResponse(result.data);
      if (mode === "simulate") assertExactPlanResponse(request, response);
      else { assertOpeningExclusions(request, response); assertPinnedOpenings(request, response); }
      setTraceFrameIndex(0);
      setRemovedAssignmentKeys(new Set());
      setLastReplayInputs(response.trace ? replayInputsRef.current : null);
      const run: AcceptedBlitzRun = {
        id: ++nextRunId.current, generation, request, response,
        state: { ...stateRef.current, runResponse: response, activeResultMode: "run" },
        excludedExistingWarIds: removedExistingWarIdsRef.current,
        excludedOpeningKeys: excludedOpeningKeysRef.current,
      };
      setAcceptedRuns(current => [run, ...current.filter(old => old.generation === generation).slice(0, 1)]);
      dispatch({ type: "apply-response", mode: "run", response });
    } catch (error) {
      if (!pending.discarded && generation === getScopeGeneration() && !isScopeTransitioning()) {
        setRequestError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (runInFlightRef.current === pending) {
        runInFlightRef.current = null;
        setDiscardedRun(false);
        setRequestStatus("idle");
      }
    }
  }, [buildRunRequest, queryClient, requestStatus]);
  const restoreRun = useCallback((run: AcceptedBlitzRun) => {
    if (runInFlightRef.current || isScopeTransitioning() || run.generation !== getScopeGeneration() ||
        !acceptedRuns.includes(run) || requestStatus !== "idle") return;
    dispatch({ type: "restore-accepted-run", state: run.state });
    setRemovedExistingWarIds(run.excludedExistingWarIds);
    setRemovedAssignmentKeys(new Set());
    setExcludedOpeningKeys(run.excludedOpeningKeys);
    setLastReplayInputs(run.response.trace ? replayInputIdentity(run.state, run.excludedExistingWarIds) : null);
    setReplayFocus(null);
    setTraceFrameIndex(0);
    setCopyTsvOpen(false);
    setRequestError(null);
    setSelectorDrafts({ attackers: run.state.attackers, defenders: run.state.defenders });
    syncRouteSearchParams({ attackers: run.state.attackers, defenders: run.state.defenders, includeExistingWars: run.state.includeExistingWars });
  }, [acceptedRuns, requestStatus, syncRouteSearchParams]);
  const optimizePlan = useCallback(() => void runPlanner("run"), [runPlanner]);
  const simulatePlan = useCallback(() => void runPlanner("simulate"), [runPlanner]);

  const baseNationRows = useMemo(() => plannerNationRows(activeResponse), [activeResponse]);
  const baseExistingWars = useMemo(() => decodeExistingWars(activeResponse), [activeResponse]);
  const nationRows = useMemo(() => rules ? applyLocalWarExclusions(baseNationRows, baseExistingWars, removedExistingWarIds, rules.defensiveSlotCap) : baseNationRows, [baseNationRows, baseExistingWars, removedExistingWarIds, rules]);
  const attackerRows = useMemo(() => getSideRows(nationRows, rules, "attackers"), [nationRows, rules]);
  const defenderRows = useMemo(() => getSideRows(nationRows, rules, "defenders"), [nationRows, rules]);
  const replayNationSides = useMemo(() => new Map(nationRows.map(row => [row.nationId, row.sideOrdinal])), [nationRows]);
  // Per-nation effective-view cache. `applyBlitzNationEdit` is the per-keystroke
  // hot path: every override edit produces a fresh `state.nationEditsById` ref
  // and used to rebuild the entire 200-nation effective Map (including
  // `unitsByMilitaryUnitOrdinal` array clones) even though only one nation's
  // edit actually changed. The reducer keeps unchanged edit refs stable
  // (it spreads `{ ...state.nationEditsById }`), so we can reuse cached views
  // when (row, edit, rules) refs are unchanged. With this cache, editing one
  // nation only recomputes one effective view; downstream legality
  // also reuses its per-pair cache so the N² scan turns into O(N) re-evals
  // for the touched nation.
  const effectiveCacheRef = useRef(new Map<number, {
    row: BlitzNationRow;
    edit: BlitzNationEditDraft | undefined;
    rules: typeof rules;
    view: ReturnType<typeof passthroughEffectiveNation>;
  }>());
  const effectiveNationById = useMemo(() => {
    const cache = effectiveCacheRef.current;
    const next = new Map<number, ReturnType<typeof passthroughEffectiveNation>>();
    for (const row of nationRows) {
      const edit = state.nationEditsById[row.nationId];
      const cached = cache.get(row.nationId);
      if (cached && cached.row === row && cached.edit === edit && cached.rules === rules) {
        next.set(row.nationId, cached.view);
        continue;
      }
      const view = rules ? applyBlitzNationEdit(row, edit, rules) : passthroughEffectiveNation(row);
      cache.set(row.nationId, { row, edit, rules, view });
      next.set(row.nationId, view);
    }
    // Drop entries for nations that left the table so the cache can't grow
    // unbounded across population changes.
    if (cache.size > next.size) {
      for (const id of Array.from(cache.keys())) {
        if (!next.has(id)) cache.delete(id);
      }
    }
    return next;
  }, [nationRows, rules, state.nationEditsById]);
  const hasTables = attackerRows.length > 0 || defenderRows.length > 0;
  const replayTimeline = useMemo(
    () => buildReplayTimeline(staleReplay ? null : activeResponse),
    [activeResponse, staleReplay],
  );
  useEffect(() => {
    if (staleReplay) setTraceFrameIndex(0);
  }, [staleReplay]);
  const traceFrameCount = replayTimeline.frameCount;
  const focusedNationIds = useMemo(() => new Set(replayFocus?.nationIds ?? []), [replayFocus]);
  const focusFromRoster = useCallback((focus: BlitzReplayFocus) => {
    setReplayFocus(focus);
    setReplayView("actions");
    setReplayPlaying(false);
    requestAnimationFrame(() => {
      replayActionsTabRef.current?.focus({preventScroll: true});
      replayActionsTabRef.current?.scrollIntoView?.({block: "nearest"});
    });
  }, []);
  const initialReplayFrame = useMemo(() => replayTimeline.getFrame(0), [replayTimeline]);
  useEffect(() => {
    setReplayFocus(null);
    setReplayPlaying(false);
    setReplayView("nations");
    setReplayStepMode("turn");
  }, [activeResponse?.trace, staleReplay]);
  const traceFrame = useMemo(() => replayTimeline.getFrame(deferredTraceFrameIndex), [deferredTraceFrameIndex, replayTimeline]);
  const traceByNationId = useMemo(() => new Map((deferredTraceFrameIndex > 0 ? traceFrame?.nations ?? [] : []).map((nation) => [nation.nationId, nation])), [deferredTraceFrameIndex, traceFrame?.nations]);
  const showingReplay = traceFrameCount > 0 && deferredTraceFrameIndex !== 0;
  const replayCampaign = useMemo(() => showingReplay && !staleReplay ? buildReplayCampaignSeries(activeResponse) : [], [showingReplay, staleReplay, activeResponse]);
  const replayActivity = useMemo(() => showingReplay && !staleReplay ? buildReplayActivityIndex(activeResponse) : null, [showingReplay, staleReplay, activeResponse]);
  // There is one time cursor. The step selector uses the visible inspection
  // scope; returning to the roster steps through the whole campaign.
  const focusedActions = replayView === "actions" && replayFocus !== null;
  const actionFrames = replayActivity && (focusedActions
    ? replayFocus.kind === "war" ? replayActivity.wars.get(replayFocus.id) ?? [] : replayActivity.nations.get(replayFocus.id) ?? []
    : replayActivity.all);
  const stepMode = replayStepMode === "action" && actionFrames ? "action" : "turn";
  let previousFrame = traceFrameIndex > 0 ? traceFrameIndex - 1 : undefined;
  let nextFrame = traceFrameIndex < traceFrameCount - 1 ? traceFrameIndex + 1 : undefined;
  if (stepMode === "action" && actionFrames) {
    previousFrame = undefined;
    for (let i = actionFrames.length - 1; i >= 0; i--) {
      if (actionFrames[i] < traceFrameIndex) { previousFrame = actionFrames[i]; break; }
    }
    nextFrame = actionFrames.find(frame => frame > traceFrameIndex);
  }
  const seekReplay = useCallback((frame: number) => {
    setReplayPlaying(false);
    setTraceFrameIndex(Math.max(0, Math.min(traceFrameCount - 1, frame)));
    if (frame <= 0) {
      setReplayFocus(null);
      setReplayView("nations");
      setReplayStepMode("turn");
    }
  }, [traceFrameCount]);
  const stepReplay = useCallback((direction: -1 | 1) => {
    const target = direction < 0 ? previousFrame : nextFrame;
    if (target !== undefined) seekReplay(target);
  }, [seekReplay, previousFrame, nextFrame]);
  useEffect(() => {
    if (!replayPlaying) return;
    if (nextFrame === undefined) { setReplayPlaying(false); return; }
    const timer = setTimeout(() => setTraceFrameIndex(nextFrame), 650);
    return () => clearTimeout(timer);
  }, [replayPlaying, nextFrame]);
  const editLockedByTrace = traceFrameCount > 0 && (traceFrameIndex !== 0 || showingReplay);
  const canRemoveWarFacts = !editLockedByTrace;

  useEffect(() => {
    const visibleNationIds = new Set(nationRows.map((nation) => nation.nationId));
    setSelectedNationIds((current) => {
      const next = new Set(Array.from(current).filter((nationId) => visibleNationIds.has(nationId)));
      return next.size === current.size ? current : next;
    });
    setExpandedNationIds((current) => current.filter((nationId) => visibleNationIds.has(Number(nationId))));
  }, [nationRows]);

  useEffect(() => {
    if (!state.previewResponse) {
      appliedRouteOverrideKeyRef.current = "";
      return;
    }
    if (!routeOverrideKey || !hasBlitzRouteOverrideValues(routeOverrideValues)) {
      return;
    }

    const nationIds = plannerNationRows(state.previewResponse).map((nation) => nation.nationId);
    const applyKey = `${routeOverrideKey}|${nationIds.join(",")}`;
    if (appliedRouteOverrideKeyRef.current === applyKey) {
      return;
    }

    dispatch({ type: "apply-route-overrides", nationIds, overrides: routeOverrideValues });
    appliedRouteOverrideKeyRef.current = applyKey;
  }, [routeOverrideKey, routeOverrideValues, state.previewResponse]);

  useEffect(() => {
    setTraceFrameIndex((current) => Math.min(current, Math.max(0, traceFrameCount - 1)));
  }, [traceFrameCount]);

  const selectedNationIdList = useMemo(() => Array.from(selectedNationIds).sort((left, right) => left - right), [selectedNationIds]);
  const selectMatchedNationRows = useCallback(async () => {
    const selection = rowMatchQuery.trim();
    if (!selection) {
      setSelectedNationIds(new Set());
      return;
    }

    try {
      const result = await queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, {
        type: "DBNation",
        selection_str: selection,
        columns: placeholderColumns("DBNation", ["getid"]),
      }, undefined, 10));
      const resolvedIds = new Set(parseNationIdTable(result.data));
      const visibleIds = new Set(nationRows.map((nation) => nation.nationId));
      setSelectedNationIds(new Set(Array.from(resolvedIds).filter((nationId) => visibleIds.has(nationId))));
    } catch (error) {
      showDialog("Selection Error", error instanceof Error ? error.message : String(error));
    }
  }, [nationRows, queryClient, rowMatchQuery, showDialog]);
  const selectVisibleNationRows = useCallback(() => {
    setSelectedNationIds(new Set(nationRows.map((nation) => nation.nationId)));
  }, [nationRows]);
  const clearSelectedNationRows = useCallback(() => {
    setSelectedNationIds(new Set());
  }, []);
  const applyBulkForceActive = useCallback((value: BlitzForceActiveValue) => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "forceActive", value });
  }, [selectedNationIdList]);
  const expandSelectedToCaps = useCallback(() => {
    dispatch({ type: "set-selected-unit-counts-to-caps", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const applyBulkOverrides = useCallback((values: BulkOverrideValues) => {
    if (values.warPolicy.trim()) {
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "policyOrdinal", value: parseWarPolicyOrdinal(values.warPolicy) });
    }
    if (values.avgInfra.trim()) {
      const parsed = Number(values.avgInfra);
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "avgInfraCents", value: Number.isFinite(parsed) ? String(Math.round(parsed * 100)) : "" });
    }
    if (values.resetHour.trim()) {
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "resetHour", value: values.resetHour });
    }
    if (values.projects.trim()) {
      dispatch({ type: "replace-nation-typed-bit-field-bulk", nationIds: selectedNationIdList, field: "projects", value: values.projects });
    }
    if (values.research.trim()) {
      dispatch({ type: "replace-nation-typed-bit-field-bulk", nationIds: selectedNationIdList, field: "research", value: values.research });
    }
    if (values.unitMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitCounts", value: values.unitMmr });
    }
    if (values.buyMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitsBoughtToday", value: values.buyMmr });
    }
    Object.entries(values.unitCounts).forEach(([ordinal, value]) => {
      if (value?.trim()) {
        dispatch({ type: "set-nation-unit-field-bulk", nationIds: selectedNationIdList, bucket: "unitCounts", ordinal: Number(ordinal), value });
      }
    });
    Object.entries(values.unitsBoughtToday).forEach(([ordinal, value]) => {
      if (value?.trim()) {
        dispatch({ type: "set-nation-unit-field-bulk", nationIds: selectedNationIdList, bucket: "unitsBoughtToday", ordinal: Number(ordinal), value });
      }
    });
    if (values.clearBeige) {
      dispatch({ type: "set-nation-toggle-field-bulk", nationIds: selectedNationIdList, field: "clearBeige", value: true });
    }
    if (values.clearVacationMode) {
      dispatch({ type: "set-nation-toggle-field-bulk", nationIds: selectedNationIdList, field: "clearVacationMode", value: true });
    }
  }, [selectedNationIdList]);
  const clearSelectedOverrides = useCallback(() => {
    dispatch({ type: "clear-nation-edits", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const handleSelectedNationIdsChange = useCallback((ids: Set<string | number>) => {
    setSelectedNationIds(normalizeSelectedIds(ids));
  }, []);
  const handleExpandedNationIdsChange = useCallback((ids: TableRowId[]) => {
    setExpandedNationIds(ids);
  }, []);
  const handleInitialStageToggle = useCallback((event: React.SyntheticEvent<HTMLDetailsElement>) => {
    setInitialStageOpen(event.currentTarget.open);
  }, []);
  const handleIncludeExistingWarsChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.checked;
    setBooleanField("includeExistingWars", nextValue);
    syncRouteSearchParams({ includeExistingWars: nextValue });
    if (nationRows.length === 0 || nextValue === state.includeExistingWars) {
      return;
    }

    dispatch({ type: "clear-built-state" });
    discardRun();
    setAcceptedRuns([]);
    setLastReplayInputs(null);
    setSelectedNationIds(new Set());
    setExpandedNationIds([]);
    setRemovedExistingWarIds(new Set());
    setRemovedAssignmentKeys(new Set());
    setExcludedOpeningKeys(new Set());
    setTraceFrameIndex(0);
    setInitialStageOpen(true);
    setRequestError(null);
  }, [discardRun, nationRows.length, setBooleanField, state.includeExistingWars, syncRouteSearchParams]);
  const handleAssume5553BuildingsChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("assume5553Buildings", event.target.checked);
  }, [setBooleanField]);
  const handleCaptureTraceChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("captureTrace", event.target.checked);
  }, [setBooleanField]);
  const handleTurn1CounterChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    if (TURN_1_COUNTER_POLICY_ORDINAL < 0) {
      return;
    }
    setOrdinalField(
      "turn1DeclarePolicyOrdinal",
      event.target.checked ? TURN_1_COUNTER_POLICY_ORDINAL : DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL,
    );
  }, [setOrdinalField]);
  const handleTraceFrameIndexChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    seekReplay(Number(event.target.value));
  }, [seekReplay]);
  const handleSideModeChange = useCallback((value: string) => {
    setOrdinalField("sideModeOrdinal", Number(value));
  }, [setOrdinalField]);
  const handleRebuyModeChange = useCallback((value: string) => {
    setOrdinalField("rebuyModeOrdinal", Number(value));
  }, [setOrdinalField]);
  const handleObjectiveChange = useCallback((value: string) => {
    setOrdinalField("objectiveOrdinal", Number(value));
  }, [setOrdinalField]);

  const {
    assignments,
    existingWars,
    warFacts,
    visibleWarFacts,
    warFactsByNationId,
    fightingOpponentIdsByNationId,
    legality,
  } = useBlitzDerivedData({
    activeResponse,
    removedExistingWarIds,
    removedAssignmentKeys,
    manualWars: state.manualWars,
    attackerRows,
    defenderRows,
    effectiveNationById,
    rules,
    sideModeOrdinal: state.sideModeOrdinal,
    showingReplay,
    traceFrameWars: traceFrame?.wars,
  });
  // useBlitzRowHover applies hover styling imperatively against the section
  // refs, so the React tree is not re-rendered on pointer enter/leave. The
  // facts/legality maps it reads from are passed via a ref so the listeners
  // attached once at mount stay current with state. `hasTables` is the
  // attach key — when sections mount/unmount the effect re-runs and the
  // delegated handlers re-attach to the live DOM.
  useBlitzRowHover(sectionRefs, {
    warFactsByNationId,
    legality,
  }, hasTables);
  const reviewedAssignments = useMemo(() => reviewedOpeningAssignments(warFacts, assignments), [warFacts, assignments]);
  const selectedAttackers = useMemo(() => selectedSideIds(selectedNationIds, attackerRows), [attackerRows, selectedNationIds]);
  const selectedDefenders = useMemo(() => selectedSideIds(selectedNationIds, defenderRows), [defenderRows, selectedNationIds]);
  const attackerNationIds = useMemo(() => attackerRows.map((row) => row.nationId), [attackerRows]);
  const defenderNationIds = useMemo(() => defenderRows.map((row) => row.nationId), [defenderRows]);
  const attackerNationIdSet = useMemo(() => new Set(attackerNationIds), [attackerNationIds]);
  const defenderNationIdSet = useMemo(() => new Set(defenderNationIds), [defenderNationIds]);
  const draftWarCounts = useMemo(() => {
    const counts = {
      attackerDeclared: 0,
      defenderDeclared: 0,
    };
    warFacts.forEach((fact) => {
      if (fact.source === "existing") return;
      if (attackerNationIdSet.has(fact.declarerNationId)) counts.attackerDeclared += 1;
      if (defenderNationIdSet.has(fact.declarerNationId)) counts.defenderDeclared += 1;
    });
    return counts;
  }, [attackerNationIdSet, defenderNationIdSet, warFacts]);
  const allRowsExpanded = hasTables && expandedNationIds.length >= nationRows.length;
  const toggleAllRowsExpanded = useCallback(() => {
    setExpandedNationIds((current) => current.length >= nationRows.length ? [] : nationRows.map((nation) => nation.nationId));
  }, [nationRows]);
  const clearDraftWars = useCallback((endpoint: BlitzWarDraftEndpoint, nationIds: readonly number[]) => {
    if (nationIds.length === 0 || editLockedByTrace) {
      return;
    }

    const nationIdSet = new Set(nationIds);
    dispatch({ type: "clear-manual-wars-by-endpoint", endpoint, nationIds });
    setExcludedOpeningKeys(current => {
      const next = new Set(current);
      for (const fact of warFacts) {
        if (fact.source === "existing") continue;
        const id = endpoint === "declarer" ? fact.declarerNationId : fact.targetNationId;
        if (nationIdSet.has(id)) next.add(fact.key);
      }
      return next.size === current.size ? current : next;
    });
    setRemovedAssignmentKeys((current) => {
      const next = new Set(current);
      let changed = false;
      assignments.forEach((assignment) => {
        const endpointNationId = endpoint === "declarer" ? assignment.declarerNationId : assignment.targetNationId;
        const key = `${assignment.declarerNationId}:${assignment.targetNationId}`;
        if (nationIdSet.has(endpointNationId) && !next.has(key)) {
          next.add(key);
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [assignments, editLockedByTrace, warFacts]);
  const clearAttackerDeclaredWars = useCallback(() => {
    clearDraftWars("declarer", attackerNationIds);
  }, [attackerNationIds, clearDraftWars]);
  const clearDefenderDeclaredWars = useCallback(() => {
    clearDraftWars("declarer", defenderNationIds);
  }, [clearDraftWars, defenderNationIds]);
  const manualDeclarationContext = useMemo(() => rules ? {
    nationRows, effectiveNationById, warFacts, legality, rules, lookupByNationId,
  } : null, [rules, nationRows, effectiveNationById, warFacts, legality, lookupByNationId]);
  const commitSingleOpening = useCallback((declarerId: number, targetId: number, warTypeOrdinal: number, replacingKey?: string): string | null => {
    if (editLockedByTrace || requestStatus !== "idle" || runInFlightRef.current || isScopeTransitioning() || !manualDeclarationContext) {
      return "Return to the editable plan.";
    }
    if (!BLITZ_DECLARATION_WAR_TYPE_ORDINALS.includes(warTypeOrdinal)) return "Choose a declaration war type.";
    const replacing = replacingKey ? warFacts.find(fact => fact.key === replacingKey && (fact.source === "manual" || fact.source === "assignment")) : undefined;
    if (replacingKey && !replacing) return "This opening was already changed.";
    // Revalidate the exact pair before releasing its old reservation. Both state
    // updates are in this click, with no intermediate removed draft to export.
    const reasons = prepareManualDeclarations(manualDeclarationContext, replacing?.key).reasons(declarerId, targetId);
    if (reasons.length) return reasons.join("; ");
    if (replacing) {
      if (directedWarKey(declarerId, targetId) === replacing.key && warTypeOrdinal === replacing.warTypeOrdinal) return null;
      removeAssignment(replacing.declarerNationId, replacing.targetNationId);
    }
    addManualWars([manualDeclarationDraft(declarerId, targetId, warTypeOrdinal)]);
    return null;
  }, [editLockedByTrace, requestStatus, manualDeclarationContext, warFacts, removeAssignment, addManualWars]);
  const openingEditor = useMemo<BlitzOpeningEditorModel | null>(() =>
    canRemoveWarFacts && requestStatus === "idle" && manualDeclarationContext ? {
      validation: manualDeclarationContext,
      onCommit: commitSingleOpening,
      onRemove: removeAssignment,
      onPin: setAssignmentPin,
    } : null, [canRemoveWarFacts, requestStatus, manualDeclarationContext, commitSingleOpening, removeAssignment, setAssignmentPin]);
  const declareSelectedManualWars = useCallback((direction: "offensive" | "defensive") => {
    if (editLockedByTrace) {
      showDialog("Trace Locked", "Return the trace to Turn 0 to edit declarations.");
      return;
    }

    if (selectedAttackers.length === 0 || selectedDefenders.length === 0) {
      showDialog("Invalid Declaration", "Select at least one attacker row and one defender row.");
      return;
    }

    if (!rules) {
      showDialog("Invalid Declaration", "Planner rules not loaded yet.");
      return;
    }

    const declarerIds = direction === "offensive" ? selectedAttackers : selectedDefenders;
    const targetIds = direction === "offensive" ? selectedDefenders : selectedAttackers;
    const { drafts, invalidMessages } = validateManualDeclarations({
      declarerIds,
      targetIds,
      nationRows,
      effectiveNationById,
      warFacts,
      legality,
      rules,
      lookupByNationId,
    });

    if (invalidMessages.length > 0) {
      showDialog("Cannot add selected openings", invalidMessages.join("\n"));
      return;
    }

    addManualWars(drafts);
  }, [addManualWars, editLockedByTrace, effectiveNationById, legality, lookupByNationId, nationRows, rules, selectedAttackers, selectedDefenders, showDialog, warFacts]);
  const declareOffensive = useCallback(() => declareSelectedManualWars("offensive"), [declareSelectedManualWars]);
  const declareDefensive = useCallback(() => declareSelectedManualWars("defensive"), [declareSelectedManualWars]);
  const openCopyTsvDialog = useCallback(() => setCopyTsvOpen(true), []);

  useEffect(() => {
    if (reviewedAssignments.length === 0) {
      setCopyTsvOpen(false);
    }
  }, [reviewedAssignments.length]);

  return (
    <BlitzRulesContext.Provider value={rules}>
    <div className="flex w-full flex-col gap-3 px-3 pb-6 pt-3 sm:px-4">
      <div hidden={editLockedByTrace}>
      <BlitzStage1Form
        open={initialStageOpen}
        builtSides={hasTables ? { attackers: attackerRows, defenders: defenderRows } : undefined}
        attackersDraft={selectorDrafts.attackers}
        defendersDraft={selectorDrafts.defenders}
        includeExistingWars={state.includeExistingWars}
        loading={requestStatus === "loading-tables"}
        busy={requestStatus !== "idle"}
        onToggle={handleInitialStageToggle}
        onSelectorChange={setSelectorValue}
        onSelectorBlur={handleSelectorFieldBlur}
        onIncludeExistingWarsChange={handleIncludeExistingWarsChange}
        onBuildTables={loadInitialTables}
      />
      </div>

      {hasTables ? (
        <section hidden={editLockedByTrace} className="border-y border-border/70 bg-background py-1.5">
          <div className="grid gap-1.5">
            <BlitzPlanRunSettingsBand
              sideModeOrdinal={state.sideModeOrdinal}
              rebuyModeOrdinal={state.rebuyModeOrdinal}
              objectiveOrdinal={state.objectiveOrdinal}
              horizonTurns={state.horizonTurns}
              assume5553Buildings={state.assume5553Buildings}
              captureTrace={state.captureTrace}
              turn1CounterEnabled={state.turn1DeclarePolicyOrdinal === TURN_1_COUNTER_POLICY_ORDINAL}
              showTurn1CounterToggle={BOTH_SIDE_MODE_ORDINAL >= 0 && state.sideModeOrdinal !== BOTH_SIDE_MODE_ORDINAL && TURN_1_COUNTER_POLICY_ORDINAL >= 0}
              onSideModeChange={handleSideModeChange}
              onRebuyModeChange={handleRebuyModeChange}
              onObjectiveChange={handleObjectiveChange}
              onHorizonTurnsChange={setHorizonTurnsValue}
              onAssume5553Change={handleAssume5553BuildingsChange}
              onCaptureTraceChange={handleCaptureTraceChange}
              onTurn1CounterChange={handleTurn1CounterChange}
            >
            <BlitzExecuteBand
              editLocked={editLockedByTrace}
              attackerDeclaredWarCount={draftWarCounts.attackerDeclared}
              defenderDeclaredWarCount={draftWarCounts.defenderDeclared}
              running={requestStatus !== "idle"}
              runMode={requestStatus === "optimizing" || requestStatus === "simulating" ? requestStatus : null}
              showCopyTsv={reviewedAssignments.length > 0}
              historyControl={acceptedRuns[0]?.generation === getScopeGeneration() && !isScopeTransitioning() ? <BlitzRunHistory runs={acceptedRuns} currentResponse={activeResponse} disabled={requestStatus !== "idle" || editLockedByTrace} onRestore={restoreRun} /> : null}
              onDiscardRun={discardRun}
              discardedRun={discardedRun}
              pinnedCount={state.manualWars.length}
              excludedOpeningPairs={excludedOpeningPairs}
              onAllowOpening={allowOpening}
              onClearOpeningExclusions={() => setExcludedOpeningKeys(new Set())}
              onClearAttackerDeclaredWars={clearAttackerDeclaredWars}
              onClearDefenderDeclaredWars={clearDefenderDeclaredWars}
              onRunPlanner={optimizePlan}
              onSimulatePlan={simulatePlan}
              onOpenCopyTsv={openCopyTsvDialog}
            />
            </BlitzPlanRunSettingsBand>
            <BlitzSelectRowsBand
              visibleCount={nationRows.length}
              selectedCount={selectedNationIds.size}
              selectedAttackerCount={selectedAttackers.length}
              selectedDefenderCount={selectedDefenders.length}
              onDeclareOffensive={declareOffensive}
              onDeclareDefensive={declareDefensive}
              allRowsExpanded={allRowsExpanded}
              rowMatchQuery={rowMatchQuery}
              onRowMatchQueryChange={setRowMatchQuery}
              onSelectVisible={selectVisibleNationRows}
              onClearSelected={clearSelectedNationRows}
              onSelectMatched={selectMatchedNationRows}
              onToggleAllRowsExpanded={toggleAllRowsExpanded}
              overridesOpen={Boolean(overridesOpen && selectedNationIds.size > 0)}
              onToggleOverrides={() => setOverridesOpen(open => !open)}
            />
            {overridesOpen !== null && <div hidden={!overridesOpen || selectedNationIds.size === 0}>
            <BlitzBulkOverrideBand
              selectedCount={selectedNationIds.size}
              editLocked={editLockedByTrace}
              onApply={applyBulkOverrides}
              onForceActive={applyBulkForceActive}
              onMaxUnits={expandSelectedToCaps}
              onResetSelectedOverrides={clearSelectedOverrides}
            />
            </div>}
          </div>
        </section>
      ) : null}
        {requestError ? <div className="text-sm text-destructive" role="alert">{requestError}</div> : null}
        {staleReplay ? (
          <div className="text-sm text-muted-foreground">Draft changed · simulate to update replay.</div>
        ) : null}
        <BlitzTraceSlider
          frameCount={traceFrameCount}
          frameIndex={traceFrameIndex}
          label={traceFrame?.label ?? ""}
          activeWarCount={traceFrame?.wars.length ?? 0}
          declaredWarCount={traceFrame?.declaredWarCount ?? 0}
          concludedWarCount={traceFrame?.concludedWarCount ?? 0}
          playing={replayPlaying}
          canStepBack={previousFrame !== undefined}
          canStepForward={nextFrame !== undefined}
          stepMode={stepMode}
          canSkipActions={replayActivity != null}
          focusedActions={focusedActions}
          onStepModeChange={mode => { setReplayPlaying(false); setReplayStepMode(mode); }}
          onPlayToggle={() => setReplayPlaying(playing => !playing)}
          onSeek={seekReplay}
          onChange={handleTraceFrameIndexChange}
          onReturnToPlan={() => seekReplay(0)}
          onStep={stepReplay}
        />
        {showingReplay && <BlitzCampaignTrend points={replayCampaign} frameIndex={deferredTraceFrameIndex} onSeek={seekReplay} />}
        <Tabs value={showingReplay ? replayView : "nations"} onValueChange={value => {
          setReplayPlaying(false);
          if (value === "actions" && replayView !== "actions") setReplayFocus(null);
          setReplayView(value === "actions" ? "actions" : "nations");
        }} className="min-w-0">
          <TabsList aria-label="Replay inspection" className={showingReplay ? "w-full" : "hidden"}>
            <TabsTrigger value="nations">Nations</TabsTrigger>
            <TabsTrigger value="actions" ref={replayActionsTabRef}>
              Turn actions{traceFrame?.actions != null && <span className="font-normal tabular-nums text-muted-foreground">{traceFrame.actions.length}</span>}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="actions" className="min-w-0 space-y-1.5">
            {traceFrame && replayFocus && <BlitzReplayFocusDetails focus={replayFocus} frame={traceFrame} initial={initialReplayFrame}
              nationLabels={lookupByNationId} nationSides={replayNationSides} onFocusChange={setReplayFocus} />}
            {traceFrame && <BlitzReplayActions actions={traceFrame.actions} frameKey={traceFrame.key} nationLabels={lookupByNationId}
              nationSides={replayNationSides} replayIdentity={activeResponse?.trace ?? null} focus={replayFocus} onFocusChange={setReplayFocus} />}
          </TabsContent>
          <TabsContent value="nations" forceMount className="min-w-0">
      {hasTables ? (
        <BlitzResultTables
          attackerRows={attackerRows}
          defenderRows={defenderRows}
          nationEditsById={state.nationEditsById}
          effectiveNationById={effectiveNationById}
          lookupByNationId={lookupByNationId}
          fightingOpponentIdsByNationId={fightingOpponentIdsByNationId}
          warFactsByNationId={warFactsByNationId}
          warFacts={visibleWarFacts}
          legality={legality}
          traceByNationId={traceByNationId}
          selectedNationIds={selectedNationIds}
          onSelectedNationIdsChange={handleSelectedNationIdsChange}
          attackerSectionRef={attackerSectionRef}
          defenderSectionRef={defenderSectionRef}
          onRemoveManualWar={removeManualWar}
          onRemoveExistingWar={removeExistingWar}
          onRemoveAssignment={removeAssignment}
          onSetAssignmentPin={setAssignmentPin}
          canRemoveWarFacts={canRemoveWarFacts}
          openingEditor={openingEditor}
          focusedNationIds={focusedNationIds}
          onReplayFocus={focusFromRoster}
          expandedNationIds={expandedNationIds}
          onExpandedNationIdsChange={handleExpandedNationIdsChange}
          warnings={decodeWarnings(activeResponse)}
          diagnostics={decodeDiagnostics(activeResponse)}
        />
      ) : null}
          </TabsContent>
        </Tabs>
      <BlitzCopyTsvDialog open={copyTsvOpen} response={activeResponse} assignments={reviewedAssignments} rules={rules} onOpenChange={setCopyTsvOpen} />
    </div>
    </BlitzRulesContext.Provider>
  );
}
