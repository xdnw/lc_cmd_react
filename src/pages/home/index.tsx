import { useCallback, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
    Activity, ArrowUpRight, BarChart3, ChevronRight, ChartNoAxesCombined, Coins,
    Crosshair, Network, Search, Swords, Table2, Terminal, UsersRound, X,
    Bell, ClipboardList, Landmark, Receipt, Settings, Shield, UserRound, Wallet,
    type LucideIcon,
} from "lucide-react";

import { buildAppSidebarSections, routeConfigs, type AppRouteLinkConfig } from "@/appRoutes";
import { useSession } from "@/components/api/SessionContext";
import { useCommandLauncher } from "@/components/cmd/CommandLauncherContext";
import { searchCommands } from "@/components/cmd/commandSearch";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { buildWarsConflictsUrl } from "@/lib/warsFrontend";
import { resourcePriceHref, TRADE_PRICES_LABEL } from "@/pages/view_table/resourcePriceModel";
import LoginPickerPage from "@/pages/login_picker";
import { CM, type BaseCommand } from "@/utils/Command";

type ToolGroup = "raid" | "world" | "analysis" | "utility" | "commands" | "member" | "economy" | "server";

type Tool = Pick<AppRouteLinkConfig, "requireGuild" | "additionalSearchParams"> & {
    group: ToolGroup;
    title: string;
    description: string;
    keywords?: string;
    to: string;
    icon: LucideIcon;
    external?: boolean;
};

type ToolDiscovery = Pick<Tool, "group" | "description" | "keywords" | "icon">;

// Public launch choices have different scope from the whole primary rail.
// Reuse its actual destinations and labels; provide only discovery-specific
// descriptions and vocabulary here. External published tools are independent.
const navigationItems = buildAppSidebarSections(routeConfigs, "/home").flatMap(section => section.items);

function routeTool(to: string, discovery: ToolDiscovery): Tool | undefined {
    const item = navigationItems.find(item => item.to === to);
    if (!item) return undefined;
    return {
        ...discovery,
        title: item.label,
        to: item.to,
        requireGuild: item.requireGuild,
        additionalSearchParams: item.additionalSearchParams,
    };
}

const tools = [
    routeTool("/raid", { group: "raid", description: "Compare targets by estimated loot", keywords: "raid finder find raids raiding nations targets compare targets and estimated loot treasure bounty unprotected", icon: Crosshair }),
    routeTool("/alliances", { group: "world", description: "Find alliances and their members", keywords: "alliance directory lookup search alliances members acronym", icon: UsersRound }),
    { group: "world" as const, title: "Alliance Conflicts", description: "War statistics, past & present", keywords: "explore current and past alliance war statistics history losses damage conflict", to: buildWarsConflictsUrl(), external: true, icon: Swords },
    { group: "world" as const, title: "Treaty History", description: "Alliance ties over time", keywords: "trace how alliances and treaties changed over time diplomacy relations map", to: "https://treaty.locutus.link", external: true, icon: Network },
    { group: "analysis" as const, title: TRADE_PRICES_LABEL, description: "Buy/sell prices, history & alerts", keywords: "compare resource buy and sell prices inspect history and set alerts market resources trade price buy sell volume alerts", to: resourcePriceHref(), icon: Coins },
    routeTool("/custom_table", { group: "analysis", description: "Custom nation & alliance data", keywords: "build custom tables of nations alliances and game data table builder spreadsheet columns metrics compare", icon: Table2 }),
    routeTool("/edit_graph", { group: "analysis", description: "Compare metrics over time", keywords: "visualize and compare graphs charts chart viewer historical statistics nation alliance", icon: ChartNoAxesCombined }),
    routeTool("/edit_ranking", { group: "analysis", description: "Rank by chosen metrics", keywords: "rank nations and alliances by chosen metrics leaderboard ranking top score", icon: BarChart3 }),
    routeTool("/multi-patterns", { group: "utility", description: "Compare shared network patterns or check a nation", keywords: "investigate evidence of linked nation accounts multi checker account uid unusual activity alliance networks", icon: UsersRound }),
    routeTool("/status", { group: "utility", description: "Service health & tasks", keywords: "check service health and background tasks status data updates latency", icon: Activity }),
    routeTool("/commands", { group: "commands", description: "Browse commands & options", keywords: "browse Locutus commands and their options command browser bot help", icon: Terminal }),
].filter((tool): tool is Tool => tool !== undefined);

// Keep the ordinary directory compact; discover the remaining real destinations
// through search, using exactly the same route and server requirements as the rail.
const searchOnlyTools = [
    routeTool("/war", { group: "world", description: "Find enemy nations within war range", keywords: "war finder enemy targets find war targets", icon: Swords }),
    routeTool("/damage", { group: "world", description: "Compare enemy targets by estimated damage", keywords: "damage finder find damage targets infrastructure damage", icon: Crosshair }),
    routeTool("/spy", { group: "world", description: "Find espionage and intel targets", keywords: "spy finder spy targets espionage targets intelligence operations", icon: Crosshair }),
    routeTool("/guild_member", { group: "member", description: "Your nation, bank, and active wars", keywords: "member overview dashboard my nation economy military", icon: UserRound }),
    routeTool("/announcements", { group: "member", description: "Read announcements sent to you", keywords: "announcements notices messages", icon: Bell }),
    routeTool("/balance", { group: "member", description: "Your deposits, balances and held funds", keywords: "my bank account balance escrow warchest funds", icon: Wallet }),
    routeTool("/grant_requests", { group: "economy", description: "Submit or review funding requests", keywords: "request funding grants approval pending", icon: Landmark }),
    routeTool("/records", { group: "economy", description: "Your transaction history", keywords: "bank records ledger deposits withdrawals transfers receipts", icon: Receipt }),
    routeTool("/tax_expenses", { group: "economy", description: "Compare tax brackets, income, expenses and net", keywords: "tax rates receipts revenue tax expenses member taxes tax brackets", icon: Coins }),
    routeTool("/tax_expenses/by_time", { group: "economy", description: "Compare tax income, expenses and net over time", keywords: "tax history trends receipts time period revenue", icon: ChartNoAxesCombined }),
    routeTool("/war/assignments", { group: "world", description: "Prepare and validate war and spy sheets", keywords: "assignments sheets war targets spy sheet", icon: ClipboardList }),
    routeTool("/war/blitz", { group: "world", description: "Plan coordinated war assignments", keywords: "blitz planner coordinated attack declare war plan", icon: Swords }),
    routeTool("/nation", { group: "analysis", description: "Look up a known nation", keywords: "nation profile nation lookup find nation", icon: UserRound }),
    routeTool("/members", { group: "member", description: "Browse alliance members and applicants", keywords: "roster member list applicants internal affairs alliance", icon: UsersRound }),
    routeTool("/conflicts", { group: "world", description: "Browse featured and temporary conflicts", keywords: "conflict temporary featured war statistics", icon: Swords }),
    routeTool("/settings", { group: "server", description: "Configure Locutus for this Discord server", keywords: "guild settings server configuration bot settings", icon: Settings }),
    routeTool("/roles", { group: "server", description: "Discord role aliases and autorole settings", keywords: "guild roles role registration alias autorole permissions", icon: Shield }),
    routeTool("/coalitions", { group: "server", description: "Edit coalition membership and policy", keywords: "coalitions alliances groups allies enemies raid policy", icon: Network }),
].filter((tool): tool is Tool => tool !== undefined);

function matchesTool(tool: Tool, query: string): boolean {
    if (!query.trim()) return true;
    if (query.trimStart().startsWith("/")) return false;
    const terms = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const words = [tool.title, tool.description, tool.keywords ?? ""].join(" ").toLowerCase().match(/[a-z0-9]+/g) ?? [];
    return terms.length > 0 && terms.every(term => words.some(word => word.startsWith(term)));
}

const toolLinkClass = "no-underline! text-inherit! transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring hover:bg-accent/65";

function ToolLink({ tool, className, children, label }: { tool: Tool; className: string; children: ReactNode; label?: string }) {
    const classes = `${toolLinkClass} ${className}`;
    return tool.external
        ? <a href={tool.to} className={classes} aria-label={label}>{children}</a>
        : <ContextPreservingLink to={tool.to} requireGuild={tool.requireGuild}
            additionalSearchParams={tool.additionalSearchParams} className={classes} aria-label={label}>{children}</ContextPreservingLink>;
}

function ToolRow({ tool }: { tool: Tool }) {
    const Icon = tool.icon;
    const raid = tool.group === "raid";
    return (
        <li className="min-w-0">
            <ToolLink tool={tool} className={`group flex min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 pointer-coarse:min-h-12 ${raid
                ? "min-h-13 bg-primary/[0.08] hover:bg-primary/[0.14]"
                : "min-h-11"}`}>
                <span className={`grid size-8 shrink-0 place-items-center rounded-md ${raid ? "bg-primary/12 text-primary" : "text-primary"}`}>
                    <Icon aria-hidden="true" size={raid ? 25 : 20} strokeWidth={1.75} />
                </span>
                <span className="min-w-0 grow">
                    <span className={`block font-semibold leading-snug text-foreground ${raid ? "text-base" : "text-sm"}`}>{tool.title}</span>
                    <span className="block text-[13px] leading-snug text-muted-foreground">{tool.description}</span>
                </span>
                {tool.external ? <ArrowUpRight aria-hidden="true" size={15} className="shrink-0 text-muted-foreground" />
                    : <ChevronRight aria-hidden="true" size={15} className="shrink-0 text-muted-foreground group-hover:text-foreground" />}
            </ToolLink>
        </li>
    );
}

const groupHeadingClass = "mb-1.5 border-b border-border/80 pb-1.5 text-sm font-semibold text-foreground";
const directoryColumns = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-x-6";

const warTools = tools.filter(tool => tool.group === "raid" || tool.group === "world");
const analysisTools = tools.filter(tool => tool.group === "analysis");
const commandBrowser = tools.find(tool => tool.group === "commands");
const utilityTools = tools.filter(tool => tool.group === "utility");

const browserControlClass = "shrink-0 whitespace-nowrap px-2.5 text-sm pointer-coarse:h-10 no-underline! text-foreground!";

function BrowserControl({ searching, onBrowse }: { searching: boolean; onBrowse: () => void }) {
    const content = (
        <>
            <Terminal aria-hidden="true" className="shrink-0 text-primary" size={16} />
            <span className="min-[440px]:hidden">Commands</span>
            <span className="hidden min-[440px]:inline">{searching ? "Browse commands" : commandBrowser?.title}</span>
        </>
    );
    if (searching) {
        return <Button type="button" variant="outline" aria-label="Browse commands" aria-haspopup="dialog" onClick={onBrowse} className={browserControlClass}>{content}</Button>;
    }
    if (!commandBrowser) return null;
    return (
        <Button asChild variant="outline" className={browserControlClass}>
            <ContextPreservingLink to={commandBrowser.to} requireGuild={commandBrowser.requireGuild}
                additionalSearchParams={commandBrowser.additionalSearchParams} aria-label={commandBrowser.title}>{content}</ContextPreservingLink>
        </Button>
    );
}

function PublicDirectory() {
    return (
        <div className="space-y-3">
            <div className={`${directoryColumns} gap-y-3`}>
                <section aria-labelledby="home-war">
                    <h2 id="home-war" className={groupHeadingClass}>War &amp; diplomacy</h2>
                    <ul className="divide-y divide-border/45">
                        {warTools.map(tool => <ToolRow key={tool.to} tool={tool} />)}
                    </ul>
                </section>
                <section aria-labelledby="home-analysis">
                    <h2 id="home-analysis" className={groupHeadingClass}>Game data &amp; markets</h2>
                    <ul className="divide-y divide-border/45">
                        {analysisTools.map(tool => <ToolRow key={tool.to} tool={tool} />)}
                    </ul>
                </section>
            </div>
            <ul aria-label="Utilities" className={`${directoryColumns} border-t border-border/80 pt-1 gap-y-0`}>
                {utilityTools.map(tool => <ToolRow key={tool.to} tool={tool} />)}
            </ul>
        </div>
    );
}

function CommandMatch({ command, onSelect }: { command: BaseCommand; onSelect: (path: string) => void }) {
    const path = command.getPathString();
    const select = useCallback(() => onSelect(path), [onSelect, path]);

    return (
        <li className="grid min-h-10 grid-cols-[2rem_minmax(0,1fr)] items-center gap-2.5 px-2 py-1.5 pointer-coarse:min-h-12">
            <Terminal aria-hidden="true" size={18} className="justify-self-center text-muted-foreground" />
            <div className="grid min-w-0 gap-0.5 lg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)] lg:items-center lg:gap-5">
                <button type="button" onClick={select} className="min-h-7 pointer-coarse:min-h-10 min-w-0 break-words rounded-sm text-left font-mono text-sm font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                    /{path}
                </button>
                <div className="line-clamp-2 text-[13px] text-muted-foreground">
                    <MarkupRenderer content={command.getDescShort()} />
                </div>
            </div>
        </li>
    );
}

const COMMAND_MATCH_LIMIT = 4;

export default function Home() {
    const { state } = useLocation();
    const { session, scopePending, scopeUnavailable } = useSession();
    const { openBrowser, openCommand } = useCommandLauncher();
    const allianceId = session?.nation_valid && !scopePending && !scopeUnavailable ? session.alliance : undefined;
    const showAuthNotice = state?.authNotice === "login-failed" || state?.authNotice === "logout-failed";
    const [query, setQuery] = useState("");
    const searchRef = useRef<HTMLInputElement>(null);
    const searching = query.trim().length > 0;
    const allCommands = useMemo(() => CM.getCommands(), []);
    const matchingTools = useMemo(() => {
        if (!searching) return [];
        const title = query.trim().toLowerCase();
        return [...tools, ...searchOnlyTools].filter(tool => matchesTool(tool, query))
            .sort((a, b) => Number(b.title.toLowerCase() === title) - Number(a.title.toLowerCase() === title));
    }, [query, searching]);
    const matchingCommands = useMemo(() => searching ? searchCommands(allCommands, query) : [], [allCommands, query, searching]);
    const handleQuery = useCallback((event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value), []);
    const clearQuery = useCallback(() => {
        setQuery("");
        searchRef.current?.focus();
    }, []);
    const browseCommands = useCallback(() => openBrowser({ query }), [openBrowser, query]);
    const selectCommand = useCallback((path: string) => openCommand(path, {}, null), [openCommand]);

    return (
        <div className="mx-auto max-w-[66rem] space-y-3 pb-4 pt-1 sm:space-y-4 sm:pt-3">
            {showAuthNotice ? <LoginPickerPage /> : null}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 items-center gap-2.5">
                    <img aria-hidden="true" alt="" src={`${import.meta.env.BASE_URL}pwa-192x192.png`} className="size-9 shrink-0 rounded-md" />
                    <div>
                        <h1 className="text-xl font-bold leading-tight tracking-tight sm:text-2xl">Locutus</h1>
                        <p className="text-[13px] leading-snug text-muted-foreground">Politics &amp; War companion</p>
                    </div>
                </div>
                {typeof allianceId === "number" && allianceId > 0 && (
                    <Link to={`/alliance/${allianceId}`} aria-label={`Your alliance: ${session?.alliance_name || allianceId}`}
                        className="inline-flex min-h-8 min-w-0 max-w-full items-center gap-2 rounded-md border border-border/80 px-2.5 py-1 pointer-coarse:min-h-10 text-sm no-underline! text-foreground! hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="shrink-0 text-muted-foreground">Your alliance</span>
                        <span className="min-w-0 break-words font-semibold">{session?.alliance_name || allianceId}</span>
                        <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-muted-foreground" />
                    </Link>
                )}
            </div>
            <section aria-label={searching ? "Tool search" : "Public tools"} className="space-y-3 sm:space-y-4">
                <div className="flex items-center gap-2">
                    <div role="search" className="relative min-w-0 grow basis-0">
                        <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-2 top-1/2 z-10 -translate-y-1/2 text-muted-foreground" />
                        <Input ref={searchRef} role="searchbox" aria-label="Find a tool or command" value={query} onChange={handleQuery}
                            placeholder="Tool or command" autoComplete="off" className={`pl-7 pointer-coarse:h-10 ${query ? "pr-8" : "pr-2"}`} />
                        {query && <Button type="button" variant="ghost" size="icon" aria-label="Clear search" onClick={clearQuery} className="absolute right-0.5 top-1/2 -translate-y-1/2 pointer-coarse:h-10"><X size={16} /></Button>}
                    </div>
                    <BrowserControl searching={searching} onBrowse={browseCommands} />
                </div>
                {!searching ? <PublicDirectory /> : matchingTools.length > 0 && (
                    <section aria-labelledby="home-tool-results">
                        <h2 id="home-tool-results" className={groupHeadingClass}>Matching tools</h2>
                        <ul className="divide-y divide-border/45">
                            {matchingTools.map(tool => <ToolRow key={tool.to} tool={tool} />)}
                        </ul>
                    </section>
                )}
            </section>
            {searching && (matchingCommands.length > 0 || matchingTools.length === 0) && (
                <section aria-labelledby="home-command-results">
                    <h2 id="home-command-results" className={groupHeadingClass}>Matching commands</h2>
                    {matchingCommands.length > 0 ? (
                        <ul className="divide-y divide-border/45">
                            {matchingCommands.slice(0, COMMAND_MATCH_LIMIT).map(command => <CommandMatch key={command.getPathString()} command={command} onSelect={selectCommand} />)}
                        </ul>
                    ) : <p className="px-2.5 py-4 text-sm text-muted-foreground">No matching tools or commands</p>}
                </section>
            )}
        </div>
    );
}
