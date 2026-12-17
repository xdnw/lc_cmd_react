import { Activity, ReactElement, useLayoutEffect, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
    buildSectionHeaderTabs,
    resolveAppRouteConfig,
    type AppRouteConfig,
} from "@/appRoutes";
import { useSession } from "@/components/api/SessionContext";
import CommandLauncher from "@/components/cmd/CommandLauncher";
import { parseCmdBrowserStateFromSearchParams } from "@/components/cmd/cmdBrowserState";
import { getSanitizedCommandSearch } from "@/components/cmd/commandBrowserNavigation";
import { CommandLauncherProvider, useCommandLauncher } from "@/components/cmd/CommandLauncherContext";
import Footer from "@/components/layout/footer.tsx";
import { PageHeaderProvider, useActivePageHeader } from "@/components/layout/PageHeaderContext";
import { PageSidebarProvider, useActivePageSidebar, useDefaultPageSidebar } from "@/components/layout/PageSidebarContext";
import { buildPrimarySidebarConfig } from "@/components/layout/primarySidebar";
import SidebarNav, { type SidebarNavConfig } from "@/components/layout/SidebarNav";
import { ThemeProvider } from "../ui/theme-provider";
import Navbar from "@/components/layout/navbar.tsx";
import { DialogProvider } from "./DialogContext";
import RecentPageKeepAlive from "./RecentPageKeepAlive";
import SectionHeader from "./SectionHeader";
import { Button } from "@/components/ui/button";
import Loading from "@/components/ui/loading";

function PageScaffold({
    routeConfigs,
    sectionTabs,
    showContextBar,
}: {
    routeConfigs: readonly AppRouteConfig[];
    sectionTabs: ReturnType<typeof buildSectionHeaderTabs>;
    showContextBar: boolean;
}) {
    const activeSidebar = useActivePageSidebar();
    const defaultSidebar = useDefaultPageSidebar();
    const activeHeader = useActivePageHeader();
    const primary = activeSidebar?.layout === "primary";
    // One persistent rail at most. A task-local map replaces the primary rail,
    // but never removes global navigation from the frame.
    const globalNavigation = primary ? activeSidebar : defaultSidebar;

    return (
        <>
            <Navbar
                routeConfigs={routeConfigs}
                showContextBar={showContextBar}
                navigation={globalNavigation ? (
                    <SidebarNav mode="mobile" config={globalNavigation} className={primary ? "xl:hidden" : undefined} />
                ) : undefined}
            />
            <div className="flex min-h-0 grow">
                {activeSidebar ? (
                    <aside className={primary
                        ? "hidden w-50 shrink-0 border-r border-border/70 xl:block"
                        : "hidden w-52 shrink-0 border-r border-border/70 lg:block xl:w-56"}>
                        <div className="sticky top-2 px-1.5 py-1">
                            <SidebarNav config={activeSidebar} />
                        </div>
                    </aside>
                ) : null}

                <main className="min-w-0 grow">
                    <div className="space-y-2 px-2 py-2 lg:px-3">
                        <SectionHeader
                            tabs={sectionTabs}
                            navigation={activeSidebar && !primary ? <SidebarNav mode="mobile" config={activeSidebar} className="lg:hidden" /> : undefined}
                            title={activeHeader?.title}
                            summary={activeHeader?.summary}
                            actions={activeHeader?.actions}
                            content={activeHeader?.content}
                            className={activeHeader?.className}
                        />
                        <RecentPageKeepAlive routeConfigs={routeConfigs} />
                    </div>
                </main>
            </div>
        </>
    );
}

function PageShellContent({
    routeConfigs,
    pathname,
    showPrimaryNav,
    showContextBar,
    sectionTabs,
}: {
    routeConfigs: readonly AppRouteConfig[];
    pathname: string;
    showPrimaryNav: boolean;
    showContextBar: boolean;
    sectionTabs: ReturnType<typeof buildSectionHeaderTabs>;
}) {
    const defaultSidebar = useMemo(() => {
        if (!showPrimaryNav) {
            return null;
        }

        return buildPrimarySidebarConfig(routeConfigs, pathname);
    }, [pathname, routeConfigs, showPrimaryNav]);

    return (
        <PageSidebarProvider defaultSidebar={defaultSidebar}>
            <PageHeaderProvider>
                <PageScaffold routeConfigs={routeConfigs} sectionTabs={sectionTabs} showContextBar={showContextBar} />
            </PageHeaderProvider>
        </PageSidebarProvider>
    );
}

function CommandUrlSanitizer() {
    const location = useLocation();
    const navigate = useNavigate();
    const { rememberRouteDraft } = useCommandLauncher();
    // The current history entry may have arrived from a legacy/pasted
    // command URL. Preserve only non-argument route controls and an opaque
    // draft reference; never persist or rebind arbitrary argument values.
    useLayoutEffect(() => {
        const sanitized = getSanitizedCommandSearch(location.pathname, location.search);
        if (!sanitized) return;
        const incoming = new URLSearchParams(location.search);
        const draftId = location.state?.__lcCommandRouteDraft;
        const routeState = typeof draftId === "string"
            ? { __lcCommandRouteDraft: draftId }
            : !sanitized.commandRoute && incoming.has("q")
                ? rememberRouteDraft({ kind: "browser", state: parseCmdBrowserStateFromSearchParams(incoming) })
                : {};
        void navigate(
            { pathname: location.pathname, search: sanitized.search },
            { replace: true, state: {
                ...routeState,
                ...(sanitized.commandRoute ? { discardedCommandArgs: true } : {}),
            } },
        );
    }, [location.pathname, location.search, location.state, navigate, rememberRouteDraft]);

    return null;
}

function ScopedPageView({ routeConfigs }: { routeConfigs: readonly AppRouteConfig[] }): ReactElement {
    const { scopeVersion, scopePending, scopeUnavailable, isLoading, refetchSession } = useSession();
    const location = useLocation();

    const matchedRoute = useMemo(
        () => resolveAppRouteConfig(routeConfigs, location.pathname),
        [location.pathname, routeConfigs],
    );
    const sectionTabs = useMemo(
        () => buildSectionHeaderTabs(routeConfigs, location.pathname),
        [location.pathname, routeConfigs],
    );
    const shell = matchedRoute?.shell;
    const showContextBar = shell?.showContextBar !== false;
    const showPrimaryNav = shell?.showPrimaryNav !== false;

    if (scopeUnavailable) {
        return (
            <main className="min-h-screen flex flex-col items-center justify-center gap-3 px-4 text-center bg-background text-foreground">
                <h1 className="text-lg font-semibold">Could not verify your account and server</h1>
                <p className="text-sm text-muted-foreground">Check your connection before continuing.</p>
                <Button disabled={scopePending} onClick={refetchSession}>Retry</Button>
            </main>
        );
    }

    return (
        <>
            {/* Keep same-scope work mounted during a check, but inaccessible until
                authority is verified. A changed identity destroys the entire
                scope-owned tree, including hidden routes, dialogs and drafts. */}
            {!isLoading && (
                <Activity mode={scopePending ? "hidden" : "visible"}>
                    <div hidden={scopePending} inert={scopePending}>
                    <DialogProvider key={scopeVersion}>
                        <CommandLauncherProvider>
                            <CommandUrlSanitizer />
                            <div className="min-h-screen bg-background text-foreground flex flex-col">
                                <PageShellContent
                                    routeConfigs={routeConfigs}
                                    pathname={location.pathname}
                                    showPrimaryNav={showPrimaryNav}
                                    showContextBar={showContextBar}
                                    sectionTabs={sectionTabs}
                                />
                                <Footer />
                                <CommandLauncher />
                            </div>
                        </CommandLauncherProvider>
                    </DialogProvider>
                    </div>
                </Activity>
            )}
            {scopePending && (
                <main className="min-h-screen flex items-center justify-center gap-3 bg-background text-foreground" role="status">
                    <Loading variant="ripple" />
                    <span className="text-sm">Checking account and server…</span>
                </main>
            )}
        </>
    );
}

export default function PageView({ routeConfigs }: { routeConfigs: readonly AppRouteConfig[] }): ReactElement {
    return (
        <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
            <ScopedPageView routeConfigs={routeConfigs} />
        </ThemeProvider>
    );
}
