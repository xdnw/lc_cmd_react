import { INTEL, SPYOPS } from "@/lib/endpoints";
import type { WebSpyTargets } from "@/lib/apitypes";
import WarFinderPage, { type WarFinderOption, type WarFinderPageConfig } from "@/pages/war_finder/WarFinderPage";
import { SPY_FINDER_COMMAND, SPY_INTEL_FINDER_COMMAND } from "@/pages/war_finder/warFinderCommandConfigs";
import SpyFinderResults from "./SpyFinderResults";

function createSpyTargetOption(config: Omit<WarFinderOption<WebSpyTargets>, "endpoint" | "commandPath" | "nationArgName" | "selectorArgName">): WarFinderOption<WebSpyTargets> {
    return {
        endpoint: SPYOPS,
        commandPath: SPY_FINDER_COMMAND.commandPath,
        nationArgName: "attacker",
        selectorArgName: "targets",
        ...config,
    };
}

function createIntelTargetOption(config: Omit<WarFinderOption<WebSpyTargets>, "endpoint" | "commandPath" | "nationArgName" | "selectorArgName">): WarFinderOption<WebSpyTargets> {
    return {
        endpoint: INTEL,
        commandPath: SPY_INTEL_FINDER_COMMAND.commandPath,
        nationArgName: "attacker",
        ...config,
    };
}

const SPY_OPTIONS = {
    spy: createSpyTargetOption({
        label: "Spies",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "SPIES",
        },
        description: "Enemy spy-op targets focused on spy kills.",
    }),
    soldier: createSpyTargetOption({
        label: "Soldiers",
        defaultValues: { targets: "~enemies,#active_m<1440", operations: "SOLDIER" },
        description: "Enemy spy-op targets focused on soldier kills.",
    }),
    airplane: createSpyTargetOption({
        label: "Aircraft",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "AIRCRAFT",
        },
        description: "Enemy spy-op targets focused on aircraft kills.",
    }),
    tank: createSpyTargetOption({
        label: "Tanks",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "TANKS",
        },
        description: "Enemy spy-op targets focused on tank kills.",
    }),
    ship: createSpyTargetOption({
        label: "Ships",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "SHIPS",
        },
        description: "Enemy spy-op targets focused on ship kills.",
    }),
    missile: createSpyTargetOption({
        label: "Missiles",
        defaultValues: {
            targets: "~enemies,#active_m<2880",
            operations: "MISSILE",
        },
        description: "Enemy spy-op targets focused on missile kills.",
    }),
    nuke: createSpyTargetOption({
        label: "Nukes",
        defaultValues: {
            targets: "~enemies,#active_m<2880",
            operations: "NUKE",
        },
        description: "Enemy spy-op targets focused on nuke kills.",
    }),
    dmg: createSpyTargetOption({
        label: "Damage value",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "*",
        },
        description: "Best spy-op damage targets across all operation types.",
    }),
    kill: createSpyTargetOption({
        label: "Gross damage",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "*",
            prioritizeKills: "true",
        },
        description: "Prioritize kills by estimated gross damage value, before operation costs.",
    }),
    intel: createIntelTargetOption({
        label: "Intel",
        defaultValues: {},
        usesSelector: false,
        description: "Gather intelligence targets. Intel ops do not kill units.",
    }),
} satisfies Record<string, WarFinderOption<WebSpyTargets>>;

const SPY_PAGE_CONFIG = {
    title: "Spy targets",
    basePath: "/spy",
    selectorDefault: "~enemies",
    emptyStateMessage: "Select a nation first to enable spy searches.",
    options: SPY_OPTIONS,
    renderOutput: (output, args, endpoint) => <SpyFinderResults output={output} args={args} endpoint={endpoint} />,
} satisfies WarFinderPageConfig<WebSpyTargets>;

export default function SpySection() {
    return <WarFinderPage config={SPY_PAGE_CONFIG} />;
}
