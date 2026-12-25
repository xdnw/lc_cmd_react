import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startLabServer } from './server.mjs';
process.env.LAB_ALLIANCE_PERIOD = "1";
process.env.LAB_LARGE_ENTITY_OPTIONS = "1";
const { origin, port, close } = await startLabServer();
function requestArgs(request, name) {
    const form = new URLSearchParams(request.postData() ?? "");
    if (request.url().toLowerCase().includes("/api/" + name)) return Object.fromEntries(form);
    if (request.url().includes("/api/query") && form.has("queries")) return JSON.parse(form.get("queries")).find(([key]) => key === name)?.[1] ?? null;
    return null;
}
const runDir = join('test-results', 'profile-compare-' + Date.now() + '-' + process.pid);
await mkdir(runDir, { recursive: true });
let browser, page;
try {
    browser = await chromium.launch({headless: true, args: ['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    for (const touch of [false,true]) {
        const context = await browser.newContext({viewport: touch ? {width:390,height:844} : {width:1440,height:900}, hasTouch:touch, serviceWorkers:'block'});
        await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
        await context.routeWebSocket('**/*',route=>route.url().startsWith('ws://127.0.0.1:'+port+'/')?route.connectToServer():route.close());
        await context.addInitScript(() => {
            // Read Chart.js's drawn labels, not a second tick calculation.
            window.__tierAxisTicks = [];
            const clear = CanvasRenderingContext2D.prototype.clearRect;
            const fill = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.clearRect = function (...args) {
                if (this.canvas.closest('[aria-label="Analysis result"]')) window.__tierAxisTicks = [];
                return clear.apply(this, args);
            };
            CanvasRenderingContext2D.prototype.fillText = function (label, ...args) {
                if (this.canvas.closest('[aria-label="Analysis result"]') && this.textAlign === 'right' && /^-?\d+(?:\.\d+)?$/.test(String(label))) {
                    window.__tierAxisTicks.push(Number(label));
                }
                return fill.call(this, label, ...args);
            };
        });
        page = await context.newPage();
        page.setDefaultTimeout(30000);
        page.setDefaultNavigationTimeout(90000);
        page.on("pageerror", error => console.warn("[page error]", error.message));
        const visible = loc => loc.first().waitFor({state:'visible'});
        const shot = name => page.screenshot({path: join(runDir,(touch?'touch-':'desktop-')+name+'.png')});
        await page.goto(origin+'/');
        await visible(page.getByRole('heading',{name:'Locutus',exact:true}));
        const entry = page.getByRole('link',{name:'Nation lookup',exact:true}).first();
        if (!await entry.isVisible()) {
            const tools = page.getByRole('button',{name:'Browse tools',exact:true}).first();
            if (await tools.isVisible()) await tools.click();
            if (!await entry.isVisible()) await page.getByRole('button',{name:'Stats',exact:true}).first().click();
        }
        await entry.click();
        await page.getByRole('group',{name:'Choose nation'}).getByRole('combobox').fill('92001');
        await page.getByRole('option').filter({hasText:'Alder Reach'}).first().click();
        await visible(page.getByRole('heading',{name:'Alder Reach',exact:true}));
        await shot('nation-profile');
        await page.getByRole('button',{name:'Compare',exact:true}).click();
        const dialog = page.getByRole('dialog');
        const comparisonInput = dialog.getByRole('group',{name:'Other nations'}).getByRole('combobox');
        await comparisonInput.waitFor();
        await comparisonInput.evaluate(input => {
            const data = new DataTransfer();
            data.setData('text/plain', '92002\nhttps://politicsandwar.com/nation/id=92010');
            input.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
        });
        await dialog.getByText('Northglass',{exact:true}).waitFor();
        await dialog.getByText('Hearth Key',{exact:true}).waitFor();
        await shot('nation-chooser');
        await dialog.getByRole('link',{name:'Compare nations'}).click();
        await visible(page.getByRole('heading',{name:'Chosen nations'}));
        await visible(page.getByRole('link',{name:/Open Alder Reach in Politics/}).last());
        await visible(page.getByRole('link',{name:/Open Northglass in Politics/}));
        await visible(page.getByRole('link',{name:/Open Hearth Key in Politics/}));
        for (const column of ['Cities','Score','Alliance','Aircraft','Tanks','Soldiers','Ships']) {
            await page.getByRole('columnheader',{name:new RegExp(column,'i')}).waitFor({state:'attached'});
        }
        assert.equal(await page.getByRole('button',{name:/^Members \d/}).count(),0);
        assert.equal(await page.getByRole('combobox',{name:'Roster measures'}).count(),0);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await shot('nation-roster');
        await page.getByRole('link',{name:'Back to Alder Reach',exact:true}).click();
        await visible(page.getByRole('heading',{name:'Alder Reach',exact:true}));
        if (process.env.LAB_PUBLIC_ROSTER_ONLY === '1') { await context.close(); continue; }
        await page.getByRole('link',{name:'Copper Coast',exact:true}).click();
        await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
        await shot('alliance-profile');
        await page.getByRole('button',{name:'Compare',exact:true}).click();
        await visible(dialog.getByText('Harbor Council',{exact:true}));
        await dialog.getByRole('checkbox',{name:'Harbor Council'}).check();
        await shot('alliance-chooser');
        await dialog.getByRole('link',{name:'City tiers',exact:true}).click();
        await visible(page.getByRole('heading',{name:'Compare city tiers',exact:true}));
        const args = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
        assert.equal(args.get('coalition1'),'AA:91001'); assert.equal(args.get('coalition2'),'AA:91002');
        await shot('tier-config');
        const measure = page.getByLabel('Measure', {exact:true});
        const groupBy = page.getByLabel('Group by', {exact:true});
        const aggregation = page.getByLabel('Aggregation', {exact:true});
        await visible(measure); await visible(groupBy); await visible(aggregation);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        const dimensions = () => page.evaluate(() => {
            const rect = selector => {
                const box = document.querySelector(selector)?.getBoundingClientRect();
                return box ? {x:Math.round(box.x),y:Math.round(box.y),width:Math.round(box.width),height:Math.round(box.height)} : null;
            };
            return {viewport:innerWidth,config:rect('[aria-label="Configure analysis"]'),result:rect('[aria-label="Analysis result"]'),plot:rect('[aria-label="Plot city count"]'),legend:rect('[aria-label="Chart series"]')};
        });
        console.log('Tier config '+JSON.stringify(await dimensions()));
        const tierRequest = page.waitForRequest(request => !!requestArgs(request, 'comparetierstats'));
        await page.getByRole('button',{name:'Generate chart',exact:true}).click();
        const sent = new URLSearchParams(requestArgs(await tierRequest, 'comparetierstats'));
        assert.equal(sent.get('coalition1'),'AA:91001'); assert.equal(sent.get('coalition2'),'AA:91002');
        assert.equal(sent.get('metric'),'{getNations}'); assert.equal(sent.get('total')?.toLowerCase(),'true');
        await visible(page.getByRole('heading',{name:'Nations by city count',exact:true}));
        await page.locator('canvas').first().waitFor({state:'visible'});
        const result = page.getByRole('region', {name:'Analysis result'});
        const legend = result.getByRole('group',{name:'Chart series'});
        const plot = result.getByRole('slider',{name:'Plot city count'});
        const scrubber = result.getByRole('slider',{name:'City count',exact:true});
        await visible(legend.getByRole('button',{name:'Copper Coast: 0; hide series'}));
        await visible(legend.getByRole('button',{name:'Harbor Council: 3; hide series'}));
        assert((await legend.getByRole('link',{name:'Open Copper Coast'}).getAttribute('href')).endsWith('/alliance/91001'));
        assert.equal(await plot.getAttribute('aria-valuetext'), '19 cities');
        await shot('tier-result');
        console.log('Tier result '+JSON.stringify(await dimensions()));
        await page.waitForFunction(()=>window.__tierAxisTicks.length>1);
        const ticks = await page.evaluate(()=>window.__tierAxisTicks);
        assert(ticks.every(Number.isInteger), 'Count axis drew fractional ticks: '+ticks);
        console.log('Rendered nation-count ticks: '+ticks.join(', '));
        await legend.getByRole('button',{name:'Harbor Council: 3; hide series'}).click();
        await visible(legend.getByRole('button',{name:'Harbor Council: 3; show series'}));
        await legend.getByRole('button',{name:'Harbor Council: 3; show series'}).click();
        if (touch) {
            const box = await scrubber.boundingBox();
            await scrubber.tap({position:{x:4,y:box.height/2}});
        } else await plot.press('Home');
        await visible(legend.getByRole('button',{name:'Copper Coast: 1; hide series'}));
        await visible(legend.getByRole('button',{name:'Harbor Council: 0; hide series'}));
        assert.equal(await plot.getAttribute('aria-valuetext'), '15 cities');
        if (touch) await result.getByRole('button',{name:'Adjust'}).click();
        await measure.selectOption('{getAircraft}');
        await aggregation.selectOption('average');
        const averageRequest = page.waitForRequest(request => !!requestArgs(request, 'comparetierstats'));
        await page.getByRole('button',{name:'Update',exact:true}).click();
        const meanArgs = new URLSearchParams(requestArgs(await averageRequest, 'comparetierstats'));
        assert.equal(meanArgs.get('metric'),'{getAircraft}');
        assert.notEqual(meanArgs.get('total')?.toLowerCase(),'true');
        assert.equal(meanArgs.get('coalition1'),'AA:91001');
        assert.equal(meanArgs.get('coalition2'),'AA:91002');
        await visible(page.getByRole('heading',{name:'Average aircraft by city count',exact:true}));
        // Changing the measure leaves the deliberately chosen city count pinned.
        await visible(legend.getByRole('button',{name:'Copper Coast: 675; hide series'}));
        await visible(legend.getByRole('button',{name:'Harbor Council: 0; hide series'}));
        assert.equal(await plot.getAttribute('aria-valuetext'), '15 cities');
        if (touch) {
            const box = await scrubber.boundingBox();
            await scrubber.tap({position:{x:box.width*.4,y:box.height/2}});
        } else { await plot.press('ArrowRight'); await plot.press('ArrowRight'); }
        await visible(legend.getByRole('button',{name:'Copper Coast: 459; hide series'}));
        await visible(legend.getByRole('button',{name:'Harbor Council: 493; hide series'}));
        assert.equal(await plot.getAttribute('aria-valuetext'), '17 cities');
        await shot('tier-average');
        await page.getByRole('button',{name:'Other charts'}).click();
        const historyChoice=page.getByRole('link',{name:'Compare alliances',exact:true});
        const href=await historyChoice.getAttribute('href');
        assert.deepEqual(new URLSearchParams(href.split('?')[1]).get('alliances').split(',').sort(), ['AA:91001','AA:91002']);
        await page.getByRole('button',{name:'Close choices'}).click();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await page.getByRole('link',{name:'Back to Copper Coast',exact:true}).click();
        await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
        await page.getByRole('button',{name:'Compare',exact:true}).click();
        await dialog.getByRole('checkbox',{name:'Harbor Council'}).check();
        await visible(dialog.getByRole('link',{name:'City tiers',exact:true}));
        const periodRequest = page.waitForRequest(request => requestArgs(request,'table')?.columns?.some(column => column.includes('|~|')));
        await dialog.getByRole('link',{name:'City Tier Change',exact:true}).click();
        const periodArgs = requestArgs(await periodRequest,'table');
        assert.equal(periodArgs.selection_str,'AA:91001,AA:91002');
        const periodUrl = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
        assert.equal(periodUrl.get('sel'),periodArgs.selection_str);
        assert.deepEqual(periodArgs.columns,periodUrl.getAll('col').map(column => column.split(';')[0]));
        assert.equal(periodUrl.getAll('renderer').length,periodArgs.columns.length-1);
        await visible(page.getByRole('button',{name:'Edit City Tier Change period'}));
        await visible(page.getByRole('link',{name:'Copper Coast',exact:true}).last());
        await visible(page.getByRole('link',{name:'Harbor Council',exact:true}));
        assert.equal(await page.getByRole('link',{name:'Quiet Harbor',exact:true}).count(),0);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await shot('tier-period-result');
        await page.getByRole('link',{name:'Back to Copper Coast',exact:true}).click();
        await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
        await page.getByRole('button',{name:'Compare',exact:true}).click();
        await dialog.getByRole('checkbox',{name:'Harbor Council'}).check();
        await dialog.getByRole('link',{name:'History',exact:true}).click();
        await visible(page.getByRole('heading',{name:'Compare alliances',exact:true}));
        const historyRequest = page.waitForRequest(request => !!requestArgs(request, 'metric_compare_by_turn'));
        await page.getByRole('button',{name:'Generate chart',exact:true}).click();
        const historyArgs = new URLSearchParams(requestArgs(await historyRequest, 'metric_compare_by_turn'));
        assert.deepEqual(historyArgs.get('alliances').split(',').map(id => Number(id.replace(/^AA:/i,''))).sort((a,b)=>a-b), [91001,91002]);
        await visible(page.getByRole('heading',{name:'Cities by alliance',exact:true}));
        await shot('history-result');
        await context.close();
    }
    // An officer's ordinary entry to the same comparison must retain public authority.
    const officer = await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',permissions:['clipboard-read','clipboard-write']});
    await officer.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
    await officer.routeWebSocket('**/*',route=>route.url().startsWith('ws://127.0.0.1:'+port+'/')?route.connectToServer():route.close());
    page = await officer.newPage();
    await page.goto(origin+'/__lab');
    await page.getByRole('button',{name:/Rowan/}).click();
    await page.getByRole('heading',{name:'Locutus',exact:true}).waitFor({state:'visible'});
    const officerLookup = page.getByRole('link',{name:'Nation lookup',exact:true}).first();
    if (!await officerLookup.isVisible()) await page.getByRole('button',{name:'Stats',exact:true}).first().click();
    await officerLookup.click();
    await page.getByRole('group',{name:'Choose nation'}).getByRole('combobox').fill('92001');
    await page.getByRole('option').filter({hasText:'Alder Reach'}).first().click();
    await page.getByRole('heading',{name:'Alder Reach',exact:true}).waitFor({state:'visible'});
    await page.getByRole('button',{name:'Compare',exact:true}).click();
    const dialog = page.getByRole('dialog');
    const comparisonInput = dialog.getByRole('group',{name:'Other nations'}).getByRole('combobox');
    await comparisonInput.fill('Northglass');
    await page.getByRole('option').filter({hasText:'Northglass'}).first().click();
    await comparisonInput.evaluate(input => {
        const data = new DataTransfer();
        data.setData('text/plain', 'https://politicsandwar.com/nation/id=92010');
        input.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    await dialog.getByText('Northglass',{exact:true}).waitFor();
    await dialog.getByText('Hearth Key',{exact:true}).waitFor();
    const tableRequest = page.waitForRequest(request=>!!requestArgs(request,'table')?.selection_str?.includes('92010'));
    await dialog.getByRole('link',{name:'Compare nations'}).click();
    const request = await tableRequest;
    const headers = await request.allHeaders();
    assert.equal(headers.cookie,undefined,'public comparison must omit authenticated cookies');
    await page.getByRole('heading',{name:'Chosen nations'}).waitFor({state:'visible'});
    await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).check();
    assert.equal(await page.getByRole('button',{name:'Audit selected'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Actions for selected nations'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Inspect Alder Reach'}).count(),0);
    await page.getByRole('button',{name:'Review selection'}).click();
    await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).waitFor({state:'visible'});
    assert.equal(await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).isChecked(),true);
    await page.getByRole('button',{name:'Back to comparison'}).click();
    await page.getByRole('button',{name:'+ Column',exact:true}).click();
    const picker = page.getByRole('dialog',{name:'Choose DBNation placeholder',exact:true});
    await picker.getByPlaceholder('Search placeholder path, description, or arg name').fill('getavg_infra');
    const columnRequest = page.waitForRequest(request => requestArgs(request,'table')?.columns?.includes('{getavg_infra}'));
    await picker.getByRole('option').filter({hasText:'getavg_infra'}).first().click();
    assert.equal((await (await columnRequest).allHeaders()).cookie,undefined);
    await page.getByRole('columnheader',{name:/infra/i}).waitFor({state:'visible'});
    assert.equal(await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).isChecked(),true);
    await page.getByRole('button',{name:'Export',exact:true}).click();
    await page.getByRole('menuitem',{name:'Copy selected TSV',exact:true}).click();
    await page.getByText('Copied TSV',{exact:true}).waitFor({state:'visible'});
    const tsv = await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(tsv,/Aircraft/);
    assert.match(tsv,/Alder Reach/);
    assert.doesNotMatch(tsv,/Northglass|Hearth Key/);
    await page.screenshot({path:join(runDir,'officer-nation-roster.png')});
    // Inspect another nation without losing the independently checked row.
    await page.getByRole('link',{name:'Northglass',exact:true}).click();
    await page.getByRole('heading',{name:'Northglass',exact:true}).waitFor({state:'visible'});
    await page.goBack();
    await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).waitFor({state:'visible'});
    assert.equal(await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).isChecked(),true);
    await page.getByRole('link',{name:'Back to Alder Reach',exact:true}).click();
    await page.getByRole('heading',{name:'Alder Reach',exact:true}).waitFor({state:'visible'});
    const managedEntry = page.getByRole('link',{name:'Members & applicants',exact:true}).first();
    if (!await managedEntry.isVisible()) await page.getByRole('button',{name:'Internal Affairs',exact:true}).first().click();
    await managedEntry.click();
    await page.getByRole('heading',{name:'Members & applicants',exact:true}).waitFor({state:'visible'});
    await page.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).check();
    await page.getByRole('button',{name:'Audit selected',exact:true}).waitFor({state:'visible'});
    await page.getByRole('button',{name:'Actions for Alder Reach',exact:true}).waitFor({state:'visible'});
    await page.screenshot({path:join(runDir,'managed-roster.png')});
    await officer.close();
    console.log('PASS '+(process.env.LAB_PUBLIC_ROSTER_ONLY === '1' ? 'public nation comparison (desktop/touch), signed-in columns/export, selection/profile return and managed boundary' : 'profile comparison nation roster, treaty-partner tier chart and return, desktop/touch, signed-in public selection')+': '+runDir);
} catch(error) {
    if(page) { console.error('Failure at '+page.url()+'\n'+await page.locator('body').innerText()); await page.screenshot({path:join(runDir,'failure.png')}).catch(()=>{}); }
    throw error;
} finally { await browser?.close(); await close(); }
