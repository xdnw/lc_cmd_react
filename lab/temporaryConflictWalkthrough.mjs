// Focused real-app LAB-01 walkthrough. Fixtures only intercept this scenario's
// unsupported conflict endpoints; all other requests use the normal lab.
import { startLabServer } from './server.mjs';
import { chromium } from 'playwright';
import { pack, unpack } from 'msgpackr';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const lab = await startLabServer();
const { port, origin } = lab;
const runDir = join('test-results', `temporary-conflict-${Date.now()}-${process.pid}`);
const records = new Map();
const modified = new Map();
const requests = [];
const toIds = str => str.split(",").map(token => Number(token.replace(/^aa:/i, "")));
const inspectedIds = [];
let failAfterWrite = false;
let owner = 0, allowed = true, allianceNames = {}, originalId;
const turnMs = 7200000;
const makeRecord = (col1, col2, start, end) => {
    const uuid = randomUUID(), id = `n/${owner}/${uuid}`;
    const record = { id, name: 'Generated conflict', date: start, end, category: 'GENERATED', revision: randomUUID(), participantWindows: {}, wiki: '', cb: '', status: '',
        alliances: { conflict_alliances: { '-1': [col1, col2] }, alliance_names: allianceNames }, posts: {} };
    records.set(id, record);
    modified.set(id, Date.now());
    return record;
};
function fixture(endpoint, args) {
    if (endpoint === 'permission' && args.command === 'conflict create_temp') return allowed ? { success: true } : { success: false, message: 'Administrator permission required.' };
    if (endpoint === 'virtualconflicts') return args.all && !allowed ? { error: 'You do not have permission to list all temporary conflicts' } :
        [...records].map(([id]) => ({ nationId: owner, uuid: id.split('/')[2], dateModified: modified.get(id), revision: records.get(id).revision }));
    if (endpoint === 'virtualconflictinfo') {
        inspectedIds.push(args.conflict);
        return records.get(args.conflict) ?? { error: 'Temporary conflict not found' };
    }
    if (endpoint === 'reconfigurevirtualconflict') {
        const record = records.get(args.conflict);
        if (!record || args.revision !== record.revision) return { error: 'Temporary conflict changed. Reopen it and review your edits.' };
        const left = toIds(args.col1), right = toIds(args.col2);
        assert.ok(left.length && right.length && !left.some(id => right.includes(id)));
        const date = Number(args.start.split(':')[1]);
        const end = args.end ? Number(args.end.split(':')[1]) : '9223372036854775807';
        const participantWindows = JSON.parse(args.participant_windows ?? '{}');
        requests.push(args);
        const updated = { ...record, date, end, participantWindows, revision: randomUUID(),
            alliances: { ...record.alliances, conflict_alliances: { '-1': [left, right] } } };
        records.set(record.id, updated);
        modified.set(record.id, Date.now());
        return failAfterWrite ? { error: 'Cloud update failed after upload.' } : updated;
    }
    if (endpoint === 'detectconflictstart') {
        assert.ok(!args.force && !args.token && !args.candidate_turn, 'preview must not mutate the reviewed comparison');
        const record = records.get(args.conflict); assert.ok(record);
        const turn = Math.floor(record.date / turnMs) + 1;
        return { conflictId: record.id, currentStartTurn: turn - 1, searchedFromTurn: turn - 1, applied: false, token: randomUUID(), candidates: [
            { turn, coal1Nations: 3, coal2Nations: 0, coal1Declarations: 4, coal2Declarations: 0, totalDeclarations: 4,
                coal1Alliances: [{ allianceId: record.alliances.conflict_alliances['-1'][0][0], allianceName: 'Seed alliance', nations: 3, declarations: 4 }], coal2Alliances: [] }
        ] };
    }
}
function frame(value) { const bytes = pack(value), header = Buffer.alloc(4); header.writeUInt32BE(bytes.length); return Buffer.concat([header, bytes]); }
let browser, page;
try {
    browser = await chromium.launch({ headless: true, args: ['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const touch = process.argv.includes('--touch');
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: touch, serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', route => route.url().startsWith(`ws://127.0.0.1:${port}/`) ? route.connectToServer() : route.close());
    await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) return route.abort('blockedbyclient');
        if (url.pathname === '/api/query') {
            const params = new URLSearchParams(req.postData() ?? '');
            const queries = JSON.parse(params.get('queries') ?? '[]');
            const results = queries.map(([name, args]) => fixture(name, args));
            if (results.every(result => result === undefined)) return route.continue();
            const remaining = queries.filter((_, i) => results[i] === undefined);
            if (remaining.length) {
                params.set('queries', JSON.stringify(remaining));
                const response = await route.fetch({ postData: params.toString() });
                const other = unpack(await response.body()).results;
                let cursor = 0;
                for (let i = 0; i < results.length; i++) if (results[i] === undefined) results[i] = other[cursor++];
            }
            return route.fulfill({ status: 200, contentType: 'application/msgpack', body: pack({ results }) });
        }
        if (url.pathname.startsWith('/api/')) {
            const value = fixture(url.pathname.slice(5).toLowerCase(), Object.fromEntries(new URLSearchParams(req.postData() ?? '')));
            if (value !== undefined) return route.fulfill({ status: 200, contentType: 'application/msgpack', body: pack(value) });
        }
        if (decodeURIComponent(url.pathname) === '/sse/conflict create_temp') {
            assert.ok(allowed);
            const args = Object.fromEntries(url.searchParams);
            const toIds = str => str.split(',').map(token => Number(token.replace(/^aa:/i, '')));
            const left = toIds(args.col1), right = toIds(args.col2);
            assert.ok(left.length && right.length && [...left, ...right].every(id => id in allianceNames));
            assert.ok(!left.some(id => right.includes(id)));
            assert.ok(args.start.startsWith('timestamp:'));
            const date = Number(args.start.split(':')[1]);
            const end = args.end ? Number(args.end.split(':')[1]) : '9223372036854775807';
            requests.push(args);
            const record = makeRecord(left, right, date, end);
            await new Promise(resolve => setTimeout(resolve, 350));
            if (failAfterWrite) return route.fulfill({ status: 200, contentType: 'application/x-msgpack', body: frame({ error: 'Cloud update failed after upload.' }) });
            return route.fulfill({ status: 200, contentType: 'application/x-msgpack', body: frame({
                content: `https://wars.locutus.link/conflict?id=${record.id}\nNote: Generated conflicts do NOT auto update.`
            }) });
        }
        if (url.pathname.startsWith('/sse/conflict')) throw Error(`Unexpected conflict command: ${url.pathname}`);
        return route.continue();
    });
    page = await context.newPage();
    page.on('pageerror', err => console.log('[page error]', err.message));
    page.setDefaultTimeout(25000);
    await mkdir(runDir, { recursive: true });
    const shot = name => page.screenshot({ path: join(runDir, name + '.png') });
    const reset = async profile => {
        await page.goto(origin + '/__lab');
        await page.getByRole('button', { name: profile === 'officer' ? /Rowan/ : /Mira/ }).click();
        await page.getByRole('heading', { name: 'Locutus', exact: true }).waitFor();
        const api = async (name, args = {}) => unpack(await (await context.request.post(origin + '/api/' + name, { form: args })).body());
        owner = Number((await api('session')).nation);
        const options = await api('input_options', { type: 'DBAlliance' });
        const ids = options.key_numeric ?? options.key_string.map(value => Number(value.replace(/^aa:/i, '')));
        allianceNames = Object.fromEntries(ids.map((id, i) => [id, options.text[i]]));
        return ids;
    };
    const [a, b, c] = await reset('officer');
    assert.ok(a && b && c);
    const start = Date.UTC(2026, 10, 1);
    originalId = makeRecord([a], [b], start, '9223372036854775807').id;
    const conflictsNav = page.getByRole('link', { name: 'Conflicts', exact: true }).first();
    if (!await conflictsNav.isVisible()) await page.getByRole('button', { name: 'Stats', exact: true }).click();
    await conflictsNav.click();
    await page.getByRole('link', { name: 'Temporary Conflicts', exact: true }).click();
    await page.getByRole('heading', { name: 'Temporary conflicts', exact: true }).waitFor();
    const uuid = originalId.split('/')[2];
    const coldRow = page.getByRole('button', { name: `Comparison ${uuid.slice(0, 8)}`, exact: true });
    await coldRow.waitFor();
    await shot('desktop-list-uninspected');
    assert.equal(inspectedIds.length, 0, 'listing must not fetch per-record details');
    await coldRow.click();
    const originalLabel = `${allianceNames[a]} vs ${allianceNames[b]}`;
    const revisedLabel = `${allianceNames[a]} vs ${allianceNames[b]} +1`;
    await page.getByRole('heading', { name: originalLabel, exact: true }).waitFor();
    await shot('desktop-existing');
    // Cancellation returns to the original; the remembered label belongs to
    // the same UUID, not to the position of a row in the listing.
    await page.getByRole('button', { name: 'Edit comparison', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel edit' }).click();
    await page.getByRole('heading', { name: originalLabel, exact: true }).waitFor();
    assert.equal(requests.length, 0);
    await page.getByRole('button', { name: /^Close$/ }).click();
    await page.getByRole('button', { name: originalLabel, exact: true }).waitFor();
    assert.deepEqual(inspectedIds, [originalId]);
    // Returning through ordinary navigation may reuse an already inspected
    // exact revision, but must not request the details of each listed record.
    await page.getByRole('link', { name: 'Conflicts', exact: true }).last().click();
    await page.getByRole('link', { name: 'Temporary Conflicts', exact: true }).click();
    await page.getByRole('button', { name: originalLabel, exact: true }).waitFor();
    assert.deepEqual(inspectedIds, [originalId]);
    await page.getByRole('cell', { name: /Nov.*2026.*Ongoing|2026.*Nov.*Ongoing/ }).first().waitFor();
    await shot('desktop-list-inspected');
    await page.getByRole('button', { name: 'Edit comparison ' + originalLabel, exact: true }).click();
    await page.getByRole('heading', { name: originalLabel, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Save comparison' }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Save comparison' && !b.disabled));
    await shot('desktop-editor');
    const section = label => page.locator('section').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
    // Change one side using the actual named selector, keeping the original membership intact.
    await section('Coalition 2').getByRole('combobox').click();
    await section('Coalition 2').getByRole('combobox').fill(allianceNames[c]);
    await page.getByRole('option', { name: allianceNames[c], exact: false }).first().click();
    await page.getByRole('button', { name: 'Detect original start', exact: true }).click();
    await page.getByRole('button', { name: 'Use start date' }).waitFor();
    await shot('desktop-detect');
    await page.getByRole('button', { name: 'Use start date' }).click();
    await page.getByRole('combobox', { name: 'Adjust participant dates for Coalition 2' }).selectOption(String(c));
    const participant = page.getByRole('region', { name: 'Participant dates for ' + allianceNames[c] });
    await participant.locator('input[type=datetime-local]').first().fill('2026-11-03T12:00');
    await participant.locator('input[type=datetime-local]').last().fill('2026-11-05T12:00');
    await participant.getByRole('button', { name: 'Use comparison end' }).click();
    await shot('desktop-participant-exception');
    await participant.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Adjust dates for ' + allianceNames[c] }).waitFor();
    await page.getByRole('button', { name: 'Adjust dates for ' + allianceNames[c] }).click();
    assert.equal(await participant.locator('input[type=datetime-local]').last().inputValue(), '');
    await participant.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Save comparison' }).click();
    await page.getByText('Comparison updated', { exact: true }).waitFor();
    const link = await page.getByRole('link', { name: 'Open analysis', exact: true }).last().getAttribute('href');
    const newId = new URL(link).searchParams.get('id');
    assert.equal(newId, originalId);
    assert.equal(records.size, 1);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].start, `timestamp:${start + turnMs}`);
    assert.ok(!('end' in requests[0]));
    assert.deepEqual(records.get(newId).alliances.conflict_alliances['-1'], [[a], [b,c]]);
    assert.ok(records.get(newId).participantWindows[c].startTurn > Math.floor(start / turnMs));
    assert.equal(records.get(newId).participantWindows[c].endTurn, null);
    assert.equal(await page.getByRole('button', { name: 'Save comparison' }).count(), 0);
    await page.getByRole('heading', { name: revisedLabel, exact: true }).last().waitFor();
    await shot('desktop-result');
    await page.setViewportSize({ width: 390, height: 844 });
    const press = locator => touch ? locator.tap() : locator.click();
    await press(page.getByRole('button', { name: 'Back to comparison', exact: true }));
    await page.getByRole('heading', { name: revisedLabel, exact: true }).last().waitFor();
    await press(page.getByRole('button', { name: 'Edit comparison', exact: true }));
    await press(page.getByRole('button', { name: 'Adjust dates for ' + allianceNames[c] }));
    await shot('narrow-editor');
    // New create path starts from the ordinary page; selecting both sides is
    // explicit. Denied identity should never be offered a runnable action.
    await page.goto(origin + '/#/temporary-conflicts');
    await page.reload();
    await press(page.getByRole('button', { name: 'New comparison' }));
    await page.getByRole('button', { name: 'Create comparison' }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Create comparison' }).isDisabled());
    await shot('narrow-create');
    const pick = async (label, name) => {
        const input = section(label).getByRole('combobox');
        await input.click();
        await input.fill(name);
        await page.getByRole('option', { name, exact: false }).first().click();
        // The shared multi-select deliberately stays open for further choices.
        // Close it by tapping its heading before moving to the next side.
        await section(label).getByRole('heading', { name: label, exact: true }).click();
    };
    await pick('Coalition 1', allianceNames[a]);
    await pick('Coalition 2', allianceNames[a]);
    await page.getByText('An alliance cannot be on both sides.').waitFor();
    await section('Coalition 2').getByRole('button', { name: 'Remove ' + allianceNames[a] }).click();
    await pick('Coalition 2', allianceNames[b]);
    await page.getByLabel('Start date and time').fill('2026-11-01T10:00');
    await page.getByRole('checkbox', { name: 'Ongoing' }).uncheck();
    await page.getByLabel('End date and time').fill('2026-10-31T10:00');
    await page.getByText('Choose an end date at least one game turn after the start.').waitFor();
    await page.getByLabel('End date and time').fill('2026-11-04T10:00');
    await press(page.getByRole('button', { name: 'Create comparison' }));
    await page.getByText('Comparison created', { exact: true }).waitFor();
    assert.equal(requests.length, 2);
    assert.ok(requests[1].end);
    await shot('narrow-result');
    // Even an explicit server error can follow an upload. Do not leave a
    // runnable duplicate of the submitted comparison on screen.
    await page.getByRole('link', { name: 'View comparison', exact: true }).click();
    await page.getByRole('heading', { name: originalLabel, exact: true }).last().waitFor();
    await page.getByRole('button', { name: 'Edit comparison', exact: true }).click();
    await page.getByRole('button', { name: 'Save comparison' }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Save comparison' && !b.disabled));
    failAfterWrite = true;
    await press(page.getByRole('button', { name: 'Save comparison' }));
    await page.getByText(/Save not confirmed:.*Cloud update failed after upload/).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Save comparison' }).isDisabled());
    assert.equal(requests.length, 3);
    const unconfirmedId = [...records.keys()].at(-1);
    await press(page.getByRole('button', { name: 'Check comparison', exact: true }));
    await page.getByRole('heading', { name: originalLabel, exact: true }).last().waitFor();
    await page.getByRole('button', { name: /^Close$/ }).click();
    await page.getByRole('heading', { name: 'Temporary conflicts', exact: true }).waitFor();
    assert.equal(records.size, 2);
    assert.ok(records.has(unconfirmedId));
    await page.getByText('Loading temporary conflicts…').waitFor({state: 'hidden'});
    await page.getByRole('button', { name: 'New comparison' }).waitFor();
    const table = page.locator('table').last();
    assert.equal(await table.locator('th').nth(1).innerText().then(t => t.trim()), 'Comparison');
    await shot('narrow-recovery');
    const inspectedBefore = inspectedIds.length;
    // A new cold revision must no longer claim the earlier inspected side/date summary.
    const old = records.get(unconfirmedId);
    records.set(unconfirmedId, { ...old, revision: randomUUID() });
    modified.set(unconfirmedId, Date.now());
    await press(page.getByRole('button', { name: 'All', exact: true }));
    await page.getByRole('button', { name: `Comparison ${unconfirmedId.split('/')[2].slice(0,8)}`, exact: true }).waitFor();
    assert.equal(inspectedIds.length, inspectedBefore);
    failAfterWrite = false;
    allowed = false;
    records.clear();
    await reset('member');
    const ownExisting = makeRecord([a], [b], start, '9223372036854775807');
    await page.goto(origin + '/#/temporary-conflicts');
    await page.getByRole('heading', { name: 'Temporary conflicts', exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'New comparison' }).isDisabled());
    await page.getByRole('button', { name: 'Edit comparison ' + ownExisting.id.split('/')[2].slice(0, 8), exact: true }).click();
    await page.getByRole('button', { name: 'Save comparison' }).waitFor();
    await page.getByRole('button', { name: 'Cancel edit' }).click();
    assert.equal(requests.length, 3);
    console.log('PASS: existing identity, cancel, side revision, real detection preview, same-ID edit and participant dates, explicit creation ID, narrow targeted reopen, ambiguous upload recovery, denied creation');
    console.log('Captures:', runDir);
} catch (error) {
    if (page) {
        console.error(String(error), (await page.locator('body').innerText()).slice(0, 4500));
        await page.screenshot({ path: join(runDir, 'failure.png') }).catch(() => {});
    }
    throw error;
} finally {
    try { await browser?.close(); }
    finally { await lab.close(); }
}
