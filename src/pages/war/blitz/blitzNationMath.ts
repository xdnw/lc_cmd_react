import { normalizeMapEntries, normalizeSetValues, parseSetString } from "@/components/cmd/collectionInputNormalization";
import type { BlitzMilitaryRules } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { clamp, parseNonNegativeInt } from "@/lib/utils";
import { CM, getTypeBreakdown } from "@/utils/Command";
import { parseMapStringDetailed } from "@/utils/MapParser";
import { blitzUnitByName } from "./blitzMilitaryUnits";

// ---------------------------------------------------------------------------
// Frontend math for the blitz planner. Game-mechanics constants (war range,
// unit caps, daily-buy formulas, MMR ordinal layout, propaganda multiplier,
// project bit ordinals) come from the backend-shipped `BlitzMilitaryRules`
// record on `BlitzPlanResponse`. Project / Research / MilitaryUnit enum names
// come from `COMMANDS.options` (also generated). Nothing here is a
// frontend-owned source of truth for game rules.
// ---------------------------------------------------------------------------

const PROJECT_BREAKDOWN = getTypeBreakdown(CM, "Project");
const RESEARCH_BREAKDOWN = getTypeBreakdown(CM, "Research");
const INTEGER_BREAKDOWN = getTypeBreakdown(CM, "Integer");

const PROJECT_OPTIONS = COMMANDS.options.Project?.options ?? [];
const RESEARCH_OPTIONS = COMMANDS.options.Research?.options ?? [];
const MILITARY_UNIT_OPTIONS = COMMANDS.options.MilitaryUnit?.options ?? [];

const PROJECT_INDEX_BY_NAME = new Map(PROJECT_OPTIONS.map((option, index) => [option, index]));
const RESEARCH_INDEX_BY_NAME = new Map(RESEARCH_OPTIONS.map((option, index) => [option, index]));

const MISSILE_UNIT_ORDINAL = blitzUnitByName("MISSILE")?.ordinal ?? -1;
const NUKE_UNIT_ORDINAL = blitzUnitByName("NUKE")?.ordinal ?? -1;

export type BlitzNationRowMathView = {
  nationId: number;
  cities: number;
  unitsByMilitaryUnitOrdinal: readonly number[];
  unitCapsByMilitaryUnitOrdinal: readonly number[];
  unitsBoughtTodayByMilitaryUnitOrdinal: readonly number[];
  avgInfraCents: number;
  beigeTurns: number;
  vmTurns: number;
  policyOrdinal: number;
  projectBits: number;
  researchBits: number;
  activeOrdinal: number;
};

// PnW score formula. Backend mirror: PW.computeNonInfraScoreBase /
// PW.scoreBreakdown. The frontend recomputes from base inputs so edits to
// projects, research, military, or infra immediately update war range and
// any score-driven sort, without a backend round trip. Coefficients
// (per-research, per-project, per-unit, cap-50 flag) ride on
// BlitzMilitaryRules; nothing here is hardcoded P&W rule data.
export function computeBlitzNationScore(
  cities: number,
  projectBits: number,
  researchBits: number,
  avgInfraCents: number,
  unitsByMilitaryUnitOrdinal: readonly number[],
  rules: BlitzMilitaryRules,
): number {
  let total = 10;
  // Research contribution: Σ score * level.
  if (researchBits > 0) {
    const slotBits = (1 << rules.bitsPerResearchSlot) - 1;
    rules.researchScoreByOrdinal.forEach((perLevel, ordinal) => {
      if (!perLevel) return;
      const level = (researchBits >>> (ordinal * rules.bitsPerResearchSlot)) & slotBits;
      if (level > 0) {
        total += perLevel * level;
      }
    });
  }
  // Project contribution: count set bits, multiply by per-project score.
  let projectCount = 0;
  let bits = projectBits;
  while (bits > 0) {
    projectCount += bits & 1;
    bits = Math.floor(bits / 2);
  }
  total += projectCount * rules.projectScore;
  total += Math.max(0, cities - 1) * 100;
  total += (avgInfraCents / 100) * cities / 40;
  // Military contribution.
  unitsByMilitaryUnitOrdinal.forEach((amt, ordinal) => {
    const perUnit = rules.unitScoreByOrdinal[ordinal];
    if (!perUnit || amt <= 0) return;
    const counted = rules.unitScoreCappedAt50ByOrdinal[ordinal] ? Math.min(50, amt) : amt;
    total += perUnit * counted;
  });
  return total;
}

export type BlitzNationEditMathView = {
  forceActive: "AUTO" | "TRUE" | "FALSE";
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

export type BlitzEffectiveNationMathView = {
  unitsByMilitaryUnitOrdinal: number[];
  unitCapsByMilitaryUnitOrdinal: number[];
  unitsBoughtTodayByMilitaryUnitOrdinal: number[];
  avgInfraCents: number;
  beigeTurns: number;
  vmTurns: number;
  policyOrdinal: number;
  projectBits: number;
  researchBits: number;
  activeOrdinal: number;
  /** Recomputed P&W score using effective inputs (see computeBlitzNationScore). */
  effectiveScore: number;
};

function bitValue(bitIndex: number): number {
  return bitIndex < 0 || bitIndex > 52 ? 0 : (2 ** bitIndex);
}

function hasBit(bits: number, bitIndex: number | undefined): boolean {
  if (!Number.isFinite(bits) || bitIndex == null) {
    return false;
  }

  const divisor = bitValue(bitIndex);
  if (!divisor) {
    return false;
  }

  return Math.floor(bits / divisor) % 2 === 1;
}

function readResearchBits(bits: number, researchIndex: number | undefined, bitsPerSlot: number): number {
  if (!Number.isFinite(bits) || researchIndex == null) {
    return 0;
  }

  const divisor = bitValue(researchIndex * bitsPerSlot);
  if (!divisor) {
    return 0;
  }

  return Math.floor(bits / divisor) % (1 << bitsPerSlot);
}

function mergeOrdinalOverrides(base: readonly number[], overrides?: Partial<Record<number, string>>): number[] {
  const next = [...base];
  Object.entries(overrides ?? {}).forEach(([key, rawValue]) => {
    const ordinal = Number(key);
    const parsed = parseNonNegativeInt(rawValue);
    if (!Number.isFinite(ordinal) || ordinal < 0 || ordinal >= next.length || parsed == null) {
      return;
    }

    next[ordinal] = parsed;
  });
  return next;
}

function normalizeMmrParts(value: string, slotCount: number, perSlotMax: readonly number[]): number[] | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  let parts: number[] | null = null;
  if (new RegExp(`^\\d{${slotCount}}$`).test(trimmed)) {
    parts = trimmed.split("").map((part) => Number(part));
  } else {
    const split = trimmed.split("/").map((part) => Number(part.trim()));
    if (split.length === slotCount && split.every((part) => Number.isFinite(part))) {
      parts = split;
    }
  }

  if (!parts) {
    return null;
  }

  return parts.map((part, index) => clamp(part, 0, perSlotMax[index] ?? 0));
}

function formatOptionLabel(option: string): string {
  return option
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function unitCapacityResearchBonus(unitOrdinal: number, researchBits: number, rules: BlitzMilitaryRules): number {
  const researchOrdinal = rules.capacityResearchOrdinalByUnitOrdinal[unitOrdinal];
  if (researchOrdinal == null || researchOrdinal < 0) {
    return 0;
  }

  const bonus = rules.capacityResearchBonusByUnitOrdinal[unitOrdinal] ?? 0;
  return bonus * readResearchBits(researchBits, researchOrdinal, rules.bitsPerResearchSlot);
}

function dailyBuyResearchBonus(unitOrdinal: number, researchBits: number, rules: BlitzMilitaryRules): number {
  const researchOrdinal = rules.dailyBuyResearchOrdinalByUnitOrdinal[unitOrdinal];
  if (researchOrdinal == null || researchOrdinal < 0) {
    return 0;
  }

  const bonus = rules.dailyBuyResearchBonusByUnitOrdinal[unitOrdinal] ?? 0;
  return bonus * readResearchBits(researchBits, researchOrdinal, rules.bitsPerResearchSlot);
}

export function parseProjectBitsInput(value: string): number {
  const normalizedProjects = normalizeSetValues(parseSetString(value), PROJECT_BREAKDOWN).values;
  return normalizedProjects.reduce((bits, projectName) => bits + bitValue(PROJECT_INDEX_BY_NAME.get(projectName) ?? -1), 0);
}

export function parseResearchBitsInput(value: string, rules: BlitzMilitaryRules): number {
  const parsed = parseMapStringDetailed(value, RESEARCH_BREAKDOWN, INTEGER_BREAKDOWN);
  const normalizedEntries = normalizeMapEntries(parsed.entries ?? [], RESEARCH_BREAKDOWN, INTEGER_BREAKDOWN).entries;

  return normalizedEntries.reduce((bits, entry) => {
    const researchName = Object.keys(entry)[0] ?? "";
    const level = clamp(Number(entry[researchName] ?? 0), 0, rules.researchMaxLevel);
    const researchIndex = RESEARCH_INDEX_BY_NAME.get(researchName);
    if (researchIndex == null || !Number.isFinite(level) || level <= 0) {
      return bits;
    }

    return bits + (Math.trunc(level) * bitValue(researchIndex * rules.bitsPerResearchSlot));
  }, 0);
}

export function decodeProjectBits(bits: number): string[] {
  return PROJECT_OPTIONS.filter((_, index) => hasBit(bits, index));
}

export function decodeResearchBits(bits: number, rules: BlitzMilitaryRules): Array<{ name: string; level: number }> {
  return RESEARCH_OPTIONS.flatMap((researchName, index) => {
    const level = readResearchBits(bits, index, rules.bitsPerResearchSlot);
    return level > 0 ? [{ name: researchName, level }] : [];
  });
}

export function formatProjectBits(bits: number): string[] {
  return decodeProjectBits(bits).map(formatOptionLabel);
}

export function formatResearchBits(bits: number, rules: BlitzMilitaryRules): string[] {
  return decodeResearchBits(bits, rules).map(({ name, level }) => `${formatOptionLabel(name)} ${level}`);
}

export function diffBits(baseBits: number, targetBits: number, rules: BlitzMilitaryRules): { setBits: number; clearBits: number } {
  let setBits = 0;
  let clearBits = 0;
  const maxBitCount = Math.max(PROJECT_OPTIONS.length, RESEARCH_OPTIONS.length * rules.bitsPerResearchSlot);
  for (let bitIndex = 0; bitIndex < maxBitCount; bitIndex += 1) {
    const wasSet = hasBit(baseBits, bitIndex);
    const isSet = hasBit(targetBits, bitIndex);
    if (isSet && !wasSet) {
      setBits += bitValue(bitIndex);
    } else if (!isSet && wasSet) {
      clearBits += bitValue(bitIndex);
    }
  }
  return { setBits, clearBits };
}

export function mergeBitOverride(baseBits: number, setBits: number, clearBits: number, rules: BlitzMilitaryRules): number {
  const maxBitCount = Math.max(PROJECT_OPTIONS.length, RESEARCH_OPTIONS.length * rules.bitsPerResearchSlot);
  let merged = 0;

  for (let bitIndex = 0; bitIndex < maxBitCount; bitIndex += 1) {
    const nextValue = (hasBit(baseBits, bitIndex) || hasBit(setBits, bitIndex)) && !hasBit(clearBits, bitIndex);
    if (nextValue) {
      merged += bitValue(bitIndex);
    }
  }

  return merged;
}

function isMmrUnit(unitOrdinal: number, rules: BlitzMilitaryRules): boolean {
  return rules.mmrUnitOrdinals.includes(unitOrdinal);
}

export function unitCapForMmr(
  cities: number,
  projectBits: number,
  researchBits: number,
  unitOrdinal: number,
  rules: BlitzMilitaryRules,
  fallback = 0,
): number {
  if (isMmrUnit(unitOrdinal, rules)) {
    const maxMmr = rules.mmrMaxByUnitOrdinal[unitOrdinal] ?? 0;
    const capPerBuilding = rules.capacityPerBuildingByUnitOrdinal[unitOrdinal] ?? 0;
    return (maxMmr * capPerBuilding * cities) + unitCapacityResearchBonus(unitOrdinal, researchBits, rules);
  }
  return fallback;
}

export function dailyBuyCapForMmr(
  cities: number,
  projectBits: number,
  researchBits: number,
  unitOrdinal: number,
  rules: BlitzMilitaryRules,
): number {
  if (isMmrUnit(unitOrdinal, rules)) {
    const maxMmr = rules.mmrMaxByUnitOrdinal[unitOrdinal] ?? 0;
    const buyPerBuilding = rules.dailyBuyPerBuildingByUnitOrdinal[unitOrdinal] ?? 0;
    let cap = maxMmr * buyPerBuilding * cities;
    if (rules.propagandaAffectsDailyBuyByUnitOrdinal[unitOrdinal] && hasBit(projectBits, rules.propagandaProjectOrdinal)) {
      cap = Math.round(cap * rules.propagandaDailyBuyMultiplier);
    }
    cap += dailyBuyResearchBonus(unitOrdinal, researchBits, rules);
    return cap;
  }
  if (unitOrdinal === MISSILE_UNIT_ORDINAL) {
    if (hasBit(projectBits, rules.spaceProgramProjectOrdinal)) {
      return rules.spaceProgramDailyBuy;
    }
    return hasBit(projectBits, rules.missileLaunchPadProjectOrdinal) ? rules.missileLaunchPadDailyBuy : 0;
  }
  if (unitOrdinal === NUKE_UNIT_ORDINAL) {
    return (hasBit(projectBits, rules.nuclearResearchProjectOrdinal) ? rules.nuclearResearchDailyBuy : 0)
      + (hasBit(projectBits, rules.nuclearLaunchProjectOrdinal) ? rules.nuclearLaunchDailyBuy : 0);
  }
  return 0;
}

export function deriveUnitsBoughtTodayFromRemainingBuys(options: {
  cities: number;
  projectBits: number;
  researchBits: number;
  remainingBuysByMilitaryUnitOrdinal: readonly number[];
  rules: BlitzMilitaryRules;
}): number[] {
  const totalUnits = MILITARY_UNIT_OPTIONS.length || options.remainingBuysByMilitaryUnitOrdinal.length;
  const next = Array.from({ length: totalUnits }, () => 0);
  options.remainingBuysByMilitaryUnitOrdinal.forEach((remaining, unitOrdinal) => {
    const cap = dailyBuyCapForMmr(options.cities, options.projectBits, options.researchBits, unitOrdinal, options.rules);
    if (cap <= 0) return;
    next[unitOrdinal] = Math.max(0, cap - remaining);
  });
  return next;
}

export function mmrOverridesForNation(options: {
  bucket: "unitCounts" | "unitsBoughtToday";
  cities: number;
  projectBits: number;
  researchBits: number;
  mmrValue: string;
  currentOverrides?: Partial<Record<number, string>>;
  rules: BlitzMilitaryRules;
}): Partial<Record<number, string>> {
  const next = { ...(options.currentOverrides ?? {}) };
  const slots = options.rules.mmrUnitOrdinals;
  const perSlotMax = slots.map((ordinal) => options.rules.mmrMaxByUnitOrdinal[ordinal] ?? 0);
  const mmrParts = normalizeMmrParts(options.mmrValue, slots.length, perSlotMax);

  slots.forEach((unitOrdinal, index) => {
    if (!mmrParts) {
      delete next[unitOrdinal];
      return;
    }

    const cap = options.bucket === "unitCounts"
      ? unitCapForMmr(options.cities, options.projectBits, options.researchBits, unitOrdinal, options.rules)
      : dailyBuyCapForMmr(options.cities, options.projectBits, options.researchBits, unitOrdinal, options.rules);
    const maxMmr = perSlotMax[index] || 1;
    next[unitOrdinal] = String(Math.round(cap * (mmrParts[index] / maxMmr)));
  });

  return next;
}

export function applyBlitzNationEdit(
  nation: BlitzNationRowMathView,
  edit: BlitzNationEditMathView | undefined,
  rules: BlitzMilitaryRules,
): BlitzEffectiveNationMathView {
  const projectBits = edit
    ? mergeBitOverride(nation.projectBits, edit.projectBitsSet, edit.projectBitsClear, rules)
    : nation.projectBits;
  const researchBits = edit
    ? mergeBitOverride(nation.researchBits, edit.researchBitsSet, edit.researchBitsClear, rules)
    : nation.researchBits;
  const unitCapsByMilitaryUnitOrdinal = [...nation.unitCapsByMilitaryUnitOrdinal];

  rules.mmrUnitOrdinals.forEach((unitOrdinal) => {
    unitCapsByMilitaryUnitOrdinal[unitOrdinal] = unitCapForMmr(
      nation.cities,
      projectBits,
      researchBits,
      unitOrdinal,
      rules,
      unitCapsByMilitaryUnitOrdinal[unitOrdinal] ?? 0,
    );
  });

  const unitsByMilitaryUnitOrdinal = mergeOrdinalOverrides(nation.unitsByMilitaryUnitOrdinal, edit?.unitCounts);
  const avgInfraCents = parseNonNegativeInt(edit?.avgInfraCents) ?? nation.avgInfraCents;

  return {
    unitsByMilitaryUnitOrdinal,
    unitCapsByMilitaryUnitOrdinal,
    unitsBoughtTodayByMilitaryUnitOrdinal: mergeOrdinalOverrides(nation.unitsBoughtTodayByMilitaryUnitOrdinal, edit?.unitsBoughtToday),
    avgInfraCents,
    beigeTurns: edit?.clearBeige ? 0 : nation.beigeTurns,
    vmTurns: edit?.clearVacationMode ? 0 : nation.vmTurns,
    policyOrdinal: parseNonNegativeInt(edit?.policyOrdinal) ?? nation.policyOrdinal,
    projectBits,
    researchBits,
    activeOrdinal: edit?.forceActive === "TRUE"
      ? 0
      : edit?.forceActive === "FALSE"
        ? 1
        : nation.activeOrdinal,
    effectiveScore: computeBlitzNationScore(nation.cities, projectBits, researchBits, avgInfraCents, unitsByMilitaryUnitOrdinal, rules),
  };
}

export function formatBlitzOptionLabel(option: string): string {
  return formatOptionLabel(option);
}
