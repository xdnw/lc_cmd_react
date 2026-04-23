import { DAMAGE, WAR } from "@/lib/endpoints";
import WarFinderPage, { type WarFinderOption, type WarFinderPageConfig } from "@/pages/war_finder/WarFinderPage";
import { DAMAGE_FINDER_COMMAND, WAR_ENEMY_FINDER_COMMAND } from "@/pages/war_finder/warFinderCommandConfigs";

function createEnemyFinderOption(
    config: Omit<WarFinderOption, "endpoint" | "commandPath" | "commandArgAliases">
): WarFinderOption {
    return {
        endpoint: WAR,
        commandPath: WAR_ENEMY_FINDER_COMMAND.commandPath,
        commandArgAliases: WAR_ENEMY_FINDER_COMMAND.commandArgAliases,
        ...config,
    };
}

function createDamageFinderOption(
    config: Omit<WarFinderOption, "endpoint" | "commandPath">
): WarFinderOption {
    return {
        endpoint: DAMAGE,
        commandPath: DAMAGE_FINDER_COMMAND.commandPath,
        ...config,
    };
}

const WAR_OPTIONS = {
    high: createEnemyFinderOption({
        label: "High",
        defaultValues: {
            nations: "~enemies,#fighting(~allies),#getStrongestEnemy()>0.66",
            onlyPriority: "true",
            onlyEasy: "true",
        },
        description: "Priority easy targets already fighting allies and leaning into stronger current matchups.",
    }),
    med: createEnemyFinderOption({
        label: "Med",
        defaultValues: {
            nations: "~enemies,#fighting(~allies)",
            onlyPriority: "true",
            onlyEasy: "true",
        },
        description: "Priority easy targets already fighting allies.",
    }),
    low: createEnemyFinderOption({
        label: "Low",
        defaultValues: {
            nations: "~enemies",
            onlyPriority: "true",
            onlyEasy: "true",
        },
        description: "Priority easy targets across the enemy coalition.",
    }),
    easy: createEnemyFinderOption({
        label: "Easy",
        defaultValues: {
            nations: "~enemies",
            onlyEasy: "true",
        },
        description: "Easy enemy targets across the enemy coalition.",
    }),
    inactive: createEnemyFinderOption({
        label: "Inactive",
        defaultValues: {
            nations: "~enemies",
            onlyEasy: "true",
            includeInactives: "true",
            includeApplicants: "true",
        },
        description: "Easy enemy targets including inactive nations and applicants.",
    }),
    infra: createDamageFinderOption({
        label: "Infra",
        defaultValues: {
            nations: "~enemies",
            includeInactives: "true",
            includeApps: "true",
        },
        description: "Enemy damage targets including inactive nations and applicants.",
    }),
    beige: createEnemyFinderOption({
        label: "Beige",
        defaultValues: {
            nations: "~enemies,#color=beige",
            onlyEasy: "true",
            includeInactives: "true",
            includeApplicants: "true",
        },
        description: "Easy beige enemy targets including inactive nations and applicants.",
    }),
} satisfies Record<string, WarFinderOption>;

const WAR_PAGE_CONFIG = {
    title: "War / Finder",
    basePath: "/war",
    selectorDefault: "~enemies",
    alliesDefault: "~allies",
    emptyStateMessage: "Select a nation first to enable war searches.",
    options: WAR_OPTIONS,
} satisfies WarFinderPageConfig;

export default function WarSection() {
    return <WarFinderPage config={WAR_PAGE_CONFIG} />;
}