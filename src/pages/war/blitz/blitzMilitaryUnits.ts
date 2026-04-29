import { COMMANDS } from "@/lib/commands";
import { titleCaseFromIdentifier } from "@/lib/utils";

export type BlitzMilitaryUnitName = "SOLDIER" | "TANK" | "AIRCRAFT" | "SHIP" | "MISSILE" | "NUKE";

export type BlitzMilitaryUnitMeta = {
  name: BlitzMilitaryUnitName;
  ordinal: number;
  label: string;
  emoji: string;
  uncapped: boolean;
};

const MILITARY_UNIT_OPTIONS = COMMANDS.options.MilitaryUnit?.options ?? [];

const DISPLAY_UNIT_NAMES = ["SOLDIER", "TANK", "AIRCRAFT", "SHIP", "MISSILE", "NUKE"] as const;
export const BLITZ_COMPACT_TABLE_UNIT_NAMES = ["SOLDIER", "TANK", "AIRCRAFT", "SHIP"] as const;
const UNCAPPED_UNIT_NAMES = new Set<BlitzMilitaryUnitName>(["MISSILE", "NUKE"]);
const UNIT_EMOJI_BY_NAME: Record<BlitzMilitaryUnitName, string> = {
  SOLDIER: "🪖",
  TANK: "⚙️",
  AIRCRAFT: "✈️",
  SHIP: "🚢",
  MISSILE: "🚀",
  NUKE: "☢️",
};

export const BLITZ_DISPLAY_UNITS: readonly BlitzMilitaryUnitMeta[] = DISPLAY_UNIT_NAMES.flatMap((name) => {
  const ordinal = MILITARY_UNIT_OPTIONS.indexOf(name);
  return ordinal >= 0
    ? [{
      name,
      ordinal,
      label: titleCaseFromIdentifier(name),
      emoji: UNIT_EMOJI_BY_NAME[name],
      uncapped: UNCAPPED_UNIT_NAMES.has(name),
    }]
    : [];
});

export const BLITZ_UNCAPPED_UNIT_ORDINALS = new Set<number>(
  BLITZ_DISPLAY_UNITS.filter((unit) => unit.uncapped).map((unit) => unit.ordinal),
);

export const BLITZ_EXACT_OVERRIDE_UNITS: readonly BlitzMilitaryUnitMeta[] = BLITZ_DISPLAY_UNITS.filter((unit) => unit.uncapped);

const BLITZ_UNIT_BY_NAME = new Map<BlitzMilitaryUnitName, BlitzMilitaryUnitMeta>(
  BLITZ_DISPLAY_UNITS.map((unit) => [unit.name, unit]),
);

export const BLITZ_COMPACT_TABLE_UNITS: readonly BlitzMilitaryUnitMeta[] = BLITZ_COMPACT_TABLE_UNIT_NAMES.flatMap((name) => {
  const unit = BLITZ_UNIT_BY_NAME.get(name);
  return unit ? [unit] : [];
});

export function blitzUnitByName(name: BlitzMilitaryUnitName): BlitzMilitaryUnitMeta | undefined {
  return BLITZ_UNIT_BY_NAME.get(name);
}
