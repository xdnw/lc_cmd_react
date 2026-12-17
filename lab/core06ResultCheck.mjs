import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { pack } from 'msgpackr';
import { startLabServer } from './server.mjs';

const lab = await startLabServer();
const dir = join('test-results', 'core06-results-' + Date.now());
await mkdir(dir, { recursive: true });
let browser;
try {
    browser = await chromium.launch({ headless: true, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
    await context.route('**/*', route => new URL(route.request().url()).origin === lab.origin ? route.continue() : route.abort('blockedbyclient'));
    await context.routeWebSocket('**/*', route => route.url().startsWith('ws://127.0.0.1:' + lab.port + '/') ? route.connectToServer() : route.close());
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.goto(lab.origin + '/__lab');
    await page.getByRole('button', { name: /Mira/ }).click();
    await page.getByRole('heading', { name: 'Locutus', exact: true }).waitFor();
    const open = async name => {
        await page.goto(lab.origin + '/#/home');
        await page.getByRole('searchbox', { name: 'Find a tool or command' }).fill('/' + name);
        await page.getByRole('button', { name: '/' + name, exact: true }).click();
        return page.getByRole('dialog', { name: '/' + name, exact: true });
    };
    const me = await open('me');
    await me.getByRole('button', { name: 'Run', exact: true }).click();
    await me.locator('.embedTitle').getByText('Alder Reach', { exact: true }).waitFor();
    const time = me.locator('.discord-timestamp button').first();
    await time.click();
    const copy = page.getByLabel('Copy timestamp', { exact: true });
    await copy.waitFor();
    await page.screenshot({ path: join(dir, 'me-time-desktop.png') });
    await copy.click();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^<t:-?\d+:R>$/);
    await page.keyboard.press('Escape');
    await me.waitFor();
    await me.getByRole('button', { name: 'Close', exact: true }).click();
    const rows = ['credits', 'food', 'coal', 'oil', 'uranium', 'lead', 'iron', 'bauxite', 'gasoline', 'munitions', 'steel', 'aluminum'];
    const low = [0, 112, 2694.5, 3210, 3180, 1900, 2400, 1800, 3890, 1850, 4210, 3930];
    const high = low.map((value, i) => value === 0 ? 0 : value + 3 + i * 12);
    const number = value => value.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
    const vector = values => '{' + rows.flatMap((resource, i) => values[i] ? [resource.toUpperCase() + '=' + number(values[i])] : []).join(', ') + '}';
    const result = average => ({ id: 'core06-trade-' + average, content: '', embeds: [{
        title: average ? 'Global Trade Average 7d' : 'Trade Price',
        description: 'low: `' + vector(low) + '`\nhigh: `' + vector(high) + '`\n',
        fields: [{ name: 'Resource', value: rows.map(key => average ? `[${key}](https://tinyurl.com/qmm5ue7?resource1=${key})` : key).join('\n'), inline: true },
            { name: 'Low', value: low.map(value => number(value)).join('\n'), inline: true },
            { name: 'High', value: high.map(value => number(value)).join('\n'), inline: true }],
    }], buttons: [{ label: 'Refresh', cmd: '=' + JSON.stringify(average ? { '': 'trade average', time: '7d' } : { '': 'trade price' }) }] });
    const tradeCommand = url => decodeURIComponent(url.pathname).replaceAll('/', ' ');
    await page.route(url => url.origin === lab.origin && [' sse trade average', ' sse trade price'].includes(tradeCommand(url)), route => {
        // Source-shaped synthetic read (TradeCommands.GlobalTradeAverage);
        // no live request and no claim about real prices.
        const payload = pack(result(tradeCommand(new URL(route.request().url())) === ' sse trade average'));
        const header = Buffer.alloc(4); header.writeUInt32BE(payload.length);
        return route.fulfill({ status: 200, contentType: 'application/x-msgpack', body: Buffer.concat([header, payload]) });
    });
    const average = await open('trade average');
    await average.locator('input[type="datetime-local"]').fill('2026-12-08T12:00');
    await average.getByRole('button', { name: 'Run', exact: true }).click();
    await average.locator('.embedFieldColumns').waitFor();
    assert.equal(await average.locator('.embedFieldColumns .embedField').count(), 3);
    assert.equal(await average.locator('.embedFieldColumns .embedField').nth(1).locator('.embedFieldValue').evaluate(el => getComputedStyle(el).textAlign), 'right');
    assert.equal(await average.locator('.embedDescription').count(), 0);
    assert.equal(await average.locator('details').filter({ hasText: 'Price maps' }).evaluate(el => el.open), false);
    await average.getByRole('link', { name: 'food' }).waitFor();
    await average.getByRole('button', { name: 'Refresh', exact: true }).waitFor();
    await page.screenshot({ path: join(dir, 'average-desktop.png') });
    if (['desktop', 'both'].includes(process.env.LAB_CORE06_INLINE)) console.log('CAPTURE:' + (await page.screenshot({ type: 'jpeg', quality: 45 })).toString('base64'));
    await page.setViewportSize({ width: 390, height: 844 });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await average.locator('.embedFieldColumns').scrollIntoViewIfNeeded();
    const aligned = await average.locator('.embedFieldColumns .embedField').evaluateAll(fields => fields.map(f => f.getBoundingClientRect().top));
    assert.equal(new Set(aligned).size, 1);
    await page.screenshot({ path: join(dir, 'average-narrow.png') });
    if (['narrow', 'both'].includes(process.env.LAB_CORE06_INLINE)) console.log('CAPTURE:' + (await page.screenshot({ type: 'jpeg', quality: 60 })).toString('base64'));
    await average.getByText('Price maps', { exact: true }).tap();
    await average.getByRole('button', { name: 'Copy low price map' }).tap();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), vector(low));
    await page.screenshot({ path: join(dir, 'average-maps-narrow.png') });
    await average.getByRole('button', { name: 'Close', exact: true }).tap();
    await page.setViewportSize({ width: 1440, height: 900 });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const price = await open('trade price');
    await price.getByRole('button', { name: 'Open /trade price page', exact: true }).click();
    await page.waitForURL(url => decodeURIComponent(url.hash) === '#/command/trade price');
    await page.getByRole('button', { name: /^Run \(/ }).click();
    await page.locator('.embedFieldColumns').waitFor();
    assert.equal(await page.locator('.embedDescription').count(), 0);
    await page.getByRole('button', { name: 'Refresh', exact: true }).waitFor();
    await page.screenshot({ path: join(dir, 'price-page-desktop.png') });
    await page.getByText('Price maps', { exact: true }).click();
    await page.getByRole('button', { name: 'Copy high price map' }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), vector(high));
    await page.getByText('Price maps', { exact: true }).click();
    const refreshResponse = page.waitForResponse(response => tradeCommand(new URL(response.url())) === ' sse trade price');
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await refreshResponse;
    await page.setViewportSize({ width: 390, height: 844 });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const meNarrow = await open('me');
    await meNarrow.getByRole('button', { name: 'Run', exact: true }).tap();
    const narrowTime = meNarrow.locator('.discord-timestamp button').first();
    await narrowTime.tap();
    await page.getByLabel('Copy timestamp', { exact: true }).waitFor();
    await page.screenshot({ path: join(dir, 'me-time-narrow.png') });
    await page.getByLabel('Copy timestamp', { exact: true }).tap();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^<t:-?\d+:R>$/);
    console.log('PASS exact matching trade comparison, original map copy desktop/page and phone/modal, actual Refresh and hosted timestamp inspection; captures ' + dir);
} finally {
    await browser?.close();
    await lab.close();
}
