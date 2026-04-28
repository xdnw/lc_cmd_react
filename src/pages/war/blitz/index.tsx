import React, { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import ArgInput from "@/components/cmd/ArgInput";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import CopyToClipboard from "@/components/ui/copytoclipboard";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BLITZPLAN, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { COMMANDS } from "@/lib/commands";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { CM, getTypeBreakdown } from "@/utils/Command";

import {
  applyBlitzNationEdit,
  computeBlitzNationScore,
  parseProjectBitsInput,
  parseResearchBitsInput,
} from "./blitzNationMath";

import {
  BLITZ_REBUY_MODE_LABELS,
  BLITZ_SIDE_MODE_LABELS,
  WAR_POLICY_LABELS,
  type BlitzExistingWar,
  type BlitzNationRow,
  type BlitzPlanRequest,
  type BlitzPlanResponse,
} from "./blitzApi";
import {
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildBlitzSheetTsv,
  buildReplayFrameViews,
  createInitialBlitzPlannerState,
  getActiveBlitzResponse,
  parseBlitzPlannerSearchParamState,
  writeBlitzPlannerSearchParamState,
  type BlitzForceActiveValue,
  type BlitzManualWarDraft,
  type BlitzNationEditDraft,
} from "./blitzState";
import {
  buildOpponentLookupFromFacts,
  buildWarFactLookup,
  computeLocalLegalEdges,
  countDraftSlotUse,
  directedWarKey,
  formatLocalBlockReason,
  formatNationLabel,
  type BlitzNationLabel,
  type DirectedWarFact,
  type LegalEdgeBlockReason,
  type LocalLegalEdges,
} from "./blitzLegality";
import { useBlitzRowHover } from "./useBlitzRowHover";
import {
  BlitzRulesContext,
  NationTableSection,
  buildDirectedWarFacts,
  buildTraceDirectedWarFacts,
  passthroughEffectiveNation,
} from "./BlitzNationTable";
import { WarningDisclosure } from "./BlitzWarningDisclosure";

const EMPTY_NATION_ROWS: BlitzNationRow[] = [];
const WAR_POLICY_OPTIONS = COMMANDS.options.WarPolicy?.options ?? WAR_POLICY_LABELS;
const SIDE_MODE_CONTROL_OPTIONS = BLITZ_SIDE_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const REBUY_MODE_CONTROL_OPTIONS = BLITZ_REBUY_MODE_LABELS.map((label, index) => ({ value: String(index), label }));

type BlitzSelectorField = "attackers" | "defenders";
type BlitzRouteSearchParamOverrides = Partial<{
  attackers: string;
  defenders: string;
  includeExistingWars: boolean;
}>;

function parseIncludeExistingWarsSearchParam(searchParams: URLSearchParams, fallback: boolean): boolean {
  const rawValue = searchParams.get("includeExistingWars")?.trim().toLowerCase();
  if (!rawValue) {
    return fallback;
  }

  return rawValue !== "false" && rawValue !== "0";
}

function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}


function getSideRows(activeResponse: BlitzPlanResponse | null, side: "attackers" | "defenders"): BlitzNationRow[] {
  if (!activeResponse) {
    return EMPTY_NATION_ROWS;
  }

  const rules = activeResponse.rules;
  const sideIds = new Set(side === "attackers" ? activeResponse.attackerNationIds : activeResponse.defenderNationIds);
  // Sort by base (un-edited) score so display order stays stable while the
  // user edits overrides. computeBlitzNationScore mirrors the backend
  // formula so this matches what the planner sees on first build.
  return activeResponse.nations
    .filter((nation) => sideIds.has(nation.nationId))
    .map((nation) => ({
      nation,
      score: rules
        ? computeBlitzNationScore(nation.cities, nation.projectBits, nation.researchBits, nation.avgInfraCents, nation.unitsByMilitaryUnitOrdinal, rules)
        : 0,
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
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 6;
  }

  return Math.min(12, Math.trunc(parsed));
}

function selectedSideIds(selectedNationIds: ReadonlySet<number>, rows: readonly BlitzNationRow[]): number[] {
  return rows.map((row) => row.nationId).filter((nationId) => selectedNationIds.has(nationId));
}

function availableSlotsAfterDrafts(nation: BlitzNationRow | undefined, warFacts: readonly DirectedWarFact[]): { offensive: number; defensive: number } {
  if (!nation) {
    return { offensive: 0, defensive: 0 };
  }

  const used = countDraftSlotUse(warFacts, nation.nationId);
  return {
    offensive: Math.max(0, nation.freeOffensiveSlots - used.offensive),
    defensive: Math.max(0, nation.freeDefensiveSlots - used.defensive),
  };
}

function formatPairLabel(declarerNationId: number, targetNationId: number, lookupByNationId: Map<number, BlitzNationLabel>): string {
  return `${formatNationLabel(declarerNationId, lookupByNationId)} -> ${formatNationLabel(targetNationId, lookupByNationId)}`;
}

function formatInvalidDeclarationMessage(pairLabel: string, reasons: readonly string[]): string {
  return `${pairLabel}: ${Array.from(new Set(reasons)).join("; ")}`;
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
      includeExistingWars: parseIncludeExistingWarsSearchParam(initialSearchParams, initial.includeExistingWars),
    };
  });
  const queryClient = useQueryClient();
  const { showDialog } = useDialog();
  const [selectedNationIds, setSelectedNationIds] = useState<Set<number>>(new Set());
  const [rowMatchQuery, setRowMatchQuery] = useState("");
  const [initialStageOpen, setInitialStageOpen] = useState(true);
  const [bulkWarPolicy, setBulkWarPolicy] = useState("");
  const [bulkAvgInfra, setBulkAvgInfra] = useState("");
  const [bulkResetHour, setBulkResetHour] = useState("");
  const [bulkProjects, setBulkProjects] = useState("");
  const [bulkResearch, setBulkResearch] = useState("");
  const [bulkUnitMmr, setBulkUnitMmr] = useState("");
  const [bulkInitialBuyMmr, setBulkInitialBuyMmr] = useState("");
  const [bulkClearBeige, setBulkClearBeige] = useState(false);
  const [bulkClearVacationMode, setBulkClearVacationMode] = useState(false);
  const [expandedNationIds, setExpandedNationIds] = useState<TableRowId[]>([]);
  const [knownActiveWars, setKnownActiveWars] = useState<BlitzExistingWar[]>([]);
  const [removedExistingWarIds, setRemovedExistingWarIds] = useState<Set<number>>(new Set());
  const [removedAssignmentKeys, setRemovedAssignmentKeys] = useState<Set<string>>(new Set());
  const [requestStatus, setRequestStatus] = useState<"idle" | "loading-tables" | "running">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [traceFrameIndex, setTraceFrameIndex] = useState(0);
  const [selectorDrafts, setSelectorDrafts] = useState<{ attackers: string; defenders: string }>(() => ({
    attackers: state.attackers,
    defenders: state.defenders,
  }));
  const deferredTraceFrameIndex = useDeferredValue(traceFrameIndex);

  const nationSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<DBNation>"), []);
  const projectSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<Project>"), []);
  const researchMapBreakdown = useMemo(() => getTypeBreakdown(CM, "Map<Research,Integer>"), []);
  const doubleBreakdown = useMemo(() => getTypeBreakdown(CM, "double"), []);
  const integerBreakdown = useMemo(() => getTypeBreakdown(CM, "Integer"), []);
  const mmrDoubleBreakdown = useMemo(() => getTypeBreakdown(CM, "MMRDouble"), []);
  const warPolicyBreakdown = useMemo(() => getTypeBreakdown(CM, "WarPolicy"), []);
  const activeResponse = useMemo(() => getActiveBlitzResponse(state), [state]);
  const rules = activeResponse?.rules ?? null;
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
  const lookupByNationId = useMemo(() => {
    const map = new Map<number, BlitzNationLabel>();
    activeResponse?.nations.forEach((row) => map.set(row.nationId, row));
    activeResponse?.outsiderNations.forEach((row) => {
      if (!map.has(row.nationId)) {
        map.set(row.nationId, row);
      }
    });
    return map;
  }, [activeResponse]);


  const setSelectorValue = useCallback((key: string, value: string) => {
    if (key === "attackers" || key === "defenders") {
      setSelectorDrafts((current) => current[key] === value ? current : { ...current, [key]: value });
    }
  }, []);
  const setRowMatchSelectorValue = useCallback((_key: string, value: string) => {
    setRowMatchQuery(value);
  }, []);
  const setBulkWarPolicyValue = useCallback((_key: string, value: string) => {
    setBulkWarPolicy(value);
  }, []);
  const setBulkAvgInfraValue = useCallback((_key: string, value: string) => {
    setBulkAvgInfra(value);
  }, []);
  const setBulkResetHourValue = useCallback((_key: string, value: string) => {
    setBulkResetHour(value);
  }, []);
  const setBulkProjectsValue = useCallback((_key: string, value: string) => {
    setBulkProjects(value);
  }, []);
  const setBulkResearchValue = useCallback((_key: string, value: string) => {
    setBulkResearch(value);
  }, []);
  const setBulkUnitMmrValue = useCallback((_key: string, value: string) => {
    setBulkUnitMmr(value);
  }, []);
  const setBulkInitialBuyMmrValue = useCallback((_key: string, value: string) => {
    setBulkInitialBuyMmr(value);
  }, []);
  const setHorizonTurnsValue = useCallback((_key: string, value: string) => {
    dispatch({ type: "set-text-field", field: "horizonTurns", value });
  }, []);
  const setOrdinalField = useCallback((field: "sideModeOrdinal" | "rebuyModeOrdinal", value: number) => {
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
      });
      next.set("includeExistingWars", (overrides?.includeExistingWars ?? state.includeExistingWars) ? "true" : "false");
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
      const initialRequest: BlitzPlanRequest = {
        attackers: attackersSelection.trim() || "*",
        defenders: defendersSelection.trim() || "*",
        edits: [],
        plannedWars: [],
        sideModeOrdinal: state.sideModeOrdinal,
        rebuyModeOrdinal: state.rebuyModeOrdinal,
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

      setKnownActiveWars(result.data.existingWars);
      setTraceFrameIndex(0);
      setExpandedNationIds([]);
      setRemovedExistingWarIds(new Set());
      setRemovedAssignmentKeys(new Set());
      setInitialStageOpen(false);
      dispatch({
        type: "apply-response",
        mode: "preview",
        response: result.data,
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [queryClient, selectorDrafts.attackers, selectorDrafts.defenders, state.assume5553Buildings, state.attackers, state.defenders, state.horizonTurns, state.includeExistingWars, state.rebuyModeOrdinal, state.sideModeOrdinal, syncRouteSearchParams]);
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
      dispatch({ type: "apply-response", mode: "run", response: result.data });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [buildRunRequestJson, queryClient]);

  const attackerRows = useMemo(() => getSideRows(activeResponse, "attackers"), [activeResponse]);
  const defenderRows = useMemo(() => getSideRows(activeResponse, "defenders"), [activeResponse]);
  const nationRows = activeResponse?.nations ?? EMPTY_NATION_ROWS;
  // Per-nation effective-view cache. `applyBlitzNationEdit` is the per-keystroke
  // hot path: every override edit produces a fresh `state.nationEditsById` ref
  // and used to rebuild the entire 200-nation effective Map (including
  // `unitsByMilitaryUnitOrdinal` array clones) even though only one nation's
  // edit actually changed. The reducer keeps unchanged edit refs stable
  // (it spreads `{ ...state.nationEditsById }`), so we can reuse cached views
  // when (row, edit, rules) refs are unchanged. With this cache, editing one
  // nation only recomputes one effective view; downstream localLegalEdges
  // still re-runs but operates on stable per-nation view refs.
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
  const traceFrames = useMemo(() => buildReplayFrameViews(activeResponse?.trace), [activeResponse?.trace]);
  const traceFrame = traceFrames[Math.min(deferredTraceFrameIndex, Math.max(0, traceFrames.length - 1))];
  const traceByNationId = useMemo(() => new Map((traceFrame?.nations ?? []).map((nation) => [nation.nationId, nation])), [traceFrame?.nations]);
  const canRemoveWarFacts = traceFrameIndex === 0;
  const editLockedByTrace = traceFrames.length > 0 && !canRemoveWarFacts;

  useEffect(() => {
    const visibleNationIds = new Set(nationRows.map((nation) => nation.nationId));
    setSelectedNationIds((current) => {
      const next = new Set(Array.from(current).filter((nationId) => visibleNationIds.has(nationId)));
      return next.size === current.size ? current : next;
    });
    setExpandedNationIds((current) => current.filter((nationId) => visibleNationIds.has(Number(nationId))));
  }, [nationRows]);

  useEffect(() => {
    setTraceFrameIndex((current) => Math.min(current, Math.max(0, traceFrames.length - 1)));
  }, [traceFrames.length]);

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
        columns: ["{getid}"],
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
  const applyBulkOverrides = useCallback(() => {
    if (bulkWarPolicy.trim()) {
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "policyOrdinal", value: parseWarPolicyOrdinal(bulkWarPolicy) });
    }
    if (bulkAvgInfra.trim()) {
      const parsed = Number(bulkAvgInfra);
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "avgInfraCents", value: Number.isFinite(parsed) ? String(Math.round(parsed * 100)) : "" });
    }
    if (bulkResetHour.trim()) {
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "resetHour", value: bulkResetHour });
    }
    if (bulkProjects.trim()) {
      dispatch({ type: "replace-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "projectBits", value: parseProjectBitsInput(bulkProjects) });
    }
    if (bulkResearch.trim() && rules) {
      dispatch({ type: "replace-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "researchBits", value: parseResearchBitsInput(bulkResearch, rules) });
    }
    if (bulkUnitMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitCounts", value: bulkUnitMmr });
    }
    if (bulkInitialBuyMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitsBoughtToday", value: bulkInitialBuyMmr });
    }
    if (bulkClearBeige) {
      dispatch({ type: "set-nation-toggle-field-bulk", nationIds: selectedNationIdList, field: "clearBeige", value: true });
    }
    if (bulkClearVacationMode) {
      dispatch({ type: "set-nation-toggle-field-bulk", nationIds: selectedNationIdList, field: "clearVacationMode", value: true });
    }
  }, [bulkAvgInfra, bulkClearBeige, bulkClearVacationMode, bulkInitialBuyMmr, bulkProjects, bulkResearch, bulkResetHour, bulkUnitMmr, bulkWarPolicy, rules, selectedNationIdList]);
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
    if ((activeResponse?.nations.length ?? 0) === 0 || nextValue === state.includeExistingWars) {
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
  }, [activeResponse?.nations.length, setBooleanField, state.includeExistingWars, syncRouteSearchParams]);
  const handleAssume5553BuildingsChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("assume5553Buildings", event.target.checked);
  }, [setBooleanField]);
  const handleCaptureTraceChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("captureTrace", event.target.checked);
  }, [setBooleanField]);
  const handleBulkClearBeigeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBulkClearBeige(event.target.checked);
  }, []);
  const handleBulkClearVacationModeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBulkClearVacationMode(event.target.checked);
  }, []);
  const handleTraceFrameIndexChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setTraceFrameIndex(Number(event.target.value));
  }, []);
  const handleActivityMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const nextValue = event.currentTarget.dataset.forceActive as BlitzForceActiveValue | undefined;
    if (nextValue) {
      applyBulkForceActive(nextValue);
    }
  }, [applyBulkForceActive]);
  const handleSideModeChange = useCallback((value: string) => {
    setOrdinalField("sideModeOrdinal", Number(value));
  }, [setOrdinalField]);
  const handleRebuyModeChange = useCallback((value: string) => {
    setOrdinalField("rebuyModeOrdinal", Number(value));
  }, [setOrdinalField]);

  const assignments = useMemo(() => (activeResponse?.assignments ?? []).filter((assignment) => !removedAssignmentKeys.has(`${assignment.declarerNationId}:${assignment.targetNationId}`)), [activeResponse?.assignments, removedAssignmentKeys]);
  const existingWars = useMemo(() => (activeResponse?.existingWars ?? []).filter((war) => !removedExistingWarIds.has(war.warId)), [activeResponse?.existingWars, removedExistingWarIds]);
  const activePairConflictWars = useMemo(() => {
    const byWarId = new Map<number, BlitzExistingWar>();
    knownActiveWars.forEach((war) => {
      if (!removedExistingWarIds.has(war.warId)) {
        byWarId.set(war.warId, war);
      }
    });
    existingWars.forEach((war) => byWarId.set(war.warId, war));
    return Array.from(byWarId.values());
  }, [existingWars, knownActiveWars, removedExistingWarIds]);
  const warFacts = useMemo(() => buildDirectedWarFacts({
    existingWars,
    assignments,
    manualWars: state.manualWars,
  }), [assignments, existingWars, state.manualWars]);
  const visibleWarFacts = useMemo(
    () => canRemoveWarFacts ? warFacts : buildTraceDirectedWarFacts(traceFrame?.wars ?? []),
    [canRemoveWarFacts, traceFrame?.wars, warFacts],
  );
  const warFactsByNationId = useMemo(() => buildWarFactLookup(visibleWarFacts), [visibleWarFacts]);
  const fightingOpponentIdsByNationId = useMemo(() => buildOpponentLookupFromFacts(visibleWarFacts), [visibleWarFacts]);
  const localLegalEdges = useMemo<LocalLegalEdges>(() => {
    if (!rules) {
      return {
        legalOffensiveByDeclarer: new Map<number, Set<number>>(),
        legalDefensiveByTarget: new Map<number, Set<number>>(),
        blockReasonsByKey: new Map<string, LegalEdgeBlockReason[]>(),
      };
    }
    return computeLocalLegalEdges({
      attackerRows,
      defenderRows,
      effectiveNationById,
      warFacts,
      activePairConflictWars,
      rules,
      sideModeOrdinal: state.sideModeOrdinal,
      passthroughEffective: passthroughEffectiveNation,
    });
  }, [activePairConflictWars, attackerRows, defenderRows, effectiveNationById, rules, state.sideModeOrdinal, warFacts]);
  const legalOpponentIdsByNationId = useMemo(() => {
    const merged = new Map<number, Set<number>>();
    localLegalEdges.legalOffensiveByDeclarer.forEach((targets, declarerId) => {
      const bucket = merged.get(declarerId) ?? new Set<number>();
      targets.forEach((targetId) => bucket.add(targetId));
      merged.set(declarerId, bucket);
    });
    localLegalEdges.legalDefensiveByTarget.forEach((declarers, targetId) => {
      const bucket = merged.get(targetId) ?? new Set<number>();
      declarers.forEach((declarerId) => bucket.add(declarerId));
      merged.set(targetId, bucket);
    });
    return new Map(Array.from(merged.entries()).map(([nationId, opponents]) => [nationId, Array.from(opponents).sort((left, right) => left - right)] as const));
  }, [localLegalEdges.legalDefensiveByTarget, localLegalEdges.legalOffensiveByDeclarer]);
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
  const tsvResponse = useMemo(() => activeResponse ? { ...activeResponse, assignments } : null, [activeResponse, assignments]);
  const tsvText = useMemo(() => buildBlitzSheetTsv(tsvResponse), [tsvResponse]);
  const warningCount = (activeResponse?.warnings.length ?? 0) + (activeResponse?.diagnostics.length ?? 0);
  const selectedAttackers = useMemo(() => selectedSideIds(selectedNationIds, attackerRows), [attackerRows, selectedNationIds]);
  const selectedDefenders = useMemo(() => selectedSideIds(selectedNationIds, defenderRows), [defenderRows, selectedNationIds]);
  const attackerNationIdSet = useMemo(() => new Set(attackerRows.map((row) => row.nationId)), [attackerRows]);
  const defenderNationIdSet = useMemo(() => new Set(defenderRows.map((row) => row.nationId)), [defenderRows]);
  const attackerOutgoingWarCount = useMemo(
    () => warFacts.filter((fact) => fact.source !== "existing" && attackerNationIdSet.has(fact.declarerNationId)).length,
    [attackerNationIdSet, warFacts],
  );
  const defenderOutgoingWarCount = useMemo(
    () => warFacts.filter((fact) => fact.source !== "existing" && defenderNationIdSet.has(fact.declarerNationId)).length,
    [defenderNationIdSet, warFacts],
  );
  const allRowsExpanded = hasTables && expandedNationIds.length >= nationRows.length;
  const toggleAllRowsExpanded = useCallback(() => {
    setExpandedNationIds((current) => current.length >= nationRows.length ? [] : nationRows.map((nation) => nation.nationId));
  }, [nationRows]);
  const clearOutgoingWars = useCallback((declarerNationIds: readonly number[]) => {
    if (declarerNationIds.length === 0 || editLockedByTrace) {
      return;
    }

    const declarerIdSet = new Set(declarerNationIds);
    dispatch({ type: "clear-manual-wars-by-declarers", nationIds: declarerNationIds });
    setRemovedAssignmentKeys((current) => {
      const next = new Set(current);
      assignments.forEach((assignment) => {
        if (declarerIdSet.has(assignment.declarerNationId)) {
          next.add(`${assignment.declarerNationId}:${assignment.targetNationId}`);
        }
      });
      return next;
    });
  }, [assignments, editLockedByTrace]);
  const clearAttackerOffWars = useCallback(() => {
    clearOutgoingWars(attackerRows.map((row) => row.nationId));
  }, [attackerRows, clearOutgoingWars]);
  const clearDefenderOffWars = useCallback(() => {
    clearOutgoingWars(defenderRows.map((row) => row.nationId));
  }, [clearOutgoingWars, defenderRows]);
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
    const drafts: Partial<Omit<BlitzManualWarDraft, "id">>[] = [];
    const invalidMessages: string[] = [];
    const rawNationById = new Map(nationRows.map((nation) => [nation.nationId, nation]));
    const existingDraftKeys = new Set(warFacts
      .filter((fact) => fact.source !== "existing")
      .map((fact) => fact.key));
    const existingDraftPairKeys = new Set(warFacts
      .filter((fact) => fact.source !== "existing")
      .map((fact) => [fact.declarerNationId, fact.targetNationId].sort((left, right) => left - right).join(":")));
    // Track slot accumulation across pairs in this batch so the second pair
    // for a declarer that's already filled its only off slot in this batch
    // gets a precise per-pair message rather than relying on stale memoized state.
    const inBatchSlotUseByNationId = new Map<number, { offensive: number; defensive: number }>();
    const bumpSlot = (nationId: number, key: "offensive" | "defensive") => {
      const bucket = inBatchSlotUseByNationId.get(nationId) ?? { offensive: 0, defensive: 0 };
      bucket[key] += 1;
      inBatchSlotUseByNationId.set(nationId, bucket);
    };

    declarerIds.forEach((declarerNationId) => {
      targetIds.forEach((targetNationId) => {
        const key = directedWarKey(declarerNationId, targetNationId);
        const declarer = rawNationById.get(declarerNationId);
        const target = rawNationById.get(targetNationId);
        const effectiveDeclarer = declarer ? effectiveNationById.get(declarerNationId) : undefined;
        const effectiveTarget = target ? effectiveNationById.get(targetNationId) : undefined;
        const pairLabel = formatPairLabel(declarerNationId, targetNationId, lookupByNationId);
        const reasons: string[] = [];

        if (declarerNationId === targetNationId) {
          reasons.push("same nation selected on both sides");
        }
        if (existingDraftKeys.has(key)) {
          reasons.push("same declaration already assigned");
        }
        if (existingDraftPairKeys.has([declarerNationId, targetNationId].sort((left, right) => left - right).join(":"))) {
          reasons.push("same pair already assigned");
        }

        const localBlockReasons = localLegalEdges.blockReasonsByKey.get(key) ?? [];
        // Slot reasons get re-checked below against in-batch usage; surface
        // every other reason directly from the shared local-legality computation.
        localBlockReasons
          .filter((reason) => reason !== "declarer-no-offensive-slot" && reason !== "target-no-defensive-slot")
          .forEach((reason) => {
            reasons.push(formatLocalBlockReason(reason, declarer, target, effectiveDeclarer, effectiveTarget, rules, lookupByNationId));
          });

        const declarerExtraOffensive = inBatchSlotUseByNationId.get(declarerNationId)?.offensive ?? 0;
        const targetExtraDefensive = inBatchSlotUseByNationId.get(targetNationId)?.defensive ?? 0;
        const declarerSlots = availableSlotsAfterDrafts(declarer, warFacts);
        const targetSlots = availableSlotsAfterDrafts(target, warFacts);
        if (declarerSlots.offensive - declarerExtraOffensive <= 0) {
          reasons.push(`${formatNationLabel(declarerNationId, lookupByNationId)} has no free offensive slot`);
        }
        if (targetSlots.defensive - targetExtraDefensive <= 0) {
          reasons.push(`${formatNationLabel(targetNationId, lookupByNationId)} has no free defensive slot`);
        }

        if (reasons.length > 0) {
          invalidMessages.push(formatInvalidDeclarationMessage(pairLabel, reasons));
          return;
        }

        drafts.push({
          declarerNationId: String(declarerNationId),
          targetNationId: String(targetNationId),
          warTypeOrdinal: 1,
          userPinned: true,
        });
        bumpSlot(declarerNationId, "offensive");
        bumpSlot(targetNationId, "defensive");
      });
    });

    if (invalidMessages.length > 0) {
      showDialog("Invalid Declaration", invalidMessages.join("\n"));
      return;
    }

    addManualWars(drafts);
  }, [addManualWars, editLockedByTrace, effectiveNationById, localLegalEdges, lookupByNationId, nationRows, rules, selectedAttackers, selectedDefenders, showDialog, warFacts]);
  const handleDeclareMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const direction = event.currentTarget.dataset.direction === "defensive" ? "defensive" : "offensive";
    declareSelectedManualWars(direction);
  }, [declareSelectedManualWars]);

  return (
    <BlitzRulesContext.Provider value={rules}>
    <div className="mx-auto flex w-full max-w-384 flex-col gap-3 px-3 pb-6 pt-3 sm:px-4">
      <details
        className="rounded-sm border border-border/70 bg-background p-2.5"
        open={initialStageOpen}
        onToggle={handleInitialStageToggle}
      >
        <summary className="cursor-pointer text-sm font-semibold">Stage 1: populations</summary>
        <div className="mt-2.5 space-y-2.5">
          <div className="grid gap-2.5 lg:grid-cols-2">
            <FieldShell label="Attackers Expression">
              <div onBlurCapture={handleSelectorFieldBlur("attackers")}>
                <ArgInput argName="attackers" breakdown={nationSetBreakdown} initialValue={selectorDrafts.attackers} setOutputValue={setSelectorValue} forceMountAll />
              </div>
            </FieldShell>
            <FieldShell label="Defenders Expression">
              <div onBlurCapture={handleSelectorFieldBlur("defenders")}>
                <ArgInput argName="defenders" breakdown={nationSetBreakdown} initialValue={selectorDrafts.defenders} setOutputValue={setSelectorValue} forceMountAll />
              </div>
            </FieldShell>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
              <Input type="checkbox" checked={state.includeExistingWars} onChange={handleIncludeExistingWarsChange} />
              Include existing wars
            </label>
            <Button size="sm" onClick={loadInitialTables} disabled={requestStatus !== "idle"}>
              {requestStatus === "loading-tables" ? "Building..." : "Build tables"}
            </Button>
          </div>
        </div>
      </details>

      {hasTables ? (
        <section className="space-y-2 border-y border-border/70 bg-background py-2">
          <div className="grid gap-2">
              <div className="border-l-2 border-l-sky-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700 dark:text-sky-300">Select rows</div>
                <div className="flex flex-wrap items-end gap-1.5">
                  <div className="inline-flex overflow-hidden rounded-sm border border-border/70">
                    <Button size="sm" variant="ghost" className="rounded-none px-2.5" onClick={selectVisibleNationRows} disabled={nationRows.length === 0}>Select all</Button>
                    <Button size="sm" variant="ghost" className="rounded-none border-l border-border/70 px-2.5" onClick={clearSelectedNationRows} disabled={selectedNationIds.size === 0}>Clear</Button>
                  </div>
                  <div className="min-w-[18rem] flex-1">
                    <FieldShell label="Nation / alliance / id">
                      <ArgInput argName="match" breakdown={nationSetBreakdown} initialValue={rowMatchQuery} setOutputValue={setRowMatchSelectorValue} displayMode="focus-pane" forceMountAll />
                    </FieldShell>
                  </div>
                  <Button size="sm" variant="outline" onClick={selectMatchedNationRows} disabled={nationRows.length === 0}>Select matches</Button>
                </div>
              </div>

              <div className="border-l-2 border-l-amber-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">Override selected rows</div>
                  <Button size="sm" onClick={applyBulkOverrides} disabled={selectedNationIds.size === 0 || editLockedByTrace}>Apply overrides</Button>
                </div>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  <FieldShell label="Activity">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline" className="w-full justify-between rounded-sm">Set activity</Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-44">
                        <DropdownMenuItem data-force-active="TRUE" onClick={handleActivityMenuClick} disabled={selectedNationIds.size === 0}>Force active</DropdownMenuItem>
                        <DropdownMenuItem data-force-active="FALSE" onClick={handleActivityMenuClick} disabled={selectedNationIds.size === 0}>Force inactive</DropdownMenuItem>
                        <DropdownMenuItem data-force-active="AUTO" onClick={handleActivityMenuClick} disabled={selectedNationIds.size === 0}>Unset override</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </FieldShell>

                  <FieldShell label="War Policy">
                    <ArgInput argName="policy" breakdown={warPolicyBreakdown} initialValue={bulkWarPolicy} setOutputValue={setBulkWarPolicyValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Avg Infra">
                    <ArgInput argName="infra" breakdown={doubleBreakdown} initialValue={bulkAvgInfra} setOutputValue={setBulkAvgInfraValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Reset Hour">
                    <ArgInput argName="reset-hour" breakdown={integerBreakdown} initialValue={bulkResetHour} setOutputValue={setBulkResetHourValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Projects">
                    <ArgInput argName="projects" breakdown={projectSetBreakdown} initialValue={bulkProjects} setOutputValue={setBulkProjectsValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Research">
                    <ArgInput argName="research" breakdown={researchMapBreakdown} initialValue={bulkResearch} setOutputValue={setBulkResearchValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Set Unit MMR">
                    <ArgInput argName="unit-mmr" breakdown={mmrDoubleBreakdown} initialValue={bulkUnitMmr} setOutputValue={setBulkUnitMmrValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Set Buys Used MMR">
                    <ArgInput argName="buy-mmr" breakdown={mmrDoubleBreakdown} initialValue={bulkInitialBuyMmr} setOutputValue={setBulkInitialBuyMmrValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="State">
                    <div className="flex flex-wrap gap-2">
                      <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
                        <Input type="checkbox" checked={bulkClearBeige} onChange={handleBulkClearBeigeChange} />
                        Clear beige
                      </label>
                      <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
                        <Input type="checkbox" checked={bulkClearVacationMode} onChange={handleBulkClearVacationModeChange} />
                        Clear VM
                      </label>
                    </div>
                  </FieldShell>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={expandSelectedToCaps} disabled={selectedNationIds.size === 0 || editLockedByTrace}>Max units</Button>
                  <Button size="sm" variant="outline" onClick={clearSelectedOverrides} disabled={selectedNationIds.size === 0 || editLockedByTrace}>Reset selected overrides</Button>
                </div>
              </div>
              <div className="border-l-2 border-l-violet-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-700 dark:text-violet-300">Plan run settings</div>
                <div className="grid gap-2 md:grid-cols-3">
                  <FieldShell label="Side Mode">
                    <CompactSegmentedControl ariaLabel="Blitz side mode" value={String(state.sideModeOrdinal)} options={SIDE_MODE_CONTROL_OPTIONS} onChange={handleSideModeChange} />
                  </FieldShell>
                  <FieldShell label="Initial Rebuy">
                    <CompactSegmentedControl ariaLabel="Initial rebuy" value={String(state.rebuyModeOrdinal)} options={REBUY_MODE_CONTROL_OPTIONS} onChange={handleRebuyModeChange} />
                  </FieldShell>
                  <FieldShell label="Simulate turns">
                    <ArgInput argName="turns" breakdown={integerBreakdown} initialValue={state.horizonTurns} setOutputValue={setHorizonTurnsValue} displayMode="focus-pane" />
                  </FieldShell>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
                    <Input type="checkbox" checked={state.assume5553Buildings} onChange={handleAssume5553BuildingsChange} />
                    Assume 5553 buildings
                  </label>
                  <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
                    <Input type="checkbox" checked={state.captureTrace} onChange={handleCaptureTraceChange} />
                    Capture trace
                  </label>
                </div>
              </div>

              <div className="border-l-2 border-l-emerald-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">Execute declarations</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" disabled={editLockedByTrace}>Declare</Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-44">
                      <DropdownMenuItem data-direction="offensive" onClick={handleDeclareMenuClick}>Offensive declarations</DropdownMenuItem>
                      <DropdownMenuItem data-direction="defensive" onClick={handleDeclareMenuClick}>Defensive declarations</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button size="sm" variant="outline" onClick={clearAttackerOffWars} disabled={editLockedByTrace || attackerOutgoingWarCount === 0}>Clear attacker off wars</Button>
                  <Button size="sm" variant="outline" onClick={clearDefenderOffWars} disabled={editLockedByTrace || defenderOutgoingWarCount === 0}>Clear defender off wars</Button>
                  <Button size="sm" variant="outline" onClick={toggleAllRowsExpanded} disabled={nationRows.length === 0}>{allRowsExpanded ? "Collapse rows" : "Expand rows"}</Button>
                  <Button size="sm" onClick={runPlanner} disabled={requestStatus !== "idle"}>{requestStatus === "running" ? "Running..." : "Run planner"}</Button>
                  {assignments.length > 0 ? <CopyToClipboard text="Copy TSV" copy={tsvText} /> : null}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <span className="border-l-4 border-l-red-500 pl-1">off war</span>
                  <span className="border-l-4 border-l-blue-500 pl-1">def war</span>
                  <span className="border-l-4 border-l-fuchsia-500 pl-1">both wars</span>
                  <span className="border-l-4 border-dashed border-l-amber-400 pl-1">off range</span>
                  <span className="border-l-4 border-dashed border-l-sky-400 pl-1">def range</span>
                  <span className="border-l-4 border-dashed border-l-violet-400 pl-1">both range</span>
                </div>
              </div>
          </div>
        </section>
      ) : null}
        {requestError ? <div className="text-sm text-destructive">{requestError}</div> : null}
        {traceFrames.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-3 text-sm">
            <Label htmlFor="blitz-trace-turn">Trace</Label>
            <Input
              id="blitz-trace-turn"
              className="h-8 w-64"
              type="range"
              min={0}
              max={Math.max(0, traceFrames.length - 1)}
              value={Math.min(traceFrameIndex, Math.max(0, traceFrames.length - 1))}
              onChange={handleTraceFrameIndexChange}
            />
            <span className="text-muted-foreground">
              {traceFrame?.label} · active {traceFrame?.wars.length ?? 0} · declared {traceFrame?.declaredWarCount ?? 0} · concluded {traceFrame?.concludedWarCount ?? 0}
            </span>
          </div>
        ) : null}

      {hasTables ? (
        <div className="grid gap-3 xl:grid-cols-2">
          <NationTableSection
            title="Attackers"
            rows={attackerRows}
            nationEditsById={state.nationEditsById}
            effectiveNationById={effectiveNationById}
            lookupByNationId={lookupByNationId}
            fightingOpponentIdsByNationId={fightingOpponentIdsByNationId}
            warFactsByNationId={warFactsByNationId}
            warFacts={warFacts}
            legalOpponentIdsByNationId={legalOpponentIdsByNationId}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            containerRef={attackerSectionRef}
            onRemoveManualWar={removeManualWar}
            onRemoveExistingWar={removeExistingWar}
            onRemoveAssignment={removeAssignment}
            canRemoveWarFacts={canRemoveWarFacts}
            expandedRowIds={expandedNationIds}
            onExpandedRowIdsChange={handleExpandedNationIdsChange}
          />
          <NationTableSection
            title="Defenders"
            rows={defenderRows}
            nationEditsById={state.nationEditsById}
            effectiveNationById={effectiveNationById}
            lookupByNationId={lookupByNationId}
            fightingOpponentIdsByNationId={fightingOpponentIdsByNationId}
            warFactsByNationId={warFactsByNationId}
            warFacts={warFacts}
            legalOpponentIdsByNationId={legalOpponentIdsByNationId}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            containerRef={defenderSectionRef}
            onRemoveManualWar={removeManualWar}
            onRemoveExistingWar={removeExistingWar}
            onRemoveAssignment={removeAssignment}
            canRemoveWarFacts={canRemoveWarFacts}
            expandedRowIds={expandedNationIds}
            onExpandedRowIdsChange={handleExpandedNationIdsChange}
          />
        </div>
      ) : null}

      {warningCount > 0 ? <WarningDisclosure warnings={activeResponse?.warnings ?? []} diagnostics={activeResponse?.diagnostics ?? []} lookupByNationId={lookupByNationId} /> : null}
    </div>
    </BlitzRulesContext.Provider>
  );
}
