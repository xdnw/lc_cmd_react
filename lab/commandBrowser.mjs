import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startLabServer } from './server.mjs';

const lab = await startLabServer();
const dir = join('test-results', `lab-command-browser-${Date.now()}-${process.pid}`);
await mkdir(dir, {recursive: true});
let browser;
try {
    browser = await chromium.launch({headless: true, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    for (const narrow of [false, true]) {
        const context = await browser.newContext({
            viewport: narrow ? {width:390,height:844} : {width:1440,height:900},
            hasTouch: narrow, isMobile: narrow, serviceWorkers: 'block'
        });
        await context.route('**/*', route => new URL(route.request().url()).origin === lab.origin ? route.continue() : route.abort('blockedbyclient'));
        await context.routeWebSocket('**/*', route => route.url().startsWith(`ws://127.0.0.1:${lab.port}/`) ? route.connectToServer() : route.close());
        await context.grantPermissions(['clipboard-read','clipboard-write'], {origin:lab.origin});
        const page = await context.newPage();
        page.on('pageerror', error => console.error('[browser]', error.message));
        await page.goto(lab.origin + '/__lab');
        await page.getByRole('button', {name:/Mira/}).click();
        await page.waitForURL('**/#/home');
        const browserLink = page.getByRole('link', {name:'Command Browser', exact:true}).and(page.locator(':visible')).first();
        await page.getByRole('heading', {name:'Locutus',exact:true}).waitFor();
        if (!await browserLink.isVisible()) await page.getByRole('button', {name:'Browse tools'}).click();
        await browserLink.click();
        const search = page.getByRole('combobox', {name:'Command list search'});
        const list = page.getByRole('listbox', {name:'Commands'});
        const options = list.getByRole('option');
        await search.waitFor();
        await options.first().waitFor({state:'visible'});
        const label = narrow ? 'phone' : 'desktop';
        await page.screenshot({path:join(dir, label+'-cold.png')});
        console.log(label, 'first options', (await options.allTextContents()).slice(0,8));
        console.log(label, 'list bounds', await list.boundingBox(), 'first row', await options.first().boundingBox());
        const scroller = list.locator('[data-virtuoso-scroller]');
        const activate = locator => narrow ? locator.tap() : locator.click();
        if (narrow) {
            const bounds = await scroller.boundingBox();
            const cdp = await context.newCDPSession(page);
            const x = bounds.x + bounds.width / 2;
            const y = Math.min(bounds.y + bounds.height - 60, 770);
            await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]});
            for (let offset=30; offset<=210; offset+=30) {
                await cdp.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x,y:y-offset}]});
                await page.waitForTimeout(20);
            }
            await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
            await page.waitForTimeout(180);
            assert.ok(await scroller.evaluate(element => element.scrollTop) > 0, 'touch scrolling moves the command list');
            await cdp.detach();
        }
        await scroller.evaluate(element => {element.scrollTop = element.scrollHeight - element.clientHeight;});
        await page.waitForTimeout(250);
        console.log(label, 'after scroll', (await options.allTextContents()).slice(-2));
        await activate(page.getByRole('button',{name:'War & spies',exact:true}));
        await options.first().waitFor();
        await page.screenshot({path:join(dir,label+'-war.png')});
        assert.match(await options.first().innerText(), /war|spy|simulate/i);
        await search.fill('beige reminder');
        await options.first().filter({hasText:'alerts beige beigealert'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'War & spies',exact:true}).getAttribute('aria-pressed'),'true');
        await page.screenshot({path:join(dir,label+'-beige-reminder.png')});
        await search.fill('');
        await activate(page.getByRole('button',{name:'All commands',exact:true}));
        await activate(page.getByRole('button',{name:'Costs & builds',exact:true}));
        await search.fill('research upgrade cost');
        await options.first().filter({hasText:'research cost'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Costs & builds',exact:true}).getAttribute('aria-pressed'),'true');
        await page.screenshot({path:join(dir,label+'-costs.png')});
        await search.fill('');
        await activate(page.getByRole('button',{name:'All commands',exact:true}));
        await search.fill('best city build');
        await options.first().filter({hasText:'city optimalbuild'}).waitFor();
        await page.getByText(/Searching…/).waitFor({state:'hidden'});
        await page.screenshot({path:join(dir,label+'-search.png')});
        if (narrow) await options.first().tap();
        else await search.press('Enter');
        await page.waitForURL(url => decodeURIComponent(url.hash).replace(/^#\/?/,'') === 'command/city optimalbuild');
        console.log(label, 'opened',page.url());
        await page.goBack();
        await search.waitFor();
        assert.equal(await search.inputValue(),'best city build');
        await page.getByRole('button',{name:'War & spies',exact:true}).click();
        await search.fill('/admin bot stop');
        await options.first().filter({hasText:'admin bot stop'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'All commands',exact:true}).getAttribute('aria-pressed'),'true');
        await page.getByRole('button',{name:'Toggle filters'}).click();
        await page.getByRole('radiogroup',{name:'viewable'}).getByRole('radio',{name:'True'}).click();
        await page.getByText('No commands match the current search.').waitFor();
        await page.getByRole('button',{name:/Clear filters/}).click();
        await options.first().filter({hasText:'admin bot stop'}).waitFor();
        await page.getByRole('button',{name:'Toggle filters'}).click();
        await page.getByRole('button',{name:'Copy command list'}).click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert.match(copied,/Command\tDescription/);
        assert.match(copied,/\/admin bot stop\t/);
        await search.fill('noSuchCommandZZZZ');
        await page.getByText('No commands match the current search.').waitFor();
        await search.fill('');
        await options.first().waitFor();
        console.log(label,'PASS topics, task search, command navigation/back, literal search, filters, copy, empty/reset');
        await context.close();
    }
    console.log('Command browser captures:',dir);
} finally { await browser?.close(); await lab.close(); }
