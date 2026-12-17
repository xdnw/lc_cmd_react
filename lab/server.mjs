// One lab per process. Let the OS choose an unused loopback port unless a
// caller deliberately pins LC_LAB_PORT. Never attach to or stop another run.
import { createServer } from 'vite';
import { createServer as createTcpServer } from 'node:net';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const host = '127.0.0.1';

async function availablePort(requested = 0) {
    const probe = createTcpServer();
    const port = await new Promise((resolve, reject) => {
        probe.once('error', reject);
        probe.listen({ host, port: requested, exclusive: true }, () => resolve(probe.address().port));
    });
    await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
    return port;
}

const portBusy = error => error?.code === 'EADDRINUSE' || /Port \d+ is already in use/i.test(error?.message ?? '');

export async function startLabServer({ watch = false } = {}) {
    const explicit = process.env.LC_LAB_PORT;
    const requested = explicit === undefined ? 0 : Number(explicit);
    if (explicit !== undefined && (!Number.isInteger(requested) || requested < 1024 || requested > 65535)) {
        throw new Error('LC_LAB_PORT must be an integer between 1024 and 65535');
    }

    // Never share Vite's dependency optimizer directory between active runs,
    // including pinned ports. A new run also loads the current fixture modules.
    const cacheRoot = resolve('node_modules/.cache/lab-runs');
    await mkdir(cacheRoot, { recursive: true });
    const cacheDir = await mkdtemp(join(cacheRoot, 'run-'));
    const removeCache = async () => {
        try { await rm(cacheDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
        catch (error) { console.warn('[lab] could not remove disposable cache:', error.message); }
    };
    const restorePort = () => {
        if (explicit === undefined) delete process.env.LC_LAB_PORT;
        else process.env.LC_LAB_PORT = explicit;
    };

    try {
        for (let attempt = 0; attempt < 4; attempt++) {
            const port = await availablePort(requested);
            process.env.LC_LAB_PORT = String(port);
            let server;
            try {
                server = await createServer({
                    mode: 'lab',
                    cacheDir,
                    server: watch ? {} : { hmr: false, watch: null },
                });
                await server.listen();
                const origin = `http://${host}:${port}`;
                console.log(`LAB isolated at ${origin}/__lab (PID ${process.pid})`);
                return {
                    port, origin,
                    async close() {
                        try { await server.close(); }
                        finally { restorePort(); await removeCache(); }
                    },
                };
            } catch (error) {
                await server?.close();
                // The probe releases its socket before Vite binds. Only retry
                // that small race in automatic mode, not source/config errors.
                if (explicit !== undefined || !portBusy(error) || attempt === 3) throw error;
                console.warn('[lab] automatic port was taken during startup; retrying');
            }
        }
    } catch (error) {
        restorePort();
        await removeCache();
        if (explicit !== undefined && portBusy(error)) {
            throw new Error(`Lab port ${requested} is busy. Omit LC_LAB_PORT / -Port to launch independently.`, { cause: error });
        }
        throw error;
    }
}
