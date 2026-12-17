import type { CommandInitialValueAliases } from "@/components/cmd/commandInitialValues";
import type { AnyCommandPath } from "@/utils/Command";

type WarFinderCommandConfig = {
    commandPath: AnyCommandPath;
    commandArgAliases?: CommandInitialValueAliases;
};

export const DAMAGE_FINDER_COMMAND = {
    commandPath: ["war", "find", "damage"] as const,
} satisfies WarFinderCommandConfig;

export const WAR_ENEMY_FINDER_COMMAND = {
    commandPath: ["war", "find", "enemy"] as const,
    commandArgAliases: {
        nations: "targets",
    },
} satisfies WarFinderCommandConfig;

export const RAID_FINDER_COMMAND = {
    commandPath: ["war", "find", "raid"] as const,
    commandArgAliases: {
        nations: "targets",
        num_results: "numResults",
        time_inactive: "activeTimeCutoff",
        weak_ground: "weakground",
        beige_turns: "beigeTurns",
        vm_turns: "vmTurns",
        ignore_dnr: "ignoreDNR",
    },
} satisfies WarFinderCommandConfig;

export const UNPROTECTED_FINDER_COMMAND = {
    commandPath: ["war", "find", "unprotected"] as const,
    commandArgAliases: {
        nation: "nationsToBlitzWith",
        ignore_dnr: "ignoreDNR",
        nations: "targets",
        num_results: "numResults",
    },
} satisfies WarFinderCommandConfig;

export const SPY_FINDER_COMMAND = {
    commandPath: ["spy", "find", "target"] as const,
} satisfies WarFinderCommandConfig;

export const SPY_INTEL_FINDER_COMMAND = {
    commandPath: ["spy", "find", "intel"] as const,
} satisfies WarFinderCommandConfig;


export const TREASURE_FINDER_COMMAND = {
    commandPath: ["war", "find", "treasure"] as const,
} satisfies WarFinderCommandConfig;

export const BOUNTY_FINDER_COMMAND = {
    commandPath: ["war", "find", "bounty"] as const,
} satisfies WarFinderCommandConfig;
