import React, { useCallback, useMemo } from "react";

import Badge from "@/components/ui/badge";
import Color from "@/components/renderer/Color";
import { COMMANDS } from "@/lib/commands";
import type { BlitzMilitaryRules } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import {
  acronymFromIdentifier,
  clamp,
  cn,
  formatActivityBp,
  formatDecimal,
  formatInactiveMinutes,
  formatWholeNumber,
  percentOfCap,
  titleCaseFromIdentifier,
} from "@/lib/utils";
import type { ConfigColumns, TableRowSelection } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";

import {
  MILITARY_UNIT_LABELS,
  NATION_COLOR_LABELS,
  WAR_POLICY_LABELS,
  labelFromOrdinal,
  type BlitzAssignedWar,
  type BlitzExistingWar,
  type BlitzNationReplayState,
  type BlitzNationRow,
  type BlitzWarReplayState,
} from "./blitzApi";
import {
  applyBlitzNationEdit,
  dailyBuyCapForMmr,
  decodeProjectBits,
  formatResearchBits,
  type BlitzEffectiveNationMathView,
  type BlitzNationEditMathView,
} from "./blitzNationMath";
import {
  directedWarKey,
  formatNationLabel,
  type BlitzNationLabel,
  type DirectedWarFact,
} from "./blitzLegality";
import type { BlitzManualWarDraft, BlitzPlannerState } from "./blitzState";

const NATION_URL_BASE = "https://politicsandwar.com/nation/id=";
const DETAIL_UNIT_ORDINALS = [0, 1, 2, 3, 5, 6] as const;
const UNCAPPED_UNIT_ORDINALS = new Set<number>([5, 6]);
const UNIT_EMOJI_BY_ORDINAL: Record<number, string> = {
  0: "🪖",
  1: "⚙️",
  2: "✈️",
  3: "🚢",
  5: "🚀",
  6: "☢️",
};
const BLITZ_FULL_TABLE_ROW_THRESHOLD = 240;
// Roadmap §1.3: when a beige override clears the remaining turns, the swatch
// must reflect that the nation is no longer beige. The roadmap accepts gray as
// the simplest stand-in for "would be off beige" — pull the ordinals from the
// generated NationColor enum so a backend rename surfaces as a TS hint.
const BEIGE_COLOR_ORDINAL = NATION_COLOR_LABELS.indexOf("BEIGE");
const GRAY_COLOR_ORDINAL = NATION_COLOR_LABELS.indexOf("GRAY");

export const BlitzRulesContext = React.createContext<BlitzMilitaryRules | null>(null);

export function useBlitzRulesOrNull(): BlitzMilitaryRules | null {
  return React.useContext(BlitzRulesContext);
}

export function effectiveColorOrdinal(nation: BlitzNationRow, effectiveBeigeTurns: number): number {
  if (effectiveBeigeTurns > 0) {
    return nation.colorOrdinal;
  }
  if (BEIGE_COLOR_ORDINAL >= 0 && GRAY_COLOR_ORDINAL >= 0 && nation.colorOrdinal === BEIGE_COLOR_ORDINAL) {
    return GRAY_COLOR_ORDINAL;
  }
  return nation.colorOrdinal;
}

export function passthroughEffectiveNation(row: BlitzNationRow): BlitzEffectiveNationMathView {
  return {
    unitsByMilitaryUnitOrdinal: [...row.unitsByMilitaryUnitOrdinal],
    unitCapsByMilitaryUnitOrdinal: [...row.unitCapsByMilitaryUnitOrdinal],
    unitsBoughtTodayByMilitaryUnitOrdinal: [...row.unitsBoughtTodayByMilitaryUnitOrdinal],
    avgInfraCents: row.avgInfraCents,
    beigeTurns: row.beigeTurns,
    vmTurns: row.vmTurns,
    policyOrdinal: row.policyOrdinal,
    projectBits: row.projectBits,
    researchBits: row.researchBits,
    activeOrdinal: row.activeOrdinal,
    // Without rules we cannot recompute; callers that hit this path do not
    // run war-range / score-sort logic.
    effectiveScore: 0,
  };
}

export function hasNationEdit(nationEditsById: BlitzPlannerState["nationEditsById"], nationId: number): boolean {
  const edit = nationEditsById[nationId];
  if (!edit) {
    return false;
  }

  return edit.forceActive !== "AUTO"
    || edit.policyOrdinal.trim() !== ""
    || edit.avgInfraCents.trim() !== ""
    || edit.resetHour.trim() !== ""
    || edit.clearBeige
    || edit.clearVacationMode
    || edit.projectBitsSet !== 0
    || edit.projectBitsClear !== 0
    || edit.researchBitsSet !== 0
    || edit.researchBitsClear !== 0
    || Object.values(edit.unitCounts).some((value) => value?.trim())
    || Object.values(edit.unitsBoughtToday).some((value) => value?.trim());
}

function addWarFact(result: Map<string, DirectedWarFact>, fact: DirectedWarFact): void {
  if (!result.has(fact.key)) {
    result.set(fact.key, fact);
  }
}

export function buildDirectedWarFacts(options: {
  existingWars: readonly BlitzExistingWar[];
  assignments: readonly BlitzAssignedWar[];
  manualWars: readonly BlitzManualWarDraft[];
}): DirectedWarFact[] {
  const result = new Map<string, DirectedWarFact>();
  options.existingWars.forEach((war) => {
    addWarFact(result, {
      key: directedWarKey(war.attackerNationId, war.defenderNationId),
      source: "existing",
      declarerNationId: war.attackerNationId,
      targetNationId: war.defenderNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      warId: war.warId,
    });
  });

  options.assignments.forEach((assignment) => {
    addWarFact(result, {
      key: directedWarKey(assignment.declarerNationId, assignment.targetNationId),
      source: "assignment",
      declarerNationId: assignment.declarerNationId,
      targetNationId: assignment.targetNationId,
      warTypeOrdinal: assignment.warTypeOrdinal,
      assignmentSourceOrdinal: assignment.sourceOrdinal,
    });
  });

  options.manualWars.forEach((war) => {
    const declarerNationId = Number(war.declarerNationId);
    const targetNationId = Number(war.targetNationId);
    if (!Number.isFinite(declarerNationId) || !Number.isFinite(targetNationId) || declarerNationId <= 0 || targetNationId <= 0 || declarerNationId === targetNationId) {
      return;
    }

    addWarFact(result, {
      key: directedWarKey(declarerNationId, targetNationId),
      source: "manual",
      declarerNationId,
      targetNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      manualWarId: war.id,
    });
  });

  return Array.from(result.values());
}

export function buildTraceDirectedWarFacts(wars: readonly BlitzWarReplayState[]): DirectedWarFact[] {
  return wars.map((war) => ({
    key: directedWarKey(war.declarerNationId, war.targetNationId),
    source: "trace",
    declarerNationId: war.declarerNationId,
    targetNationId: war.targetNationId,
    warTypeOrdinal: war.warTypeOrdinal,
  }));
}

function unitPercent(units: readonly number[], caps: readonly number[], ordinal: number): number {
  const cap = caps[ordinal] ?? 0;
  if (!Number.isFinite(cap) || cap <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(((units[ordinal] ?? 0) / cap) * 100)));
}

function militaryStrength(units: readonly number[]): number {
  return Math.round(((units[0] ?? 0) / 1000) + ((units[1] ?? 0) * 40) + ((units[2] ?? 0) * 100));
}

function buildMilitarizationProgressStyle(row: JSONValue[]): React.CSSProperties | undefined {
  const percent = clamp(Math.round((Number(row[3]) + Number(row[4]) + Number(row[5]) + Number(row[6])) / 4), 0, 100);
  if (percent <= 0) {
    return undefined;
  }

  // 0% (weak) -> red (hue 0); 100% (strong) -> green (hue 120). Smooth red->yellow->green.
  const hue = Math.round(percent * 1.2);
  const strongColor = `hsla(${hue}, 78%, 44%, 0.24)`;
  const softColor = `hsla(${hue}, 78%, 44%, 0.12)`;

  return {
    backgroundImage: `linear-gradient(90deg, ${strongColor} 0%, ${softColor} ${percent}%, transparent ${percent}%, transparent 100%)`,
  };
}

function unitPercentStyle(percent: number): React.CSSProperties {
  const value = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  // 0% (weak) -> red (hue 0); 100% (strong) -> green (hue 120). Smooth red->yellow->green.
  const hue = Math.round(value * 1.2);

  return {
    borderColor: `hsla(${hue}, 72%, 42%, 0.32)`,
    backgroundColor: `hsla(${hue}, 72%, 46%, 0.12)`,
    color: `hsl(${hue}, 72%, 30%)`,
  };
}

function isCappedUnit(ordinal: number, cap: number): boolean {
  return !UNCAPPED_UNIT_ORDINALS.has(ordinal) && Number.isFinite(cap) && cap > 0 && cap < 1_000_000_000;
}

function unitPercentCell(value: JSONValue, toneIndex: number) {
  const numericValue = Number(value);
  const text = Number.isFinite(numericValue) ? `${numericValue}%` : "0%";
  return {
    view: {
      kind: "custom" as const,
      rendererKey: "blitz-unit-percent",
      props: {
        text,
        value: Number.isFinite(numericValue) ? numericValue : 0,
        toneIndex,
      },
    },
    sortValue: Number.isFinite(numericValue) ? numericValue : 0,
    exportText: text,
    filterText: text,
  };
}

function formatActivityPercent(value: number): string {
  const formatted = formatActivityBp(value);
  return formatted ? `${formatted}%` : "unknown";
}

function formatActivityOverrideLabel(edit: BlitzNationEditMathView | undefined, baseActivityBp: number): string | null {
  if (!edit || edit.forceActive === "AUTO") {
    return null;
  }

  const forcedLabel = edit.forceActive === "TRUE" ? "Forced active" : "Forced inactive";
  return `${forcedLabel} (base ${formatActivityBp(baseActivityBp)}%)`;
}

function formatResetLabel(nation: BlitzNationRow, edit: BlitzNationEditMathView | undefined): string {
  const edited = edit?.resetHour.trim();
  const base = nation.resetHourUtcFallback ? "unknown" : `${nation.resetHourUtc} UTC`;
  return edited ? `${edited} UTC (base ${base})` : base;
}

function toNationIdListLabel(ids: readonly number[], labelById: Map<number, BlitzNationLabel>): string {
  if (ids.length === 0) {
    return "";
  }

  return ids.map((id) => formatNationLabel(id, labelById)).join(", ");
}

function createNationTableData(options: {
  rows: readonly BlitzNationRow[];
  nationEditsById: BlitzPlannerState["nationEditsById"];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFacts: readonly DirectedWarFact[];
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  rules: BlitzMilitaryRules;
}): JSONValue[][] {
  const defensiveSlotCap = options.rules.defensiveSlotCap;
  // Precompute draft slot use across the war facts ONCE per call instead of
  // re-iterating warFacts per row (was O(rows × wars) before).
  const draftSlotUseByNationId = new Map<number, { offensive: number; defensive: number }>();
  options.warFacts.forEach((fact) => {
    if (fact.source === "existing") return;
    const declarerBucket = draftSlotUseByNationId.get(fact.declarerNationId) ?? { offensive: 0, defensive: 0 };
    declarerBucket.offensive += 1;
    draftSlotUseByNationId.set(fact.declarerNationId, declarerBucket);
    const targetBucket = draftSlotUseByNationId.get(fact.targetNationId) ?? { offensive: 0, defensive: 0 };
    targetBucket.defensive += 1;
    draftSlotUseByNationId.set(fact.targetNationId, targetBucket);
  });
  return options.rows.map((nation) => {
    const trace = options.traceByNationId.get(nation.nationId);
    const effectiveNation = options.effectiveNationById.get(nation.nationId) ?? applyBlitzNationEdit(nation, options.nationEditsById[nation.nationId], options.rules);
    const units = trace?.unitsByMilitaryUnitOrdinal ?? effectiveNation.unitsByMilitaryUnitOrdinal;
    const edit = options.nationEditsById[nation.nationId];
    const infra = trace?.cityInfra.length
      ? trace.cityInfra.reduce((total, value) => total + value, 0) / trace.cityInfra.length
      : effectiveNation.avgInfraCents / 100;
    const missiles = units[5] ?? 0;
    const nukes = units[6] ?? 0;
    const opponentIds = options.fightingOpponentIdsByNationId.get(nation.nationId) ?? [];
    const legalOpponentIds = options.legalOpponentIdsByNationId.get(nation.nationId) ?? [];
    const draftSlotUse = draftSlotUseByNationId.get(nation.nationId) ?? { offensive: 0, defensive: 0 };
    const usedOffensiveSlots = Math.max(0, Math.min(nation.maxOffensiveSlots, (nation.maxOffensiveSlots - nation.freeOffensiveSlots) + draftSlotUse.offensive));
    const usedDefensiveSlots = Math.max(0, Math.min(defensiveSlotCap, (defensiveSlotCap - nation.freeDefensiveSlots) + draftSlotUse.defensive));
    const effectiveVmTurns = Math.max(0, effectiveNation.vmTurns ?? 0);
    const offDefLabel = effectiveVmTurns > 0
      ? `VM:${effectiveVmTurns}`
      : `${usedOffensiveSlots}/${nation.maxOffensiveSlots}|${usedDefensiveSlots}/${defensiveSlotCap}`;
    const opponentLabel = [
      opponentIds.length > 0 ? `Fighting: ${toNationIdListLabel(opponentIds, options.lookupByNationId)}` : "",
      legalOpponentIds.length > 0 ? `In range: ${toNationIdListLabel(legalOpponentIds, options.lookupByNationId)}` : "",
    ].filter(Boolean).join("\n");

    return [
      formatNationLabel(nation.nationId, options.lookupByNationId),
      nation.cities,
      formatDecimal(infra),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 0),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 1),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 2),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 3),
      `${missiles}|${nukes}`,
      offDefLabel,
      nation.nationId,
      nation.activityBp,
      militaryStrength(units),
      Boolean(edit?.forceActive && edit.forceActive !== "AUTO"),
      Boolean(edit?.avgInfraCents.trim()),
      Boolean(edit && (Object.values(edit.unitCounts).some((value) => value?.trim()) || Object.values(edit.unitsBoughtToday).some((value) => value?.trim()))),
      Boolean(edit && (edit.projectBitsSet || edit.projectBitsClear || edit.researchBitsSet || edit.researchBitsClear)),
      opponentLabel,
      effectiveColorOrdinal(nation, Math.max(0, effectiveNation.beigeTurns ?? 0)),
      Math.max(0, effectiveNation.beigeTurns ?? 0),
    ];
  });
}

const NATION_COLUMNS: ConfigColumns[] = [
  {
    title: "Nation",
    index: 0,
    sortable: true,
    draggable: true,
    width: 160,
    customCellRenderers: {
      "blitz-nation-link": (props) => {
        const nationId = Number(props.nationId);
        const edited = Boolean(props.activityEdited || props.infraEdited || props.militaryEdited || props.techEdited);
        const titleParts = [
          props.activityEdited ? "activity override" : "",
          props.infraEdited ? "infra override" : "",
          props.militaryEdited ? "military override" : "",
          props.techEdited ? "project/research override" : "",
        ].filter(Boolean);
        const opponents = String(props.opponents ?? "");
        const title = [titleParts.join(", "), opponents].filter(Boolean).join("\n");
        return (
          <a
            href={`${NATION_URL_BASE}${nationId}`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary underline-offset-2 hover:underline"
            title={title || undefined}
          >
            {String(props.label)}{edited ? <span aria-label={titleParts.join(", ")}> *</span> : null}
          </a>
        );
      },
      "blitz-unit-percent": (props) => {
        const value = clamp(Number(props.value), 0, 100);
        return (
          <span className="inline-flex min-w-11 justify-center rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold" style={unitPercentStyle(value)}>
            {String(props.text)}
          </span>
        );
      },
      "blitz-flagged-value": (props) => (
        <span title={props.edited ? String(props.title ?? "Edited override") : undefined}>
          {String(props.text)}{props.edited ? <span aria-label={String(props.title ?? "Edited override")}> *</span> : null}
        </span>
      ),
      "blitz-color": (props) => (
        <Color colorId={Number(props.colorOrdinal)} beigeTurns={Number(props.beigeTurns) || undefined} />
      ),
    },
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-nation-link",
        props: {
          label: String(value),
          nationId: Number(context.row[9]),
          activityEdited: Boolean(context.row[12]),
          infraEdited: Boolean(context.row[13]),
          militaryEdited: Boolean(context.row[14]),
          techEdited: Boolean(context.row[15]),
          opponents: String(context.row[16] ?? ""),
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "🏙️", index: 1, sortable: true, draggable: true, type: "number", width: 56, headerCellClassName: "text-center", cellClassName: "text-center" },
  {
    title: "🎨",
    index: 17,
    sortable: true,
    draggable: true,
    width: 40,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-color",
        props: {
          colorOrdinal: Number(value),
          beigeTurns: Number(context.row[18] ?? 0),
        },
      },
      sortValue: Number(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  {
    title: "🏗️",
    index: 2,
    sortable: true,
    draggable: true,
    width: 70,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-flagged-value",
        props: {
          text: String(value),
          edited: Boolean(context.row[13]),
          title: "Average infra override",
        },
      },
      sortValue: Number(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "🪖", index: 3, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 0) },
  { title: "⚙️", index: 4, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 1) },
  { title: "✈️", index: 5, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 2) },
  { title: "🚢", index: 6, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 3) },
  {
    title: "🚀|☢️",
    index: 7,
    sortable: true,
    draggable: true,
    width: 72,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-flagged-value",
        props: {
          text: String(value),
          edited: Boolean(context.row[14]),
          title: "Military override",
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "⚔️|🛡️", index: 8, sortable: true, draggable: true, width: 72, headerCellClassName: "text-center", cellClassName: "text-center" },
];

function NationReadOnlyDetails({
  nation,
  effectiveNation,
  edit,
  warFactsByNationId,
  lookupByNationId,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  canRemoveWarFacts,
}: {
  nation: BlitzNationRow;
  effectiveNation: BlitzEffectiveNationMathView;
  edit: BlitzNationEditMathView | undefined;
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
}) {
  const rules = useBlitzRulesOrNull();
  const militaryProjectOrdinals = rules?.militaryProjectOrdinals ?? [];
  const projectIndexByName = useMemo(() => {
    const options = COMMANDS.options.Project?.options ?? [];
    return new Map(options.map((name, index) => [name, index] as const));
  }, []);
  const rowWarFacts = warFactsByNationId.get(nation.nationId) ?? [];
  const projects = decodeProjectBits(effectiveNation.projectBits).filter((project) => {
    const ordinal = projectIndexByName.get(project);
    return ordinal != null && militaryProjectOrdinals.includes(ordinal);
  });
  const research = rules ? formatResearchBits(effectiveNation.researchBits, rules) : [];
  const activityOverrideLabel = formatActivityOverrideLabel(edit, nation.activityBp);
  const handleRemoveManualWarClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const { manualWarId } = event.currentTarget.dataset;
    if (manualWarId) {
      onRemoveManualWar(manualWarId);
    }
  }, [onRemoveManualWar]);
  const handleRemoveExistingWarClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const warId = Number(event.currentTarget.dataset.warId);
    if (Number.isFinite(warId) && warId > 0) {
      onRemoveExistingWar(warId);
    }
  }, [onRemoveExistingWar]);
  const handleRemoveAssignmentClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const declarerNationId = Number(event.currentTarget.dataset.declarerNationId);
    const targetNationId = Number(event.currentTarget.dataset.targetNationId);
    if (Number.isFinite(declarerNationId) && Number.isFinite(targetNationId)) {
      onRemoveAssignment(declarerNationId, targetNationId);
    }
  }, [onRemoveAssignment]);

  return (
    <div className="space-y-2 text-[12px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="rounded-sm border-sky-300/60 bg-sky-500/5 px-1.5 py-0 text-[11px]">
          {formatActivityPercent(nation.activityBp)}
        </Badge>
        {activityOverrideLabel ? (
          <Badge variant="outline" className="rounded-sm border-amber-300/70 bg-amber-500/10 px-1.5 py-0 text-[11px] text-amber-800 dark:text-amber-200">
            {activityOverrideLabel}
          </Badge>
        ) : null}
        <Badge variant="outline" className="rounded-sm border-stone-300/60 px-1.5 py-0 text-[11px]">
          Inactive {formatInactiveMinutes(nation.inactiveMinutes)}
        </Badge>
        <Badge variant="outline" className="rounded-sm border-violet-300/60 bg-violet-500/5 px-1.5 py-0 text-[11px]">
          {labelFromOrdinal(WAR_POLICY_LABELS, effectiveNation.policyOrdinal, `Policy ${effectiveNation.policyOrdinal}`)}
        </Badge>
        <Badge variant="outline" className="rounded-sm border-emerald-300/60 bg-emerald-500/5 px-1.5 py-0 text-[11px]">
          🏗️ {formatDecimal(effectiveNation.avgInfraCents / 100)}
        </Badge>
        <Badge variant="outline" className="rounded-sm border-orange-300/60 bg-orange-500/5 px-1.5 py-0 text-[11px]">
          Reset {formatResetLabel(nation, edit)}
        </Badge>
        {projects.map((project) => (
          <span key={project} title={titleCaseFromIdentifier(project)}>
            <Badge variant="outline" className="rounded-sm border-rose-300/60 bg-rose-500/5 px-1.5 py-0 text-[11px]">
              {acronymFromIdentifier(project)}
            </Badge>
          </span>
        ))}
        {research.map((entry) => (
          <Badge key={entry} variant="outline" className="rounded-sm border-indigo-300/60 bg-indigo-500/5 px-1.5 py-0 text-[11px]">
            {entry}
          </Badge>
        ))}
      </div>

      <div className="grid gap-x-2 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)]">
        <div className="text-muted-foreground">Buy|Units</div>
        <div className="flex flex-wrap gap-1">
          {DETAIL_UNIT_ORDINALS.map((ordinal) => {
            const unitCap = effectiveNation.unitCapsByMilitaryUnitOrdinal[ordinal] ?? 0;
            const buyCap = rules ? dailyBuyCapForMmr(nation.cities, effectiveNation.projectBits, effectiveNation.researchBits, ordinal, rules) : 0;
            const buyUsed = effectiveNation.unitsBoughtTodayByMilitaryUnitOrdinal[ordinal] ?? 0;
            const units = effectiveNation.unitsByMilitaryUnitOrdinal[ordinal] ?? 0;
            const buyPercent = percentOfCap(buyUsed, buyCap);
            const unitPercentValue = isCappedUnit(ordinal, unitCap) ? percentOfCap(units, unitCap) : null;
            return (
              <span key={ordinal} className="inline-flex overflow-hidden rounded-sm border border-border text-[11px]" title={MILITARY_UNIT_LABELS[ordinal]}>
                <span className="bg-muted/70 px-1 py-0">{UNIT_EMOJI_BY_ORDINAL[ordinal]}</span>
                <span className="border-l border-border px-1 py-0 text-muted-foreground" style={buyPercent == null ? undefined : unitPercentStyle(buyPercent)}>
                  {buyCap > 0 ? `${formatWholeNumber(buyUsed)}/${formatWholeNumber(buyCap)}` : formatWholeNumber(buyUsed)}
                </span>
                <span className="border-l border-border px-1 py-0 font-medium" style={unitPercentValue == null ? undefined : unitPercentStyle(unitPercentValue)}>
                  {unitPercentValue == null ? formatWholeNumber(units) : `${formatWholeNumber(units)}/${formatWholeNumber(unitCap)}`}
                </span>
              </span>
            );
          })}
        </div>

        <div className="text-muted-foreground">Wars</div>
        <div className="flex flex-wrap gap-1.5">
          {rowWarFacts.length > 0 ? rowWarFacts.map((fact) => {
            const pairedId = fact.declarerNationId === nation.nationId ? fact.targetNationId : fact.declarerNationId;
            const direction = fact.declarerNationId === nation.nationId ? "off" : "def";
            const tone = fact.source === "existing"
              ? "border-stone-300/60 bg-stone-500/5"
              : fact.source === "manual"
                ? "border-amber-300/70 bg-amber-500/10"
                : fact.source === "assignment"
                  ? "border-sky-300/70 bg-sky-500/10"
                  : "border-emerald-300/70 bg-emerald-500/10";
            return (
              <Badge key={`${fact.source}-${fact.key}-${fact.warId ?? fact.manualWarId ?? ""}`} variant="outline" className={cn("gap-1.5 rounded-sm px-1.5 py-0 text-[11px]", tone)}>
                {direction} {formatNationLabel(pairedId, lookupByNationId)}
                {fact.source === "existing" ? <span className="text-muted-foreground">#{fact.warId}</span> : null}
                {fact.source === "assignment" && canRemoveWarFacts ? (
                  <button
                    type="button"
                    data-declarer-nation-id={fact.declarerNationId}
                    data-target-nation-id={fact.targetNationId}
                    className="text-muted-foreground hover:text-foreground"
                    onClick={handleRemoveAssignmentClick}
                  >
                    x
                  </button>
                ) : null}
                {fact.source === "manual" && fact.manualWarId && canRemoveWarFacts ? (
                  <button type="button" data-manual-war-id={fact.manualWarId} className="text-muted-foreground hover:text-foreground" onClick={handleRemoveManualWarClick}>x</button>
                ) : null}
                {fact.source === "existing" && fact.warId && canRemoveWarFacts ? (
                  <button type="button" data-war-id={fact.warId} className="text-muted-foreground hover:text-foreground" onClick={handleRemoveExistingWarClick}>x</button>
                ) : null}
              </Badge>
            );
          }) : <span className="text-muted-foreground">None</span>}
        </div>
      </div>
    </div>
  );
}

export const NationTableSection = React.memo(function NationTableSection({
  title,
  rows,
  nationEditsById,
  effectiveNationById,
  lookupByNationId,
  fightingOpponentIdsByNationId,
  warFactsByNationId,
  warFacts,
  legalOpponentIdsByNationId,
  traceByNationId,
  selectedNationIds,
  onSelectedNationIdsChange,
  containerRef,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  canRemoveWarFacts,
  expandedRowIds,
  onExpandedRowIdsChange,
}: {
  title: string;
  rows: readonly BlitzNationRow[];
  nationEditsById: BlitzPlannerState["nationEditsById"];
  // Page-level effective state map. Computed once at the page level and
  // shared across both NationTableSection instances so we don't pay the
  // applyBlitzNationEdit cost three times per render.
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  warFacts: readonly DirectedWarFact[];
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  selectedNationIds: ReadonlySet<number>;
  onSelectedNationIdsChange: (ids: Set<TableRowId>) => void;
  // Ref consumed by `useBlitzRowHover` at the page level for delegated
  // pointer event handling. Hover styling is applied imperatively via DOM
  // class toggles, so this section never re-renders on hover.
  containerRef: React.RefObject<HTMLElement | null>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
  expandedRowIds: readonly TableRowId[];
  onExpandedRowIdsChange: (ids: TableRowId[]) => void;
}) {
  const rules = useBlitzRulesOrNull();
  const tableData = useMemo(() => rules ? createNationTableData({
    rows,
    nationEditsById,
    effectiveNationById,
    lookupByNationId,
    fightingOpponentIdsByNationId,
    warFacts,
    legalOpponentIdsByNationId,
    traceByNationId,
    rules,
  }) : [], [effectiveNationById, fightingOpponentIdsByNationId, legalOpponentIdsByNationId, lookupByNationId, nationEditsById, rows, rules, traceByNationId, warFacts]);
  const rowByNationId = useMemo(() => new Map(rows.map((row) => [row.nationId, row])), [rows]);
  const rowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds: selectedNationIds,
    onSelectedIdsChange: onSelectedNationIdsChange,
    selectedRowClassName: "bg-transparent",
    showRowNumber: false,
  }), [onSelectedNationIdsChange, selectedNationIds]);
  const getRowId = useCallback((row: JSONValue[]) => Number(row[9]), []);
  const resolveRowClassName = useCallback(() => "!bg-transparent hover:!bg-transparent", []);
  // Hover styling is applied imperatively by useBlitzRowHover via class
  // toggles on the `data-blitz-row-nation-id` attribute. The static
  // selection / edit decoration is the only React-driven row chrome.
  const resolveRowContainerClassName = useCallback((row: JSONValue[]) => {
    const nationId = Number(row[9]);
    return cn(
      "border-l-4 border-l-transparent",
      selectedNationIds.has(nationId) ? "outline outline-1 outline-orange-400/70 outline-offset-[-1px]" : undefined,
      hasNationEdit(nationEditsById, nationId) ? "shadow-[inset_0_0_0_1px_rgba(251,191,36,0.55)]" : undefined,
    );
  }, [nationEditsById, selectedNationIds]);
  const resolveRowContainerStyle = useCallback((row: JSONValue[]) => buildMilitarizationProgressStyle(row), []);
  const resolveRowContainerProps = useCallback((row: JSONValue[]) => {
    const nationId = Number(row[9]);
    return {
      "data-blitz-row-nation-id": String(nationId),
      title: String(row[16] ?? "") || undefined,
    };
  }, []);
  const renderNationRowDetails = useCallback(({ row }: { row: { id: TableRowId } }) => {
    const nationId = Number(row.id);
    const nation = rowByNationId.get(nationId);
    if (!nation) {
      return <div className="text-sm text-muted-foreground">Nation details are unavailable.</div>;
    }

    return (
      <NationReadOnlyDetails
        nation={nation}
        effectiveNation={effectiveNationById.get(nationId) ?? (rules ? applyBlitzNationEdit(nation, nationEditsById[nationId], rules) : passthroughEffectiveNation(nation))}
        edit={nationEditsById[nationId]}
        warFactsByNationId={warFactsByNationId}
        lookupByNationId={lookupByNationId}
        onRemoveManualWar={onRemoveManualWar}
        onRemoveExistingWar={onRemoveExistingWar}
        onRemoveAssignment={onRemoveAssignment}
        canRemoveWarFacts={canRemoveWarFacts}
      />
    );
  }, [canRemoveWarFacts, effectiveNationById, lookupByNationId, nationEditsById, onRemoveAssignment, onRemoveExistingWar, onRemoveManualWar, rowByNationId, rules, warFactsByNationId]);

  return (
    <section ref={containerRef as React.RefObject<HTMLElement>} className="min-w-0 space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <div className="border border-dashed border-border/70 px-3 py-4 text-sm text-muted-foreground">No rows.</div>
      ) : (
        <InMemoryDataTable
          columnsInfo={NATION_COLUMNS}
          data={tableData}
          getRowId={getRowId}
          rowSelection={rowSelection}
          shortTableRowThreshold={BLITZ_FULL_TABLE_ROW_THRESHOLD}
          showExports
          expandedRowIds={expandedRowIds}
          onExpandedRowIdsChange={onExpandedRowIdsChange}
          rowClassName={resolveRowClassName}
          rowContainerClassName={resolveRowContainerClassName}
          rowContainerStyle={resolveRowContainerStyle}
          rowContainerProps={resolveRowContainerProps}
          renderRowDetails={renderNationRowDetails}
        />
      )}
    </section>
  );
});
