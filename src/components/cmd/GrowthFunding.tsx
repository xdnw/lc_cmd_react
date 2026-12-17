import { lazy, Suspense, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { ResourceBreakdownMatrix } from "@/components/ui/ResourceBreakdownPanel";
import { formatResourceMapText } from "@/components/ui/resourceMap";
import { COMMANDS } from "@/lib/commands";
import { getScopeGeneration, useScopeGeneration } from "@/lib/sessionScope";
import { useQueryClient } from "@tanstack/react-query";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { growthNationArgs, readGrowthNation } from "./growthCostModel";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";
import { GrantList } from "./PersonalEconomyContinuation";
import GrantFundingRequest from "./GrantFundingRequest";
import { requestedAmounts } from "./grantFundingRequestModel";
import { returnedStockpile, type ResourceAmounts } from "./personalEconomyResults";
import { fundingCost, fundingShortfall, shortfallWithdrawal, type GrowthFundingQuote } from "./growthFundingModel";

const Bank = lazy(() => import("@/pages/balance"));
const resourceKeys = COMMANDS.options.ResourceType.options;
const vector = (amounts: ResourceAmounts) => resourceKeys.map(key => amounts[key.toLowerCase()] ?? 0);
const completed = (result?: CommandActionResult) => !!result && !result.interruption &&
    (result.status === "output" || result.status === "success");

function Comparison({ quote, nationId, name, guild, generation }: {
    quote: GrowthFundingQuote; nationId: number; name: string; guild: string; generation: number;
}) {
    const { showDialog } = useDialog();
    const [grantOpen, setGrantOpen] = useState(false);
    const [grantBusy, setGrantBusy] = useState(false);
    const [checkingGoal, setCheckingGoal] = useState(false);
    const [goalError, setGoalError] = useState("");
    const client = useQueryClient();
    const [stale, setStale] = useState(false);
    const actor = "nation:" + nationId;
    const stock = useCommandExecution({ command: "nation stockpile", values: { nationOrAlliance: actor },
        onStart: () => setStale(false) });
    const grants = useCommandExecution({ command: "grant_template list", values: { category: quote.goal.kind.toUpperCase(), listDisabled: "true" } });
    const parsed = completed(stock.latestResult) ? returnedStockpile(stock.messages) : undefined;
    const holdings = parsed?.title === name + " stockpile" ? parsed.stockpile : undefined;
    const shortfall = holdings && fundingShortfall(quote.cost, holdings);
    const missing = shortfall && Object.values(shortfall).some(amount => amount > 0);
    const draft = shortfall && shortfallWithdrawal(shortfall);
    const resources = resourceKeys.map((key, index) => ({ key, label: key[0] + key.slice(1).toLowerCase(), index }))
        .filter(resource => quote.cost[resource.key.toLowerCase()] > 0);
    const copyRequest = () => [quote.label, "Quoted cost: " + formatResourceMapText(quote.cost),
        ...(shortfall && !stale ? ["Stockpile shortfall: " + formatResourceMapText(shortfall)] : [])].join("\n");
    const grantOutput = <RenderResponse key={grants.runId} jsonArr={grants.messages} result={grants.latestResult}
        generation={grants.generation} pending={grants.isPending} showDialog={showDialog} />;

    const goal = quote.goal;
    const templateRepresentable = goal.kind !== "infra" && goal.kind !== "land" || goal.cityId === undefined && Number.isInteger(goal.target);
    const openGrants = async () => {
        setGoalError("");
        if (goal.kind === "city") {
            setCheckingGoal(true);
            try {
                const result = await client.fetchQuery({ ...bulkQueryOptions(TABLE.endpoint, growthNationArgs(nationId), false, 0), retry: false });
                if (generation !== getScopeGeneration()) return;
                if (readGrowthNation(result.data, nationId).count !== goal.from) { setGoalError("City count changed. Recalculate your city cost."); return; }
            } catch { setGoalError("Could not check current city count. Try again."); return; }
            finally { setCheckingGoal(false); }
        }
        if (generation !== getScopeGeneration()) return;
        setGrantOpen(true);
        grants.run();
    };
    const nativeRequest = requestedAmounts(quote.cost) !== undefined;
    const requestAction = <GrantFundingRequest nationId={nationId} goal={quote.label} amount={quote.cost} shortfall={stale ? undefined : shortfall} disabled={grantBusy || grants.isPending || stock.isPending || checkingGoal} />;
    const discord = <div className="flex items-center flex-wrap gap-2">
        <a href={"https://discord.com/channels/" + guild} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            Ask in Discord <ExternalLink className="size-3" />
        </a>
        <BlockCopyButton getText={copyRequest} aria-label="Copy upgrade request details" title="Copy upgrade request details" />
    </div>;

    return <section className="min-w-0 space-y-1.5" aria-label="Upgrade funding">
        {holdings && shortfall && !stock.isPending && <>
            <div className="flex flex-wrap items-center justify-between gap-1">
                <strong className={"text-xs " + (stale ? "text-muted-foreground" : missing ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>
                    {stale ? "Previous stockpile" : missing ? "Stockpile shortfall" : "Covered by stockpile"}
                </strong>
                <Button size="sm" variant={stale ? "outline" : "ghost"} disabled={grantBusy || grants.isPending} onClick={stock.run}>Refresh stockpile</Button>
            </div>
            <div className="w-full min-w-0 [contain:inline-size]">
                <ResourceBreakdownMatrix resources={resources} resourceKeys={resourceKeys} label="Upgrade affordability" compact
                    columns={[
                        { key: "missing", label: "Shortfall", values: vector(shortfall), total: true },
                        { key: "cost", label: "Cost", values: vector(quote.cost) },
                        { key: "stock", label: "Stockpile", values: vector(holdings) },
                    ]} />
            </div>
        </>}
        {stock.isPending && holdings && <span className="text-xs text-muted-foreground">Checking stockpile…</span>}
        <div className="flex flex-wrap items-center gap-1">
            {!holdings && <Button size="sm" variant="outline" disabled={stock.isPending || grantBusy || grants.isPending || checkingGoal} onClick={stock.run}>
                {stock.isPending ? "Checking stockpile…" : "Compare stockpile"}
            </Button>}
            {!stock.isPending && !stale && missing && draft && <Button size="sm" variant="outline" disabled={grantBusy || grants.isPending || checkingGoal} onClick={() => {
                setStale(true);
                showDialog("Withdraw upgrade shortfall", <Suspense fallback={<p>Loading bank…</p>}>
                    <Bank withdrawalHandoff={{ nationId, guild, generation, draft }} />
                </Suspense>, { openInNewTab: true });
            }}>Withdraw shortfall</Button>}
            {templateRepresentable && <Button size="sm" variant={grantOpen ? "secondary" : "outline"} aria-expanded={grantOpen}
                disabled={stock.isPending || checkingGoal || grantBusy || grants.isPending} onClick={() => grantOpen ? setGrantOpen(false) : void openGrants()}>
                {checkingGoal ? "Checking…" : grantOpen ? "Hide grants" : "Find grants"} <ChevronDown aria-hidden="true" className={`size-3.5 ${grantOpen ? "rotate-180" : ""}`} />
            </Button>}
            {nativeRequest ? requestAction : discord}
        </div>
        {goalError && <p role="alert" className="text-xs text-destructive">{goalError}</p>}
        {grantOpen && <section className="min-w-0 border-t pt-1.5" aria-label="Matching grants">
            {completed(grants.latestResult) && grants.latestResult ?
                <GrantList result={grants.latestResult} actor={actor} nationName={name} goal={quote.goal}
                    onPendingChange={setGrantBusy} onGrantReadback={() => setStale(true)}>{grantOutput}</GrantList> : grantOutput}
            {!grants.isPending && !completed(grants.latestResult) && <Button size="sm" variant="outline" onClick={grants.run}>Reload templates</Button>}
        </section>}
        {stock.latestResult && !holdings && !stock.isPending && <div className="text-sm">
            {parsed && <p role="alert">Stockpile does not match your nation.</p>}
            <RenderResponse key={stock.runId} jsonArr={stock.messages} result={stock.latestResult}
                generation={stock.generation} showDialog={showDialog} />
        </div>}
    </section>;
}

export default function GrowthFunding({ nationId, quote }: { nationId: number; quote: GrowthFundingQuote }) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const generation = useScopeGeneration();
    const cost = fundingCost(quote.cost);
    if (!session?.guild || !session.nation_name || Number(session.nation) !== nationId || session.nation_valid === false ||
        scopePending || scopeUnavailable || !cost || !Object.keys(cost).length) return null;
    return <Comparison key={JSON.stringify([generation, session.guild, nationId, quote.goal, cost])}
        quote={{ ...quote, cost }} nationId={nationId} name={session.nation_name} guild={session.guild} generation={generation} />;
}
