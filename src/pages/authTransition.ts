import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "@/components/api/SessionContext";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import { authEntryScope, clearPendingAuthReturn, consumeAuthReturn, hasDiscordIdentity, hasNation, needsGuild, resumeAuthReturn } from "./authReturn";

type AuthEndpoint = "set_token" | "set_oauth_code" | "logout";
export type AuthNotice = "login-failed" | "logout-failed" | "unlinked";

// Consume the callback once and replace the credential-bearing entry immediately.
// The scope boundary verifies the new session before we decide the next activity.
export function useAuthTransition(endpoint: AuthEndpoint, args: Record<string, string> | null, autoStart = true, oauthState?: string | null) {
    const { transitionSession } = useSession();
    const navigate = useNavigate();
    const started = useRef(false);

    const start = useCallback(() => {
        if (started.current) return;
        started.current = true;
        const isLogout = endpoint === "logout";
        const isOAuth = endpoint === "set_oauth_code";
        const callback = isLogout ? null : consumeAuthReturn(isOAuth ? "discord" : "token", oauthState);
        if (isLogout) clearPendingAuthReturn();

        if (!isLogout && window.location.search) {
            // Hash routing does not remove the external callback query.
            const url = new URL(window.location.href);
            url.search = "";
            window.history.replaceState(window.history.state, "", url.href);
        }
        const discardCallback = isLogout ? "/home" : "/login";
        const requested = callback?.intent?.destination ?? null;
        const retryTarget = requested && callback?.intent?.origin?.guild && needsGuild(requested) ? null : requested;
        const failureDestination = isLogout ? "/logout" : activityEntryPath("/login", retryTarget);
        const showFailure = () => {
            const authNotice: AuthNotice = isLogout ? "logout-failed" : "login-failed";
            if (isLogout) started.current = false;
            void navigate(failureDestination, { replace: true, state: { authNotice, linkAccount: callback?.intent?.linkAccount === true } });
        };

        if (!args || callback?.valid === false) {
            showFailure();
            return;
        }

        try {
            const transition = transitionSession(endpoint, args);
            void navigate(discardCallback, { replace: true });
            void transition.then(next => {
                // The authentication response atomically selects or clears the guild.
                // Only the verified readback can decide where to resume.
                const destination = isLogout ? "/home" : next ? resumeAuthReturn(callback?.intent ?? null, next) : null;
                if (!destination) {
                    showFailure();
                    return;
                }
                const candidate = callback?.intent?.origin?.nation;
                const registrationNation = destination.startsWith("/register") && callback?.intent?.linkAccount
                    && next && hasDiscordIdentity(next) && !hasNation(next) && candidate && Number.isSafeInteger(candidate)
                    ? candidate : undefined;
                const scopeEntry = destination.startsWith("/register") || destination.startsWith("/guild_select");
                void navigate(destination, { replace: true, state: scopeEntry ? { registrationNation, authEntryScope: authEntryScope(next) } : undefined });
            }).catch(showFailure);
        } catch { showFailure(); }
    }, [args, endpoint, navigate, oauthState, transitionSession]);

    useEffect(() => { if (autoStart) start(); }, [autoStart, start]);
    return start;
}
