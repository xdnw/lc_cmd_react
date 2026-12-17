import { useMemo, useRef, useState, type ReactNode } from "react";
import { PersonalPreferencesDialog } from "@/components/cmd/PersonalPreferences";

import { useSession } from "@/components/api/SessionContext";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import LazyIcon from "@/components/ui/LazyIcon";
import type { WebSession } from "@/lib/apitypes";
import { cn } from "@/lib/utils";
import { hasToken } from "@/utils/Auth";

type ContextAction = {
  label: string;
  to: string;
  requireGuild?: boolean;
  destructive?: boolean;
};

function buildAllianceLabels(names?: string[], ids?: number[]): string[] {
  const safeIds = ids ?? [];
  const safeNames = names ?? [];
  const maxLength = Math.max(safeIds.length, safeNames.length);

  return Array.from({ length: maxLength }, (_, index) => {
    const name = safeNames[index]?.trim();
    const id = safeIds[index];

    if (name && id) {
      return `${name} (${id})`;
    }
    if (name) {
      return name;
    }
    if (id) {
      return `Alliance ${id}`;
    }

    return "";
  }).filter(Boolean);
}

function getDiscordAction(session: WebSession | null): { label: string; destructive?: boolean } | null {
  if (!session?.nation || !session?.user) {
    return null;
  }

  if (!session.registered) {
    return { label: "Link Discord" };
  }

  if (session.registered_nation && session.registered_nation !== session.nation) {
    return { label: "Repair link", destructive: true };
  }

  return null;
}

function buildContextActions({
  hasGuild,
  hasAlliances,
  discordAction,
}: {
  hasGuild: boolean;
  hasAlliances: boolean;
  discordAction: { label: string; destructive?: boolean } | null;
}): ContextAction[] {
  const actions: ContextAction[] = [];

  if (hasGuild && !hasAlliances) {
    actions.push({
      label: "Alliance setup",
      to: "/settings",
      requireGuild: true,
      destructive: true,
    });
  }

  if (discordAction) {
    actions.push({
      label: discordAction.label,
      to: "/unregister",
      destructive: discordAction.destructive,
    });
  }

  return actions;
}

function ActionLinkButton({
  to,
  label,
  requireGuild = false,
  variant = "outline",
  className,
}: {
  to: string;
  label: string;
  requireGuild?: boolean;
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";
  className?: string;
}) {
  return (
    <Button asChild size="sm" variant={variant} className={className}>
      <ContextPreservingLink to={to} requireGuild={requireGuild}>
        {label}
      </ContextPreservingLink>
    </Button>
  );
}

function MenuDetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-2 py-1 text-sm">
      <span className="w-16 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 wrap-break-word text-foreground">{value}</span>
    </div>
  );
}

function MenuLinkItem({
  to,
  label,
  requireGuild = false,
}: {
  to: string;
  label: string;
  requireGuild?: boolean;
}) {
  return (
    <DropdownMenuItem asChild className="p-0">
      <ContextPreservingLink to={to} requireGuild={requireGuild} className="flex min-h-10 w-full items-center px-2 py-2 text-sm">
        {label}
      </ContextPreservingLink>
    </DropdownMenuItem>
  );
}

function GuildMenu({
  session,
  tokenExists,
  guildName,
  hasGuild,
  allianceLabels,
  delegateServerName,
  faServerName,
  maServerName,
}: {
  session: WebSession;
  tokenExists: boolean;
  guildName: string;
  hasGuild: boolean;
  allianceLabels: string[];
  delegateServerName?: string;
  faServerName?: string;
  maServerName?: string;
}) {
  const nationLabel = session.nation_name?.trim() || (session.nation ? `Nation ${session.nation}` : null);
  const allianceLabel = session.alliance_name?.trim() || (session.alliance ? `Alliance ${session.alliance}` : null);
  const discordStatus = !session.registered
    ? "Not linked"
    : session.registered_nation && session.nation && session.registered_nation !== session.nation
      ? "Needs repair"
      : "Linked";
  const showAccountLink = Boolean(session.nation || session.user);
  const discordName = session.user_name?.trim();
  const [preferencesFor, setPreferencesFor] = useState<string>();
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const preferenceScope = `${session.user}:${session.nation}:${session.guild}`;

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={accountTrigger}
        title={guildName}
        className={cn(
          buttonVariants({ variant: hasGuild ? "outline" : "secondary", size: "sm" }),
          "max-w-46 shrink-0 gap-1.5 px-2 sm:max-w-72",
        )}
      >
        {session.guild_icon ? (
          <img
            src={session.guild_icon}
            alt=""
            className="h-4 w-4 shrink-0 rounded-sm object-cover"
          />
        ) : null}
        <span className="truncate">{guildName}</span>
        {allianceLabels.length > 1 ? (
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
            · {allianceLabels.length} alliances
          </span>
        ) : null}
        <LazyIcon name="ChevronDown" size={12} className="shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[calc(100dvh-1rem)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto"
      >
        <DropdownMenuLabel className="wrap-break-word text-sm">{guildName}</DropdownMenuLabel>
        <MenuLinkItem to="/guild_select" label={hasGuild ? "Switch server" : "Select server"} />
        {hasGuild ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-muted-foreground">Registered alliances</DropdownMenuLabel>
            {allianceLabels.length ? allianceLabels.map((label) => (
              <div key={label} className="wrap-break-word px-2 py-1 text-sm">{label}</div>
            )) : (
              <div className="px-2 py-1 text-xs text-muted-foreground">None configured</div>
            )}
          </>
        ) : null}
        {delegateServerName || faServerName || maServerName ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Shared servers</DropdownMenuLabel>
            {delegateServerName ? <MenuDetailRow label="Delegate" value={delegateServerName} /> : null}
            {faServerName ? <MenuDetailRow label="FA" value={faServerName} /> : null}
            {maServerName ? <MenuDetailRow label="MA" value={maServerName} /> : null}
          </>
        ) : null}

        <DropdownMenuSeparator />
        <DropdownMenuLabel>Account</DropdownMenuLabel>
        {nationLabel ? <MenuDetailRow label="Nation" value={nationLabel} /> : null}
        {allianceLabel ? <MenuDetailRow label="Alliance" value={allianceLabel} /> : null}
        <MenuDetailRow label="Discord" value={discordName && discordStatus === "Linked" ? discordName : discordName ? `${discordName} · ${discordStatus}` : discordStatus} />

        <DropdownMenuSeparator />
        {session.user && session.user_valid !== false && <DropdownMenuItem onSelect={() => setPreferencesFor(preferenceScope)}>Personal preferences</DropdownMenuItem>}
        {showAccountLink ? <MenuLinkItem to="/unregister" label="Manage linked account" /> : null}
        {tokenExists ? <MenuLinkItem to="/logout" label="Logout" /> : null}
      </DropdownMenuContent>
    </DropdownMenu>
    {preferencesFor === preferenceScope && <PersonalPreferencesDialog open onOpenChange={next => { if (!next) { setPreferencesFor(undefined); requestAnimationFrame(() => { if (!document.querySelector('[role="dialog"]')) accountTrigger.current?.focus(); }); } }} />}
    </>
  );
}

function ContextActions({ actions }: { actions: readonly ContextAction[] }) {
  if (actions.length === 0) {
    return null;
  }

  const isDestructive = actions.some((action) => action.destructive);

  return (
    <>
      <div className="hidden items-center gap-1 lg:flex">
        {actions.map((action) => (
          <ActionLinkButton
            key={`${action.to}-${action.label}`}
            to={action.to}
            label={action.label}
            requireGuild={action.requireGuild}
            variant="outline"
            className={cn(
              "shrink-0",
              action.destructive ? "text-destructive hover:text-destructive" : undefined,
            )}
          />
        ))}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Open context actions"
          className={cn(
            buttonVariants({ variant: "outline", size: "iconSm" }),
            "shrink-0 lg:hidden",
            isDestructive ? "text-destructive hover:text-destructive" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <LazyIcon name={isDestructive ? "TriangleAlert" : "Settings"} size={14} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel>Context actions</DropdownMenuLabel>
          {actions.map((action) => (
            <MenuLinkItem
              key={`${action.to}-${action.label}-menu`}
              to={action.to}
              label={action.label}
              requireGuild={action.requireGuild}
            />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export function GuildContextControls() {
  const { session, error, isLoading, isFetching, refetchSession } = useSession();
  const tokenExists = hasToken();

  const allianceLabels = useMemo(
    () => buildAllianceLabels(session?.guild_alliances_names, session?.guild_alliances),
    [session?.guild_alliances, session?.guild_alliances_names],
  );

  const hasGuild = Boolean(session?.guild);
  const hasAlliances = allianceLabels.length > 0;
  const isRefreshing = isLoading || isFetching;
  const isLoadingContext = tokenExists && !session && isRefreshing;
  const guildName = session?.guild_name?.trim() || (hasGuild ? `Server ${session?.guild}` : "Select server");
  const hasSessionError = Boolean(error) || (!session && !isRefreshing);
  const discordAction = getDiscordAction(session ?? null);
  const delegateServerName = session?.delegate_server_name || (session?.delegates_to ? `Server ${session.delegates_to}` : undefined);
  const faServerName = session?.fa_server_name || (session?.fa_server ? `Server ${session.fa_server}` : undefined);
  const maServerName = session?.ma_server_name || (session?.ma_server ? `Server ${session.ma_server}` : undefined);
  const contextActions = useMemo(
    () => buildContextActions({ hasGuild, hasAlliances, discordAction }),
    [discordAction, hasAlliances, hasGuild],
  );

  // Keep hook order stable even when auth/session state flips during refresh or logout.
  if (!tokenExists && !session) {
    return null;
  }

  if (isLoadingContext) {
    return (
      <>
        <span className="shrink-0 rounded-full border border-border/70 bg-background px-2.5 py-1 text-xs text-muted-foreground">
          Loading context
        </span>
        <Button
          type="button"
          variant="ghost"
          size="iconSm"
          disabled
          aria-label="Refreshing session"
          className="shrink-0 text-muted-foreground"
        >
          <LazyIcon name="RotateCcw" size={14} className="animate-spin" />
        </Button>
      </>
    );
  }

  if (hasSessionError) {
    return (
      <>
        <span className="shrink-0 rounded-full border border-destructive/35 bg-destructive/5 px-2.5 py-1 text-xs text-destructive">
          Session unavailable
        </span>
        <Button type="button" variant="outline" size="sm" onClick={refetchSession} className="shrink-0">
          Retry
        </Button>
        {tokenExists ? <ActionLinkButton to="/logout" label="Logout" variant="outline" className="shrink-0" /> : null}
      </>
    );
  }

  if (!session) {
    return null;
  }

  return (
    <>
      <GuildMenu
        session={session}
        tokenExists={tokenExists}
        guildName={guildName}
        hasGuild={hasGuild}
        allianceLabels={allianceLabels}
        delegateServerName={delegateServerName}
        faServerName={faServerName}
        maServerName={maServerName}
      />

      <ContextActions actions={contextActions} />

      <Button
        type="button"
        variant="ghost"
        size="iconSm"
        onClick={refetchSession}
        disabled={isRefreshing}
        aria-label="Refresh session"
        className="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <LazyIcon name="RotateCcw" size={14} className={isRefreshing ? "animate-spin" : undefined} />
      </Button>
    </>
  );
}

export default function GuildContextBar() {
  const { session } = useSession();
  const tokenExists = hasToken();

  if (!tokenExists && !session) {
    return null;
  }

  return (
    <div className="border-b border-border/70 bg-background/92 backdrop-blur supports-backdrop-filter:bg-background/78">
      <div className="overflow-x-auto px-2 py-2 md:px-3">
        <div className="flex min-w-max items-center gap-2">
          <GuildContextControls />
        </div>
      </div>
    </div>
  );
}
