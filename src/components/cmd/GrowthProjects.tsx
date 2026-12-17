import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { placeholder, placeholderWithArgs } from "@/lib/placeholders";
import PlaceholderTableDialogButton from "@/pages/custom_table/PlaceholderTableDialogButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResourceBreakdownMatrix, ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { ResourceMapCopyButton } from "@/components/ui/resourceMap";
import { PROJECTCOST } from "@/lib/endpoints";
import { COMMANDS } from "@/lib/commands";
import { bulkQueryOptions } from "@/lib/queries";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import type { JSONValue } from "@/lib/internaltypes";
import CommandDialogButton from "./CommandDialogButton";
import GrowthFunding from "./GrowthFunding";
import { cash, type GrowthNation } from "./growthCostModel";
import { projectDraft, projectFlags, projectName, projectQuoteArgs, projectRequirement, readProjectQuotes, type ProjectInitialValues, type ProjectQuote } from "./growthProjectModel";

const estimate = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const columns: ConfigColumns[] = [
    { title: "Project", index: 0, type: "string", width: 160, pinIdentity: true },
    { title: "Est. value", index: 1, type: "number", width: 132, align: "end",
        cell: value => ({ view: { kind: "money", text: estimate(Number(value)), value: Number(value) }, sortValue: Number(value) }) },
    { title: "Missing requirements", index: 2, type: "string", width: 215, narrowWidth: 132 },
];
const projectId = (row: JSONValue[]) => String(row[3]);
function ProjectDetails({ project, nationId, cities, current }: { project: ProjectQuote; nationId: number; cities: number; current: boolean }) {
    const resources = Object.entries(project.cost).filter(([, amount]) => amount > 0).map(([key, value]) => ({
        key: key.toLowerCase(), label: projectName(key), value,
    }));
    const resourceKeys = COMMANDS.options.ResourceType.options;
    const baseVector = resourceKeys.map(key => project.baseCost[key] ?? 0);
    const costVector = resourceKeys.map(key => project.cost[key] ?? 0);
    const discounted = baseVector.some((amount, i) => amount !== costVector[i]);
    return <div className="min-w-0 space-y-1.5 px-2 py-2 text-xs">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            <strong className="text-sm">{projectName(project.project)}</strong>
            {discounted && <span>Base {cash(project.baseValue)}</span>}
            {project.baseValue > project.value && <span className="text-emerald-700 dark:text-emerald-300">Save {cash(project.baseValue - project.value)}</span>}
        </div>
        {discounted ? <ResourceBreakdownMatrix label="Project cost" resourceKeys={resourceKeys}
            resources={resourceKeys.map((key, index) => ({ key: key.toLowerCase(), label: projectName(key), index }))
                .filter(({ index }) => baseVector[index] !== 0 || costVector[index] !== 0)}
            columns={[{ key: "base", label: "Base cost", values: baseVector }, { key: "quote", label: "With discounts", values: costVector, total: true }]} />
            : <ResourceBreakdownPanel title="Project cost" layout="strip" entries={resources} showEntryCount={false}
                headerActions={<ResourceMapCopyButton value={project.cost} label={<span className="text-xs">Copy</span>} />} />}
        <div className="flex flex-wrap gap-x-2 gap-y-1 text-muted-foreground">
            {(project.requiredCities > 0 || project.maxCities < 2147483647) && <span className={cities >= project.requiredCities && cities <= project.maxCities ? "" : "text-destructive"}>
                {project.requiredCities > 0 ? `${project.requiredCities}${project.maxCities < 2147483647 ? "–" + project.maxCities : "+"} cities` : project.maxCities < 2147483647 ? `Up to ${project.maxCities} cities` : "Any city count"}
            </span>}
            {project.requiredProjects.map(req => <span key={req} className={project.missingProjects.includes(req) ? "text-destructive" : ""}>
                {project.missingProjects.includes(req) ? "Needs " : "Has "}{projectName(req)}
            </span>)}
            {project.blockers.includes("Project ownership unavailable") && <span className="text-destructive">Ownership unknown</span>}
            {project.blockers.some(blocker => /^Project unavailable:/i.test(blocker)) && <span className="text-destructive">Unavailable project</span>}
            {!project.additionalRequirementsMet && <span className="text-destructive">Additional project requirements not met</span>}
            {project.freeSlots <= 0 && !project.owned && <span className="text-destructive">No free project slot</span>}
            {project.projectTurns > 0 && !project.owned && <span>{project.projectTurns} turns until next project</span>}
        </div>
        {current && !project.owned && <GrowthFunding nationId={nationId} quote={{ goal: { kind: "project", project: project.project }, cost: project.cost, label: projectName(project.project) }} />}
        {project.hasRoi && <CommandDialogButton title={`${projectName(project.project)} ROI estimate`} commandPath={["project", "roi"]}
            initialValues={{ nation: String(nationId), projects: project.project }}
            variant="outline" size="sm">Estimate ROI</CommandDialogButton>}
    </div>;
}

export default function GrowthProjects({ nation, initialValues, active = true }: { nation: GrowthNation; initialValues?: ProjectInitialValues; active?: boolean }) {
    const { session } = useSession();
    const ownNation = session?.nation_valid && Number(session.nation) === nation.id;
    const imported = useMemo(() => projectDraft(initialValues), [initialValues]);
    const [assumptions, setAssumptions] = useState(imported.assumptions);
    const [onlyImported, setOnlyImported] = useState(imported.selected.size > 0);
    const [showOwned, setShowOwned] = useState(imported.selected.size > 0);
    const [expanded, setExpanded] = useState<(string | number)[]>(imported.selected.size === 1 ? [...imported.selected] : []);
    const ownedFlags = { technologicalAdvancement: nation.policy.toUpperCase() === "TECHNOLOGICAL_ADVANCEMENT",
        governmentSupportAgency: nation.gsa, domesticAffairs: nation.bda };
    const args = projectQuoteArgs(nation.id, assumptions);
    const query = useQuery({ ...bulkQueryOptions(PROJECTCOST.endpoint, args, false, 0), enabled: active, retry: false, refetchOnWindowFocus: false, placeholderData: previous => previous });
    const quotes = useMemo(() => { try { return readProjectQuotes(query.data?.data, nation.id); } catch { return undefined; } }, [query.data, nation.id]);
    const byId = useMemo(() => new Map(quotes?.map(q => [q.project, q]) ?? []), [quotes]);
    const rows = useMemo(() => (quotes ?? []).filter(p => (showOwned || !p.owned) && (!onlyImported || imported.selected.has(p.project)))
        .map(p => [projectName(p.project), p.value, projectRequirement(p, nation.count), p.project] as JSONValue[]), [quotes, showOwned, onlyImported, imported.selected, nation.count]);
    const sheetArgs: ProjectInitialValues = { ...initialValues, nations: String(nation.id), projects: imported.unsupported ? imported.raw ?? "" : onlyImported ? [...imported.selected].join(",") : "",
        ...Object.fromEntries(projectFlags.map(({ key }) => [key, String(!!assumptions[key])])) };
    // A sheet identifier from a previous literal draft is not a safe default for this subject.
    delete sheetArgs.sheet;
    const metadata = quotes?.[0];
    const hasPolicy = ownedFlags.technologicalAdvancement || !!assumptions.technologicalAdvancement;
    return <div className="min-w-0 space-y-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="text-xs tabular-nums text-muted-foreground">
                {metadata && <><span className={metadata.freeSlots <= 0 ? "font-medium text-amber-700 dark:text-amber-300" : ""}>{metadata.freeSlots >= 0 ? `${metadata.freeSlots} free project ${metadata.freeSlots === 1 ? "slot" : "slots"}` : `${-metadata.freeSlots} ${metadata.freeSlots === -1 ? "project" : "projects"} over slot limit`}</span>{metadata.projectTurns > 0 && <span className="font-medium text-amber-700 dark:text-amber-300"> · {metadata.projectTurns} turns until next project</span>}</>}
            </div>
            <div className="flex items-center flex-wrap gap-1">
                <CommandDialogButton commandPath={["project", "cost"]} title="Project cost sheet"
                    initialValues={sheetArgs} variant="ghost" size="sm">Project cost sheet</CommandDialogButton>
                {ownNation && <a href="https://politicsandwar.com/nation/projects/" target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1 py-1 text-xs text-primary hover:underline">Projects in P&amp;W <ExternalLink className="size-3" /></a>}
            </div>
        </div>
        <details className="border-y border-border/60 py-1 text-xs">
            <summary className="cursor-pointer select-none font-medium leading-6 pointer-coarse:min-h-9">Discounts{hasPolicy ? " · Technological Advancement" : " · None"}
                {hasPolicy && (ownedFlags.governmentSupportAgency || assumptions.governmentSupportAgency) ? " · GSA" : ""}{hasPolicy && (ownedFlags.domesticAffairs || assumptions.domesticAffairs) ? " · BDA" : ""}</summary>
            <div className="space-y-1 pb-1">
                {projectFlags.map(({ key, label }) => <label key={key} className="flex items-center gap-2 min-h-7">
                    <Input type="checkbox" checked={ownedFlags[key] || !!assumptions[key]} disabled={ownedFlags[key]} onChange={e => setAssumptions(old => ({ ...old, [key]: e.target.checked }))} className="size-4 accent-primary" />
                    {label}{!hasPolicy && key !== "technologicalAdvancement" && <span className="text-muted-foreground">Requires TA</span>}{ownedFlags[key] ? <span className="text-muted-foreground">Current</span> : assumptions[key] ? <span className="text-muted-foreground">Assumed</span> : null}
                </label>)}
            </div>
        </details>
        {query.isPending ? <p role="status" className="text-xs text-muted-foreground py-2">Calculating project costs…</p> :
            !quotes || query.isError ? <div className="flex flex-wrap items-center gap-2 text-xs" role="alert">Project prices unavailable.
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
                <PlaceholderTableDialogButton title="Project base prices" typeName="Project" selection="*" columns={[
                    [placeholder("Project", "name"), "Project"],
                    [placeholderWithArgs("Project", "has", String(nation.id)), "Owned"],
                    [placeholder("Project", "cost"), "Base cost"],
                    [placeholder("Project", "getmarketvalue"), "Est. base value"],
                    [placeholder("Project", "requiredcities"), "Min. cities"],
                    [placeholder("Project", "requiredprojects"), "Prerequisites"],
                ]} variant="outline" size="sm">Base price catalog</PlaceholderTableDialogButton>
            </div> :
            <div className="min-w-0">
                {query.isFetching && <p role="status" className="text-xs text-muted-foreground">Updating prices — previous quote</p>}
                <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <label className="inline-flex items-center gap-1 py-1"><Input type="checkbox" className="size-4 accent-primary" checked={showOwned} onChange={e => setShowOwned(e.target.checked)} /> Show owned</label>
                    {imported.selected.size > 0 && <label className="inline-flex items-center gap-1 py-1"><Input type="checkbox" className="size-4 accent-primary" checked={onlyImported} onChange={e => setOnlyImported(e.target.checked)} /> Selected projects ({imported.selected.size})</label>}
                </div>
                <InMemoryDataTable columnsInfo={columns} data={rows} sort={{ idx: 0, dir: "asc" }} getRowId={projectId}
                    showIndexColumn={false} showFilters showExports showCustomize density="compact" searchLabel="Search projects"
                    rowDetailsMode="client" expandedRowIds={expanded} onExpandedRowIdsChange={setExpanded}
                    renderRowDetails={({ rawRow }) => {
                        const project = byId.get(projectId(rawRow));
                        return project ? <ProjectDetails project={project} nationId={nation.id} cities={nation.count} current={!query.isFetching && !query.isPlaceholderData} /> : null;
                    }} />
            </div>}
    </div>;
}
