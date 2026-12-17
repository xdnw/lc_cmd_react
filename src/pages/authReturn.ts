import { getAppRouteLabel, resolveAppRouteConfig, routeConfigs } from "@/appRoutes";
import { activityEntryPath, getActivityReturnTo } from "@/components/layout/contextPreservingNavigation";
import type { WebSession } from "@/lib/apitypes";
import { useSession } from "@/components/api/SessionContext";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const pendingKey = "locutus-auth-return";
const maxAgeMs = 30 * 60 * 1000;
type Method = "discord" | "token";
type Identity = Pick<WebSession, "user" | "nation" | "guild">;
export type PendingAuthReturn = {
    method: Method;
    destination: string | null;
    issuedAt: number;
    state?: string;
    origin?: Identity;
    linkAccount?: boolean;
};

export function getEntryDestination(pathname: string, search: string): string | null {
    if (["/login", "/guild_select", "/nation_picker", "/register", "/unregister"].includes(pathname)) {
        return getActivityReturnTo(new URLSearchParams(search).get("returnTo"));
    }
    return getActivityReturnTo(pathname + search);
}

// A return may be opened in history or remain in an auth picker while another
// tab changes the cookie. Bind the entry (not its URL) to the verified actor
// and guild. A guest has no previous actor or guild to preserve.
export function authEntryScope(session: WebSession | null): string | undefined {
    return session ? JSON.stringify([session.user ?? null, session.nation ?? null, session.guild ?? null]) : undefined;
}

export type AuthEntryState = {
    authNotice?: "login-failed" | "unlinked";
    guildChangeFailed?: boolean;
    accountLinkFailed?: boolean;
    accountLinkReason?: "proof" | "conflict";
    linkAccount?: boolean;
    registrationNation?: number;
};

export function useAuthEntry(redirectToLogin = false): { destination: string | null; state: AuthEntryState } {
    const location = useLocation();
    const navigate = useNavigate();
    const { session, isLoading, scopePending } = useSession();
    const scope = authEntryScope(session);
    const raw = location.state;
    const stale = !isLoading && typeof raw?.authEntryScope === "string" && raw.authEntryScope !== scope;
    const state: AuthEntryState = stale ? { guildChangeFailed: raw?.guildChangeFailed === true } : raw ?? {};
    const requested = getEntryDestination(location.pathname, location.search);
    const destination = stale && requested && needsGuild(requested) ? null : requested;
    useEffect(() => {
        const authPage = ["/login", "/guild_select", "/nation_picker", "/register", "/unregister"].includes(location.pathname);
        if (isLoading || scopePending || (!authPage && (!redirectToLogin || location.pathname === "/home"))) return;
        const canonical = activityEntryPath(redirectToLogin ? "/login" : location.pathname, destination);
        // Only stamp contextual entries; an ordinary login/picker used while
        // an auth operation settles must not race its result navigation.
        const entryScope = destination || state.registrationNation || state.accountLinkFailed || state.guildChangeFailed || state.linkAccount
            ? scope : undefined;
        if (!stale && raw?.authEntryScope === entryScope
            && location.pathname + location.search + location.hash === canonical) return;
        const { authNotice, guildChangeFailed, accountLinkFailed, accountLinkReason, linkAccount, registrationNation } = state;
        void navigate(canonical, { replace: true, state: {
            authEntryScope: entryScope,
            authNotice: authNotice === "login-failed" || authNotice === "unlinked" ? authNotice : undefined,
            guildChangeFailed: guildChangeFailed === true, accountLinkFailed: accountLinkFailed === true,
            accountLinkReason: accountLinkReason === "proof" || accountLinkReason === "conflict" ? accountLinkReason : undefined,
            linkAccount: linkAccount === true || location.pathname === "/register" || location.pathname === "/unregister",
            registrationNation: typeof registrationNation === "number" && Number.isSafeInteger(registrationNation) && registrationNation > 0 ? registrationNation : undefined,
        } });
    }, [destination, location, navigate, redirectToLogin, isLoading, scopePending, scope, stale, raw, state]);
    return { destination, state };
}

export function activityLabel(destination: string | null): string | null {
    if (destination?.startsWith("/command/")) return "/" + decodeURIComponent(destination.slice("/command/".length));
    return destination ? getAppRouteLabel(resolveAppRouteConfig(routeConfigs, destination)) : null;
}

export function needsGuild(destination: string): boolean {
    return Boolean(resolveAppRouteConfig(routeConfigs, destination)?.navigation?.requireGuild);
}

// These activities need a verified acting nation; Discord-only server administration does not.
export function needsNation(destination: string): boolean {
    return ["/guild_member", "/announcements", "/balance", "/records", "/tax_expenses", "/tax_expenses/by_time", "/temporary-conflicts"].includes(destination);
}

export function hasNation(session: WebSession): boolean {
    return Boolean(session.nation && session.nation_valid !== false);
}

// user_valid describes bot-cache resolution, not whether the session has a Discord identity.
export function hasDiscordIdentity(session: WebSession): boolean {
    return Boolean(session.user);
}

export function hasDiscord(session: WebSession): boolean {
    return Boolean(session.user && session.user_valid !== false);
}

export function hasMismatchedLink(session: WebSession): boolean {
    return Boolean(session.registered && session.nation && session.registered_nation && session.registered_nation !== session.nation);
}

export function getPostAuthDestination(destination: string | null, session: WebSession): string {
    const safe = getActivityReturnTo(destination) ?? "/home";
    if (needsNation(safe) && (!hasNation(session) || hasMismatchedLink(session))) {
        return activityEntryPath("/register", safe);
    }
    if (needsGuild(safe) && !session.guild) return activityEntryPath("/guild_select", safe);
    return safe;
}

export function clearPendingAuthReturn(): void {
    try { window.sessionStorage.removeItem(pendingKey); } catch { /* unavailable storage */ }
}

/** No credentials, arguments or private selection are stored. OAuth requires
 * storage so the callback can be correlated with a deliberate initiation. */
export function rememberAuthReturn(method: Method, destination: string | null, session: WebSession | null, state?: string, linkAccount = false): boolean {
    clearPendingAuthReturn();
    const entry: PendingAuthReturn = {
        method, destination: getActivityReturnTo(destination), issuedAt: Date.now(), state, linkAccount,
        origin: session ? { user: session.user, nation: session.nation, guild: session.guild } : undefined,
    };
    try {
        window.sessionStorage.setItem(pendingKey, JSON.stringify(entry));
        return true;
    } catch { return false; }
}

export function consumeAuthReturn(method: Method, state?: string | null): { valid: boolean; intent: PendingAuthReturn | null } {
    let entry: PendingAuthReturn | null = null;
    try {
        const raw = window.sessionStorage.getItem(pendingKey);
        if (raw) entry = JSON.parse(raw);
    } catch { /* malformed or disabled storage */ }
    clearPendingAuthReturn();
    if (!entry || entry.method !== method || typeof entry.issuedAt !== "number" ||
        !Number.isFinite(entry.issuedAt) || entry.issuedAt > Date.now() || Date.now() - entry.issuedAt > maxAgeMs) {
        return { valid: method === "token", intent: null };
    }
    if (method === "discord" && (!state || state !== entry.state)) return { valid: false, intent: null };
    return { valid: true, intent: { ...entry, destination: getActivityReturnTo(entry.destination) } };
}

export function resumeAuthReturn(intent: PendingAuthReturn | null, next: WebSession): string {
    let safe = getActivityReturnTo(intent?.destination);
    if (safe && needsGuild(safe) && intent?.origin?.guild) {
        const old = intent.origin;
        // A previous guild may remain in the auth cookie after switching accounts.
        // A return to that activity is not a request to operate in a new scope.
        // Losing the selection also loses the return: otherwise a later first
        // guild choice could quietly reopen an activity from the old guild.
        if ((old.guild !== next.guild) || (old.user && old.user !== next.user) || (old.nation && old.nation !== next.nation)) {
            safe = null;
        }
    }
    if (intent?.linkAccount && (!safe || !hasNation(next) || !hasDiscordIdentity(next) || !next.registered || next.registered_nation !== next.nation)) return activityEntryPath("/register", safe);
    return getPostAuthDestination(safe, next);
}
