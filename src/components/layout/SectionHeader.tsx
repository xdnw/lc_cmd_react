import { useLayoutEffect, useRef, type ReactNode } from "react";

import type { AppSectionHeaderTab } from "@/appRoutes";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { useActivePageSidebar } from "@/components/layout/PageSidebarContext";
import { cn } from "@/lib/utils";
import { tabItemClassName, tabStripClassName } from "@/components/ui/tabs";

function HeaderTabButton({ tab }: { tab: AppSectionHeaderTab }) {
  return (
    <ContextPreservingLink
      to={tab.to}
      requireGuild={tab.requireGuild}
      preserveSearchParams={tab.preserveSearchParams}
      additionalSearchParams={tab.additionalSearchParams}
      aria-current={tab.active ? "page" : undefined}
      className={cn(
        tabItemClassName(tab.active),
        "no-underline!",
        tab.active ? "text-foreground!" : "text-muted-foreground! hover:text-foreground!",
      )}
    >
      {tab.label}
    </ContextPreservingLink>
  );
}

function renderTitle(title: ReactNode): ReactNode {
  if (typeof title === "string") {
    return <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">{title}</h1>;
  }

  return title;
}

function renderSummary(summary: ReactNode): ReactNode {
  if (typeof summary === "string") {
    return <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{summary}</p>;
  }

  return summary;
}

export interface SectionHeaderProps {
  tabs?: readonly AppSectionHeaderTab[];
  navigation?: ReactNode;
  title?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  content?: ReactNode;
  className?: string;
}

export default function SectionHeader({
  tabs = [],
  navigation,
  title,
  summary,
  actions,
  content,
  className,
}: SectionHeaderProps) {
  // The Home catalog and primary navigation already expose this section.
  const onHome = tabs.some(tab => tab.active && tab.to === "/home");
  const visibleTabs = tabs.length > 1 && !onHome ? tabs : [];
  const sidebar = useActivePageSidebar();
  // The primary rail keeps the current section expanded on desktop. Custom
  // sidebars may replace those links; in that case retain the section strip.
  const tabsCoveredByRail = sidebar?.layout === "primary" && visibleTabs.every(tab =>
    sidebar.items.some(item => item.id === tab.key && item.to === tab.to),
  );
  const hasSummaryBlock = Boolean(title || summary || actions);
  const hasContent = Boolean(content);
  const tabsRef = useRef<HTMLDivElement>(null);
  const activeTabKey = visibleTabs.find(tab => tab.active)?.key;

  useLayoutEffect(() => {
    const rail = tabsRef.current;
    if (!rail || !activeTabKey) return;
    const revealCurrent = () => {
      const active = rail.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active || !rail.clientWidth) return;
      const viewportLeft = rail.getBoundingClientRect().left + rail.clientLeft;
      const viewportRight = viewportLeft + rail.clientWidth;
      const tab = active.getBoundingClientRect();

      // Scroll only this strip, not the page or the user's keyboard focus.
      if (tab.left < viewportLeft || tab.width > rail.clientWidth) {
        rail.scrollLeft += tab.left - viewportLeft;
      } else if (tab.right > viewportRight) {
        rail.scrollLeft += tab.right - viewportRight;
      }
    };

    revealCurrent();
    // The strip can also become visible when a desktop view narrows.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [activeTabKey]);

  if (!visibleTabs.length && !navigation && !hasSummaryBlock && !hasContent) {
    return null;
  }

  return (
    <header className={cn(
      "min-w-0 space-y-2",
      tabsCoveredByRail && !navigation && !hasSummaryBlock && !hasContent && "xl:hidden",
      !visibleTabs.length && navigation && !hasSummaryBlock && !hasContent && "lg:hidden",
      className,
    )}>
      {visibleTabs.length || navigation ? (
        <div className={cn(
          "flex min-w-0 items-center gap-2",
          tabsCoveredByRail && !navigation && "xl:hidden",
          !visibleTabs.length && navigation && "lg:hidden",
        )}>
          {visibleTabs.length ? (
            <div ref={tabsRef} className={cn("min-w-0 flex-1 overflow-x-auto", tabsCoveredByRail && "xl:hidden")}>
              <nav aria-label="Section routes" className={cn(tabStripClassName, "flex w-max max-w-none min-w-full flex-nowrap")}>
                {visibleTabs.map((tab) => (
                  <HeaderTabButton key={tab.key} tab={tab} />
                ))}
              </nav>
            </div>
          ) : null}
          {navigation}
        </div>
      ) : null}

      {hasSummaryBlock ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            {title ? renderTitle(title) : null}
            {summary ? renderSummary(summary) : null}
          </div>
          {actions ? <div className="min-w-0 max-w-full">{actions}</div> : null}
        </div>
      ) : null}
      {hasContent ? <div className="min-w-0">{content}</div> : null}
    </header>
  );

}
