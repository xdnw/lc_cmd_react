import { INTEL, SPYOPS } from "@/lib/endpoints";
import type { WebSpyTarget, WebSpyTargets } from "@/lib/apitypes";
import WarFinderPage, { type WarFinderOption, type WarFinderPageConfig } from "@/pages/war_finder/WarFinderPage";
import { SPY_FINDER_COMMAND, SPY_INTEL_FINDER_COMMAND } from "@/pages/war_finder/warFinderCommandConfigs";
import { COMMANDS } from "@/lib/commands";
import { formatDuration, formatSi } from "@/utils/StringUtil";
import Color from "@/components/renderer/Color";

const OPERATION_LABELS: readonly string[] = COMMANDS.options.Operation.options;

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

function getOperationLabel(target: WebSpyTarget): string {
    const label = OPERATION_LABELS[target.operation];
    return label ?? String(target.operation);
}

function formatOddsPercent(odds: number): string {
    return `${Math.round(odds * 10) / 10}%`;
}

function SpyFinderOutput({ output }: { output: WebSpyTargets }) {
    const now = Date.now();

    return (
        <div className="rounded-sm border border-light/10 bg-black/10 p-2">
            <div className="mb-2 rounded-sm border border-primary/15 bg-primary/5 px-2 py-1 text-sm text-primary/90">
                {output.message || "Spy target results"}
            </div>
            <div className="mb-2 text-sm text-primary/80">
                Attacker: <span className="font-semibold text-foreground">{output.self.nation}</span>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-200 table-auto text-sm">
                    <thead className="text-left">
                        <tr>
                            <th>Name</th>
                            <th>Alliance</th>
                            <th></th>
                            <th>Active</th>
                            <th>Op</th>
                            <th>Safety</th>
                            <th>Odds</th>
                            <th>Kills</th>
                            <th>Damage</th>
                            <th>Enemy Spies</th>
                            <th>Your Spies</th>
                            <th>Score</th>
                        </tr>
                    </thead>
                    <tbody>
                        {output.targets.map((target) => (
                            <tr key={target.id} className="even:bg-black/10 dark:even:bg-white/5">
                                <td className="border border-gray-500/25 p-1">
                                    <a
                                        className="text-blue-600 underline hover:text-blue-800"
                                        href={`https://politicsandwar.com/nation/id=${target.id}`}
                                        rel="noreferrer"
                                        target="_blank"
                                    >
                                        {target.nation}
                                    </a>
                                </td>
                                <td className="border border-gray-500/25 p-1">
                                    {target.alliance_id === 0 ? "None" : (
                                        <a
                                            className="text-blue-600 underline hover:text-blue-800"
                                            href={`https://politicsandwar.com/alliance/id=${target.alliance_id}`}
                                            rel="noreferrer"
                                            target="_blank"
                                        >
                                            {target.alliance}
                                        </a>
                                    )}
                                </td>
                                <td className="border border-gray-500/25">
                                    <div className="flex items-center justify-center text-center">
                                        <Color colorId={target.color_id} beigeTurns={0} />
                                    </div>
                                </td>
                                <td className="border border-gray-500/25 p-1">{formatDuration(Math.round((now - target.active_ms) / 1000), 2)}</td>
                                <td className="border border-gray-500/25 p-1">{getOperationLabel(target)}</td>
                                <td className="border border-gray-500/25 p-1">{target.safety}</td>
                                <td className="border border-gray-500/25 p-1">{formatOddsPercent(target.odds)}</td>
                                <td className="border border-gray-500/25 p-1">{formatSi(target.kills)}</td>
                                <td className="border border-gray-500/25 p-1">${formatSi(target.damage)}</td>
                                <td className="border border-gray-500/25 p-1">{formatSi(target.enemy_spies)}</td>
                                <td className="border border-gray-500/25 p-1">{formatSi(target.attacker_spies)}</td>
                                <td className="border border-gray-500/25 p-1">{formatSi(target.score)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

const SPY_OPTIONS = {
    spy: createSpyTargetOption({
        label: "spy",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "SPIES",
        },
        description: "Enemy spy-op targets focused on spy kills.",
    }),
    airplane: createSpyTargetOption({
        label: "airplane",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "AIRCRAFT",
        },
        description: "Enemy spy-op targets focused on aircraft kills.",
    }),
    tank: createSpyTargetOption({
        label: "tank",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "TANKS",
        },
        description: "Enemy spy-op targets focused on tank kills.",
    }),
    ship: createSpyTargetOption({
        label: "ship",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "SHIPS",
        },
        description: "Enemy spy-op targets focused on ship kills.",
    }),
    missile: createSpyTargetOption({
        label: "missile",
        defaultValues: {
            targets: "~enemies,#active_m<2880",
            operations: "MISSILE",
        },
        description: "Enemy spy-op targets focused on missile kills.",
    }),
    nuke: createSpyTargetOption({
        label: "nuke",
        defaultValues: {
            targets: "~enemies,#active_m<2880",
            operations: "NUKE",
        },
        description: "Enemy spy-op targets focused on nuke kills.",
    }),
    dmg: createSpyTargetOption({
        label: "dmg",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "*",
        },
        description: "Best spy-op damage targets across all operation types.",
    }),
    kill: createSpyTargetOption({
        label: "kill",
        defaultValues: {
            targets: "~enemies,#active_m<1440",
            operations: "*",
            prioritizeKills: "true",
        },
        description: "Best spy-op kill targets across all operation types.",
    }),
    intel: createIntelTargetOption({
        label: "intel",
        defaultValues: {},
        usesSelector: false,
        description: "Gather intelligence targets. Intel ops do not kill units.",
    }),
} satisfies Record<string, WarFinderOption<WebSpyTargets>>;

const SPY_PAGE_CONFIG = {
    title: "War / Spy Targets",
    basePath: "/spy",
    selectorDefault: "~enemies",
    emptyStateMessage: "Select a nation first to enable spy searches.",
    options: SPY_OPTIONS,
    renderOutput: (output) => <SpyFinderOutput output={output} />,
} satisfies WarFinderPageConfig<WebSpyTargets>;

export default function SpySection() {
    return <WarFinderPage config={SPY_PAGE_CONFIG} />;
}
