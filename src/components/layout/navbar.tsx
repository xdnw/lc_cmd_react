import React, { useMemo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import {
  buildNavbarIconItems,
  getAppRouteLabel,
  getAppRoutePrimaryPath,
  getAppSectionEntry,
  resolveAppRouteConfig,
  type AppRouteConfig,
} from "@/appRoutes";
import { useSession } from "@/components/api/SessionContext";
import { useCommandLauncher } from "@/components/cmd/CommandLauncherContext";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { GuildContextControls } from "@/components/layout/GuildContextBar";
import { Button } from "@/components/ui/button";
import LazyIcon from "@/components/ui/LazyIcon";
import { ModeToggle } from "@/components/ui/mode-toggle.tsx";
import { cn } from "@/lib/utils";
import { hasToken } from "@/utils/Auth";

type BreadcrumbItem = {
  key: string;
  label: string;
  to?: string;
  requireGuild?: boolean;
  current?: boolean;
  hideOnMobile?: boolean;
};

function humanizeSegment(segment: string): string {
  return segment
    .replace(/[-_]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getCurrentBreadcrumbLabel(routeConfig: AppRouteConfig | null, pathname: string, search: string, actorNationId?: number): string | null {
  const routeLabel = getAppRouteLabel(routeConfig, search, { pathname, actorNationId });
  if (routeLabel) {
    return routeLabel;
  }

  const routeSegments = (routeConfig ? getAppRoutePrimaryPath(routeConfig) : pathname).split("/").filter(Boolean);
  const staticSegments = routeSegments.filter((segment) => !segment.startsWith(":"));
  const lastStaticSegment = staticSegments[staticSegments.length - 1];
  if (lastStaticSegment) {
    return humanizeSegment(lastStaticSegment);
  }

  const actualSegments = decodeURI(pathname).split("/").filter(Boolean);
  const lastActualSegment = actualSegments[actualSegments.length - 1];
  return lastActualSegment ? humanizeSegment(lastActualSegment) : null;
}

export function buildNavbarBreadcrumbItems(routeConfigs: readonly AppRouteConfig[], pathname: string, search = "", actorNationId?: number): BreadcrumbItem[] {
  const matchedRoute = resolveAppRouteConfig(routeConfigs, pathname);
  const items: BreadcrumbItem[] = [
    {
      key: "home",
      label: "Home",
      to: "/home",
    },
  ];

  const section = matchedRoute?.shell?.section;
  const sectionItem = getAppSectionEntry(routeConfigs, section);
  if (sectionItem && sectionItem.to !== "/home") {
    items.push({
      key: `section-${sectionItem.label.toLowerCase()}`,
      label: sectionItem.label,
      to: sectionItem.to,
      requireGuild: sectionItem.requireGuild,
    });
  }

  const currentLabel = getCurrentBreadcrumbLabel(matchedRoute, pathname, search, actorNationId);
  const lastItem = items[items.length - 1];

  if (currentLabel && currentLabel !== lastItem.label) {
    items.push({
      key: "current",
      label: currentLabel,
      current: true,
    });
  } else {
    lastItem.current = true;
    lastItem.to = undefined;
  }

  if (items.length > 2) {
    items[1].hideOnMobile = true;
  }

  return items;
}

function BreadcrumbLink({
  item,
  hideLabelOnMobile = false,
}: {
  item: BreadcrumbItem;
  hideLabelOnMobile?: boolean;
}) {
  const content = (
    <>
      {item.key === "home" ? <LazyIcon name="House" size={12} className="shrink-0" /> : null}
      <span className={cn("truncate", hideLabelOnMobile ? "hidden sm:inline" : undefined)}>{item.label}</span>
    </>
  );

  const baseClassName = cn(
    "inline-flex min-w-0 max-w-[14rem] items-center gap-1 rounded-md px-1.5 py-1 transition-colors",
    item.current ? "font-semibold text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
  );

  if (!item.to || item.current) {
    return (
      <span aria-current={item.current ? "page" : undefined} className={baseClassName}>
        {content}
      </span>
    );
  }

  return (
    <ContextPreservingLink
      to={item.to}
      requireGuild={item.requireGuild}
      aria-label={item.label}
      title={item.label}
      className={cn(baseClassName, "no-underline! text-muted-foreground! hover:text-foreground!", "min-h-8 pointer-coarse:min-h-10 max-sm:min-h-10", item.key === "home" && hideLabelOnMobile && "min-w-8 justify-center max-sm:min-w-10 pointer-coarse:min-w-10")}
    >
      {content}
    </ContextPreservingLink>
  );
}

function NavbarBreadcrumbs({ routeConfigs }: { routeConfigs: readonly AppRouteConfig[] }) {
  const location = useLocation();
  const { session, scopePending, scopeUnavailable } = useSession();
  const actorNationId = scopePending || scopeUnavailable ? undefined : session?.nation;
  const items = useMemo(
    () => buildNavbarBreadcrumbItems(routeConfigs, location.pathname, location.search, actorNationId),
    [location.pathname, location.search, routeConfigs, actorNationId],
  );

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex max-w-full min-w-0 items-center gap-0.5 text-sm text-muted-foreground">
        {items.map((item, index) => {
          const hiddenClassName = item.hideOnMobile ? "hidden lg:flex shrink-0" : item.current ? "flex min-w-0" : "flex shrink-0";

          return (
            <React.Fragment key={item.key}>
              {index > 0 ? (
                <li aria-hidden className={cn("items-center text-muted-foreground/70", hiddenClassName)}>
                  <LazyIcon name="ChevronRight" size={12} />
                </li>
              ) : null}
              <li className={cn("min-w-0", hiddenClassName)}>
                <BreadcrumbLink item={item} hideLabelOnMobile={item.key === "home" && items.length > 1} />
              </li>
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

function NavbarUtilityLinks({ routeConfigs, compact }: { routeConfigs: readonly AppRouteConfig[]; compact: boolean }) {
  const location = useLocation();
  const items = useMemo(
    () => buildNavbarIconItems(routeConfigs, location.pathname),
    [location.pathname, routeConfigs],
  );

  if (items.length === 0 || location.pathname === "/home") {
    return null;
  }

  return (
    <div className={cn("flex shrink-0 items-center gap-0.5", compact && "hidden sm:flex")}>
      {items.map((item) => (
        <Button
          key={item.key}
          asChild
          variant={item.active ? "secondary" : "ghost"}
          size="iconSm"
          className={cn(
            "size-8 shrink-0 rounded-md text-muted-foreground hover:text-foreground pointer-coarse:size-10 max-sm:size-10",
            item.active ? "text-foreground" : undefined,
          )}
        >
          <ContextPreservingLink
            to={item.to}
            requireGuild={item.requireGuild}
            preserveSearchParams={item.preserveSearchParams}
            additionalSearchParams={item.additionalSearchParams}
            aria-label={item.label}
            aria-current={item.active ? "page" : undefined}
            title={item.label}
          >
            <LazyIcon name={item.iconName} size={14} />
            <span className="sr-only">{item.label}</span>
          </ContextPreservingLink>
        </Button>
      ))}
    </div>
  );
}

function SearchLauncherTrigger() {
  const { openBrowser } = useCommandLauncher();

  const openCommandLauncher = React.useCallback(() => {
    openBrowser({ query: "" });
  }, [openBrowser]);

  return (
    <Button
      type="button"
      variant="outline"
      size="touch"
      id="navbar-search"
      onClick={openCommandLauncher}
      aria-label="Open command launcher"
      aria-haspopup="dialog"
      title="Find commands"
      className="h-8 shrink-0 gap-2 px-2 pointer-coarse:h-10 max-sm:h-10 max-sm:min-w-10 lg:px-3"
    >
      <LazyIcon name="Search" size={16} />
      <span className="hidden lg:inline">Find commands</span>
    </Button>
  );
}

function NavbarAuthShortcut({ showContextBar }: { showContextBar: boolean }) {
  const { session, isLoading, isFetching } = useSession();
  const tokenExists = hasToken();
  const isAuthenticated = tokenExists || Boolean(session);

  if (showContextBar && isAuthenticated) {
    return null;
  }

  if (isLoading || isFetching) {
    return null;
  }

  const to = isAuthenticated ? "/logout" : "/login";
  const label = isAuthenticated ? "Logout" : "Sign in";
  const iconName = isAuthenticated ? "LogOut" : "KeyRound";

  return (
    <Button asChild variant={isAuthenticated ? "ghost" : "default"} size="touch" className="h-8 shrink-0 px-2 pointer-coarse:h-10 max-sm:h-10 sm:px-3">
      <ContextPreservingLink to={to}>
        <LazyIcon name={iconName} size={14} className="hidden sm:inline" />
        <span>{label}</span>
      </ContextPreservingLink>
    </Button>
  );
}

export default function Navbar({
  routeConfigs,
  showContextBar,
  navigation,
}: {
  routeConfigs: readonly AppRouteConfig[];
  showContextBar: boolean;
  navigation?: ReactNode;
}) {
  const { pathname } = useLocation();
  return (
    <header className="border-b border-border/70 bg-background">
      <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 lg:px-3">
        <div className="flex min-w-24 flex-1 items-center gap-1">
          {navigation}
          <div className="min-w-0 flex-1">
            <NavbarBreadcrumbs routeConfigs={routeConfigs} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <NavbarUtilityLinks routeConfigs={routeConfigs} compact={Boolean(navigation)} />
          {pathname !== "/home" && <SearchLauncherTrigger />}
          <div className="[&_button]:size-8 max-sm:[&_button]:size-10 pointer-coarse:[&_button]:size-10"><ModeToggle /></div>
          <NavbarAuthShortcut showContextBar={showContextBar} />
        </div>
        {showContextBar ? (
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1 empty:hidden pointer-coarse:[&_button]:min-h-10 pointer-coarse:[&_button]:min-w-10 pointer-coarse:[&_.ui-button]:min-h-10 max-sm:[&_button]:min-h-10 max-sm:[&_button]:min-w-10 max-sm:[&_.ui-button]:min-h-10">
            <GuildContextControls />
          </div>
        ) : null}
      </div>
    </header>
  );
}
