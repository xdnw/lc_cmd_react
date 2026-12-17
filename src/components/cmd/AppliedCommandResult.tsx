import { lazy, Suspense, useContext, type ComponentProps, type ReactNode } from "react";
import { RenderResponse } from "./useCommandExecution";
import CityRevenueResult from "./CityRevenueResult";
import { formatBuildCityRange, returnedBuildAddEffect } from "./cityBuildResults";
import { useSession } from "@/components/api/SessionContext";
import GrantFundingRequest from "./GrantFundingRequest";
import { returnedFailedTransferAmount } from "./personalEconomyResults";
import { CounterResultContext } from "@/pages/a2/alliance/counterResultContext";

const CounterRecommendations = lazy(() => import("@/pages/a2/alliance/CounterRecommendations"));
const SpyRecommendations = lazy(() => import("@/pages/a2/alliance/SpyRecommendations"));

const BlockadeFinderResult = lazy(() => import("@/pages/war_finder/BlockadeFinderResult"));
const BuildResultContinuation = lazy(() => import("./BuildResultContinuation"));
const BuildPolicy = lazy(() => import("./BuildPolicy"));
const PersonalEconomyContinuation = lazy(() => import("./PersonalEconomyContinuation"));
const NationRevenueContinuation = lazy(() => import("./NationRevenueContinuation"));

export type AppliedCommandInput = {
    command: string;
    generation: number;
    values: Record<string, string | string[]>;
};

type Props = ComponentProps<typeof RenderResponse> & {
    command: string;
    /** The values sent for this result, not the mutable editor draft. */
    applied?: AppliedCommandInput | null;
    draftChanged?: boolean;
    followOnStarted?: boolean;
    hosted?: boolean;
};

/** Presentation only: both command surfaces keep their existing execution,
 * pending/confirmation handling, and response history. */
export default function AppliedCommandResult({
    command, applied, draftChanged = false, followOnStarted = false, hosted = false, ...response
}: Props) {
    const counterContext = useContext(CounterResultContext);
    // The executor retires results on scope change. Do not expose the old
    // subject/continuations during the render before that effect commits.
    if (applied && (applied.command !== command || applied.generation !== response.generation)) return null;
    const appliedValues = applied?.values;
    const raw = <RenderResponse {...response} />;
    const { result, pending, onPendingChange } = response;
    if (command === "mail targets") {
        // Keep the response mounted while its server-issued confirmation is in flight.
        return <div className="space-y-2">{result?.status === "action" && !draftChanged && !followOnStarted &&
            <p className="text-sm text-amber-600 dark:text-amber-400">If a sheet changed since review, review recipients again before sending.</p>}{raw}</div>;
    }
    if (!appliedValues || pending || !result || result.interruption ||
        (result.status !== "output" && result.status !== "success")) return raw;

    const arg = (key: string) => {
        const value = appliedValues[key];
        return typeof value === "string" ? value : undefined;
    };

    if (command === "transfer resources" && !draftChanged && !followOnStarted) {
        return <TransferRequestContinuation result={result}>{raw}</TransferRequestContinuation>;
    }

    if (command === "build listall") {
        return <Suspense fallback={raw}><BuildPolicy initialResult={result} onPendingChange={onPendingChange} /></Suspense>;
    }
    if (command === "build add") {
        const effect = returnedBuildAddEffect(result.messages, arg("category"), arg("ranges"));
        if (effect) return <div className="space-y-1">
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium"><span>Saved build · {arg("category")?.toLowerCase()}</span><span className="text-xs text-muted-foreground tabular-nums">{effect.ranges.map(formatBuildCityRange).join(", ")}</span></p>
            {effect.overlaps.length > 0 && <ul className="text-xs space-y-1">
                {effect.overlaps.map(range => <li key={range.min}>
                    {formatBuildCityRange(range)} {range.replaced ? "was replaced (same minimum)." : "overlaps and remains configured."}
                </li>)}
            </ul>}
            <details><summary className="cursor-pointer text-xs text-muted-foreground">Original result</summary>{raw}</details>
        </div>;
    }
    if (!draftChanged && (command === "build get" || command === "build assign" || command === "city optimalbuild")) {
        return <Suspense fallback={raw}>
            <BuildResultContinuation command={command} result={result} nation={arg("nation")}
                buildArgument={arg("build")} category={arg("category")} submittedArguments={appliedValues}>
                {raw}
            </BuildResultContinuation>
        </Suspense>;
    }
    if (command === "war counter nation" && counterContext && arg("target") === "nation:" + counterContext.enemyId) {
        return <Suspense fallback={raw}><CounterRecommendations result={result}
            enemyId={counterContext.enemyId} openRoom={counterContext.openRoom}>{raw}</CounterRecommendations></Suspense>;
    }
    if (command === "spy counter") {
        return <Suspense fallback={raw}><SpyRecommendations result={result} values={appliedValues} expectedEnemy={counterContext?.enemyId}
            showAppliedCriteria={!counterContext || draftChanged}>{raw}</SpyRecommendations></Suspense>;
    }
    if (command === "war blockade find") {
        return <Suspense fallback={raw}><BlockadeFinderResult result={result} values={appliedValues} draftChanged={draftChanged}>{raw}</BlockadeFinderResult></Suspense>;
    }
    if (command === "city revenue") {
        return <CityRevenueResult result={result} values={appliedValues}>{raw}</CityRevenueResult>;
    }
    if (command === "nation revenue") {
        return <Suspense fallback={raw}>
            <NationRevenueContinuation result={result} values={appliedValues} hosted={hosted && !draftChanged}
                onPendingChange={onPendingChange}>{raw}</NationRevenueContinuation>
        </Suspense>;
    }
    if ((!draftChanged || followOnStarted) &&
        (command === "nation stockpile" || command === "alliance stockpile" || command === "grant_template list")) {
        return <Suspense fallback={raw}>
            <PersonalEconomyContinuation command={command} result={result} subject={arg("nationOrAlliance")}
                onPendingChange={onPendingChange} listArguments={command === "grant_template list" ? appliedValues : undefined}>{raw}</PersonalEconomyContinuation>
        </Suspense>;
    }
    return raw;
}

function TransferRequestContinuation({ result, children }: { result: NonNullable<Props["result"]>; children: ReactNode }) {
    const { session } = useSession();
    const own = Number(session?.nation);
    const amount = own > 0 ? returnedFailedTransferAmount(result.messages, own) : undefined;
    return amount ? <div className="space-y-1">{children}<GrantFundingRequest nationId={own} goal="Resource transfer" amount={amount} /></div> : <>{children}</>;
}
