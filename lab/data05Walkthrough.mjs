import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startLabServer } from './server.mjs';

const touch = process.argv.includes('--touch');
const lab = await startLabServer({ watch: false });
const { origin, port } = lab;
const captures = join('test-results', 'data05-' + Date.now() + '-' + process.pid);
let browser;
try {
    await mkdir(captures, { recursive: true });
    browser = await chromium.launch({ headless: true, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
    await context.routeWebSocket('**/*', route => route.url().startsWith('ws://127.0.0.1:' + port + '/') ? route.connectToServer() : route.close());
    const page = await context.newPage();
    console.log('DATA-05 captures:', captures);
    const shot = name => page.screenshot({ path: join(captures, name + '.png') });
    const go = path => page.goto(origin + '/#' + path);
    const saved = () => page.getByRole('button', { name: 'Saved views', exact: true });
    const dialog = page.getByRole('dialog');
    const generate = () => page.getByRole('button', { name: 'Generate Table' }).click();
    const table = page.getByRole('table').last();
    const composer = page.getByRole('region', { name: 'Table composer' });
    const readHeaders = async () => (await table.locator('thead th').allTextContents()).map(text => text.replace(/\s+/g, '').trim());
    const close = async () => {
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('div.fixed.inset-0.z-50[data-state="closed"]').waitFor({ state: 'hidden' });
    };
    const enter = async () => {
        await page.getByRole('main').getByRole('link', { name: /Tables|Table Builder/i }).first().click();
        await page.getByRole('button', { name: 'Generate Table' }).waitFor();
    };
    await page.goto(origin + '/__lab');
    await page.getByRole('button', { name: /Rowan/ }).click();
    await enter();
    await saved().click();
    await dialog.getByText('No saved views yet.').waitFor();
    await close();
    // Seed a normal existing shared configuration; no fake result or endpoint.
    const params = new URLSearchParams({ type: 'DBNation', sel: 'AA:91001' });
    ['{getnation};Nation', '{getscore};Score', '{getcities};Cities'].forEach(col => params.append('col', col));
    params.append('sort', '2;desc');
    await go('/custom_table?' + encodeURIComponent(params.toString()));
    await page.reload();
    await generate();
    await table.getByRole('button', { name: /Cities.*↓/ }).waitFor();
    const expected = await readHeaders();
    assert.deepEqual(expected.slice(1, 3), ['Nation', 'Score']);
    assert.match(expected[3], /^Cities↓(?:1)?$/);
    await shot('applied');
    // Different ungenerated population must not be captured.
    await page.getByRole('button', { name: 'Edit population' }).click();
    await composer.getByRole('button', { name: 'Filter expression' }).click();
    await page.locator('input[value="AA:91001"]:visible').fill('AA:91002');
    await page.keyboard.press('Tab');
    await saved().click();
    await dialog.getByLabel('Save applied view as').fill('Copper Coast readiness');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await dialog.getByRole('button', { name: 'Copper Coast readiness', exact: true }).waitFor();
    await shot('saved-while-draft');
    await dialog.getByRole('button', { name: 'Copper Coast readiness', exact: true }).click();
    await dialog.getByRole('button', { name: 'Replace draft', exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.getByRole('button', { name: 'Copper Coast readiness', exact: true }).click();
    await dialog.getByRole('button', { name: 'Replace draft', exact: true }).click();
    await composer.getByText('Copper Coast nations', {exact: true}).waitFor();
    assert.deepEqual(await readHeaders(), expected);
    await generate();
    await page.getByRole('button', { name: 'Edit population' }).waitFor();
    // Cold return through Home, after reload. No query is automatically applied.
    await go('/home');
    await page.reload();
    await enter();
    await saved().click();
    await dialog.getByRole('button', { name: 'Copper Coast readiness', exact: true }).click();
    await composer.getByText('Copper Coast nations', {exact: true}).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Edit population' }).count(), 0);
    await generate();
    await table.getByRole('button', { name: /Cities.*↓/ }).waitFor();
    assert.deepEqual(await readHeaders(), expected);
    await shot('returned');
    // Other server gets neither the name nor the definition; switching back restores it.
    await go('/guild_select');
    await page.getByRole('radio', { name: /Harbor Council/ }).check();
    await page.getByRole('button', { name: 'Switch server', exact: true }).click();
    await page.waitForURL('**/#/home');
    await page.getByRole('main').getByText('Raid targets', { exact: true }).waitFor();
    await enter();
    await saved().click();
    await dialog.getByText('No saved views yet.').waitFor();
    await close();
    await go('/guild_select');
    await page.getByRole('radio', { name: /Copper Coast/ }).check();
    await page.getByRole('button', { name: 'Switch server', exact: true }).click();
    await page.waitForURL('**/#/home');
    await enter();
    await saved().click();
    await dialog.getByRole('button', { name: 'Remove Copper Coast readiness', exact: true }).click();
    await dialog.getByText('No saved views yet.').waitFor();
    console.log('PASS applied save, draft replacement, normal-entry repeat, exact headings/sort, server isolation and removal. Captures:', captures);
} finally {
    await browser?.close();
    await lab.close();
}
