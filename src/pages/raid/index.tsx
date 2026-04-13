import type { CommandInitialValueAliases } from "@/components/cmd/commandInitialValues";
import { RAID, UNPROTECTED } from "@/lib/endpoints";
import WarFinderPage, { type WarFinderOption, type WarFinderPageConfig } from "@/pages/war_finder/WarFinderPage";

const RAID_COMMAND_PATH: ["war", "find", "raid"] = ["war", "find", "raid"];
const UNPROTECTED_COMMAND_PATH: ["war", "find", "unprotected"] = ["war", "find", "unprotected"];
const RAID_COMMAND_ARG_ALIASES: CommandInitialValueAliases = {
    nations: "targets",
    num_results: "numResults",
    time_inactive: "activeTimeCutoff",
    weak_ground: "weakground",
    beige_turns: "beigeTurns",
};
const UNPROTECTED_COMMAND_ARG_ALIASES: CommandInitialValueAliases = {
    nation: "nationsToBlitzWith",
    nations: "targets",
    num_results: "numResults",
};

const RAID_OPTIONS = {
    app_7d: {
        endpoint: RAID,
        commandPath: RAID_COMMAND_PATH,
        commandArgAliases: RAID_COMMAND_ARG_ALIASES,
        label: "Applicants 7d",
        defaultValues: {
            nations: "*,#position<=1",
            num_results: "25",
        },
        description: "Attackable applicants and nones inactive for 7d"
    },
    members: {
        endpoint: RAID,
        commandPath: RAID_COMMAND_PATH,
        commandArgAliases: RAID_COMMAND_ARG_ALIASES,
        label: "Members",
        defaultValues: {
            nations: "*",
            num_results: "25"
        },
        description: "All attackable nations inactive for 7d"
    },
    beige: {
        endpoint: RAID,
        commandPath: RAID_COMMAND_PATH,
        commandArgAliases: RAID_COMMAND_ARG_ALIASES,
        label: "Beige",
        defaultValues: {
            nations: "*",
            num_results: "25",
            beige_turns: "24"
        },
        description: "All nations inactive for 7d, including on beige"
    },
    ground: {
        endpoint: RAID,
        commandPath: RAID_COMMAND_PATH,
        commandArgAliases: RAID_COMMAND_ARG_ALIASES,
        label: "Weak Ground",
        defaultValues: {
            nations: "#tankpct<0.2,#soldierpct<0.4,*",
            num_results: "25",
            time_inactive: "0d",
            weak_ground: "true"
        },
        description: "Nations with weak ground, including active nations"
    },
    ground_2d: {
        endpoint: RAID,
        commandPath: RAID_COMMAND_PATH,
        commandArgAliases: RAID_COMMAND_ARG_ALIASES,
        label: "Weak Ground 2d",
        defaultValues: {
            nations: "#tankpct<0.2,#soldierpct<0.4,*",
            num_results: "25",
            time_inactive: "2d",
            weak_ground: "true"
        },
        description: "Nations with weak ground, inactive for 2d"
    },
    losing: {
        endpoint: RAID,
        commandPath: RAID_COMMAND_PATH,
        commandArgAliases: RAID_COMMAND_ARG_ALIASES,
        label: "Losing Wars",
        defaultValues: {
            nations: "#def>0,#RelativeStrength<1,*",
            num_results: "25",
            time_inactive: "0d",
            weak_ground: "true"
        },
        description: "Nations losing wars"
    },
    unprotected: {
        endpoint: UNPROTECTED,
        commandPath: UNPROTECTED_COMMAND_PATH,
        commandArgAliases: UNPROTECTED_COMMAND_ARG_ALIASES,
        label: "Unprotected",
        defaultValues: {
            nations: "*",
            num_results: "25",
            ignoreODP: "true",
            includeAllies: "true",
            maxRelativeCounterStrength: "90"
        },
        description: "Nations least likely to defend or have counters"
    }
} satisfies Record<string, WarFinderOption>;

const RAID_PAGE_CONFIG = {
    title: "War / Raiding",
    basePath: "/raid",
    emptyStateMessage: "Select a nation first to enable raid searches.",
    options: RAID_OPTIONS,
} satisfies WarFinderPageConfig;

export default function RaidSection() {
    return <WarFinderPage config={RAID_PAGE_CONFIG} />;
}