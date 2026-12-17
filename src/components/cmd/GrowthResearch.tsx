import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ExternalLink } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { ResourceMapCopyButton } from "@/components/ui/resourceMap";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, useScopeGeneration } from "@/lib/sessionScope";
import { serializeMapEntries } from "./collectionInputNormalization";
import CommandDialogButton from "./CommandDialogButton";
import GrowthFunding from "./GrowthFunding";
import CommandActionButton, { type CommandActionResult } from "./CommandActionButton";
import { RenderResponse } from "./useCommandExecution";
import {
    editResearchTarget, moveResearchTargetEarlier, readResearchNation, researchChoice, researchCostArgs, researchDraftFromCommand,
    researchNationArgs, researchNationSelection, researchResultMatch, researchTotal, researchName as labelFor, type ResearchChoice,
    type ResearchDraft, type ResearchKind,
} from "./growthResearchModel";

const groups = [
    { label: "Ground", efficiency: "GROUND_EFFICIENCY", capacity: "GROUND_CAPACITY" },
    { label: "Air", efficiency: "AIR_EFFICIENCY", capacity: "AIR_CAPACITY" },
    { label: "Naval", efficiency: "NAVAL_EFFICIENCY", capacity: "NAVAL_CAPACITY" },
] as const;

type Values = Record<string, string | string[]>;
type Quote = { key: string; choice: ResearchChoice; doctrine: boolean; result: CommandActionResult };
type ResearchNation = ReturnType<typeof readResearchNation>;

function QuoteResult({ quote, current, nationId }: { quote: Quote; current: boolean; nationId: number }) {
    const { showDialog } = useDialog();
    const generation = useScopeGeneration();
    const content = quote.result.messages.filter(message => typeof message.content === "string").map(message => message.content).join("\n");
    const matches = researchResultMatch(content, quote.choice);
    const total = (quote.result.status === "success" || quote.result.status === "output") && matches === true ? researchTotal(content) : undefined;
    const native = <RenderResponse jsonArr={quote.result.messages} result={quote.result} generation={generation} showDialog={showDialog} />;
    const goalLabel = quote.choice.entries.map(({ kind, from, to }) => labelFor(kind) + " " + from + " → " + to).join(" · ");
    return <section aria-label="Research quote" className="space-y-1.5 border-t border-border/60 pt-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-xs font-medium">
                {!current ? "Previous quote: " : ""}{matches === false ? "Requested: " : ""}{goalLabel}
            </span>
            {total && <span className="text-xs text-muted-foreground">Est. value <strong className="text-lg font-semibold tabular-nums text-foreground">{total.worth}</strong></span>}
        </div>
        {matches === false && <p className="text-xs text-muted-foreground">Returned research levels or order differ. Review the calculation.</p>}
        {!current && <p className="text-xs text-muted-foreground">{quote.doctrine ? "Military Doctrine" : "No discount"}</p>}
        {total ? <>
            <ResourceBreakdownPanel title="Total resource cost" entries={Object.entries(total.resources).map(([key, value]) =>
                ({ key, label: key[0].toUpperCase() + key.slice(1), value }))} layout="strip" compact
                headerActions={<ResourceMapCopyButton value={total.map} label="" title="Copy total resource cost" />} />
            {current && <GrowthFunding nationId={nationId} quote={{ goal: { kind: "research", entries: quote.choice.entries },
                cost: total.resources, label: goalLabel }} />}
            <details className="text-xs">
                <summary className="cursor-pointer py-1 [@media(pointer:coarse)]:py-2">Cost by research</summary>
                <div className="text-sm">{native}</div>
            </details>
        </> : native}
    </section>;
}

function ResearchEditor({ nationId, nation, initialValues }: { nationId: number; nation: ResearchNation; initialValues?: Values }) {
    const initial = useMemo(() => researchDraftFromCommand(initialValues), [initialValues]);
    const [draft, setDraft] = useState<ResearchDraft>(() => initial.targets);
    const [doctrineOverride, setDoctrineOverride] = useState<boolean | undefined>(() => initial.doctrine);
    const [unsupported, setUnsupported] = useState(initial.unsupported);
    const [pending, setPending] = useState(false);
    const [quote, setQuote] = useState<Quote>();
    const generation = useScopeGeneration();
    const { session } = useSession();
    const ownNation = session?.nation_valid && Number(session.nation) === nationId;
    const doctrine = doctrineOverride ?? nation.doctrine;
    const choice = researchChoice(nation.levels, draft);
    const args = researchCostArgs(nationId, choice, doctrine);
    const key = JSON.stringify([nationId, nation.levels, args]);
    const issued = useRef<Omit<Quote, "result"> | undefined>(undefined);
    const edit = (kind: ResearchKind, target: string) => {
        setUnsupported(false);
        setDraft(old => editResearchTarget(old, nation.levels, kind, target));
    };
    const manual = {
        nation: researchNationSelection(nationId),
        end_level: unsupported ? initial.raw : serializeMapEntries(Object.entries(draft).filter(([, v]) => v !== "").map(([name, value]) => ({ [name]: value! }))),
        military_doctrine: String(doctrine),
    };
    const levelInput = (kind: ResearchKind) => {
        const current = nation.levels[kind];
        const raw = draft[kind] ?? String(current);
        const invalid = choice.invalid.includes(kind);
        return <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <span className="min-w-6 text-right tabular-nums text-muted-foreground" aria-label={`Current ${labelFor(kind)} level ${current}`}>{current}</span>
            <span aria-hidden="true" className="text-muted-foreground">→</span>
            <Input type="number" inputMode="numeric" min={current} max={20} step={1} aria-label={`${labelFor(kind)} target`}
                aria-invalid={invalid} value={raw} onChange={event => edit(kind, event.currentTarget.value)}
                className={`w-[3.5rem] shrink-0 px-1 tabular-nums sm:w-[4rem] ${invalid ? "border-destructive" : raw !== String(current) ? "border-primary/60 font-semibold" : ""}`} />
        </div>;
    };
    return <div className="space-y-2 text-sm">
        <fieldset disabled={pending} className="space-y-2">
            <table className="w-full border-collapse text-sm">
                <thead className="text-xs text-muted-foreground">
                    <tr className="border-b border-border/60 text-left">
                        <th className="py-1 font-normal">Research</th>
                        <th scope="col" className="py-1 font-medium" title="Reduce unit cost and increase daily buys">Efficiency</th>
                        <th scope="col" className="py-1 font-medium" title="Raise maximum unit count">Capacity</th>
                    </tr>
                </thead>
                <tbody>
                    {groups.map(group => <tr key={group.label} className="border-b border-border/40">
                        <th scope="row" className="py-1 text-left font-medium">{group.label}</th>
                        <td className="py-1 pr-1 sm:pr-2">{levelInput(group.efficiency)}</td>
                        <td className="py-1">{levelInput(group.capacity)}</td>
                    </tr>)}
                </tbody>
            </table>
            {unsupported && <p role="status" className="text-xs text-muted-foreground">The original targets use an advanced expression. Choose target levels here or open Custom research levels.</p>}
            {!!choice.invalid.length && <p role="alert" className="text-xs text-destructive">Targets must be whole levels between the current level and 20.</p>}
            {choice.entries.length > 1 && <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted-foreground">Research order</span>
                <ol aria-label="Research quote order" className="flex min-w-0 flex-wrap gap-1">
                    {choice.entries.map(({ kind }, index) => <li key={kind} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5">
                        <span className="font-medium text-muted-foreground tabular-nums">{index + 1}.</span> {labelFor(kind)}
                        {index > 0 && <Button type="button" size="icon" variant="ghost" className="size-6 [@media(pointer:coarse)]:size-9"
                            title={`Move ${labelFor(kind)} earlier`} aria-label={`Move ${labelFor(kind)} earlier`}
                            onClick={() => setDraft(old => moveResearchTargetEarlier(old, nation.levels, kind))}><ArrowUp className="size-3.5" /></Button>}
                    </li>)}
                </ol>
            </div>}
            <label className="flex items-center gap-2 text-xs leading-6 [@media(pointer:coarse)]:min-h-9">
                <Input type="checkbox" checked={doctrine} onChange={e => setDoctrineOverride(e.currentTarget.checked)}
                    className="size-4 shrink-0 accent-primary" />
                Military Doctrine <span className="text-muted-foreground">−5% {doctrine ? nation.doctrine ? "· current" : "· assumed" : nation.doctrine ? "· excluded" : ""}</span>
            </label>
        </fieldset>
        <div className="flex flex-wrap items-center gap-1.5">
            <CommandActionButton command={["research", "cost"]} args={args} label={choice.upgrades ? `Calculate ${choice.upgrades} ${choice.upgrades === 1 ? "level" : "levels"}` : "Calculate cost"}
                disabled={!choice.entries.length || !!choice.invalid.length || pending}
                classes="!ms-0 [@media(pointer:coarse)]:min-h-9" showResultDialog={false}
                onStart={() => { issued.current = { key, choice, doctrine }; }}
                onPendingChange={setPending} presentResult={result => {
                    if (issued.current && generation === getScopeGeneration()) setQuote({ ...issued.current, result });
                }} />
            <CommandDialogButton title="Research cost calculator" commandPath={["research", "cost"]} initialValues={manual}
                size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-9" disabled={pending}>Custom research levels</CommandDialogButton>
            {ownNation && <a href="https://politicsandwar.com/nation/military/research/" target="_blank" rel="noreferrer"
                className="ms-auto inline-flex items-center gap-1 text-xs text-primary hover:underline [@media(pointer:coarse)]:min-h-9">Research in P&amp;W <ExternalLink className="size-3" /></a>}
        </div>
        {pending && <p role="status" className="text-xs text-muted-foreground">Calculating…</p>}
        {quote && <QuoteResult nationId={nationId} quote={quote} current={quote.key === key} />}
    </div>;
}

export default function GrowthResearch({ nationId, initialValues, active = true }: {
    nationId: number; initialValues?: Values; active?: boolean;
}) {
    const scope = useScopeGeneration();
    const query = useQuery({ ...bulkQueryOptions(TABLE.endpoint, researchNationArgs(nationId), false), retry: false, refetchOnWindowFocus: false, enabled: active });
    const nation = useMemo(() => {
        try { return readResearchNation(query.data?.data, nationId); } catch { return undefined; }
    }, [query.data, nationId]);
    if (query.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading research…</p>;
    if (!nation || query.isError) {
        const draft = researchDraftFromCommand(initialValues);
        const args = { nation: researchNationSelection(nationId), end_level: draft.raw,
            ...(draft.doctrine === undefined ? {} : { military_doctrine: String(draft.doctrine) }) };
        return <div className="space-y-2">
            <p role="alert" className="text-sm">Research information unavailable.</p>
            <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
                <CommandDialogButton title="Research cost calculator" commandPath={["research", "cost"]} initialValues={args}
                    variant="outline" size="sm">Custom research levels</CommandDialogButton>
            </div>
        </div>;
    }
    return <ResearchEditor key={`${scope}:${nationId}`} nationId={nationId} nation={nation} initialValues={initialValues} />;
}
