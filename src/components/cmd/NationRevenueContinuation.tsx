import { useState, type ReactNode } from "react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { ResourceBreakdownMatrix } from "@/components/ui/ResourceBreakdownPanel";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { formatHumanDatetime, normalizeTimediffValue, normalizeTimeValue } from "@/lib/temporal";
import CommandDialogButton from "./CommandDialogButton";
import GrowthCostsButton from "./GrowthCostsButton";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";
import { returnedStockpile, type ResourceAmounts } from "./personalEconomyResults";
import { returnedNationRevenue, revenueResourceKeys, ownCurrentRevenueNation, revenueDeficit, deficitCoverage, revenueNationId, type NationRevenue } from "./nationRevenueResult";

import "./buildContinuation.css";
import "./nationRevenue.css";

const resources = revenueResourceKeys.map((key, index) => ({ key, index, label: key[0] + key.slice(1).toLowerCase() }));
const vector = (amounts: ResourceAmounts) => revenueResourceKeys.map(key => amounts[key.toLowerCase()] ?? 0);
const money = (value: number) => formatResourceQuantity("money", value);
const label = (key: string) => key[0].toUpperCase() + key.slice(1);
const dayText = (days: number) => days === 0 ? "Out now" : days < 1 ? "<1 day" : "~" + Math.floor(days).toLocaleString() + (days < 2 ? " day" : " days");

function StockpileCoverage({ deficit, nationId, nationName, onPendingChange }: {
    deficit: ResourceAmounts; nationId: number; nationName?: string; onPendingChange?: (pending: boolean) => void;
}) {
    const { showDialog } = useDialog();
    const actor = "nation:" + nationId;
    const request = useCommandExecution({ command: "nation stockpile", values: { nationOrAlliance: actor },
        onStart: () => onPendingChange?.(true), onComplete: () => onPendingChange?.(false) });
    const result = request.latestResult;
    const data = !request.isPending && result && !result.interruption &&
        (result.status === "output" || result.status === "success") ? returnedStockpile(result.messages) : undefined;
    const stockpile = data && (!nationName || data.title === nationName + " stockpile") ? data : undefined;
    const limiting = stockpile ? deficitCoverage(deficit, stockpile.stockpile)[0] : undefined;
    return <section className="space-y-1.5 border-t pt-2" aria-label="Daily deficit coverage">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="text-sm font-medium">Cover daily shortfalls</h3>
            <Button size="sm" variant="outline" disabled={request.isPending} onClick={request.run}>
                {request.isPending ? "Checking…" : stockpile ? "Refresh stockpile" : "Check my stockpile"}
            </Button>
        </div>
        {stockpile && limiting && <>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-muted-foreground">First to run out at this rate</span>
                <strong className="text-amber-700 dark:text-amber-300">{label(limiting.key)} · {dayText(limiting.days)}</strong>
            </div>
            <div className="min-w-0 [contain:inline-size]">
                <ResourceBreakdownMatrix resources={resources.filter(item => item.key.toLowerCase() in deficit)} resourceKeys={revenueResourceKeys}
                    columns={[
                        { key: "daily", label: "Daily shortfall", values: vector(deficit) },
                        { key: "stock", label: "Stockpile", values: vector(stockpile.stockpile), total: true },
                    ]} label="Daily shortfalls and stockpile" />
            </div>
        </>}
        {result && (!stockpile || !stockpile.originalMatches) && !request.isPending && <div className="text-sm">
            {data && !stockpile && <p role="alert">Stockpile does not match your nation.</p>}
            <RenderResponse key={request.runId} jsonArr={request.messages} result={result} generation={request.generation} showDialog={showDialog} />
        </div>}
    </section>;
}

function RevenueResult({ data, values, children, onPendingChange, hosted, ownNation, ownName }: {
    data: NationRevenue; values: Record<string, string | string[]>; children: ReactNode; hosted?: boolean;
    ownNation?: number; ownName?: string; onPendingChange?: (pending: boolean) => void;
}) {
    const [showInputs, setShowInputs] = useState(false);
    const [checking, setChecking] = useState(false);
    const deficit = revenueDeficit(data.combined);
    const own = ownNation !== undefined && ownCurrentRevenueNation(values, ownNation);
    const subject = revenueNationId(values);
    const subjectLabel = subject === ownNation && ownName ? ownName : subject ? "Nation #" + subject : undefined;
    const showDraftControl = hosted && subject !== null;
    const columns = [
        { key: "combined", label: "Combined total", values: vector(data.combined), total: true },
        { key: "city", label: "City revenue", values: vector(data.cities) },
        { key: "military", label: "Military upkeep", values: vector(data.military) },
        { key: "trade", label: "Trade bonus", values: vector(data.trade) },
        ...(data.war ? [{ key: "war", label: "War cost", values: vector(data.war) }] : []),
    ];
    const displayedResources = resources.filter(resource => resource.key === "MONEY" || columns.some(col => col.values[resource.index] !== 0));
    const isOn = (key: string) => /^(true|1)$/i.test(String(values[key] ?? ""));
    const warPeriod = typeof values.includeWarCosts === "string" ? normalizeTimediffValue(values.includeWarCosts).displayValue : "";
    const snapshot = typeof values.snapshotDate === "string" ? normalizeTimeValue(values.snapshotDate).resolvedTimestampMs : undefined;
    const scenario = [isOn("forceAtWar") ? "At war" : isOn("forceAtPeace") ? "At peace" : "",
        warPeriod ? "War history: " + warPeriod + " average" : values.includeWarCosts ? "War history included" : "",
        snapshot !== undefined ? "Snapshot: " + formatHumanDatetime(new Date(snapshot)) : values.snapshotDate ? "Historical snapshot" : "",
        isOn("excludeNationBonus") ? "New nation bonus excluded" : "",
        values.rad_index ? "Radiation index: " + values.rad_index : ""].filter(Boolean);
    return <div className="min-w-0 space-y-2" data-nation-revenue="" data-command-continuation-active={showDraftControl && !showInputs ? "" : undefined}>
        <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
                <h3 className="text-xs font-medium text-muted-foreground">{subjectLabel ? subjectLabel + " · " : ""}Daily revenue estimate</h3>
                <div className={"text-xl font-semibold tabular-nums " + (data.combinedConverted < 0 ? "text-red-600 dark:text-red-400" : "text-foreground")}>{money(data.combinedConverted)}<span className="ml-1 text-xs text-muted-foreground font-normal">/day · converted</span></div>
                <div className="text-xs text-muted-foreground">City revenue: {money(data.cityConverted)}/day converted</div>
            </div>
            {showDraftControl && <Button size="sm" variant="ghost" disabled={checking} onClick={() => setShowInputs(v => !v)}>{showInputs ? "Hide inputs" : "Change inputs"}</Button>}
        </div>
        {scenario.length > 0 && <div className="text-xs text-muted-foreground">{scenario.join(" · ")}</div>}
        <div className="w-full min-w-0 [contain:inline-size]">
            <ResourceBreakdownMatrix resources={displayedResources} resourceKeys={revenueResourceKeys} columns={columns} label="Daily nation revenue by resource" />
        </div>
        {data.equilibrium !== undefined && <div className="text-xs text-muted-foreground">Equilibrium tax rate: {data.equilibrium}%</div>}
        {data.warnings.map(warning => <p key={warning} className="text-sm text-amber-700 dark:text-amber-300">{warning}</p>)}
        {own && ownNation !== undefined && <>
            {Object.keys(deficit).length > 0 && <StockpileCoverage deficit={deficit} nationId={ownNation} nationName={ownName}
                onPendingChange={pending => { setChecking(pending); onPendingChange?.(pending); }} />}
            <div className="flex flex-wrap items-center gap-1">
                <GrowthCostsButton nationId={ownNation} variant="outline" disabled={checking} />
                <CommandDialogButton title="My stockpile" commandPath={["nation", "stockpile"]} initialValues={{ nationOrAlliance: "nation:" + ownNation }} variant="ghost" size="sm" disabled={checking}>My stockpile &amp; warchest</CommandDialogButton>
            </div>
        </>}
        {data.originalMatches ? <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1">Command output</summary>
            <div className="mt-1 text-sm text-foreground">{children}</div>
        </details> : children}
    </div>;
}

export default function NationRevenueContinuation({ result, values, children, hosted, onPendingChange }: {
    result: CommandActionResult; values: Record<string, string | string[]>; children: ReactNode;
    hosted?: boolean; onPendingChange?: (pending: boolean) => void;
}) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const data = !result.interruption && (result.status === "output" || result.status === "success") ? returnedNationRevenue(result.messages) : undefined;
    if (!data) return <>{children}</>;
    const ownNation = session?.guild && session.nation_valid !== false && !scopePending && !scopeUnavailable ? Number(session.nation) : undefined;
    return <RevenueResult data={data} values={values} hosted={hosted} ownNation={ownNation} ownName={session?.nation_name} onPendingChange={onPendingChange}>{children}</RevenueResult>;
}
