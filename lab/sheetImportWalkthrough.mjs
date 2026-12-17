import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pack } from 'msgpackr';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startLabServer } from './server.mjs';

const touch = process.argv.includes('--touch');
const lab = await startLabServer();
const { origin, port } = lab;
const runDir = join('test-results', 'sheet-import-' + Date.now() + '-' + process.pid);
let browser;
try {
    await mkdir(runDir, { recursive: true });
    browser = await chromium.launch({ headless: true, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
    await context.routeWebSocket('**/*', route => route.url().startsWith('ws://127.0.0.1:' + port + '/') ? route.connectToServer() : route.close());
    const page = await context.newPage();
    const requests = [];
    const id = 'fixture_abcdefghijklmnopqrstuvwxyz123';
    const url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
    // Only this command is synthetic; the app entry, table query, dialog,
    // command transport/response decoder and rendering remain the real lab.
    // The fixture represents the corrected command accepting supplied headers,
    // neither actual Google Sheets writes nor a live Locutus integration test.
    await page.route(/\/sse\/sheet_custom(?:%20| )import_json(?:\?|$)/, async route => {
        const args = Object.fromEntries(new URL(route.request().url()).searchParams);
        requests.push(args);
        assert.deepEqual(Object.keys(args).sort(), ['json', 'sheet']);
        const recipe = JSON.parse(args.json);
        assert.deepEqual(recipe, { 'alliance readiness | nation:AA:91001': ['{getnation}', '{getcities}', '{getscore}'] });
        assert.equal(args.sheet, 'sheet:' + (requests.length === 1 ? 'MissingFixture' : id));
        const result = requests.length === 1 ? { content: 'Spreadsheet not found or accessible', success: false } :
            { content: '**Result**:\n- Tabs: `alliance readiness | nation:AA:91001`, updated successfully.\nUrl: <' + url + '>' };
        const body = pack(result), header = Buffer.alloc(4);
        header.writeUInt32BE(body.length);
        await route.fulfill({ status: 200, contentType: 'application/x-msgpack', body: Buffer.concat([header, body]) });
    });
    await page.goto(origin + '/__lab');
    await page.getByRole('button', { name: /Rowan/ }).click();
    await page.getByRole('link', { name: /Tables|Table Builder/i }).first().click();
    await page.getByRole('button', { name: 'Generate Table' }).waitFor();
    const params = new URLSearchParams({ type: 'DBNation', sel: 'AA:91001' });
    ['{getnation};Nation', '{getcities};Cities', '{getscore};Score'].forEach(col => params.append('col', col));
    await page.goto(origin + '/#/custom_table?' + encodeURIComponent(params.toString()));
    await page.reload();
    await page.getByRole('button', { name: 'Generate Table' }).click();
    await page.getByRole('table').last().getByRole('button', { name: /Score/ }).waitFor();
    await page.screenshot({ path: join(runDir, 'table.png') });
    // The uncommitted editor draft must never replace the applied recipe.
    await page.getByRole('button', { name: /Selection:.*AA:91001/ }).click();
    await page.locator('input[value="AA:91001"]:visible').fill('AA:91002');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: /Selection:.*AA:91002/ }).click();
    await page.getByRole('button', { name: 'To Google Sheets' }).click();
    const dialog = page.getByRole('dialog');
    const dest = dialog.getByLabel('Spreadsheet', { exact: true });
    const label = dialog.getByLabel(/^Tab label/);
    const confirm = dialog.getByRole('checkbox', { name: 'Replace the contents if the tab already exists.' });
    const submit = dialog.getByRole('button', { name: 'Import', exact: true });
    assert.equal(await submit.isDisabled(), true);
    await dest.fill('sheet:MissingFixture');
    await label.fill('alliance readiness');
    await dialog.getByText('alliance readiness | nation:AA:91001', { exact: true }).waitFor();
    await confirm.check();
    await label.fill('Changed');
    assert.equal(await confirm.isChecked(), false);
    await label.fill('alliance readiness');
    await confirm.check();
    await submit.click();
    await dialog.getByText('Spreadsheet not found or accessible', { exact: false }).last().waitFor();
    assert.equal(await confirm.isChecked(), false);
    await dest.fill(url + '#gid=42');
    assert.equal(await dialog.getByRole('link', { name: 'Open spreadsheet' }).getAttribute('href'), url);
    assert.equal(await submit.isDisabled(), true);
    await dialog.getByText('Recipe and manual setup').click();
    await dialog.getByRole('button', { name: 'Copy raw recipe JSON' }).waitFor();
    await dialog.getByText('Recipe and manual setup').click();
    await confirm.check();
    await page.screenshot({ path: join(runDir, 'review.png') });
    await submit.click();
    await dialog.getByText(/updated successfully/).last().waitFor();
    assert.equal(await requests.length, 2);
    await dialog.getByRole('link', { name: 'Open returned spreadsheet' }).waitFor();
    assert.equal(await dialog.getByRole('link', { name: 'Open returned spreadsheet' }).getAttribute('href'), url);
    await page.screenshot({ path: join(runDir, 'result.png') });
    await dialog.getByText('Recipe and manual setup').click();
    await dialog.getByRole('button', { name: 'Edit full import command' }).click();
    await page.getByRole('button', { name: 'Review import', exact: true }).waitFor();
    assert.equal(requests.length, 2, 'opening the expert command does not execute');
    await page.screenshot({ path: join(runDir, 'advanced.png') });
    await page.keyboard.press('Escape');
    await page.getByRole('table').last().getByRole('button', { name: /Score/ }).waitFor();
    console.log('PASS table entry -> destination/recipe/replacement -> denied and returned result/link -> applied table. Captures:', runDir);
} finally {
    await browser?.close();
    await lab.close();
}
