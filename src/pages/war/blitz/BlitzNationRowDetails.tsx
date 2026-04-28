import React, { useCallback, useMemo } from "react";

import Badge from "@/components/ui/badge";
import { COMMANDS } from "@/lib/commands";
import {
  acronymFromIdentifier,
  cn,
  formatActivityBp,
  formatDecimal,
  formatInactiveMinutes,
  formatWholeNumber,
  percentOfCap,
  titleCaseFromIdentifier,
} from "@/lib/utils";

import {
  MILITARY_UNIT_LABELS,
  WAR_POLICY_LABELS,
  labelFromOrdinal,
  type BlitzNationRow,
} from "./blitzApi";
import {
  dailyBuyCapForMmr,
  decodeProjectBits,
  formatResearchBits,
  type BlitzEffectiveNationMathView,
  type BlitzNationEditMathView,
} from "./blitzNationMath";
import {
  formatNationLabel,
  type BlitzNationLabel,
  type DirectedWarFact,
} from "./blitzLegality";
import { useBlitzRulesOrNull } from "./BlitzRulesContext";
import { unitPercentStyle } from "./blitzNationStyles";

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

function isCappedUnit(ordinal: number, cap: number): boolean {
  return !UNCAPPED_UNIT_ORDINALS.has(ordinal) && Number.isFinite(cap) && cap > 0 && cap < 1_000_000_000;
}

function formatActivityPercent(value: number): string {
  const formatted = formatActivityBp(value);
  return formatted ? `Activity ${formatted}%` : "Activity unknown";
}

function formatUtcHour(value: number | string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return `${String(value).trim()} UTC`;
  }

  return `+${Math.trunc(parsed)} UTC`;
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
  const base = nation.resetHourUtcFallback ? "unknown" : formatUtcHour(nation.resetHourUtc);
  return edited ? `${formatUtcHour(edited)} (base ${base})` : base;
}

export function NationReadOnlyDetails({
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
        <Badge variant="outline" className="rounded-sm border-sky-300/60 bg-sky-500/5 px-1.5 py-0 text-[11px]" title="Activity chance">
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
        <Badge variant="outline" className="rounded-sm border-orange-300/60 bg-orange-500/5 px-1.5 py-0 text-[11px]" title="Reset hour (UTC)">
          {formatResetLabel(nation, edit)}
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
