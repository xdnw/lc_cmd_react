import type { WebSession } from '@/lib/apitypes';
import { fetchSessionTransition, extractBackendError } from '@/lib/BulkQuery';
import {
    beginScopeTransition, finishScopeTransition, getScopeGeneration,
    isIndependentEndpoint, isScopeTransitioning,
} from '@/lib/sessionScope';
import { useQueryClient, type Query } from '@tanstack/react-query';
import { createContext, useContext, useState, useRef, useEffect, useCallback, type ReactNode } from 'react';
import Cookies from 'js-cookie';

export type SessionOperation = 'set_guild' | 'unset_guild' | 'set_token' | 'set_oauth_code' | 'logout' | 'register' | 'unregister';

interface SessionContextProps {
    session: WebSession | null;
    error: string | null;
    isLoading: boolean;
    isFetching: boolean;
    scopeVersion: number;
    scopePending: boolean;
    scopeUnavailable: boolean;
    refetchSession: () => void;
    refetchSessionFresh: () => Promise<void>;
    transitionSession: (operation: SessionOperation, args: Record<string, string>, options?: { beforeResume?: () => void }) => Promise<WebSession | null>;
}

const SessionContext = createContext<SessionContextProps | undefined>(undefined);
const scopeEventKey = 'locutus-session-changed';
const scopedQuery = (query: Query) => typeof query.queryKey[0] !== 'string' || !isIndependentEndpoint(query.queryKey[0]);

// Names, icons and expiry may change without changing the authority for existing work.
export function sessionIdentity(session: WebSession | null): string {
    if (!session) return 'anonymous';
    return JSON.stringify([
        session.user, session.user_valid, session.nation, session.nation_valid,
        session.registered, session.registered_nation, session.alliance, session.guild,
        [...(session.guild_alliances ?? [])].sort((a, b) => a - b),
        session.delegates_to, session.fa_server, session.ma_server,
    ]);
}

async function readSession(): Promise<WebSession | null> {
    try {
        const result = await fetchSessionTransition<WebSession>('session');
        const backendError = extractBackendError(result);
        if (backendError) throw new Error(backendError);
        if (!result || typeof result !== 'object' || typeof result.expires !== 'number') {
            throw new Error('Could not verify the current account and server.');
        }
        return result;
    } catch (error) {
        if (error instanceof Error && error.message === 'No session record found') return null;
        throw error;
    }
}

function updateTokenMarker(session: WebSession | null) {
    if (session) {
        if (!Cookies.get('lc_token_exists')) Cookies.set('lc_token_exists', '1');
    } else {
        Cookies.remove('lc_token_exists');
    }
}

function notifyOtherTabs() {
    // A nonce, not credentials or identity. Other tabs re-read server authority.
    try { localStorage.setItem(scopeEventKey, crypto.randomUUID()); } catch { /* focus recheck still works */ }
}

export const SessionProvider = ({ children }: { children: ReactNode }) => {
    const queryClient = useQueryClient();
    const current = useRef<WebSession | null>(null);
    const verified = useRef(false);
    const running = useRef(false);
    const externalChangeDuringCheck = useRef(false);
    const routineProbe = useRef<Promise<WebSession | null> | null>(null);
    const [session, setSession] = useState<WebSession | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [scopePending, setScopePending] = useState(true);
    const [scopeUnavailable, setScopeUnavailable] = useState(false);
    const [scopeVersion, setScopeVersion] = useState(0);

    const applySession = useCallback((next: WebSession | null, forceReset = false) => {
        const changed = !verified.current || sessionIdentity(current.current) !== sessionIdentity(next);
        if (changed || forceReset) {
            queryClient.removeQueries({ predicate: scopedQuery });
            queryClient.getMutationCache().clear();
            setScopeVersion(version => version + 1);
        }
        verified.current = true;
        current.current = next;
        updateTokenMarker(next);
        setSession(next);
        setScopeUnavailable(false);
        setError(null);
    }, [queryClient]);

    const failClosed = useCallback(() => {
        verified.current = false;
        current.current = null;
        queryClient.removeQueries({ predicate: scopedQuery });
        queryClient.getMutationCache().clear();
        setSession(null);
        setScopeVersion(version => version + 1);
        setScopeUnavailable(true);
        setError('Could not verify your current account and server. Check your connection and retry.');
    }, [queryClient]);

    const transition = useCallback(async (
        operation?: SessionOperation,
        args: Record<string, string> = {},
        options?: { beforeResume?: () => void },
    ): Promise<WebSession | null> => {
        if (running.current || isScopeTransitioning()) throw new Error('An account or server change is already in progress.');
        running.current = true;
        const priorIdentity = sessionIdentity(current.current);
        const epoch = beginScopeTransition();
        setScopePending(true);
        setError(null);
        let operationError: unknown;
        let next: WebSession | null = null;
        try {
            // SESSION may refresh authentication cookies. Wait for an existing
            // same-tab probe before issuing any cookie-changing operation.
            // Epoch checks alone cannot prevent the browser applying late headers.
            const outstandingProbe = routineProbe.current;
            if (outstandingProbe) await outstandingProbe.catch(() => { /* verify below */ });
            await queryClient.cancelQueries({ predicate: scopedQuery });
            if (operation) {
                try {
                    const result = await fetchSessionTransition<unknown>(operation, args);
                    const backendError = extractBackendError(result);
                    if (backendError) {
                        // Preserve only the two intentionally public registration outcomes.
                        // Other backend/transport errors may contain diagnostic data.
                        if (operation === 'register' && (backendError === "Set your nation's Discord Username to your Discord ID, save it, then try again"
                            || backendError === 'That Discord account or nation is already registered. Resolve the existing registration first.')) {
                            operationError = new Error(backendError);
                        } else throw new Error(backendError);
                    }
                } catch {
                    // A lost response does not prove that a cookie or registration change failed.
                    // Verify authority before making the old UI available again.
                    operationError = new Error('The account or server change could not be confirmed. Review the current selection before retrying.');
                }
            }
            try {
                // A tab-change notice received during readback may refer to a
                // newer cookie than the response. Keep the existing fence
                // closed and re-read before publishing or resuming the shell.
                do {
                    externalChangeDuringCheck.current = false;
                    next = await readSession();
                } while (externalChangeDuringCheck.current);
            } catch {
                failClosed();
                throw new Error('Could not verify your current account and server. Retry the session check.');
            }
            applySession(next);
            if (operation === 'set_guild' && String(next?.guild ?? '') !== String(args.guild ?? '')) {
                // Some option inputs use names; in that case the returned session remains authoritative.
                if (/^\d+$/.test(args.guild ?? '')) operationError ??= new Error('The requested server was not selected.');
            }
            if ((operation === 'set_token' || operation === 'set_oauth_code') && !next) {
                operationError ??= new Error('Sign-in did not establish a session.');
            }
            if (operation === 'unset_guild' && next?.guild) operationError ??= new Error('The selected server could not be removed.');
            if (operation === 'logout' && next) operationError ??= new Error('Sign-out did not clear the session.');
            if (!operationError) options?.beforeResume?.();
            if (operationError) throw operationError;
            return next;
        } finally {
            finishScopeTransition(epoch);
            running.current = false;
            setScopePending(false);
            // Even if the response was lost, a session-mutating request may have changed shared cookies.
            if (operation && (!verified.current || priorIdentity !== sessionIdentity(current.current))) notifyOtherTabs();
        }
    }, [applySession, failClosed, queryClient]);

    const probeSession = useCallback(() => {
        if (routineProbe.current) return routineProbe.current;
        const pending = readSession();
        routineProbe.current = pending;
        const clear = () => { if (routineProbe.current === pending) routineProbe.current = null; };
        void pending.then(clear, clear);
        return pending;
    }, []);

    const refreshSession = useCallback(async (fresh: boolean) => {
        if (running.current) return;
        const verifyTransition = async () => { await transition().catch(() => { /* failClosed provides retry UI */ }); };
        if (!verified.current) { await verifyTransition(); return; }
        const epoch = getScopeGeneration();
        // A readback after a command must not reuse a probe started before it.
        if (fresh && routineProbe.current) {
            await routineProbe.current.catch(() => { /* read fresh below */ });
            if (running.current || epoch !== getScopeGeneration()) return;
        }
        // Refreshes of unchanged identity do not interrupt active work or advance the fence.
        try {
            const next = await probeSession();
            if (running.current || epoch !== getScopeGeneration()) return;
            if (sessionIdentity(next) !== sessionIdentity(current.current)) await verifyTransition();
            else applySession(next);
        } catch {
            if (!running.current && epoch === getScopeGeneration()) await verifyTransition();
        }
    }, [applySession, probeSession, transition]);
    const refetchSession = useCallback(() => { void refreshSession(false); }, [refreshSession]);
    const refetchSessionFresh = useCallback(() => refreshSession(true), [refreshSession]);

    useEffect(() => {
        refetchSession();
        const onStorage = (event: StorageEvent) => {
            if (event.key !== scopeEventKey) return;
            if (running.current) externalChangeDuringCheck.current = true;
            else void transition().catch(() => { /* failClosed provides retry UI */ });
        };
        const onFocus = () => {
            if (running.current) return;
            if (!verified.current) { refetchSession(); return; }
            const epoch = getScopeGeneration();
            // Ordinary focus checks don't interrupt a same-scope draft or running action.
            void probeSession().then(next => {
                if (running.current || epoch !== getScopeGeneration()) return;
                if (sessionIdentity(next) !== sessionIdentity(current.current)) void transition().catch(() => { /* failClosed provides retry UI */ });
                else applySession(next);
            }).catch(() => { /* transient focus failure does not confirm a change */ });
        };
        window.addEventListener('storage', onStorage);
        window.addEventListener('focus', onFocus);
        return () => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('focus', onFocus);
        };
    }, [applySession, probeSession, refetchSession, transition]);

    return (
        <SessionContext.Provider value={{
            session, error, isLoading: scopePending && !verified.current,
            isFetching: scopePending, scopeVersion, scopePending, scopeUnavailable,
            refetchSession, refetchSessionFresh, transitionSession: transition,
        }}>
            {children}
        </SessionContext.Provider>
    );
};

export const useSession = () => {
    const context = useContext(SessionContext);
    if (!context) throw new Error('useSession must be used within a SessionProvider');
    return context;
};
