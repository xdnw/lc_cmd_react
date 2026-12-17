// Isolated real-app scenario: no live calls or credentials.
import { startLabServer } from './server.mjs';
import { chromium } from 'playwright';
import { pack, unpack } from 'msgpackr';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const lab = await startLabServer({ watch: false });
const { port, origin } = lab;
const touch = process.argv.includes('--touch');
const runDir = join('test-results', `featured-conflict-${Date.now()}-${process.pid}`);
let browser, page;
let allowed = true;
const readAssociations = [], submitted = [];
const id = 81, otherId = 82;
const turn = Math.floor(Date.UTC(2026, 10, 1) / 7200000);
let sides = [[1, 2], [3, 4]];
let names = { 1: 'Northstar', 2: 'Iron Fleet', 3: 'Jade League', 4: 'Silver Coast', 5: 'Harbor Guard' };
let endTurn = turn + 120;
const participantWindows = { 2: { startTurn: turn + 3, endTurn: turn + 30 } };
const updatedParticipantEnd = turn + 40;
const permissionReads = [];
let conflictName = 'Autumn War', sideOne = 'Northern Pact', sideTwo = 'Jade Coalition';
let announcements = { 'Declaration of war': [6001, 'autumn-war-declaration', Date.UTC(2026,10,1)] };
function fixture(endpoint, args) {
    // Generic annotation checks are insufficient for edit/sync. The dedicated
    // result must govern manager operations even when those checks would pass.
    if (endpoint === 'permission' && /^conflict /.test(args.command)) return { success: args.command === 'conflict create' ? allowed : true };
    if (endpoint === 'featuredconflictpermission') {
        permissionReads.push(allowed);
        return { success: allowed, ...(!allowed && { message: 'Not a conflict manager' }) };
    }
    if (endpoint === 'table' && args.type === 'Conflict') {
        const columns = args.columns;
        if (columns.length === 2) {
            assert.match(columns[1], /isparticipant\(alliance: \d+\)/);
            return { cells: [columns, [id, true], [otherId, false]], renderers: ['number','boolean'] };
        }
        return { cells: [columns,
            [id, conflictName, sideOne, sideTwo, turn, endTurn, 'GREAT', 'Ongoing', 'Autumn_War', 'Border dispute'],
            [otherId, 'Spring War', 'Eastern Pact', 'Western League', turn - 1000, turn - 300, 'GREAT', 'Ended', '', '']],
            renderers: columns.map(() => 'text') };
    }
    if (endpoint === 'conflictalliances') {
        readAssociations.push(args.conflicts);
        assert.equal(args.conflicts, String(id));
        return { conflict_alliances: { [id]: sides }, alliance_names: names, participant_windows: { [id]: participantWindows } };
    }
    if (endpoint === 'conflictposts') {
        assert.equal(args.conflicts, String(id));
        return { posts: { [id]: announcements } };
    }
}
// The command stream protocol is network byte order.
function response(value) { const bytes = pack(value), head = Buffer.alloc(4); head.writeUInt32BE(bytes.length); return Buffer.concat([head, bytes]); }
try {
    browser = await chromium.launch({ headless: true, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', route => route.url().startsWith(`ws://127.0.0.1:${port}/`) ? route.connectToServer() : route.close());
    await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) return route.abort('blockedbyclient');
        if (url.pathname === '/api/query') {
            const form = new URLSearchParams(req.postData() ?? '');
            const queries = JSON.parse(form.get('queries') ?? '[]');
            const results = queries.map(([name, args]) => fixture(name, args));
            if (results.every(result => result === undefined)) return route.continue();
            const remaining = queries.filter((_, i) => results[i] === undefined);
            if (remaining.length) {
                form.set('queries', JSON.stringify(remaining));
                const other = unpack(await (await route.fetch({ postData: form.toString() })).body()).results;
                let cursor = 0;
                for (let i = 0; i < results.length; i++) if (results[i] === undefined) results[i] = other[cursor++];
            }
            return route.fulfill({ status: 200, contentType: 'application/msgpack', body: pack({ results }) });
        }
        if (url.pathname.startsWith('/api/')) {
            const data = fixture(url.pathname.slice(5).toLowerCase(), Object.fromEntries(new URLSearchParams(req.postData() ?? '')));
            if (data !== undefined) return route.fulfill({ status: 200, contentType: 'application/msgpack', body: pack(data) });
        }
        const command = decodeURIComponent(url.pathname).replace(/^\/sse\//, '');
        if (command.startsWith('conflict ')) {
            const args = Object.fromEntries(url.searchParams);
            submitted.push({ command, args });
            let message;
            if (command === 'conflict edit end') {
                assert.ok(allowed); assert.equal(args.conflict, String(id));
                if (args.alliance) {
                    assert.equal(args.alliance.replace(/^aa:/i,''), '2');
                    assert.equal(args.time, 'timestamp:' + ((updatedParticipantEnd - 1) * 7200000));
                    assert.equal(participantWindows[2].startTurn, turn + 3);
                    participantWindows[2].endTurn = updatedParticipantEnd;
                    message = 'Set participant end';
                } else {
                    assert.equal(args.time, '-1');
                    endTurn = -1; message = 'Set end. Note: this does not recalculate conflict data';
                }
            } else if (command === 'conflict edit start') {
                assert.ok(allowed); assert.equal(args.conflict, String(id)); assert.equal(args.alliance.replace(/^aa:/i,''), '2');
                assert.equal(args.time, '-1');
                assert.equal(participantWindows[2].endTurn, updatedParticipantEnd);
                participantWindows[2].startTurn = null;
                message = 'Set participant start';
            } else if (command === 'conflict edit rename') {
                assert.ok(allowed); assert.equal(args.conflict, String(id)); assert.equal(args.isCoalition1.toLowerCase(), 'true'); assert.notEqual(args.isCoalition2?.toLowerCase(), 'true');
                sideOne = args.name; message = 'Changed coalition 1 name and pushed to the site';
            } else if (command === 'conflict alliance remove') {
                assert.ok(allowed); assert.equal(args.conflict, String(id)); assert.equal(args.alliances.replace(/^aa:/i,''), String(sides[0][1]));
                delete participantWindows[sides[0][1]];
                sides[0].pop(); message = 'Removed 1 alliance from the conflict. This does NOT update conflict stats.';
            } else if (command === 'conflict edit remove_forum_post') {
                assert.ok(allowed); assert.equal(args.conflict, String(id)); assert.equal(args.url, 'https://forum.politicsandwar.com/index.php?/topic/6001-autumn-war-declaration');
                announcements = {}; message = 'Removed announcement Declaration of war/6001';
            } else if (command === 'conflict sync website') {
                assert.ok(allowed);
                if (args.conflicts.includes(',')) {
                    assert.deepEqual(args.conflicts.split(',').sort(), [String(id), String(otherId)]);
                    for (const flag of ['reinitialize_wars', 'reinitialize_graphs', 'upload_graph']) assert.notEqual(args[flag]?.toLowerCase(), 'true');
                } else {
                    assert.equal(args.conflicts, String(id)); assert.equal(args.reinitialize_wars.toLowerCase(), 'true'); assert.equal(args.reinitialize_graphs.toLowerCase(), 'true'); assert.equal(args.upload_graph.toLowerCase(), 'true');
                }
                message = 'Done! See: https://wars.locutus.link';
            } else throw new Error('Unexpected command: ' + command);
            return route.fulfill({ status: 200, contentType: 'application/x-msgpack', body: response({ content: message }) });
        }
        return route.continue();
    });
    page = await context.newPage();
    page.on('pageerror', err => console.log('[page error]', err.message));
    page.setDefaultTimeout(20000);
    await mkdir(runDir, { recursive: true });
    const shot = async name => {
        const buffer = await page.screenshot({ path: join(runDir, name + '.png') });
        if (name === 'detail' || name === 'review-publish') await writeFile(join(runDir, name + '.b64'), buffer.toString('base64'));
    };
    const reset = async profile => {
        await page.goto(origin + '/__lab');
        await page.getByRole('button', { name: profile === 'officer' ? /Rowan/ : /Mira/ }).click();
        await page.getByRole('heading', { name: 'Locutus', exact: true }).waitFor();
    };
    const enter = async () => {
        if (touch) await page.getByRole('button', { name: 'Browse tools' }).click();
        const link = page.getByRole('link', { name: 'Conflicts', exact: true }).first();
        if (!await link.isVisible()) await page.getByRole('button', { name: 'Stats', exact: true }).click();
        await link.click();
        await page.getByRole('heading', { name: 'Featured conflicts', exact: true }).waitFor();
        await page.getByRole('button', { name: conflictName, exact: true }).waitFor();
    };
    await reset('officer');
    await enter();
    assert.equal(readAssociations.length, 0);
    assert.match(await page.getByRole('link', { name: 'View Autumn War analysis' }).getAttribute('href'), /id=81/);
    await shot('list');
    await page.getByRole('button', { name: 'My alliance', exact: true }).click();
    await page.getByRole('button', { name: 'Spring War', exact: true }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await page.getByRole('button', { name: 'Spring War', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Select visible' }).click();
    await page.getByRole('button', { name: 'Publish selected (2)', exact: true }).click();
    await page.getByText('Autumn War #81', { exact: true }).waitFor();
    await page.getByText('Spring War #82', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Publish selected', exact: true }).click();
    await page.getByText(/Done! See:/).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Clear selection' }).click();
    await page.getByRole('button', { name: conflictName, exact: true }).click();
    await page.getByRole('link', { name: 'Iron Fleet', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Rename Northern Pact' }).waitFor();
    assert.equal(readAssociations[0], String(id));
    await shot('detail');
    const participantRow = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Iron Fleet', exact: true }) });
    await participantRow.getByText(/From .*Through/).waitFor();
    const localInput = timestamp => page.evaluate(ms => {
        const date = new Date(ms);
        return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
    }, timestamp);
    await page.getByRole('button', { name: 'Manage Iron Fleet' }).click();
    await page.getByRole('button', { name: 'Set participation end' }).click();
    const participantEnd = page.getByRole('region', { name: 'Participation end · Iron Fleet' });
    const endInput = participantEnd.getByLabel('Last included war turn', { exact: true });
    assert.equal(await endInput.inputValue(), await localInput((turn + 29) * 7200000));
    await endInput.fill(await localInput((updatedParticipantEnd - 1) * 7200000));
    await participantEnd.getByRole('button', { name: 'Apply', exact: true }).click();
    await participantEnd.getByText('Set participant end').waitFor();
    await participantEnd.getByRole('button', { name: 'Close action' }).click();
    await page.getByRole('button', { name: 'Manage Iron Fleet' }).click();
    await page.getByRole('button', { name: 'Set participation start' }).click();
    const participantStart = page.getByRole('region', { name: 'Participation start · Iron Fleet' });
    assert.equal(await participantStart.getByLabel('Start date', { exact: true }).inputValue(), await localInput((turn + 3) * 7200000));
    await participantStart.getByRole('checkbox', { name: 'Use conflict date' }).check();
    await participantStart.getByRole('button', { name: 'Apply', exact: true }).click();
    await participantStart.getByText('Set participant start').waitFor();
    await participantStart.getByRole('button', { name: 'Close action' }).click();
    await participantRow.getByText(/^Through /).waitFor();
    assert.equal(await participantRow.getByText(/^From /).count(), 0);
    await page.getByRole('button', { name: 'Edit end date' }).click();
    const date = page.getByRole('region', { name: 'Conflict end' });
    await date.getByRole('checkbox', { name: 'Ongoing (no end date)' }).check();
    await date.getByRole('button', { name: 'Apply', exact: true }).click();
    await date.getByText(/does not recalculate conflict data/).waitFor();
    await date.getByRole('button', { name: 'Close action' }).click();
    await page.getByRole('button', { name: 'Rename Northern Pact' }).click();
    const rename = page.getByRole('region', { name: 'Rename Northern Pact' });
    await rename.locator('input:visible').first().fill('Northern Union');
    await rename.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('heading', { name: 'Northern Union', exact: true }).waitFor();
    await rename.getByText('Changed coalition 1 name and pushed to the site').waitFor();
    await rename.getByRole('button', { name: 'Close action' }).click();
    await page.getByRole('button', { name: 'Manage Iron Fleet' }).click();
    await page.getByRole('button', { name: 'Remove alliance', exact: true }).click();
    const remove = page.getByRole('region', { name: 'Remove Iron Fleet from Northern Union' });
    await remove.getByRole('button', { name: 'Remove alliance', exact: true }).click();
    await remove.getByText(/Removed 1 alliance/).waitFor();
    await page.getByRole('link', { name: 'Iron Fleet', exact: true }).waitFor({ state: 'detached' });
    await remove.getByRole('button', { name: 'Close action' }).click();
    await page.getByRole('button', { name: 'Remove announcement Declaration of war' }).click();
    const post = page.getByRole('region', { name: 'Remove announcement · Declaration of war' });
    await post.getByRole('button', { name: 'Remove announcement', exact: true }).click();
    await post.getByText(/Removed announcement Declaration of war/).waitFor();
    await post.getByRole('button', { name: 'Close action' }).click();
    await page.getByRole('button', { name: 'Rebuild & publish', exact: true }).click();
    const sync = page.getByRole('region', { name: 'Rebuild & publish conflict' });
    await shot('review-publish');
    await sync.getByRole('button', { name: 'Rebuild & publish', exact: true }).click();
    await sync.getByText(/Done! See:/).waitFor();
    assert.equal(submitted.length, 8);
    await shot('publish-result');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: conflictName, exact: true }).waitFor();
    allowed = false;
    await reset('member'); await enter();
    assert.ok(permissionReads.includes(false));
    assert.equal(await page.getByRole('button', { name: 'Publish selected' }).count(), 0);
    await page.getByRole('button', { name: conflictName, exact: true }).click();
    await page.getByRole('link', { name: 'Northstar', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Rename Northern Union' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Rebuild & publish', exact: true }).count(), 0);
    // Active conflict self-serve addition remains available, unlike manager mutations.
    await page.getByRole('button', { name: 'Add alliance to Northern Union' }).waitFor();
    assert.equal(submitted.length, 8);
    await shot('limited-permissions');
    console.log('PASS featured conflicts: exact selected publish scope, participant window read/reset/preservation, side, removal, announcement URL, rebuild options, refreshed record, runtime permission and active add behavior; ' + runDir);
} catch (error) {
    if (page) { await page.screenshot({ path: join(runDir, 'failure.png') }).catch(() => {}); console.log((await page.locator('body').innerText()).slice(-3000)); }
    throw error;
} finally { await browser?.close(); await lab.close(); }
