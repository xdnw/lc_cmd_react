import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pack } from 'msgpackr';
import type { Plugin } from 'vite';
import { endpoint, publicRosterTable, publicEntityOptions, seed, type Args, type LabState, type Profile, eligibleGuilds } from './fixtures';
import { command, resetDepositsCommand } from './commands';
import { currentTreatiesFixture } from './treaties';
import { publicAllianceAnalysisFixture } from './data03Analytics';

export const LAB_HOST = '127.0.0.1';
// Optional isolated port for parallel local lab checks. Never change host or
// fall back to another port/origin; all lab destinations derive from this value.
export const LAB_PORT = Number(process.env.LC_LAB_PORT ?? 5197);
if (!Number.isInteger(LAB_PORT) || LAB_PORT < 1024 || LAB_PORT > 65535) {
    throw new Error('LC_LAB_PORT must be an integer between 1024 and 65535');
}
export const LAB_ORIGIN = `http://${LAB_HOST}:${LAB_PORT}`;
const policy = [
    "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' ws://${LAB_HOST}:${LAB_PORT}`, "img-src 'self' data: blob:", "font-src 'self' data:",
    "worker-src 'self' blob:", "media-src 'self' blob:", "object-src 'none'", "frame-src 'none'",
    "form-action 'self'", "base-uri 'self'", "frame-ancestors 'none'",
].join('; ');

function write(res: ServerResponse, status: number, type: string, body: string | Uint8Array) {
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const cookie = (req: IncomingMessage, name: string) => req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(`${name}=`))?.slice(name.length+1);
async function form(req: IncomingMessage) {
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) throw new Error('Lab expects a form POST');
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req) {
        const buffer = Buffer.from(chunk); size += buffer.length;
        if (size > 1024 * 1024) throw new Error('Lab form too large');
        chunks.push(buffer);
    }
    return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
function paramsToArgs(params: URLSearchParams): Args {
    return Object.fromEntries([...new Set(params.keys())].map(key => {
        const values = params.getAll(key); return [key, values.length === 1 ? values[0] : values];
    }));
}
function validateArgs(value: unknown): Args {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Lab: expected argument object');
    const entries = Object.entries(value);
    for (const [, arg] of entries) if (typeof arg !== 'string' && !(Array.isArray(arg) && arg.every(v=>typeof v==='string'))) throw new Error('Lab: expected string or string[] argument');
    return Object.fromEntries(entries) as Args;
}
function frame(value: object) {
    const payload = pack(value); const header = Buffer.alloc(4); header.writeUInt32BE(payload.length);
    return Buffer.concat([header, payload]);
}
const entry = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Locutus — local lab</title><style>body{background:#0f172a;color:#e2e8f0;font:16px system-ui;margin:0;padding:32px}main{max-width:560px;margin:8vh auto}h1{font-size:28px}p{line-height:1.5;color:#cbd5e1}button{width:100%;padding:16px;margin:6px 0;background:#1e293b;color:white;border:1px solid #475569;border-radius:8px;text-align:left;font:inherit;cursor:pointer}button:hover{background:#334155}small{color:#94a3b8}</style></head><body><main><h1>Locutus local lab</h1><p>Synthetic data only. Choose an account to reset its fixture state and open the real app. No real login or live game services.</p><form method="post" action="/__lab/select"><button name="profile" value="member">Mira — member<br><small>Alder Reach · Copper Coast · own deposits</small></button><button name="profile" value="officer">Rowan — econ officer<br><small>Northglass · Copper Coast · different holdings / access</small></button></form><p>Use the normal guild picker to switch to Harbor Council (restricted). Return here to reset or change identities.</p></main><script>document.querySelector('form').addEventListener('submit',()=>{localStorage.clear();sessionStorage.clear()})</script></body></html>`;

export function labPlugin(): Plugin {
    const sessions = new Map<string, LabState>();
    const safe = (state: LabState | undefined, name: string, args: Args) => {
        try {
            if (state) return endpoint(state, name, args);
            const analysis = publicAllianceAnalysisFixture(name, args);
            if (analysis !== undefined) return analysis;
            if (name === 'current_treaties') return currentTreatiesFixture(undefined, args);
            if (name === 'input_options' && (args.type === 'DBNation' || args.type === 'DBAlliance')) return publicEntityOptions(args.type);
            if (name === 'table') {
                const roster = publicRosterTable(args);
                if (roster !== undefined) return roster;
            }
            return { error: 'No session record found' };
        }
        catch (error) { console.warn(`[lab] /api/${name}: ${message(error)}`); return { error: message(error) }; }
    };
    return {
        name: 'isolated-locutus-lab', apply: 'serve',
        configureServer(server) {
            if (server.config.server.host !== LAB_HOST || server.config.server.port !== LAB_PORT || !server.config.server.strictPort || server.config.server.proxy) {
                throw new Error(`Lab requires ${LAB_ORIGIN}, strict port and no proxy`);
            }
            server.middlewares.use(async (req, res, next) => {
                res.setHeader('Content-Security-Policy', policy);
                res.setHeader('Referrer-Policy', 'same-origin');
                if (req.headers.host !== `${LAB_HOST}:${LAB_PORT}` || (req.headers.origin && req.headers.origin !== LAB_ORIGIN)) {
                    console.warn(`[lab] rejected host/origin: ${req.headers.host} / ${req.headers.origin}`);
                    write(res, 403, 'text/plain', 'Lab is restricted to its own loopback origin'); return;
                }
                const url = new URL(req.url ?? '/', LAB_ORIGIN);
                if (url.pathname === '/__lab' && req.method === 'GET') { write(res, 200, 'text/html; charset=utf-8', entry); return; }
                if (url.pathname === '/__lab/select') {
                    try {
                        const profile = (await form(req)).get('profile');
                        if (profile !== 'member' && profile !== 'officer') throw new Error('Unknown lab profile');
                        const previous = cookie(req, 'lc_lab_session'); if (previous) sessions.delete(previous);
                        const id = randomUUID(); sessions.set(id, seed(profile as Profile));
                        res.setHeader('Set-Cookie', [`lc_lab_session=${id}; Path=/; HttpOnly; SameSite=Strict`, 'lc_token_exists=1; Path=/; SameSite=Strict']);
                        res.setHeader('Cache-Control', 'no-store'); res.writeHead(303, { Location: '/' }); res.end();
                    } catch (error) { write(res, 400, 'text/plain', message(error)); }
                    return;
                }
                if (url.pathname.startsWith('/__lab')) { write(res, 404, 'text/plain', 'Unknown lab operation'); return; }
                const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
                const isCommand = url.pathname === '/sse' || url.pathname.startsWith('/sse/');
                if (!isApi && !isCommand) { next(); return; }
                const state = sessions.get(cookie(req, 'lc_lab_session') ?? '');
                const apiType = 'application/msgpack';
                const streamType = 'application/x-msgpack';
                if (isApi) {
                    try {
                        const body = await form(req); const name = decodeURIComponent(url.pathname.slice('/api/'.length));
                        // Deliberate synthetic callback tokens, accepted only by this loopback lab.
                        if (name === 'set_token' || name === 'set_oauth_code') {
                            const oauth = name === 'set_oauth_code';
                            const token = oauth ? (body.get('code') === 'lab-fixture-oauth-code' ? '00000000-0000-4000-8000-000000000004' : null) : body.get('token');
                            const profile: Profile | null = token === '00000000-0000-4000-8000-000000000001' ? 'member'
                                : token === '00000000-0000-4000-8000-000000000002' || token === '00000000-0000-4000-8000-000000000003' || (oauth && token === '00000000-0000-4000-8000-000000000004') ? 'officer' : null;
                            if (!profile) { write(res, 200, apiType, pack({ error: 'Unknown synthetic login token' })); return; }
                            const previous = cookie(req, 'lc_lab_session'); if (previous) sessions.delete(previous);
                            const id = randomUUID(); const nextState = seed(profile);
                            if (token === '00000000-0000-4000-8000-000000000004') {
                                nextState.registrationPending = true;
                                nextState.eligibleGuildIds = ['900000000000000101'];
                            }
                            const requested = body.get('guild_id');
                            const sameActor = state?.profile === profile && Boolean(state.registrationPending) === Boolean(nextState.registrationPending);
                            const candidate = requested ?? (sameActor ? state.guild : null);
                            nextState.guild = eligibleGuilds(nextState).some(g => g.id === candidate) ? candidate : null;
                            sessions.set(id, nextState);
                            res.setHeader('Set-Cookie', `lc_lab_session=${id}; Path=/; HttpOnly; SameSite=Strict`);
                            write(res, 200, apiType, pack({ success: true })); return;
                        }
                        if (name === 'unregister' && state?.eligibleGuildIds && !state.registrationPending && body.get('confirm') === 'true') {
                            const previous = cookie(req, 'lc_lab_session'); if (previous) sessions.delete(previous);
                            res.setHeader('Set-Cookie', 'lc_lab_session=; Path=/; HttpOnly; Max-Age=0');
                            write(res, 200, apiType, pack({ value: 'Accounts unlinked' })); return;
                        }
                        if (name === 'logout') {
                            const previous = cookie(req, 'lc_lab_session'); if (previous) sessions.delete(previous);
                            res.setHeader('Set-Cookie', 'lc_lab_session=; Path=/; HttpOnly; Max-Age=0');
                            write(res, 200, apiType, pack({ success: true })); return;
                        }
                        if (!state && name === 'unset_guild') { write(res, 200, apiType, pack({ success: true })); return; }
                        if (!state && name !== 'query' && name !== 'table' && name !== 'current_treaties' && name !== 'metric_compare_by_turn' && name !== 'comparetierstats' && name !== 'input_options') { write(res, 200, apiType, pack({ error: 'No session record found' })); return; }
                        if (name === 'query') {
                            const entries: unknown = JSON.parse(body.get('queries') ?? 'null');
                            if (!Array.isArray(entries)) throw new Error('Lab: queries must be an array');
                            const results = entries.map((pair: unknown) => {
                                try {
                                    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string') throw new Error('Lab: expected [endpoint, args]');
                                    if (pair[0] === 'withdraw') throw new Error('Lab requires direct withdrawal POST, not the read batch');
                                    return safe(state, pair[0], validateArgs(pair[1]));
                                } catch (error) { return { error: message(error) }; }
                            });
                            write(res, 200, apiType, pack({ results }));
                        } else {
                            // Leave a real pending interval to exercise the product's double-click guard.
                            // No mock latency is used by ordinary reads or other operations.
                            if (name === 'withdraw') await new Promise(resolve=>setTimeout(resolve, 350));
                            write(res, 200, apiType, pack(safe(state, name, paramsToArgs(body))));
                        }
                    } catch (error) { console.warn('[lab] malformed API request:', message(error)); write(res, 400, apiType, pack({ error: message(error) })); }
                } else {
                    if (!state) { write(res, 200, streamType, frame({ error: 'No session record found', success: false })); return; }
                    try {
                        if (req.method !== 'GET') throw new Error('Lab: SSE commands require GET');
                        const name = decodeURIComponent(url.pathname.slice('/sse/'.length));
                        if (name.replaceAll('/', ' ') === 'deposits reset') {
                            const { frames, interrupted } = resetDepositsCommand(state, paramsToArgs(url.searchParams));
                            res.writeHead(200, { 'Content-Type': streamType, 'Cache-Control': 'no-store' });
                            for (const [i, result] of frames.entries()) {
                                // Separate progress, review and terminal frames so the real runner
                                // experiences pending state and an incomplete final frame (clean EOF).
                                if (i) await new Promise(resolve => setTimeout(resolve, 800));
                                if (res.destroyed) return;
                                const bytes = frame(result);
                                res.write(interrupted && i === frames.length - 1 ? bytes.subarray(0, Math.max(5, Math.floor(bytes.length / 2))) : bytes);
                            }
                            res.end();
                        } else {
                            const results = command(state, name, paramsToArgs(url.searchParams));
                            write(res, 200, streamType, Buffer.concat(results.map(frame)));
                        }
                    } catch (error) { console.warn('[lab] command:', message(error)); write(res, 200, streamType, frame({ title: 'Lab fixture', error: message(error), success: false })); }
                }
            });
        },
        transformIndexHtml() {
            return [{ tag: 'script', injectTo: 'head', children: `window.addEventListener('click', (e) => { const a = e.target instanceof Element && e.target.closest('a[href]'); if (a && new URL(a.href,location.href).origin !== location.origin) { e.preventDefault(); e.stopImmediatePropagation(); console.warn('[lab] External navigation blocked'); } }, true);` },
                { tag: 'style', injectTo: 'head', children: '#lab-return{position:fixed;bottom:8px;right:8px;z-index:9990;background:#713f12;color:white;padding:4px 8px;border-radius:4px;font:12px system-ui;text-decoration:none;}' },
                { tag: 'a', injectTo: 'body', attrs: { id: 'lab-return', href: '/__lab' }, children: 'LAB · reset / identity' }];
        },
    };
}
