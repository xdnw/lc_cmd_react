import WarLookup from "@/pages/a2/alliance/WarLookup";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { useSession } from "@/components/api/SessionContext";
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
        label: "High priority",
        defaultValues: {
            nations: "~enemies,#fighting(~allies),#getStrongestEnemy()>0.66",
            onlyPriority: "true",
            onlyEasy: "true",
        },
        description: "Priority easy targets already fighting allies with a strong opposing matchup.",
    }),
    med: createEnemyFinderOption({
        label: "Support allies",
        defaultValues: {
            nations: "~enemies,#fighting(~allies)",
            onlyPriority: "true",
            onlyEasy: "true",
        },
        description: "Priority easy targets already fighting allies.",
    }),
    low: createEnemyFinderOption({
        label: "Priority enemies",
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
        description: "Beige enemy candidates for later declarations; includes inactive nations and applicants.",
    }),
} satisfies Record<string, WarFinderOption>;

const WAR_PAGE_CONFIG = {
    title: "War targets",
    basePath: "/war",
    selectorDefault: "~enemies",
    alliesDefault: "~allies",
    emptyStateMessage: "Select a nation first to enable war searches.",
    options: WAR_OPTIONS,
} satisfies WarFinderPageConfig;

export default function WarSection() {
    const { session } = useSession();
    return <WarFinderPage config={WAR_PAGE_CONFIG} warEntry={<div className="flex flex-wrap items-start gap-1"><WarLookup />
        {session?.guild && session.nation && <CommandLauncherButton commandPath={["war", "blockade", "find"]} variant="outline" size="sm" className="pointer-coarse:min-h-9">Assist blockaded allies</CommandLauncherButton>}
    </div>} />;
}