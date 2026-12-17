import { DAMAGE } from "@/lib/endpoints";
import WarFinderPage, { type WarFinderOption, type WarFinderPageConfig } from "@/pages/war_finder/WarFinderPage";
import { DAMAGE_FINDER_COMMAND } from "@/pages/war_finder/warFinderCommandConfigs";

const DAMAGE_OPTIONS = {
    active: {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        label: "Active",
        defaultValues: {
            nations: "~enemies",
        },
        description: "Enemy nations in range, sorted by estimated damage.",
    },
    weak: {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        label: "Weak",
        defaultValues: {
            nations: "~enemies",
            includeInactives: "true",
            includeApps: "true",
            filterWeak: "true",
        },
        description: "Weaker enemy targets, including inactive nations and applicants.",
    },
    no_navy: {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        label: "≤2 ships",
        defaultValues: {
            nations: "~enemies",
            noNavy: "true",
        },
        description: "Enemy targets with at most two ships.",
    },
    no_vds: {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        label: "No VDS",
        defaultValues: {
            nations: "~enemies,#hasProject(vital_defense_system)=0",
        },
        description: "Enemy targets without Vital Defense System.",
    },
    no_id: {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        label: "No ID",
        defaultValues: {
            nations: "~enemies,#hasProject(iron_dome)=0",
        },
        description: "Enemy targets without Iron Dome.",
    },
    no_vds_id: {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        label: "No VDS + ID",
        defaultValues: {
            nations: "~enemies,#hasProject(iron_dome)=0,#hasProject(vital_defense_system)=0",
        },
        description: "Enemy targets without Vital Defense System and Iron Dome.",
    },
} satisfies Record<string, WarFinderOption>;

const DAMAGE_PAGE_CONFIG = {
    title: "Damage targets",
    basePath: "/damage",
    selectorDefault: "~enemies",
    emptyStateMessage: "Select a nation first to enable damage searches.",
    options: DAMAGE_OPTIONS,
} satisfies WarFinderPageConfig;

export default function DamageSection() {
    return <WarFinderPage config={DAMAGE_PAGE_CONFIG} />;
}