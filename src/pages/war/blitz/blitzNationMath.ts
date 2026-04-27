import { normalizeMapEntries, normalizeSetValues, parseSetString } from "@/components/cmd/collectionInputNormalization";
import { COMMANDS } from "@/lib/commands";
import { clamp, parseNonNegativeInt } from "@/lib/utils";
import { CM, getTypeBreakdown } from "@/utils/Command";
import { parseMapStringDetailed } from "@/utils/MapParser";

// ---------------------------------------------------------------------------
// War-mechanics constants shared across the blitz planner pages.
// Centralized here so both blitzApi (slot normalization) and the page UI
// (validation, expander, label rendering) read from one source.
// ---------------------------------------------------------------------------

export const WAR_RANGE_MIN = 0.75;
export const WAR_RANGE_MAX = 2.5;
export const DEFENSIVE_SLOT_CAP = 3;

/** Project name set for the militarization-relevant project chips. */
export const MILITARY_PROJECT_NAMES: ReadonlySet<string> = new Set([
  "PROPAGANDA_BUREAU",
  "MISSILE_LAUNCH_PAD",
  "IRON_DOME",
  "VITAL_DEFENSE_SYSTEM",
  "SPACE_PROGRAM",
  "NUCLEAR_RESEARCH_FACILITY",
  "NUCLEAR_LAUNCH_FACILITY",
]);

const PROJECT_BREAKDOWN = getTypeBreakdown(CM, "Project");
const RESEARCH_BREAKDOWN = getTypeBreakdown(CM, "Research");
const INTEGER_BREAKDOWN = getTypeBreakdown(CM, "Integer");

const PROJECT_OPTIONS = COMMANDS.options.Project?.options ?? [];
const RESEARCH_OPTIONS = COMMANDS.options.Research?.options ?? [];

const PROJECT_INDEX_BY_NAME = new Map(PROJECT_OPTIONS.map((option, index) => [option, index]));
const RESEARCH_INDEX_BY_NAME = new Map(RESEARCH_OPTIONS.map((option, index) => [option, index]));

const SOLDIER_UNIT_ORDINAL = 0;
const TANK_UNIT_ORDINAL = 1;
const AIRCRAFT_UNIT_ORDINAL = 2;
const SHIP_UNIT_ORDINAL = 3;
const MISSILE_UNIT_ORDINAL = 5;
const NUKE_UNIT_ORDINAL = 6;
const SPY_UNIT_ORDINAL = 7;
const TOTAL_UNIT_ORDINAL_COUNT = 9;

export const MMR_UNIT_ORDINALS = [SOLDIER_UNIT_ORDINAL, TANK_UNIT_ORDINAL, AIRCRAFT_UNIT_ORDINAL, SHIP_UNIT_ORDINAL] as const;

const UNIT_MMR_MAX_BY_ORDINAL: Record<number, number> = {
  [SOLDIER_UNIT_ORDINAL]: 5,
  [TANK_UNIT_ORDINAL]: 5,
  [AIRCRAFT_UNIT_ORDINAL]: 5,
  [SHIP_UNIT_ORDINAL]: 3,
};

const UNIT_CAPACITY_PER_BUILDING_BY_ORDINAL: Record<number, number> = {
  [SOLDIER_UNIT_ORDINAL]: 3000,
  [TANK_UNIT_ORDINAL]: 250,
  [AIRCRAFT_UNIT_ORDINAL]: 15,
  [SHIP_UNIT_ORDINAL]: 5,
};

const DAILY_BUY_PER_BUILDING_BY_ORDINAL: Record<number, number> = {
  [SOLDIER_UNIT_ORDINAL]: 1000,
  [TANK_UNIT_ORDINAL]: 50,
  [AIRCRAFT_UNIT_ORDINAL]: 3,
  [SHIP_UNIT_ORDINAL]: 1,
};

const CAPACITY_RESEARCH_BY_UNIT_ORDINAL: Record<number, { name: string; amount: number } | undefined> = {
  [SOLDIER_UNIT_ORDINAL]: { name: "GROUND_CAPACITY", amount: 3000 },
  [TANK_UNIT_ORDINAL]: { name: "GROUND_CAPACITY", amount: 250 },
  [AIRCRAFT_UNIT_ORDINAL]: { name: "AIR_CAPACITY", amount: 15 },
  [SHIP_UNIT_ORDINAL]: { name: "NAVAL_CAPACITY", amount: 5 },
};

const DAILY_BUY_RESEARCH_BY_UNIT_ORDINAL: Record<number, { name: string; amount: number } | undefined> = {
  [SOLDIER_UNIT_ORDINAL]: { name: "GROUND_EFFICIENCY", amount: 2000 },
  [TANK_UNIT_ORDINAL]: { name: "GROUND_EFFICIENCY", amount: 100 },
  [AIRCRAFT_UNIT_ORDINAL]: { name: "AIR_EFFICIENCY", amount: 6 },
  [SHIP_UNIT_ORDINAL]: { name: "NAVAL_EFFICIENCY", amount: 2 },
};

const PROPAGANDA_BUREAU = "PROPAGANDA_BUREAU";
const MISSILE_LAUNCH_PAD = "MISSILE_LAUNCH_PAD";
const SPACE_PROGRAM = "SPACE_PROGRAM";
const NUCLEAR_RESEARCH_FACILITY = "NUCLEAR_RESEARCH_FACILITY";
const NUCLEAR_LAUNCH_FACILITY = "NUCLEAR_LAUNCH_FACILITY";
const INTELLIGENCE_AGENCY = "INTELLIGENCE_AGENCY";
const SPY_SATELLITE = "SPY_SATELLITE";
const RESEARCH_MAX_LEVEL = 20;

export type BlitzNationRowMathView = {
  nationId: number;
  cities: number;
  unitsByMilitaryUnitOrdinal: readonly number[];
  unitCapsByMilitaryUnitOrdinal: readonly number[];
  unitsBoughtTodayByMilitaryUnitOrdinal: readonly number[];
  avgInfraCents: number;
  policyOrdinal: number;
  projectBits: number;
  researchBits: number;
  activeOrdinal: number;
};

export type BlitzNationEditMathView = {
  forceActive: "AUTO" | "TRUE" | "FALSE";
  policyOrdinal: string;
  avgInfraCents: string;
  resetHour: string;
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
  policyOrdinal: number;
  projectBits: number;
  researchBits: number;
  activeOrdinal: number;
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

function readResearchBits(bits: number, researchIndex: number | undefined): number {
  if (!Number.isFinite(bits) || researchIndex == null) {
    return 0;
  }

  const divisor = bitValue(researchIndex * 5);
  if (!divisor) {
    return 0;
  }

  return Math.floor(bits / divisor) % 32;
}

function toNonNegativeInt(value: string | number | null | undefined): number | null {
  return parseNonNegativeInt(value);
}

function mergeOrdinalOverrides(base: readonly number[], overrides?: Partial<Record<number, string>>): number[] {
  const next = [...base];
  Object.entries(overrides ?? {}).forEach(([key, rawValue]) => {
    const ordinal = Number(key);
    const parsed = toNonNegativeInt(rawValue);
    if (!Number.isFinite(ordinal) || ordinal < 0 || ordinal >= next.length || parsed == null) {
      return;
    }

    next[ordinal] = parsed;
  });
  return next;
}

function normalizeMmrParts(value: string): [number, number, number, number] | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d{4}$/.test(trimmed)) {
    return trimmed.split("").map((part) => Number(part)) as [number, number, number, number];
  }

  const parts = trimmed.split("/").map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }

  const normalized = parts.map((part, index) => clamp(part, 0, index === 3 ? 3 : 5)) as [number, number, number, number];
  return normalized;
}

function formatOptionLabel(option: string): string {
  return option
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function researchLevel(bits: number, researchName: string): number {
  return readResearchBits(bits, RESEARCH_INDEX_BY_NAME.get(researchName));
}

function unitCapacityResearchBonus(unitOrdinal: number, researchBits: number): number {
  const research = CAPACITY_RESEARCH_BY_UNIT_ORDINAL[unitOrdinal];
  if (!research) {
    return 0;
  }

  return research.amount * researchLevel(researchBits, research.name);
}

function dailyBuyResearchBonus(unitOrdinal: number, researchBits: number): number {
  const research = DAILY_BUY_RESEARCH_BY_UNIT_ORDINAL[unitOrdinal];
  if (!research) {
    return 0;
  }

  return research.amount * researchLevel(researchBits, research.name);
}

export function parseProjectBitsInput(value: string): number {
  const normalizedProjects = normalizeSetValues(parseSetString(value), PROJECT_BREAKDOWN).values;
  return normalizedProjects.reduce((bits, projectName) => bits + bitValue(PROJECT_INDEX_BY_NAME.get(projectName) ?? -1), 0);
}

export function parseResearchBitsInput(value: string): number {
  const parsed = parseMapStringDetailed(value, RESEARCH_BREAKDOWN, INTEGER_BREAKDOWN);
  const normalizedEntries = normalizeMapEntries(parsed.entries ?? [], RESEARCH_BREAKDOWN, INTEGER_BREAKDOWN).entries;

  return normalizedEntries.reduce((bits, entry) => {
    const researchName = Object.keys(entry)[0] ?? "";
    const level = clamp(Number(entry[researchName] ?? 0), 0, RESEARCH_MAX_LEVEL);
    const researchIndex = RESEARCH_INDEX_BY_NAME.get(researchName);
    if (researchIndex == null || !Number.isFinite(level) || level <= 0) {
      return bits;
    }

    return bits + (Math.trunc(level) * bitValue(researchIndex * 5));
  }, 0);
}

export function decodeProjectBits(bits: number): string[] {
  return PROJECT_OPTIONS.filter((projectName, index) => hasBit(bits, index));
}

export function decodeResearchBits(bits: number): Array<{ name: string; level: number }> {
  return RESEARCH_OPTIONS.flatMap((researchName, index) => {
    const level = readResearchBits(bits, index);
    return level > 0 ? [{ name: researchName, level }] : [];
  });
}

export function formatProjectBits(bits: number): string[] {
  return decodeProjectBits(bits).map(formatOptionLabel);
}

export function formatResearchBits(bits: number): string[] {
  return decodeResearchBits(bits).map(({ name, level }) => `${formatOptionLabel(name)} ${level}`);
}

export function diffBits(baseBits: number, targetBits: number): { setBits: number; clearBits: number } {
  let setBits = 0;
  let clearBits = 0;
  const maxBitCount = Math.max(PROJECT_OPTIONS.length, RESEARCH_OPTIONS.length * 5);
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

export function mergeBitOverride(baseBits: number, setBits: number, clearBits: number): number {
  const maxBitCount = Math.max(PROJECT_OPTIONS.length, RESEARCH_OPTIONS.length * 5);
  let merged = 0;

  for (let bitIndex = 0; bitIndex < maxBitCount; bitIndex += 1) {
    const nextValue = (hasBit(baseBits, bitIndex) || hasBit(setBits, bitIndex)) && !hasBit(clearBits, bitIndex);
    if (nextValue) {
      merged += bitValue(bitIndex);
    }
  }

  return merged;
}

export function unitCapForMmr(cities: number, projectBits: number, researchBits: number, unitOrdinal: number, fallback = 0): number {
  switch (unitOrdinal) {
    case SOLDIER_UNIT_ORDINAL:
    case TANK_UNIT_ORDINAL:
    case AIRCRAFT_UNIT_ORDINAL:
    case SHIP_UNIT_ORDINAL: {
      const maxMmr = UNIT_MMR_MAX_BY_ORDINAL[unitOrdinal] ?? 0;
      const unitCapPerBuilding = UNIT_CAPACITY_PER_BUILDING_BY_ORDINAL[unitOrdinal] ?? 0;
      return (maxMmr * unitCapPerBuilding * cities) + unitCapacityResearchBonus(unitOrdinal, researchBits);
    }
    case SPY_UNIT_ORDINAL:
      return hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(INTELLIGENCE_AGENCY)) ? 60 : 50;
    default:
      return fallback;
  }
}

export function dailyBuyCapForMmr(cities: number, projectBits: number, researchBits: number, unitOrdinal: number): number {
  switch (unitOrdinal) {
    case SOLDIER_UNIT_ORDINAL:
    case TANK_UNIT_ORDINAL:
    case AIRCRAFT_UNIT_ORDINAL:
    case SHIP_UNIT_ORDINAL: {
      const maxMmr = UNIT_MMR_MAX_BY_ORDINAL[unitOrdinal] ?? 0;
      const dailyBuyPerBuilding = DAILY_BUY_PER_BUILDING_BY_ORDINAL[unitOrdinal] ?? 0;
      let cap = maxMmr * dailyBuyPerBuilding * cities;
      if (hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(PROPAGANDA_BUREAU))) {
        cap = Math.round(cap * 1.1);
      }
      cap += dailyBuyResearchBonus(unitOrdinal, researchBits);
      return cap;
    }
    case MISSILE_UNIT_ORDINAL:
      if (hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(SPACE_PROGRAM))) {
        return 3;
      }
      return hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(MISSILE_LAUNCH_PAD)) ? 2 : 0;
    case NUKE_UNIT_ORDINAL:
      return (hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(NUCLEAR_RESEARCH_FACILITY)) ? 1 : 0)
        + (hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(NUCLEAR_LAUNCH_FACILITY)) ? 1 : 0);
    case SPY_UNIT_ORDINAL:
      return 2
        + (hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(INTELLIGENCE_AGENCY)) ? 1 : 0)
        + (hasBit(projectBits, PROJECT_INDEX_BY_NAME.get(SPY_SATELLITE)) ? 1 : 0);
    default:
      return 0;
  }
}

export function deriveUnitsBoughtTodayFromRemainingBuys(options: {
  cities: number;
  projectBits: number;
  researchBits: number;
  remainingBuysByMilitaryUnitOrdinal: readonly number[];
}): number[] {
  const next = Array.from({ length: TOTAL_UNIT_ORDINAL_COUNT }, () => 0);
  const relevantOrdinals = [SOLDIER_UNIT_ORDINAL, TANK_UNIT_ORDINAL, AIRCRAFT_UNIT_ORDINAL, SHIP_UNIT_ORDINAL, SPY_UNIT_ORDINAL, MISSILE_UNIT_ORDINAL, NUKE_UNIT_ORDINAL];
  relevantOrdinals.forEach((unitOrdinal) => {
    const remaining = options.remainingBuysByMilitaryUnitOrdinal[unitOrdinal] ?? 0;
    next[unitOrdinal] = Math.max(0, dailyBuyCapForMmr(options.cities, options.projectBits, options.researchBits, unitOrdinal) - remaining);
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
}): Partial<Record<number, string>> {
  const next = { ...(options.currentOverrides ?? {}) };
  const mmrParts = normalizeMmrParts(options.mmrValue);

  MMR_UNIT_ORDINALS.forEach((unitOrdinal, index) => {
    if (!mmrParts) {
      delete next[unitOrdinal];
      return;
    }

    const cap = options.bucket === "unitCounts"
      ? unitCapForMmr(options.cities, options.projectBits, options.researchBits, unitOrdinal)
      : dailyBuyCapForMmr(options.cities, options.projectBits, options.researchBits, unitOrdinal);
    const maxMmr = UNIT_MMR_MAX_BY_ORDINAL[unitOrdinal] ?? 1;
    next[unitOrdinal] = String(Math.round(cap * (mmrParts[index] / maxMmr)));
  });

  return next;
}

export function applyBlitzNationEdit(
  nation: BlitzNationRowMathView,
  edit?: BlitzNationEditMathView,
): BlitzEffectiveNationMathView {
  const projectBits = edit
    ? mergeBitOverride(nation.projectBits, edit.projectBitsSet, edit.projectBitsClear)
    : nation.projectBits;
  const researchBits = edit
    ? mergeBitOverride(nation.researchBits, edit.researchBitsSet, edit.researchBitsClear)
    : nation.researchBits;
  const unitCapsByMilitaryUnitOrdinal = [...nation.unitCapsByMilitaryUnitOrdinal];

  MMR_UNIT_ORDINALS.forEach((unitOrdinal) => {
    unitCapsByMilitaryUnitOrdinal[unitOrdinal] = unitCapForMmr(
      nation.cities,
      projectBits,
      researchBits,
      unitOrdinal,
      unitCapsByMilitaryUnitOrdinal[unitOrdinal] ?? 0,
    );
  });
  unitCapsByMilitaryUnitOrdinal[SPY_UNIT_ORDINAL] = unitCapForMmr(
    nation.cities,
    projectBits,
    researchBits,
    SPY_UNIT_ORDINAL,
    unitCapsByMilitaryUnitOrdinal[SPY_UNIT_ORDINAL] ?? 0,
  );

  return {
    unitsByMilitaryUnitOrdinal: mergeOrdinalOverrides(nation.unitsByMilitaryUnitOrdinal, edit?.unitCounts),
    unitCapsByMilitaryUnitOrdinal,
    unitsBoughtTodayByMilitaryUnitOrdinal: mergeOrdinalOverrides(nation.unitsBoughtTodayByMilitaryUnitOrdinal, edit?.unitsBoughtToday),
    avgInfraCents: toNonNegativeInt(edit?.avgInfraCents) ?? nation.avgInfraCents,
    policyOrdinal: toNonNegativeInt(edit?.policyOrdinal) ?? nation.policyOrdinal,
    projectBits,
    researchBits,
    activeOrdinal: edit?.forceActive === "TRUE"
      ? 0
      : edit?.forceActive === "FALSE"
        ? 1
        : nation.activeOrdinal,
  };
}

export function formatBlitzOptionLabel(option: string): string {
  return formatOptionLabel(option);
}