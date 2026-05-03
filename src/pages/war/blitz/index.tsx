import React, { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import { useDialog } from "@/components/layout/DialogContext";
import { ApiEndpoint, type CommonEndpoint } from "@/lib/BulkQuery";
import { BLITZPLAN, TABLE } from "@/lib/endpoints";
import { placeholderColumns } from "@/lib/placeholders";
import { bulkQueryOptions } from "@/lib/queries";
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
  participantLabelByNationId,
  plannerNationRows,
  TURN_1_COUNTER_POLICY_ORDINAL,
  WAR_POLICY_LABELS,
  warnings as decodeWarnings,
  type BlitzMilitaryRules,
  type BlitzNationRow,
  type BlitzPlanRequest,
  type BlitzPlanResponse,
} from "./blitzApi";
import {
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildReplayTimeline,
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
  type BlitzWarDraftEndpoint,
} from "./blitzState";
import {
  type BlitzNationLabel,
} from "./blitzLegality";
import { useBlitzRowHover } from "./useBlitzRowHover";
import { useBlitzDerivedData } from "./useBlitzDerivedData";
import { validateManualDeclarations } from "./blitzManualDeclare";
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

function getSideRows(activeResponse: BlitzPlanResponse | null, rules: BlitzMilitaryRules | null, side: "attackers" | "defenders"): BlitzNationRow[] {
  if (!activeResponse || !rules) {
    return EMPTY_NATION_ROWS;
  }

  const sideOrdinal = side === "attackers" ? ATTACKER_SIDE_ORDINAL : DEFENDER_SIDE_ORDINAL;
  // Sort by base (un-edited) score so display order stays stable while the
  // user edits overrides. computeBlitzNationScore mirrors the backend
  // formula so this matches what the planner sees on first build.
  return plannerNationRows(activeResponse)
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
  const [initialStageOpen, setInitialStageOpen] = useState(true);
  const [expandedNationIds, setExpandedNationIds] = useState<TableRowId[]>([]);
  const [removedExistingWarIds, setRemovedExistingWarIds] = useState<Set<number>>(new Set());
  const [removedAssignmentKeys, setRemovedAssignmentKeys] = useState<Set<string>>(new Set());
  const [requestStatus, setRequestStatus] = useState<"idle" | "loading-tables" | "running">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [traceFrameIndex, setTraceFrameIndex] = useState(0);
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
  const buildRunRequestJson = useCallback(() => JSON.stringify({
    ...buildBlitzPlanRequest(stateRef.current, "run"),
    excludedWarIds: Array.from(removedExistingWarIdsRef.current).sort((left, right) => left - right),
  }), []);
  const lookupByNationId = useMemo(() => participantLabelByNationId(activeResponse) as Map<number, BlitzNationLabel>, [activeResponse]);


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
  }, []);

  const syncRouteSearchParams = useCallback((overrides?: BlitzRouteSearchParamOverrides) => {
    setSearchParams((previousSearchParams) => {
      const next = writeBlitzPlannerSearchParamState(previousSearchParams, {
        attackers: overrides?.attackers ?? state.attackers,
        defenders: overrides?.defenders ?? state.defenders,
        includeExistingWars: overrides?.includeExistingWars ?? state.includeExistingWars,
      });
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [setSearchParams, state.attackers, state.defenders, state.includeExistingWars]);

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
    dispatch({ type: "remove-manual-war", id });
  }, []);
  const removeExistingWar = useCallback((warId: number) => {
    setRemovedExistingWarIds((current) => new Set(current).add(warId));
  }, []);
  const removeAssignment = useCallback((declarerNationId: number, targetNationId: number) => {
    const key = `${declarerNationId}:${targetNationId}`;
    setRemovedAssignmentKeys((current) => new Set(current).add(key));
  }, []);
  const loadInitialTables = useCallback(async () => {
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
        runAssignment: false,
        captureTrace: false,
      };
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: JSON.stringify(initialRequest) }, undefined, 30, 10));
      if (!result.data) {
        throw new Error("Initial planner response was empty");
      }

      setTraceFrameIndex(0);
      setExpandedNationIds([]);
      setRemovedExistingWarIds(new Set());
      setRemovedAssignmentKeys(new Set());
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
  }, [queryClient, selectorDrafts.attackers, selectorDrafts.defenders, state.assume5553Buildings, state.attackers, state.defenders, state.horizonTurns, state.includeExistingWars, state.objectiveOrdinal, state.rebuyModeOrdinal, state.rules, state.sideModeOrdinal, state.turn1DeclarePolicyOrdinal, syncRouteSearchParams]);
  const runPlanner = useCallback(async () => {
    setRequestStatus("running");
    setRequestError(null);
    try {
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: buildRunRequestJson() }, undefined, 30, 10));
      if (!result.data) {
        throw new Error("Planner returned no data");
      }
      setTraceFrameIndex(0);
      setRemovedAssignmentKeys(new Set());
      dispatch({ type: "apply-response", mode: "run", response: coerceBlitzPlanResponse(result.data) });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [buildRunRequestJson, queryClient]);

  const attackerRows = useMemo(() => getSideRows(activeResponse, rules, "attackers"), [activeResponse, rules]);
  const defenderRows = useMemo(() => getSideRows(activeResponse, rules, "defenders"), [activeResponse, rules]);
  const nationRows = useMemo(() => plannerNationRows(activeResponse), [activeResponse]);
  // Per-nation effective-view cache. `applyBlitzNationEdit` is the per-keystroke
  // hot path: every override edit produces a fresh `state.nationEditsById` ref
  // and used to rebuild the entire 200-nation effective Map (including
  // `unitsByMilitaryUnitOrdinal` array clones) even though only one nation's
  // edit actually changed. The reducer keeps unchanged edit refs stable
  // (it spreads `{ ...state.nationEditsById }`), so we can reuse cached views
  // when (row, edit, rules) refs are unchanged. With this cache, editing one
  // nation only recomputes one effective view; downstream localLegalEdges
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
  const replayTimeline = useMemo(() => buildReplayTimeline(activeResponse), [activeResponse]);
  const traceFrameCount = replayTimeline.frameCount;
  const traceFrame = useMemo(() => replayTimeline.getFrame(deferredTraceFrameIndex), [deferredTraceFrameIndex, replayTimeline]);
  const traceByNationId = useMemo(() => new Map((traceFrame?.nations ?? []).map((nation) => [nation.nationId, nation])), [traceFrame?.nations]);
  const canRemoveWarFacts = deferredTraceFrameIndex === 0;
  const editLockedByTrace = traceFrameCount > 0 && traceFrameIndex !== 0;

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
    setSelectedNationIds(new Set());
    setExpandedNationIds([]);
    setRemovedExistingWarIds(new Set());
    setRemovedAssignmentKeys(new Set());
    setTraceFrameIndex(0);
    setInitialStageOpen(true);
    setRequestError(null);
  }, [nationRows.length, setBooleanField, state.includeExistingWars, syncRouteSearchParams]);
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
    setTraceFrameIndex(Number(event.target.value));
  }, []);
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
    localLegalEdges,
    legalOpponentIdsByNationId,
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
    canRemoveWarFacts,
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
    legalOffensiveByDeclarer: localLegalEdges.legalOffensiveByDeclarer,
    legalDefensiveByTarget: localLegalEdges.legalDefensiveByTarget,
  }, hasTables);
  const tsvResponse = useMemo(() => activeResponse ?? null, [activeResponse]);
  const selectedAttackers = useMemo(() => selectedSideIds(selectedNationIds, attackerRows), [attackerRows, selectedNationIds]);
  const selectedDefenders = useMemo(() => selectedSideIds(selectedNationIds, defenderRows), [defenderRows, selectedNationIds]);
  const attackerNationIds = useMemo(() => attackerRows.map((row) => row.nationId), [attackerRows]);
  const defenderNationIds = useMemo(() => defenderRows.map((row) => row.nationId), [defenderRows]);
  const attackerNationIdSet = useMemo(() => new Set(attackerNationIds), [attackerNationIds]);
  const defenderNationIdSet = useMemo(() => new Set(defenderNationIds), [defenderNationIds]);
  const draftWarCounts = useMemo(() => {
    const counts = {
      attackerIncoming: 0,
      attackerOutgoing: 0,
      defenderIncoming: 0,
      defenderOutgoing: 0,
    };
    warFacts.forEach((fact) => {
      if (fact.source === "existing") return;
      if (attackerNationIdSet.has(fact.declarerNationId)) counts.attackerOutgoing += 1;
      if (attackerNationIdSet.has(fact.targetNationId)) counts.attackerIncoming += 1;
      if (defenderNationIdSet.has(fact.declarerNationId)) counts.defenderOutgoing += 1;
      if (defenderNationIdSet.has(fact.targetNationId)) counts.defenderIncoming += 1;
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
  }, [assignments, editLockedByTrace]);
  const clearAttackerOffWars = useCallback(() => {
    clearDraftWars("declarer", attackerNationIds);
  }, [attackerNationIds, clearDraftWars]);
  const clearAttackerDefWars = useCallback(() => {
    clearDraftWars("target", attackerNationIds);
  }, [attackerNationIds, clearDraftWars]);
  const clearDefenderOffWars = useCallback(() => {
    clearDraftWars("declarer", defenderNationIds);
  }, [clearDraftWars, defenderNationIds]);
  const clearDefenderDefWars = useCallback(() => {
    clearDraftWars("target", defenderNationIds);
  }, [clearDraftWars, defenderNationIds]);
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
      localLegalEdges,
      rules,
      lookupByNationId,
    });

    if (invalidMessages.length > 0) {
      showDialog("Invalid Declaration", invalidMessages.join("\n"));
      return;
    }

    addManualWars(drafts);
  }, [addManualWars, editLockedByTrace, effectiveNationById, localLegalEdges, lookupByNationId, nationRows, rules, selectedAttackers, selectedDefenders, showDialog, warFacts]);
  const declareOffensive = useCallback(() => declareSelectedManualWars("offensive"), [declareSelectedManualWars]);
  const declareDefensive = useCallback(() => declareSelectedManualWars("defensive"), [declareSelectedManualWars]);
  const openCopyTsvDialog = useCallback(() => setCopyTsvOpen(true), []);

  useEffect(() => {
    if (assignments.length === 0) {
      setCopyTsvOpen(false);
    }
  }, [assignments.length]);

  return (
    <BlitzRulesContext.Provider value={rules}>
    <div className="flex w-full flex-col gap-3 px-3 pb-6 pt-3 sm:px-4">
      <BlitzStage1Form
        open={initialStageOpen}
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

      {hasTables ? (
        <section className="space-y-2 border-y border-border/70 bg-background py-2">
          <div className="rounded-sm border border-sky-300/80 bg-sky-50/85 px-2 py-1.5 text-xs text-sky-900 dark:border-sky-700/70 dark:bg-sky-950/35 dark:text-sky-100">
            1) select rows, 2) set overrides and click Apply overrides, 3) Declare for specific pairs or Run planner for auto assignment.
          </div>
          <div className="grid gap-2">
            <BlitzSelectRowsBand
              visibleCount={nationRows.length}
              selectedCount={selectedNationIds.size}
              allRowsExpanded={allRowsExpanded}
              rowMatchQuery={rowMatchQuery}
              onRowMatchQueryChange={setRowMatchQuery}
              onSelectVisible={selectVisibleNationRows}
              onClearSelected={clearSelectedNationRows}
              onSelectMatched={selectMatchedNationRows}
              onToggleAllRowsExpanded={toggleAllRowsExpanded}
            />
            <BlitzBulkOverrideBand
              selectedCount={selectedNationIds.size}
              editLocked={editLockedByTrace}
              onApply={applyBulkOverrides}
              onForceActive={applyBulkForceActive}
              onMaxUnits={expandSelectedToCaps}
              onResetSelectedOverrides={clearSelectedOverrides}
            />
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
            />
            <BlitzExecuteBand
              editLocked={editLockedByTrace}
              attackerOutgoingWarCount={draftWarCounts.attackerOutgoing}
              attackerIncomingWarCount={draftWarCounts.attackerIncoming}
              defenderOutgoingWarCount={draftWarCounts.defenderOutgoing}
              defenderIncomingWarCount={draftWarCounts.defenderIncoming}
              running={requestStatus !== "idle"}
              showCopyTsv={assignments.length > 0}
              onDeclareOffensive={declareOffensive}
              onDeclareDefensive={declareDefensive}
              onClearAttackerOffWars={clearAttackerOffWars}
              onClearAttackerDefWars={clearAttackerDefWars}
              onClearDefenderOffWars={clearDefenderOffWars}
              onClearDefenderDefWars={clearDefenderDefWars}
              onRunPlanner={runPlanner}
              onOpenCopyTsv={openCopyTsvDialog}
            />
          </div>
        </section>
      ) : null}
        {requestError ? <div className="text-sm text-destructive">{requestError}</div> : null}
        <BlitzTraceSlider
          frameCount={traceFrameCount}
          frameIndex={traceFrameIndex}
          label={traceFrame?.label ?? ""}
          activeWarCount={traceFrame?.wars.length ?? 0}
          declaredWarCount={traceFrame?.declaredWarCount ?? 0}
          concludedWarCount={traceFrame?.concludedWarCount ?? 0}
          summary={traceFrame?.summary}
          rules={rules}
          onChange={handleTraceFrameIndexChange}
        />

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
          legalOpponentIdsByNationId={legalOpponentIdsByNationId}
          traceByNationId={traceByNationId}
          selectedNationIds={selectedNationIds}
          onSelectedNationIdsChange={handleSelectedNationIdsChange}
          attackerSectionRef={attackerSectionRef}
          defenderSectionRef={defenderSectionRef}
          onRemoveManualWar={removeManualWar}
          onRemoveExistingWar={removeExistingWar}
          onRemoveAssignment={removeAssignment}
          canRemoveWarFacts={canRemoveWarFacts}
          expandedNationIds={expandedNationIds}
          onExpandedNationIdsChange={handleExpandedNationIdsChange}
          warnings={decodeWarnings(activeResponse)}
          diagnostics={decodeDiagnostics(activeResponse)}
        />
      ) : null}
      <BlitzCopyTsvDialog open={copyTsvOpen} response={tsvResponse} rules={rules} onOpenChange={setCopyTsvOpen} />
    </div>
    </BlitzRulesContext.Provider>
  );
}
