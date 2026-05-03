import { COMMANDS } from "@/lib/commands";
import { titleCaseFromIdentifier } from "@/lib/utils";

const MILITARY_UNIT_DISPLAY_CONFIG = {
  SOLDIER: { emoji: "💂", compactTable: true, uncapped: false },
  TANK: { emoji: "⚙️", compactTable: true, uncapped: false },
  AIRCRAFT: { emoji: "✈️", compactTable: true, uncapped: false },
  SHIP: { emoji: "🚢", compactTable: true, uncapped: false },
  MISSILE: { emoji: "🚀", compactTable: false, uncapped: true },
  NUKE: { emoji: "☢️", compactTable: false, uncapped: true },
} as const;

export type MilitaryUnitName = keyof typeof MILITARY_UNIT_DISPLAY_CONFIG;

export type MilitaryUnitMeta = {
  name: MilitaryUnitName;
  ordinal: number;
  label: string;
  emoji: string;
  uncapped: boolean;
  compactTable: boolean;
};

export const MILITARY_UNIT_EMOJI_BY_NAME: Record<MilitaryUnitName, string> = {
  SOLDIER: MILITARY_UNIT_DISPLAY_CONFIG.SOLDIER.emoji,
  TANK: MILITARY_UNIT_DISPLAY_CONFIG.TANK.emoji,
  AIRCRAFT: MILITARY_UNIT_DISPLAY_CONFIG.AIRCRAFT.emoji,
  SHIP: MILITARY_UNIT_DISPLAY_CONFIG.SHIP.emoji,
  MISSILE: MILITARY_UNIT_DISPLAY_CONFIG.MISSILE.emoji,
  NUKE: MILITARY_UNIT_DISPLAY_CONFIG.NUKE.emoji,
};

function isMilitaryUnitName(value: string): value is MilitaryUnitName {
  return value in MILITARY_UNIT_DISPLAY_CONFIG;
}

const MILITARY_UNIT_OPTIONS = COMMANDS.options.MilitaryUnit?.options ?? [];

export const MILITARY_UNITS: readonly MilitaryUnitMeta[] = MILITARY_UNIT_OPTIONS.flatMap((name, ordinal) => {
  if (!isMilitaryUnitName(name)) {
    return [];
  }
  const display = MILITARY_UNIT_DISPLAY_CONFIG[name];
  return [{
    name,
    ordinal,
    label: titleCaseFromIdentifier(name),
    emoji: display.emoji,
    uncapped: display.uncapped,
    compactTable: display.compactTable,
  }];
});

const MILITARY_UNIT_BY_NAME = new Map<MilitaryUnitName, MilitaryUnitMeta>(
  MILITARY_UNITS.map((unit) => [unit.name, unit]),
);

export const COMPACT_TABLE_MILITARY_UNITS: readonly MilitaryUnitMeta[] = MILITARY_UNITS.filter((unit) => unit.compactTable);
export const UNCAPPED_MILITARY_UNITS: readonly MilitaryUnitMeta[] = MILITARY_UNITS.filter((unit) => unit.uncapped);

export function militaryUnitByName(name: MilitaryUnitName): MilitaryUnitMeta | undefined {
  return MILITARY_UNIT_BY_NAME.get(name);
}
