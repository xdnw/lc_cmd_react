import { BOUNTY, RAID, TREASURE, UNPROTECTED } from "@/lib/endpoints";
import WarFinderPage, { type WarFinderOption, type WarFinderPageConfig } from "@/pages/war_finder/WarFinderPage";
import { BOUNTY_FINDER_COMMAND, RAID_FINDER_COMMAND, TREASURE_FINDER_COMMAND, UNPROTECTED_FINDER_COMMAND } from "@/pages/war_finder/warFinderCommandConfigs";

const RAID_OPTIONS = {
    app_7d: {
        endpoint: RAID,
        commandPath: RAID_FINDER_COMMAND.commandPath,
        commandArgAliases: RAID_FINDER_COMMAND.commandArgAliases,
        label: "Applicants 7d",
        defaultValues: {
            nations: "*,#position<=1",
            num_results: "25",
        },
        description: "Applicants and unaffiliated nations inactive at least 7 days."
    },
    members: {
        endpoint: RAID,
        commandPath: RAID_FINDER_COMMAND.commandPath,
        commandArgAliases: RAID_FINDER_COMMAND.commandArgAliases,
        label: "All inactive",
        defaultValues: {
            nations: "*",
            num_results: "25"
        },
        description: "All nations inactive at least 7 days."
    },
    beige: {
        endpoint: RAID,
        commandPath: RAID_FINDER_COMMAND.commandPath,
        commandArgAliases: RAID_FINDER_COMMAND.commandArgAliases,
        label: "Beige",
        defaultValues: {
            nations: "*",
            num_results: "25",
            beige_turns: "24"
        },
        description: "Inactive nations, including those leaving beige within 24 turns."
    },
    ground: {
        endpoint: RAID,
        commandPath: RAID_FINDER_COMMAND.commandPath,
        commandArgAliases: RAID_FINDER_COMMAND.commandArgAliases,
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
        commandPath: RAID_FINDER_COMMAND.commandPath,
        commandArgAliases: RAID_FINDER_COMMAND.commandArgAliases,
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
        commandPath: RAID_FINDER_COMMAND.commandPath,
        commandArgAliases: RAID_FINDER_COMMAND.commandArgAliases,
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
        commandPath: UNPROTECTED_FINDER_COMMAND.commandPath,
        commandArgAliases: UNPROTECTED_FINDER_COMMAND.commandArgAliases,
        label: "Counter threat",
        defaultValues: {
            nations: "*",
            num_results: "25",
            includeAllies: "true",
            maxRelativeCounterStrength: "1.2"
        },
        description: "Targets ranked by relative military and prospective counter threat."
    },
    treasure: {
        endpoint: TREASURE,
        ...TREASURE_FINDER_COMMAND,
        label: "Treasures",
        description: "Nations holding treasures within your war range.",
        defaultValues: { numResults: "5" },
        usesSelector: false,
    },
    bounty: {
        endpoint: BOUNTY,
        ...BOUNTY_FINDER_COMMAND,
        label: "Bounties",
        description: "Nations with bounties within your war range.",
        defaultValues: { numResults: "5" },
        usesSelector: false,
    },
} satisfies Record<string, WarFinderOption>;

const RAID_PAGE_CONFIG = {
    title: "Raid targets",
    basePath: "/raid",
    selectorDefault: "*",
    emptyStateMessage: "Select a nation first to enable raid searches.",
    options: RAID_OPTIONS,
} satisfies WarFinderPageConfig;

export default function RaidSection() {
    return <WarFinderPage config={RAID_PAGE_CONFIG} />;
}