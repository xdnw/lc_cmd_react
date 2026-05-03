import {
  COMPACT_TABLE_MILITARY_UNITS,
  MILITARY_UNITS,
  MILITARY_UNIT_EMOJI_BY_NAME,
  type MilitaryUnitMeta,
  type MilitaryUnitName,
  militaryUnitByName,
  UNCAPPED_MILITARY_UNITS,
} from "@/lib/militaryUnits";

export type BlitzMilitaryUnitName = MilitaryUnitName;

export type BlitzMilitaryUnitMeta = MilitaryUnitMeta;

export const UNIT_EMOJI_BY_NAME = MILITARY_UNIT_EMOJI_BY_NAME;
export const BLITZ_DISPLAY_UNITS: readonly BlitzMilitaryUnitMeta[] = MILITARY_UNITS;

export const BLITZ_UNCAPPED_UNIT_ORDINALS = new Set<number>(
  BLITZ_DISPLAY_UNITS.filter((unit) => unit.uncapped).map((unit) => unit.ordinal),
);

export const BLITZ_EXACT_OVERRIDE_UNITS: readonly BlitzMilitaryUnitMeta[] = UNCAPPED_MILITARY_UNITS;
export const BLITZ_COMPACT_TABLE_UNITS: readonly BlitzMilitaryUnitMeta[] = COMPACT_TABLE_MILITARY_UNITS;

export function blitzUnitByName(name: BlitzMilitaryUnitName): BlitzMilitaryUnitMeta | undefined {
  return militaryUnitByName(name);
}
