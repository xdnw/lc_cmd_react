import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronRight, Menu, X } from "lucide-react";

import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { type SearchParamInput } from "@/components/layout/contextPreservingNavigation";
import { RAIL_SURFACE_CLASSNAME } from "@/components/layout/railSurface";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { LazyIconName } from "@/components/ui/IconManifest";
import LazyIcon from "@/components/ui/LazyIcon";
import { cn } from "@/lib/utils";

export type SidebarNavLayout = "cards" | "tree" | "primary";
export type SidebarNavStatus = "default" | "set" | "unset" | "warning" | "error" | "disabled";
export type SidebarNavTone = "section" | "subsection" | "item";

export interface SidebarNavQuickAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

export interface SidebarNavItem {
  id: string;
  label: string;
  title?: string;
  description?: ReactNode;
  meta?: ReactNode;
  iconName?: LazyIconName;
  badgeLabel?: string;
  badgeVariant?: string;
  active?: boolean;
  inActivePath?: boolean;
  disabled?: boolean;
  status?: SidebarNavStatus;
  tone?: SidebarNavTone;
  level?: number;
  to?: string;
  requireGuild?: boolean;
  preserveSearchParams?: readonly string[];
  additionalSearchParams?: Record<string, SearchParamInput>;
  onSelect?: () => void;
  quickAction?: SidebarNavQuickAction;
}

export interface SidebarNavConfig {
  ariaLabel?: string;
  layout?: SidebarNavLayout;
  eyebrow?: string;
  title?: string;
  subtitle?: ReactNode;
  headerMeta?: ReactNode;
  headerContent?: ReactNode;
  items: readonly SidebarNavItem[];
  emptyMessage?: string;
  mobileTriggerLabel?: string;
  mobileTriggerValue?: ReactNode;
  mobileButtonLabel?: string;
  mobileSheetTitle?: string;
  mobileSheetSubtitle?: ReactNode;
  className?: string;
  contentClassName?: string;
}

export interface SidebarNavProps {
  config: SidebarNavConfig;
  mode?: "desktop" | "mobile";
  className?: string;
}

function getStatusClasses(status: SidebarNavStatus | undefined): string {
  switch (status) {
    case "set":
      return "bg-emerald-500/80 ring-1 ring-emerald-500/20";
    case "unset":
      return "bg-transparent ring-1 ring-border/90";
    case "warning":
      return "bg-amber-500/80 ring-1 ring-amber-500/25";
    case "error":
      return "bg-destructive ring-1 ring-destructive/25";
    case "disabled":
      return "bg-muted-foreground/35 ring-1 ring-muted-foreground/15";
    default:
      return "bg-muted-foreground/60 ring-1 ring-muted-foreground/10";
  }
}

function getToneClasses(tone: SidebarNavTone | undefined): string {
  switch (tone) {
    case "section":
      return "text-[11px] font-semibold tracking-tight";
    case "subsection":
      return "text-[11px] font-medium";
    default:
      return "text-[12px]";
  }
}

function getActiveSidebarItem(items: readonly SidebarNavItem[]): SidebarNavItem | null {
  return items.find((item) => item.active) ?? items.find((item) => item.inActivePath) ?? null;
}

function CardSidebarItem({
  item,
  onNavigate,
}: {
  item: SidebarNavItem;
  onNavigate?: () => void;
}) {
  const handleSelect = useCallback(() => {
    item.onSelect?.();
    onNavigate?.();
  }, [item, onNavigate]);

  const isCurrent = Boolean(item.active);
  const itemClassName = cn(
    "group flex w-full flex-col gap-1 rounded-lg border px-2 py-2 text-left transition-colors",
    isCurrent
      ? "border-primary/30 bg-primary/8 text-foreground shadow-sm"
      : "border-border/70 bg-background/70 text-muted-foreground hover:border-border hover:bg-accent/55 hover:text-foreground",
    item.disabled ? "cursor-not-allowed opacity-50" : null,
  );

  const descriptionClassName = cn(
    "text-[11px] leading-4 text-muted-foreground group-hover:text-muted-foreground/90",
    item.iconName ? "pl-9" : null,
  );

  const content = (
    <>
      <span className="flex items-center gap-2">
        {item.iconName ? (
          <span
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
              isCurrent ? "border-primary/35 bg-primary/12 text-primary" : "border-border/70 bg-muted/55",
            )}
          >
            <LazyIcon name={item.iconName} size={16} />
          </span>
        ) : null}
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-sm font-medium">{item.label}</span>
          {item.badgeLabel ? <Badge variant={item.badgeVariant ?? "outline"}>{item.badgeLabel}</Badge> : null}
        </span>
      </span>
      {item.description ? <span className={descriptionClassName}>{item.description}</span> : null}
    </>
  );

  if (item.to && !item.disabled) {
    return (
      <ContextPreservingLink
        to={item.to}
        requireGuild={item.requireGuild}
        preserveSearchParams={item.preserveSearchParams}
        additionalSearchParams={item.additionalSearchParams}
        onClick={handleSelect}
        className={itemClassName}
      >
        {content}
      </ContextPreservingLink>
    );
  }

  return (
    <button type="button" disabled={item.disabled} onClick={handleSelect} className={itemClassName}>
      {content}
    </button>
  );
}

function TreeSidebarItem({
  item,
  onNavigate,
  registerItemRef,
  primary,
}: {
  item: SidebarNavItem;
  onNavigate?: () => void;
  registerItemRef: (id: string, node: HTMLElement | null) => void;
  primary: boolean;
}) {
  const isCurrent = Boolean(item.active);
  const isCurrentPath = Boolean(item.inActivePath);
  const isInteractive = Boolean((item.to && !item.disabled) || item.onSelect);
  const indent = `${(item.level ?? 0) * (primary ? 2 : 10)}px`;

  const handleRef = useCallback(
    (node: HTMLElement | null) => {
      registerItemRef(item.id, node);
    },
    [item.id, registerItemRef],
  );

  const handleSelect = useCallback(() => {
    item.onSelect?.();
    onNavigate?.();
  }, [item, onNavigate]);

  const handleQuickActionClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      item.quickAction?.onClick();
      onNavigate?.();
    },
    [item.quickAction, onNavigate],
  );

  const rowClassName = cn(
    "flex min-h-10 min-w-0 flex-1 items-center gap-1.5 px-1 text-left transition-colors md:min-h-6 md:pointer-coarse:min-h-10",
    primary ? "rounded-md text-sm" : cn(getToneClasses(item.tone), "max-md:text-sm md:pointer-coarse:text-sm"),
    isCurrent
      ? "bg-accent text-foreground"
      : isCurrentPath
        ? "bg-muted/35 text-foreground"
        : isInteractive
          ? "text-foreground/85 hover:bg-accent/55 hover:text-foreground"
          : "text-muted-foreground",
    item.disabled ? "cursor-not-allowed opacity-50" : null,
  );

  const rowContent = (
    <>
      {primary ? null : (
        <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", getStatusClasses(item.status))} />
      )}
      <span className={cn("min-w-0 flex-1", primary ? "whitespace-normal leading-tight" : "truncate")}>{item.label}</span>
      {item.meta ? <span className="shrink-0 text-[10px] text-muted-foreground">{item.meta}</span> : null}
    </>
  );

  return (
    <div
      className={cn(
        "group flex min-w-0 items-center gap-1",
        (item.level ?? 0) === 0 ? (primary ? undefined : "pt-0.5 first:pt-0") : null,
      )}
      style={{ paddingLeft: indent }}
    >
      {item.to && !item.disabled ? (
        <ContextPreservingLink
          ref={handleRef}
          to={item.to}
          title={item.title ?? item.label}
          aria-current={isCurrent ? "location" : undefined}
          requireGuild={item.requireGuild}
          preserveSearchParams={item.preserveSearchParams}
          additionalSearchParams={item.additionalSearchParams}
          onClick={handleSelect}
          className={cn(rowClassName, "cursor-pointer", primary && "no-underline! text-foreground! hover:text-foreground! px-1.5", primary && isCurrent && "bg-primary/12 text-primary! font-semibold")}
        >
          {rowContent}
        </ContextPreservingLink>
      ) : item.onSelect ? (
        <button
          ref={handleRef as (node: HTMLButtonElement | null) => void}
          type="button"
          title={item.title ?? item.label}
          aria-current={isCurrent ? "location" : undefined}
          disabled={item.disabled}
          onClick={handleSelect}
          className={cn(rowClassName, item.disabled ? null : "cursor-pointer")}
        >
          {rowContent}
        </button>
      ) : (
        <div ref={handleRef} title={item.title ?? item.label} className={rowClassName}>
          {rowContent}
        </div>
      )}

      {item.quickAction ? (
        <Button
          type="button"
          variant="ghost"
          size="iconSm"
          title={item.quickAction.label}
          aria-label={item.quickAction.label}
          disabled={item.quickAction.disabled}
          onClick={handleQuickActionClick}
          className={cn(
            "h-5 w-5 rounded-sm text-muted-foreground transition-opacity max-md:size-10 max-md:opacity-100 md:pointer-coarse:size-10 md:pointer-coarse:opacity-100",
            isCurrent || isCurrentPath ? "opacity-100" : "opacity-55 hover:opacity-100",
          )}
        >
          {item.quickAction.icon}
        </Button>
      ) : null}
    </div>
  );
}

type PrimaryGroup = { heading?: SidebarNavItem; links: SidebarNavItem[] };

function groupPrimaryItems(items: readonly SidebarNavItem[]): PrimaryGroup[] {
  const groups: PrimaryGroup[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (item.tone === "section") {
      groups.push({ heading: item, links: [] });
    } else if (last?.heading && (item.level ?? 0) > 0) {
      last.links.push(item);
    } else {
      groups.push({ links: [item] });
    }
  }
  return groups;
}

function PrimarySidebarItems({
  items,
  expandedGroups,
  toggleGroup,
  onNavigate,
  registerItemRef,
}: {
  items: readonly SidebarNavItem[];
  expandedGroups: Readonly<Record<string, boolean>>;
  toggleGroup: (id: string, expanded: boolean) => void;
  onNavigate?: () => void;
  registerItemRef: (id: string, node: HTMLElement | null) => void;
}) {
  const id = useId();
  const handleToggle = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    toggleGroup(event.currentTarget.value, event.currentTarget.getAttribute("aria-expanded") === "true");
  }, [toggleGroup]);
  const renderItem = (item: SidebarNavItem) => (
    <TreeSidebarItem key={item.id} item={item} onNavigate={onNavigate} registerItemRef={registerItemRef} primary />
  );

  // Home is the discovery surface; keep navigation subordinate there and open only
  // the active/toggled groups in the touch drawer. At a desktop activity, expose
  // other routes up front, including in the fine-pointer Tools drawer.
  const expandInactiveByDefault = !items.some(item => item.to === "/home" && item.active)
    && (!onNavigate || window.matchMedia?.("(pointer: fine)")?.matches === true);

  return (
    <div className="space-y-1 p-1 md:space-y-0.5 md:pointer-coarse:space-y-1">
      {groupPrimaryItems(items).map(({ heading, links }) => {
        if (!heading) return links.map(renderItem);
        const active = Boolean(heading.inActivePath || links.some(item => item.active || item.inActivePath));
        const expanded = active || (expandedGroups[heading.id] ?? expandInactiveByDefault);
        const panelId = `${id}-${heading.id}`;
        const headingClassName = "flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm font-semibold md:min-h-6 md:pointer-coarse:min-h-10";
        return (
          <div key={heading.id}>
            {active ? (
              <div className={cn(headingClassName, "text-foreground")}>{heading.label}</div>
            ) : (
              <button
                type="button"
                className={cn(headingClassName, "text-foreground/85 hover:bg-accent/55 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring")}
                aria-expanded={expanded}
                aria-controls={panelId}
                value={heading.id}
                onClick={handleToggle}
              >
                <span className="min-w-0 flex-1">{heading.label}</span>
                <ChevronRight size={16} aria-hidden="true" className={cn("shrink-0 text-muted-foreground transition-transform", expanded && "rotate-90")} />
              </button>
            )}
            <div id={panelId} hidden={!expanded} className="ml-1.5 border-l border-border pl-1">
              {links.map(renderItem)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SidebarNavContent({
  config,
  onNavigate,
  expandedGroups,
  toggleGroup,
}: {
  config: SidebarNavConfig;
  onNavigate?: () => void;
  expandedGroups: Readonly<Record<string, boolean>>;
  toggleGroup: (id: string, expanded: boolean) => void;
}) {
  const layout = config.layout ?? "cards";
  const primary = layout === "primary";
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});
  const activeItem = useMemo(() => getActiveSidebarItem(config.items), [config.items]);
  const registerItemRef = useCallback((id: string, node: HTMLElement | null) => {
    itemRefs.current[id] = node;
  }, []);

  useEffect(() => {
    if (layout === "cards" || !activeItem?.id) {
      return;
    }

    itemRefs.current[activeItem.id]?.scrollIntoView({ block: "nearest" });
  }, [activeItem?.id, layout]);

  const hasHeader = Boolean(config.eyebrow || config.title || config.subtitle || config.headerMeta || config.headerContent);
  const hasHeaderSummary = Boolean(config.eyebrow || config.title || config.subtitle || config.headerMeta);
  const navClassName = cn(
    layout === "cards" ? cn(RAIL_SURFACE_CLASSNAME, "p-2") : "flex h-full min-h-0 w-full flex-col",
    config.className,
  );

  const contentClassName = layout === "cards"
    ? cn("min-h-0 flex-1 space-y-2 overflow-y-auto", hasHeader ? "pt-2" : null, config.contentClassName)
    : cn(
      "min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-0.5 py-0.5",
      onNavigate ? undefined : hasHeader ? "max-h-[calc(100dvh-8rem)]" : "max-h-[calc(100dvh-4rem)]",
      config.contentClassName,
    );

  return (
    <nav aria-label={config.ariaLabel ?? config.title ?? "Section navigation"} className={navClassName}>
      {hasHeader ? (
        <div className={cn("border-b border-border/70", layout === "cards" ? "px-1 pb-2" : "px-2 py-1.5")}>
          {hasHeaderSummary ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  {config.eyebrow ? (
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      {config.eyebrow}
                    </div>
                  ) : null}
                  {config.title ? <div className="pt-1 text-sm font-medium text-foreground">{config.title}</div> : null}
                </div>
                {config.headerMeta ? <div className="shrink-0">{config.headerMeta}</div> : null}
              </div>
              {config.subtitle ? <div className="pt-1 text-[11px] leading-4 text-muted-foreground">{config.subtitle}</div> : null}
            </>
          ) : null}
          {config.headerContent ? <div className={cn(hasHeaderSummary ? "pt-2" : null)}>{config.headerContent}</div> : null}
        </div>
      ) : null}

      <div className={contentClassName}>
        {config.items.length > 0 ? (
          layout === "cards" ? (
            config.items.map((item) => <CardSidebarItem key={item.id} item={item} onNavigate={onNavigate} />)
          ) : primary ? (
            <PrimarySidebarItems items={config.items} expandedGroups={expandedGroups} toggleGroup={toggleGroup}
              onNavigate={onNavigate} registerItemRef={registerItemRef} />
          ) : (
            <div className="space-y-0.5">
              {config.items.map((item) => (
                <TreeSidebarItem
                  key={item.id}
                  item={item}
                  onNavigate={onNavigate}
                  registerItemRef={registerItemRef}
                  primary={primary}
                />
              ))}
            </div>
          )
        ) : (
          <div className={cn("text-[11px] text-muted-foreground", layout === "cards" ? "px-1 py-2" : "px-1 py-2")}>
            {config.emptyMessage ?? "No sections available."}
          </div>
        )}
      </div>
    </nav>
  );
}

export default function SidebarNav({
  config,
  mode = "desktop",
  className,
}: SidebarNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = useCallback((id: string, expanded: boolean) => {
    setExpandedGroups(current => ({ ...current, [id]: !expanded }));
  }, []);
  const activeItem = useMemo(() => getActiveSidebarItem(config.items), [config.items]);
  const closeMobileSidebar = useCallback(() => {
    setMobileOpen(false);
  }, []);

  useEffect(() => {
    if (mode !== "mobile" || !mobileOpen) return;
    // Callers control the responsive breakpoint (global and local rails differ).
    // Close only when this actual trigger disappears, not at an unrelated width.
    const closeIfHidden = () => {
      if (!triggerRef.current?.getClientRects().length) closeMobileSidebar();
    };
    window.addEventListener("resize", closeIfHidden);
    return () => window.removeEventListener("resize", closeIfHidden);
  }, [mobileOpen, mode, closeMobileSidebar]);

  if (mode === "mobile") {
    const primary = config.layout === "primary";
    const localLabel = config.mobileButtonLabel ?? config.title ?? "Navigate";
    const localValue = config.mobileTriggerValue ?? activeItem?.label ?? localLabel;
    const localName = typeof localValue === "string" && localValue !== localLabel ? `${localLabel}: ${localValue}` : localLabel;
    return (
      <div className={cn("min-w-0 shrink-0", className)}>
        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogPrimitive.Trigger asChild>
            {primary ? (
              <Button ref={triggerRef} type="button" variant="ghost" size="md"
                aria-label="Browse tools" title="Browse tools"
                className="h-8 gap-1.5 px-2 text-foreground max-sm:h-10 max-sm:min-w-10 pointer-coarse:h-10 pointer-coarse:min-w-10">
                <Menu size={18} aria-hidden="true" />
                <span className="hidden min-[360px]:inline">Tools</span>
              </Button>
            ) : (
              <Button ref={triggerRef} type="button" variant="outline" size="md"
                aria-label={localName} title={localName}
                className="h-8 max-w-[min(11rem,45vw)] gap-1 px-2 max-sm:h-10 pointer-coarse:h-10 [&>span]:min-w-0">
                <Menu size={14} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate">{localLabel}{localValue !== localLabel ? <> · {localValue}</> : null}</span>
                <ChevronRight size={12} className="shrink-0" aria-hidden="true" />
              </Button>
            )}
          </DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
            <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[min(21rem,90vw)] flex-col gap-1 border-r border-border bg-background p-2 shadow-xl">
              <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1">
                <div className="min-w-0">
                  <DialogPrimitive.Title className="text-base font-semibold text-foreground">
                    {config.mobileSheetTitle ?? config.title ?? "Navigation"}
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="truncate text-sm text-muted-foreground">
                    {config.mobileSheetSubtitle ?? config.subtitle ?? "Navigate this view"}
                  </DialogPrimitive.Description>
                </div>
                <DialogPrimitive.Close asChild>
                  <Button type="button" variant="ghost" size="touch" aria-label="Close navigation">
                    <X size={18} aria-hidden="true" />
                  </Button>
                </DialogPrimitive.Close>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <SidebarNavContent config={config} onNavigate={closeMobileSidebar} expandedGroups={expandedGroups} toggleGroup={toggleGroup} />
              </div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </div>
    );
  }

  return (
    <div className={cn("h-full", className)}>
      <SidebarNavContent config={config} expandedGroups={expandedGroups} toggleGroup={toggleGroup} />
    </div>
  );
}
