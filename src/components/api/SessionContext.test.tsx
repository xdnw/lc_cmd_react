import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSession } from '@/lib/apitypes';
import { SessionProvider, useSession, sessionIdentity } from './SessionContext';
import { getScopeGeneration, isScopeTransitioning } from '@/lib/sessionScope';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/BulkQuery', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/lib/BulkQuery')>(),
    fetchSessionTransition: request,
}));

const base = {
    user: '42', nation: 7, guild: '99', expires: 1000,
    alliance: 3, registered_nation: 7, guild_alliances: [3, 4],
} as WebSession;
const other = { ...base, guild: '100' };
let current = base;
let transition: ReturnType<typeof useSession>['transitionSession'];
let refresh: ReturnType<typeof useSession>['refetchSession'];
let refreshFresh: ReturnType<typeof useSession>['refetchSessionFresh'];

function Draft() {
    const [draft, setDraft] = useState('');
    return <input aria-label="draft" value={draft} onChange={e => setDraft(e.target.value)} />;
}
function Probe() {
    const scope = useSession();
    transition = scope.transitionSession;
    refresh = scope.refetchSession;
    refreshFresh = scope.refetchSessionFresh;
    return <>
        <span data-testid="scope">{scope.session?.guild ?? 'anonymous'}</span>
        <span data-testid="privacy">{String(scope.session?.privacy_opt_out ?? 'unknown')}</span>
        <span data-testid="pending">{String(scope.scopePending)}</span>
        <span data-testid="unavailable">{String(scope.scopeUnavailable)}</span>
        <Draft key={scope.scopeVersion} />
    </>;
}
function mount() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><SessionProvider><Probe /></SessionProvider></QueryClientProvider>);
    return client;
}

describe('verified local session scope', () => {
    beforeEach(() => {
        current = base;
        request.mockReset();
        request.mockImplementation(async (name: string) => name === 'session' ? current : { success: true });
    });

    it('changes scope based on authority, discards private data and drafts, retains global reads', async () => {
        const client = mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        client.setQueryData(['balance', {}], { private: true });
        client.setQueryData(['globalstats', {}], { total: 12 });
        fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'old recipient' } });
        const oldGeneration = getScopeGeneration();
        let complete!: () => void;
        request.mockImplementation((name: string) => {
            if (name === 'session') return Promise.resolve(current);
            return new Promise(resolve => { complete = () => { current = other; resolve({ id: '100' }); }; });
        });
        let pending!: Promise<WebSession | null>;
        act(() => { pending = transition('set_guild', { guild: '100' }); });
        expect(isScopeTransitioning()).toBe(true);
        expect(getScopeGeneration()).toBeGreaterThan(oldGeneration);
        await expect(transition('logout', {})).rejects.toThrow('already in progress');
        await waitFor(() => expect(complete).toBeTypeOf('function'));
        await act(async () => { complete(); await pending; });
        expect(screen.getByTestId('scope').textContent).toBe('100');
        expect(client.getQueryData(['balance', {}])).toBeUndefined();
        expect(client.getQueryData(['globalstats', {}])).toEqual({ total: 12 });
        expect(isScopeTransitioning()).toBe(false);
        expect((screen.getByRole('textbox', { name: 'draft' }) as HTMLInputElement).value).toBe('');
    });

    it('does not change identity for a same-scope refresh or cosmetic metadata', async () => {
        const client = mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        client.setQueryData(['balance', {}], { retained: true });
        fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'same scope draft' } });
        expect(sessionIdentity(base)).toBe(sessionIdentity({ ...base, user_name: 'Renamed', expires: 9000, guild_alliances: [4, 3] }));
        const epoch = getScopeGeneration();
        await act(async () => { refresh(); });
        expect(getScopeGeneration()).toBe(epoch);
        await act(async () => { await transition('set_guild', { guild: '99' }); });
        expect(client.getQueryData(['balance', {}])).toEqual({ retained: true });
        expect((screen.getByRole('textbox', { name: 'draft' }) as HTMLInputElement).value).toBe('same scope draft');
    });

    it('reads privacy again after an older probe without changing account scope or losing a draft', async () => {
        current = { ...base, privacy_opt_out: false };
        const client = mount();
        await waitFor(() => expect(screen.getByTestId('privacy').textContent).toBe('false'));
        client.setQueryData(['balance', {}], { retained: true });
        fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'keep draft' } });
        const epoch = getScopeGeneration();
        const old = current;
        let release!: (value: WebSession) => void;
        request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        act(() => { refresh(); });
        current = { ...current, privacy_opt_out: true };
        let pending!: Promise<void>;
        act(() => { pending = refreshFresh(); });
        await act(async () => { release(old); await pending; });
        expect(screen.getByTestId('privacy').textContent).toBe('true');
        expect(getScopeGeneration()).toBe(epoch);
        expect(sessionIdentity(old)).toBe(sessionIdentity(current));
        expect(client.getQueryData(['balance', {}])).toEqual({ retained: true });
        expect((screen.getByRole('textbox', { name: 'draft' }) as HTMLInputElement).value).toBe('keep draft');
    });

    it('fences as soon as a focus probe detects a different server', async () => {
        mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        let complete!: (value: WebSession) => void;
        request.mockImplementationOnce(async () => other)
            .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        act(() => { window.dispatchEvent(new Event('focus')); });
        await waitFor(() => expect(complete).toBeTypeOf('function'));
        expect(isScopeTransitioning()).toBe(true);
        expect(screen.getByTestId('pending').textContent).toBe('true');
        await act(async () => { complete(other); });
        expect(screen.getByTestId('scope').textContent).toBe('100');
        expect(screen.getByTestId('pending').textContent).toBe('false');
    });

    it('does not resume between a readback and a queued tab change', async () => {
        mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        const third = { ...base, guild: '101' };
        const readbacks: Array<(value: WebSession) => void> = [];
        request.mockImplementation((name: string) => name === 'session'
            ? new Promise(resolve => { readbacks.push(resolve); })
            : Promise.resolve({ id: '100' }));
        let pending!: Promise<WebSession | null>;
        act(() => { pending = transition('set_guild', { guild: '100' }); });
        const result = expect(pending).rejects.toThrow('requested server');
        await waitFor(() => expect(readbacks.length).toBe(1));
        act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'locutus-session-changed' })); });
        await act(async () => { readbacks[0](other); });
        await waitFor(() => expect(readbacks.length).toBe(2));
        expect(screen.getByTestId('scope').textContent).toBe('99');
        expect(screen.getByTestId('pending').textContent).toBe('true');
        expect(isScopeTransitioning()).toBe(true);
        await act(async () => { readbacks[1](third); await result; });
        expect(screen.getByTestId('scope').textContent).toBe('101');
        expect(screen.getByTestId('pending').textContent).toBe('false');
    });

    it('coalesces routine probes and drains one before changing cookies', async () => {
        mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        request.mockClear();
        let release!: (value: WebSession) => void;
        request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        act(() => { refresh(); window.dispatchEvent(new Event('focus')); refresh(); });
        expect(request).toHaveBeenCalledTimes(1);
        let pending!: Promise<WebSession | null>;
        act(() => { pending = transition('set_guild', { guild: '100' }); });
        expect(isScopeTransitioning()).toBe(true);
        expect(request).toHaveBeenCalledTimes(1);
        current = other;
        await act(async () => { release(base); await pending; });
        expect(request.mock.calls.map(call => call[0])).toEqual(['session', 'set_guild', 'session']);
        expect(screen.getByTestId('scope').textContent).toBe('100');
    });

    it('does not report inferred-server removal as success', async () => {
        mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        const beforeResume = vi.fn();
        await act(async () => {
            await expect(transition('unset_guild', {}, { beforeResume })).rejects.toThrow('could not be removed');
        });
        expect(beforeResume).not.toHaveBeenCalled();
        expect(screen.getByTestId('scope').textContent).toBe('99');
    });

    it('fails closed if the post-change authority cannot be verified', async () => {
        const client = mount();
        await waitFor(() => expect(screen.getByTestId('scope').textContent).toBe('99'));
        client.setQueryData(['balance', {}], { private: true });
        request.mockImplementation(async (name: string) => {
            if (name === 'session') throw new Error('network unavailable');
            return { success: true };
        });
        await act(async () => {
            await expect(transition('logout', {})).rejects.toThrow('verify');
        });
        expect(screen.getByTestId('scope').textContent).toBe('anonymous');
        expect(screen.getByTestId('unavailable').textContent).toBe('true');
        expect(client.getQueryData(['balance', {}])).toBeUndefined();
    });
});
